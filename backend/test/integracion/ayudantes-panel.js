/**
 * Ayudantes para probar el panel: usuarios con contraseña real (Argon2id),
 * inicio de sesión y peticiones con cookie + CSRF + Origin.
 */
import request from "supertest";
import { hashClave } from "../../src/dominio/clave.js";

export const ORIGEN = "https://looart-web.pages.dev";
export const CLAVE = "caballo bateria grapa correcta";
const ROLES = { ADMINISTRADOR: 1, SUPERUSUARIO: 2 };

/** Crea un usuario directo en la BD y devuelve su id. */
export async function crearUsuario(
  pool,
  { usuario = "ana", clave = CLAVE, rol = "ADMINISTRADOR", activo = 1, debeCambiar = 0 } = {}
) {
  const [r] = await pool.query(
    `INSERT INTO looart1.usuarios
       (id_rol, nombre_usuario, correo, password_hash, nombre_completo, activo, debe_cambiar_clave)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [
      ROLES[rol],
      usuario,
      `${usuario}@ejemplo.com`,
      await hashClave(clave),
      `Persona ${usuario}`,
      activo,
      debeCambiar
    ]
  );
  return r.insertId;
}

/** Extrae "nombre=valor" de la cookie de sesión de una respuesta. */
export function cookieDe(res) {
  const c = (res.headers["set-cookie"] ?? []).find((x) => x.startsWith("__Host-looart_sesion="));
  return c ? c.split(";")[0] : null;
}

/** Inicia sesión y devuelve { res, cookie, csrf }. */
export async function entrar(app, usuario = "ana", clave = CLAVE) {
  const res = await request(app)
    .post("/api/admin/sesion")
    .set("Origin", ORIGEN)
    .send({ usuario, contrasena: clave });
  return { res, cookie: cookieDe(res), csrf: res.body?.csrf };
}

/** Petición autenticada: agrega cookie, CSRF y Origin. */
export function conSesion(app, { cookie, csrf }) {
  const agente = request(app);
  const envolver = (metodo) => (ruta) =>
    agente[metodo](ruta).set("Cookie", cookie).set("X-CSRF-Token", csrf).set("Origin", ORIGEN);
  return {
    get: envolver("get"),
    post: envolver("post"),
    put: envolver("put"),
    patch: envolver("patch"),
    delete: envolver("delete")
  };
}
