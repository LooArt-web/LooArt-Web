/**
 * Primera cuenta del panel (y recuperación si nadie puede entrar).
 * Lo usa scripts/usuario-crear.js desde el workflow manual "Crear usuario del
 * panel": la contraseña temporal llega por un secreto de GitHub, nunca por el chat
 * ni por el repositorio, y la persona debe cambiarla al entrar.
 */
import { z } from "zod";
import { hashClave, problemaDeClave } from "../../dominio/clave.js";

const ROLES = { ADMINISTRADOR: 1, SUPERUSUARIO: 2 };
const esquema = z.object({
  usuario: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9._-]{3,30}$/),
  nombre: z.string().trim().min(2).max(120),
  correo: z.string().trim().toLowerCase().max(150).email(),
  rol: z.enum(["ADMINISTRADOR", "SUPERUSUARIO"]),
  contrasenaTemporal: z.string().min(1).max(256)
});

/** @returns {Promise<"creada" | "reiniciada">} */
export async function crearOReiniciarCuenta(db, datos) {
  const r = esquema.safeParse(datos);
  if (!r.success) {
    throw new Error(
      `Datos inválidos: ${[...new Set(r.error.issues.map((i) => i.path[0]))].join(", ")}`
    );
  }
  const d = r.data;
  const problema = problemaDeClave(d.contrasenaTemporal, d.usuario);
  if (problema) throw new Error(problema);
  const hash = await hashClave(d.contrasenaTemporal);

  const [[existe]] = await db.query("SELECT id_usuario FROM usuarios WHERE nombre_usuario = ?", [
    d.usuario
  ]);
  if (existe) {
    await db.query(
      `UPDATE usuarios SET password_hash = ?, debe_cambiar_clave = 1, activo = 1,
              intentos_fallidos = 0, bloqueado_hasta = NULL
        WHERE id_usuario = ?`,
      [hash, existe.id_usuario]
    );
    await db.query("DELETE FROM sesiones WHERE id_usuario = ?", [existe.id_usuario]);
    return "reiniciada";
  }
  await db.query(
    `INSERT INTO usuarios (id_rol, nombre_usuario, correo, password_hash, nombre_completo, debe_cambiar_clave)
     VALUES (?, ?, ?, ?, ?, 1)`,
    [ROLES[d.rol], d.usuario, d.correo, hash, d.nombre]
  );
  return "creada";
}
