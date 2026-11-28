/**
 * Inicio de sesión, salida y cambio de contraseña del panel (RN-031).
 * El comprador nunca inicia sesión: esto es solo para el personal del negocio.
 */
import { z } from "zod";
import { ErrorApi } from "../../errores.js";
import {
  hashClave,
  verificarClave,
  hashFicticio,
  problemaDeClave,
  tokenSesion,
  idDeSesion,
  csrfDeSesion
} from "../../dominio/clave.js";
import { ahoraMx, sumarMinutosMx } from "../../dominio/fechas.js";
import * as repo from "./repositorio.js";

export const MAX_INTENTOS = 5;
const HORA = 60 * 60 * 1000;

const esquemaEntrar = z
  .object({
    usuario: z.string().trim().toLowerCase().min(1).max(60),
    contrasena: z.string().min(1).max(256)
  })
  .strict();

const esquemaCambio = z
  .object({ actual: z.string().min(1).max(256), nueva: z.string().min(1).max(256) })
  .strict();

const credencialesInvalidas = () =>
  new ErrorApi(401, "CREDENCIALES_INVALIDAS", "Usuario o contraseña incorrectos.");

export function vistaUsuario(u) {
  return {
    id: u.id,
    usuario: u.usuario,
    nombre: u.nombre,
    correo: u.correo,
    rol: u.rol,
    debeCambiarClave: Boolean(u.debeCambiarClave)
  };
}

function validar(esquema, cuerpo) {
  const r = esquema.safeParse(cuerpo ?? {});
  if (!r.success) throw new ErrorApi(400, "DATOS_INVALIDOS", "Revisa los datos enviados.");
  return r.data;
}

export function crearServicioSesion({ db, reloj, config }) {
  async function entrar(cuerpo) {
    const { usuario, contrasena } = validar(esquemaEntrar, cuerpo);
    const u = await repo.usuarioParaEntrar(db, usuario);
    const ahora = reloj();
    const ahoraTexto = ahoraMx(ahora);
    const bloqueado = Boolean(u?.bloqueadoHasta && u.bloqueadoHasta > ahoraTexto);

    // Siempre se calcula un Argon2id: no existir, estar bloqueado o fallar tardan lo mismo.
    const valida = await verificarClave(
      u && !bloqueado ? u.hash : await hashFicticio(),
      contrasena
    );
    if (bloqueado) {
      throw new ErrorApi(
        429,
        "CUENTA_BLOQUEADA",
        `Demasiados intentos fallidos. Espera ${config.bloqueoMinutos} minutos o pide a otra persona del panel que desbloquee tu cuenta.`
      );
    }
    if (!u || !valida || !u.activo) {
      if (u && !valida) {
        await repo.registrarFallo(
          db,
          u.id,
          MAX_INTENTOS,
          sumarMinutosMx(ahora, config.bloqueoMinutos)
        );
      }
      throw credencialesInvalidas();
    }

    await repo.registrarEntrada(db, u.id, ahoraTexto);
    await repo.borrarVencidas(db, ahoraTexto);
    const token = tokenSesion();
    await repo.crearSesion(db, {
      idSesion: idDeSesion(token),
      idUsuario: u.id,
      ahora: ahoraTexto,
      expira: ahoraMx(new Date(ahora.getTime() + config.sesionHoras * HORA))
    });
    return { token, usuario: vistaUsuario(u), csrf: csrfDeSesion(token) };
  }

  async function salir(idSesion) {
    await repo.borrarSesion(db, idSesion);
  }

  async function cambiarClave(usuario, idSesion, cuerpo) {
    const { actual, nueva } = validar(esquemaCambio, cuerpo);
    const ahora = reloj();
    const cuenta = await repo.claveYBloqueo(db, usuario.id);
    const bloqueada = () =>
      new ErrorApi(
        429,
        "CUENTA_BLOQUEADA",
        `Demasiados intentos fallidos: cerramos tus sesiones. Espera ${config.bloqueoMinutos} minutos o pide a otra persona del panel que desbloquee tu cuenta.`
      );
    if (cuenta.bloqueadoHasta && cuenta.bloqueadoHasta > ahoraMx(ahora)) {
      await repo.borrarSesionesDe(db, usuario.id);
      throw bloqueada();
    }
    if (!(await verificarClave(cuenta.hash, actual))) {
      // Cuenta como intento fallido; al llegar al bloqueo se cierran TODAS las sesiones,
      // así una sesión robada no sirve para adivinar la contraseña.
      await repo.registrarFallo(
        db,
        usuario.id,
        MAX_INTENTOS,
        sumarMinutosMx(ahora, config.bloqueoMinutos)
      );
      const tras = await repo.claveYBloqueo(db, usuario.id);
      if (tras.bloqueadoHasta && tras.bloqueadoHasta > ahoraMx(ahora)) {
        await repo.borrarSesionesDe(db, usuario.id);
        throw bloqueada();
      }
      throw new ErrorApi(401, "CLAVE_ACTUAL_INCORRECTA", "Tu contraseña actual no es correcta.");
    }
    const problema = problemaDeClave(nueva, usuario.usuario);
    if (problema) throw new ErrorApi(400, "CLAVE_DEBIL", problema);
    if (nueva === actual) {
      throw new ErrorApi(400, "CLAVE_DEBIL", "La contraseña nueva debe ser distinta de la actual.");
    }
    await repo.cambiarHash(db, usuario.id, await hashClave(nueva), false);
    await repo.borrarSesionesDe(db, usuario.id, idSesion);
  }

  return { entrar, salir, cambiarClave };
}
