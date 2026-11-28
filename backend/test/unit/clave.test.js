import { test } from "node:test";
import assert from "node:assert/strict";
import {
  hashClave,
  verificarClave,
  problemaDeClave,
  tokenSesion,
  idDeSesion,
  csrfDeSesion,
  hashFicticio
} from "../../src/dominio/clave.js";

test("el hash es Argon2id con sal propia y se verifica", async () => {
  const a = await hashClave("una frase larga y segura");
  const b = await hashClave("una frase larga y segura");
  assert.match(a, /^\$argon2id\$v=19\$m=19456,t=2,p=1\$/);
  assert.notEqual(a, b, "cada hash lleva su propia sal");
  assert.equal(await verificarClave(a, "una frase larga y segura"), true);
  assert.equal(await verificarClave(a, "otra frase larga y segura"), false);
});

test("verificar con un hash vacío o dañado da false, no lanza", async () => {
  assert.equal(await verificarClave("", "lo que sea 123"), false);
  assert.equal(await verificarClave("$argon2id$roto", "lo que sea 123"), false);
});

test("política de contraseña: 12 a 128 caracteres y sin el usuario dentro", () => {
  assert.equal(problemaDeClave("corta", "ana"), "La contraseña debe tener al menos 12 caracteres.");
  assert.equal(
    problemaDeClave("x".repeat(129), "ana"),
    "La contraseña debe tener como máximo 128 caracteres."
  );
  assert.equal(
    problemaDeClave("mi-usuario-ana.lopez-2026", "ana.lopez"),
    "La contraseña no debe contener tu nombre de usuario."
  );
  assert.equal(
    problemaDeClave("aaaaaaaaaaaaaaaa", "ana"),
    "La contraseña no puede ser un solo carácter repetido."
  );
  assert.equal(problemaDeClave("caballo bateria grapa", "ana"), null);
});

test("el token de sesión es de 256 bits y en la BD solo va su SHA-256", () => {
  const t = tokenSesion();
  assert.match(t, /^[A-Za-z0-9_-]{43}$/);
  assert.notEqual(tokenSesion(), t);
  assert.match(idDeSesion(t), /^[0-9a-f]{64}$/);
  assert.notEqual(idDeSesion(t), t);
});

test("el token CSRF se deriva de la sesión y no coincide con su id", () => {
  const t = tokenSesion();
  assert.equal(csrfDeSesion(t), csrfDeSesion(t));
  assert.notEqual(csrfDeSesion(t), csrfDeSesion(tokenSesion()));
  assert.notEqual(csrfDeSesion(t), idDeSesion(t));
  assert.match(csrfDeSesion(t), /^[A-Za-z0-9_-]{43}$/);
});

test("el hash ficticio es un Argon2id real (tarda lo mismo que uno verdadero)", async () => {
  const h = await hashFicticio();
  assert.match(h, /^\$argon2id\$v=19\$m=19456,t=2,p=1\$/);
  assert.equal(await hashFicticio(), h, "se calcula una sola vez");
  assert.equal(await verificarClave(h, "cualquier cosa 123"), false);
});
