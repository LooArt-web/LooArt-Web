/**
 * Guardias del panel (/api/admin). Orden de uso en las rutas:
 *   sinCache → exigirOrigen → [login] → exigirSesion → exigirCsrf → exigirClaveDefinitiva → exigirRol
 *
 * - La sesión viaja en una cookie opaca HttpOnly; en la BD solo está su SHA-256.
 * - Todo cambio (POST/PUT/PATCH/DELETE) exige Origin del sitio y X-CSRF-Token.
 * - Las respuestas del panel nunca se guardan en caché: traen datos personales.
 */
import { timingSafeEqual } from "node:crypto";
import { ErrorApi } from "../errores.js";
import { idDeSesion, csrfDeSesion } from "../dominio/clave.js";
import { ahoraMx, desdeMx } from "../dominio/fechas.js";
import * as repo from "../modulos/sesion/repositorio.js";

export const COOKIE = "__Host-looart_sesion";
const TOKEN = /^[A-Za-z0-9_-]{43}$/;
const HORA = 60 * 60 * 1000;
export const DURACION_MAXIMA_HORAS = 24;

const sinSesion = () =>
  new ErrorApi(401, "SESION_REQUERIDA", "Tu sesión terminó. Vuelve a iniciar sesión.");
const LECTURA = new Set(["GET", "HEAD", "OPTIONS"]);

export function leerCookie(req, nombre = COOKIE) {
  for (const parte of (req.headers.cookie ?? "").split(";")) {
    const i = parte.indexOf("=");
    if (i > 0 && parte.slice(0, i).trim() === nombre) return parte.slice(i + 1).trim();
  }
  return null;
}

/** Cookie de sesión: __Host- obliga Secure, Path=/ y sin Domain. */
export function cookieSesion(token) {
  return `${COOKIE}=${token}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${DURACION_MAXIMA_HORAS * 3600}`;
}
export const COOKIE_BORRADA = `${COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0`;

/** Vencimiento deslizante: `horas` sin actividad, nunca más de 24 h desde que se creó. */
export function vencimiento(ahora, creadaTexto, horas) {
  const limite = desdeMx(creadaTexto).getTime() + DURACION_MAXIMA_HORAS * HORA;
  return ahoraMx(new Date(Math.min(ahora.getTime() + horas * HORA, limite)));
}

function iguales(a, b) {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  return x.length === y.length && timingSafeEqual(x, y);
}

export function crearGuardias({ config, db, reloj }) {
  const origenes = new Set([config.urlSitio, ...config.origenesPermitidos]);

  function sinCache(_req, res, next) {
    res.set("Cache-Control", "no-store");
    next();
  }

  function exigirOrigen(req, _res, next) {
    if (LECTURA.has(req.method)) return next();
    if (!origenes.has(req.get("origin") ?? "")) {
      return next(new ErrorApi(403, "ORIGEN_INVALIDO", "Petición no permitida."));
    }
    next();
  }

  async function exigirSesion(req, res, next) {
    try {
      const token = leerCookie(req);
      if (!token || !TOKEN.test(token)) throw sinSesion();
      const s = await repo.sesionConUsuario(db, idDeSesion(token));
      const ahora = reloj();
      const ahoraTexto = ahoraMx(ahora);
      if (!s) throw sinSesion();
      if (!s.activo || s.expira <= ahoraTexto) {
        await repo.borrarSesion(db, s.idSesion);
        res.append("Set-Cookie", COOKIE_BORRADA);
        throw sinSesion();
      }
      // Se renueva como mucho una vez por minuto (evita escribir en cada petición).
      if (ahora.getTime() - desdeMx(s.ultimaActividad).getTime() >= 60 * 1000) {
        await repo.renovarSesion(
          db,
          s.idSesion,
          ahoraTexto,
          vencimiento(ahora, s.creada, config.sesionHoras)
        );
      }
      req.sesion = { id: s.idSesion, csrf: csrfDeSesion(token) };
      req.usuario = {
        id: s.id,
        usuario: s.usuario,
        nombre: s.nombre,
        correo: s.correo,
        rol: s.rol,
        debeCambiarClave: Boolean(s.debeCambiarClave)
      };
      next();
    } catch (e) {
      next(e);
    }
  }

  function exigirCsrf(req, _res, next) {
    if (LECTURA.has(req.method)) return next();
    const enviado = req.get("x-csrf-token");
    if (!enviado || !iguales(enviado, req.sesion.csrf)) {
      return next(
        new ErrorApi(
          403,
          "CSRF_INVALIDO",
          "La página está desactualizada. Recárgala e inténtalo de nuevo."
        )
      );
    }
    next();
  }

  function exigirClaveDefinitiva(req, _res, next) {
    if (req.usuario.debeCambiarClave) {
      return next(
        new ErrorApi(
          403,
          "CAMBIO_DE_CLAVE_REQUERIDO",
          "Antes de continuar, cambia tu contraseña temporal."
        )
      );
    }
    next();
  }

  function exigirRol(...roles) {
    return (req, _res, next) =>
      roles.includes(req.usuario.rol)
        ? next()
        : next(new ErrorApi(403, "SIN_PERMISO", "Tu cuenta no tiene permiso para esta sección."));
  }

  return { sinCache, exigirOrigen, exigirSesion, exigirCsrf, exigirClaveDefinitiva, exigirRol };
}
