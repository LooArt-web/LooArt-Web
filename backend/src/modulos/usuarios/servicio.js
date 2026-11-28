/**
 * Cuentas del panel (RN-031, RN-032 y P3 del 28-nov-2026):
 * ADMINISTRADOR y SUPERUSUARIO tienen los mismos permisos, incluida la gestión
 * de usuarios. El SUPERUSUARIO (soporte técnico, PROPUESTO) además ve el
 * diagnóstico de la sección "Soporte técnico".
 *
 * No hay registro público: las cuentas las crea alguien del panel con una
 * contraseña temporal, que la persona debe cambiar al entrar por primera vez.
 */
import { z } from "zod";
import { ErrorApi } from "../../errores.js";
import { hashClave, problemaDeClave } from "../../dominio/clave.js";
import { ahoraMx } from "../../dominio/fechas.js";
import { borrarSesionesDe } from "../sesion/repositorio.js";

const ROLES = { ADMINISTRADOR: 1, SUPERUSUARIO: 2 };
const usuario = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9._-]{3,30}$/);
const nombre = z.string().trim().min(2).max(120);
const correo = z.string().trim().toLowerCase().max(150).email();
const rol = z.enum(["ADMINISTRADOR", "SUPERUSUARIO"]);
const temporal = z.string().min(1).max(256);

const esquemaCrear = z
  .object({ usuario, nombre, correo, rol, contrasenaTemporal: temporal })
  .strict();
const esquemaEditar = z
  .object({
    nombre: nombre.optional(),
    correo: correo.optional(),
    rol: rol.optional(),
    activo: z.boolean().optional(),
    desbloquear: z.literal(true).optional()
  })
  .strict()
  .refine((o) => Object.keys(o).length > 0);
const esquemaRestablecer = z.object({ contrasenaTemporal: temporal }).strict();

const NOMBRES = {
  usuario: "usuario (3 a 30: minúsculas, números, punto, guion)",
  nombre: "nombre",
  correo: "correo",
  rol: "rol",
  contrasenaTemporal: "contraseña temporal",
  activo: "activo"
};

function validar(esquema, cuerpo) {
  const r = esquema.safeParse(cuerpo ?? {});
  if (r.success) return r.data;
  const campos = [
    ...new Set(r.error.issues.map((i) => NOMBRES[i.path[0]] ?? String(i.path[0] ?? "")))
  ]
    .filter(Boolean)
    .join(", ");
  throw new ErrorApi(
    400,
    "DATOS_INVALIDOS",
    campos ? `Revisa: ${campos}.` : "Revisa los datos enviados."
  );
}

const noEncontrado = () => new ErrorApi(404, "NO_ENCONTRADO", "Ese usuario no existe.");
const sobreTiMismo = () =>
  new ErrorApi(
    409,
    "NO_SOBRE_TI_MISMO",
    "No puedes hacer eso con tu propia cuenta. Pídeselo a otra persona del panel."
  );

function idValido(id) {
  const n = Number(id);
  if (!Number.isSafeInteger(n) || n < 1) throw noEncontrado();
  return n;
}

export function crearServicioUsuarios({ db, reloj }) {
  async function vista(id) {
    const ahora = ahoraMx(reloj());
    const [filas] = await db.query(
      `SELECT u.id_usuario AS id, u.nombre_usuario AS usuario, u.nombre_completo AS nombre, u.correo,
              r.nombre AS rol, u.activo, u.debe_cambiar_clave AS debeCambiarClave,
              (u.bloqueado_hasta IS NOT NULL AND u.bloqueado_hasta > ?) AS bloqueado,
              u.ultimo_acceso AS ultimoAcceso, u.creado_en AS creado
         FROM usuarios u JOIN roles r ON r.id_rol = u.id_rol
        ${id ? "WHERE u.id_usuario = ?" : ""}
        ORDER BY u.nombre_usuario`,
      id ? [ahora, id] : [ahora]
    );
    return filas.map((u) => ({
      ...u,
      activo: Boolean(u.activo),
      debeCambiarClave: Boolean(u.debeCambiarClave),
      bloqueado: Boolean(u.bloqueado)
    }));
  }

  const listar = () => vista(null);

  async function uno(id) {
    const [u] = await vista(id);
    if (!u) throw noEncontrado();
    return u;
  }

  async function crear(cuerpo) {
    const d = validar(esquemaCrear, cuerpo);
    const problema = problemaDeClave(d.contrasenaTemporal, d.usuario);
    if (problema) throw new ErrorApi(400, "CLAVE_DEBIL", problema);
    try {
      const [r] = await db.query(
        `INSERT INTO usuarios (id_rol, nombre_usuario, correo, password_hash, nombre_completo, debe_cambiar_clave)
         VALUES (?, ?, ?, ?, ?, 1)`,
        [ROLES[d.rol], d.usuario, d.correo, await hashClave(d.contrasenaTemporal), d.nombre]
      );
      return uno(r.insertId);
    } catch (e) {
      if (e.code === "ER_DUP_ENTRY") {
        throw new ErrorApi(
          409,
          "USUARIO_DUPLICADO",
          "Ya existe una cuenta con ese usuario o correo."
        );
      }
      throw e;
    }
  }

  async function editar(actor, idTexto, cuerpo) {
    const id = idValido(idTexto);
    const d = validar(esquemaEditar, cuerpo);
    if (id === actor.id && (d.activo === false || (d.rol && d.rol !== actor.rol)))
      throw sobreTiMismo();
    await uno(id);
    const cambios = {};
    if (d.nombre) cambios.nombre_completo = d.nombre;
    if (d.correo) cambios.correo = d.correo;
    if (d.rol) cambios.id_rol = ROLES[d.rol];
    if (d.activo !== undefined) cambios.activo = d.activo ? 1 : 0;
    if (d.desbloquear) Object.assign(cambios, { intentos_fallidos: 0, bloqueado_hasta: null });
    try {
      if (Object.keys(cambios).length) {
        await db.query("UPDATE usuarios SET ? WHERE id_usuario = ?", [cambios, id]);
      }
    } catch (e) {
      if (e.code === "ER_DUP_ENTRY") {
        throw new ErrorApi(409, "USUARIO_DUPLICADO", "Ya existe una cuenta con ese correo.");
      }
      throw e;
    }
    if (d.activo === false) await borrarSesionesDe(db, id);
    return uno(id);
  }

  async function restablecer(actor, idTexto, cuerpo) {
    const id = idValido(idTexto);
    if (id === actor.id) throw sobreTiMismo();
    const { contrasenaTemporal } = validar(esquemaRestablecer, cuerpo);
    const u = await uno(id);
    const problema = problemaDeClave(contrasenaTemporal, u.usuario);
    if (problema) throw new ErrorApi(400, "CLAVE_DEBIL", problema);
    await db.query(
      `UPDATE usuarios SET password_hash = ?, debe_cambiar_clave = 1, intentos_fallidos = 0,
              bloqueado_hasta = NULL
        WHERE id_usuario = ?`,
      [await hashClave(contrasenaTemporal), id]
    );
    await borrarSesionesDe(db, id);
  }

  async function eliminar(actor, idTexto) {
    const id = idValido(idTexto);
    if (id === actor.id) throw sobreTiMismo();
    // sesiones: ON DELETE CASCADE · historial_estatus.id_usuario: ON DELETE SET NULL
    const [r] = await db.query("DELETE FROM usuarios WHERE id_usuario = ?", [id]);
    if (r.affectedRows === 0) throw noEncontrado();
  }

  return { listar, crear, editar, restablecer, eliminar };
}
