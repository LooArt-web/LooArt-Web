/**
 * Contraseñas y tokens del panel (fase 5, RN-031, decisión A3).
 *
 * - Contraseñas: Argon2id con los parámetros mínimos de OWASP
 *   (19 MiB, 2 pasadas, 1 hilo). Nunca se guardan ni se registran en claro.
 * - Sesión: token opaco de 256 bits en la cookie; en la BD solo su SHA-256.
 * - CSRF: se deriva del token de sesión, así que no se guarda. Quien no puede
 *   leer la cookie (HttpOnly) tampoco puede calcularlo.
 */
import { createHash, randomBytes } from "node:crypto";
import { hash, verify, Algorithm } from "@node-rs/argon2";

const PARAMETROS = {
  algorithm: Algorithm.Argon2id,
  memoryCost: 19456,
  timeCost: 2,
  parallelism: 1
};

export const CLAVE_MIN = 12;
export const CLAVE_MAX = 128;

let ficticio = null;
/**
 * Hash real (de una clave aleatoria) con el que se compara cuando el usuario no
 * existe o está bloqueado: así la respuesta tarda lo mismo y no delata cuentas.
 */
export function hashFicticio() {
  ficticio ??= hash(randomBytes(32).toString("base64url"), PARAMETROS).catch((e) => {
    ficticio = null; // si falla, el siguiente intento lo vuelve a calcular
    throw e;
  });
  return ficticio;
}

export function hashClave(clave) {
  return hash(clave, PARAMETROS);
}

/** true solo si la contraseña corresponde; un hash dañado da false. */
export async function verificarClave(hashGuardado, clave) {
  if (!hashGuardado) return false;
  try {
    return await verify(hashGuardado, clave);
  } catch {
    return false;
  }
}

/** Mensaje para la persona si la contraseña nueva no sirve; null si está bien. */
export function problemaDeClave(clave, nombreUsuario = "") {
  if (typeof clave !== "string" || [...clave].length < CLAVE_MIN) {
    return `La contraseña debe tener al menos ${CLAVE_MIN} caracteres.`;
  }
  if ([...clave].length > CLAVE_MAX) {
    return `La contraseña debe tener como máximo ${CLAVE_MAX} caracteres.`;
  }
  if (nombreUsuario && clave.toLowerCase().includes(nombreUsuario.toLowerCase())) {
    return "La contraseña no debe contener tu nombre de usuario.";
  }
  if (new Set(clave).size === 1) return "La contraseña no puede ser un solo carácter repetido.";
  return null;
}

/** 32 bytes aleatorios en base64url (43 caracteres). */
export function tokenSesion() {
  return randomBytes(32).toString("base64url");
}

const sha256 = (texto) => createHash("sha256").update(texto);

/** Lo que se guarda en sesiones.id_sesion. */
export function idDeSesion(token) {
  return sha256(`sesion|${token}`).digest("hex");
}

/** Lo que el front manda en X-CSRF-Token. */
export function csrfDeSesion(token) {
  return sha256(`csrf|${token}`).digest("base64url");
}
