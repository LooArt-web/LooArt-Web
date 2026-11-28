import { test, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import request from "supertest";
import { crearApp } from "../../src/app.js";
import { baseLimpia, registroEnMemoria } from "./ayudantes.js";
import { almacenTemporal } from "./ayudantes-cotizacion.js";
import { ORIGEN, CLAVE, crearUsuario, cookieDe, entrar, conSesion } from "./ayudantes-panel.js";

let pool, config, almacen, app, registro;
let ahora = new Date("2026-11-28T18:00:00Z");
const avanzar = (minutos) => (ahora = new Date(ahora.getTime() + minutos * 60000));

function nuevaApp(limites) {
  registro = registroEnMemoria();
  return crearApp({ config, db: pool, almacen, reloj: () => ahora, registro, limites });
}

before(async () => {
  ({ config, pool } = await baseLimpia());
  ({ almacen } = await almacenTemporal());
});
after(async () => {
  await pool?.end();
});
beforeEach(async () => {
  ahora = new Date("2026-11-28T18:00:00Z");
  await pool.query("DELETE FROM looart1.sesiones");
  await pool.query("DELETE FROM looart1.usuarios");
  await crearUsuario(pool, { usuario: "ana" });
  app = nuevaApp();
});

test("entrar: cookie opaca HttpOnly, Secure, SameSite=Strict y __Host-; en la BD solo el SHA-256", async () => {
  const { res, cookie, csrf } = await entrar(app);
  assert.equal(res.status, 200);
  const crudo = res.headers["set-cookie"].find((c) => c.startsWith("__Host-looart_sesion="));
  for (const atributo of ["HttpOnly", "Secure", "SameSite=Strict", "Path=/"]) {
    assert.ok(crudo.includes(atributo), `falta ${atributo}`);
  }
  assert.ok(!/Domain=/i.test(crudo), "__Host- no lleva Domain");
  assert.equal(res.headers["cache-control"], "no-store");
  assert.deepEqual(Object.keys(res.body).sort(), ["csrf", "usuario"]);
  assert.deepEqual(res.body.usuario, {
    id: res.body.usuario.id,
    usuario: "ana",
    nombre: "Persona ana",
    correo: "ana@ejemplo.com",
    rol: "ADMINISTRADOR",
    debeCambiarClave: false
  });
  assert.match(csrf, /^[A-Za-z0-9_-]{43}$/);

  const token = cookie.split("=")[1];
  const [[fila]] = await pool.query("SELECT id_sesion FROM looart1.sesiones");
  assert.equal(fila.id_sesion, createHash("sha256").update(`sesion|${token}`).digest("hex"));
  assert.notEqual(fila.id_sesion, token);
});

test("usuario inexistente y contraseña incorrecta dan exactamente la misma respuesta", async () => {
  const a = await entrar(app, "ana", "otra contraseña larga");
  const b = await entrar(app, "nadie", "otra contraseña larga");
  assert.equal(a.res.status, 401);
  assert.deepEqual(
    { ...a.res.body.error, idSolicitud: 0 },
    { ...b.res.body.error, idSolicitud: 0 }
  );
  assert.equal(a.res.body.error.codigo, "CREDENCIALES_INVALIDAS");
  assert.equal(a.cookie, null);
});

test("la contraseña nunca aparece en los logs ni en la respuesta", async () => {
  await entrar(app, "ana", "clave-secreta-que-no-debe-salir");
  await entrar(app);
  const todo =
    JSON.stringify(registro.lineas ?? registro) + JSON.stringify((await entrar(app)).res.body);
  assert.ok(!todo.includes("clave-secreta-que-no-debe-salir"));
  assert.ok(!todo.includes(CLAVE));
});

test("5 intentos fallidos bloquean la cuenta 15 min; el 6.º falla aunque la clave sea correcta", async () => {
  for (let i = 0; i < 5; i++)
    assert.equal((await entrar(app, "ana", "mala contraseña 12")).res.status, 401);
  const bloqueado = await entrar(app);
  assert.equal(bloqueado.res.status, 429);
  assert.equal(bloqueado.res.body.error.codigo, "CUENTA_BLOQUEADA");
  assert.equal(bloqueado.cookie, null);
  avanzar(14);
  assert.equal((await entrar(app)).res.status, 429, "sigue bloqueada a los 14 min");
  avanzar(2);
  const ok = await entrar(app);
  assert.equal(ok.res.status, 200, "a los 16 min ya entra");
  const [[u]] = await pool.query(
    "SELECT intentos_fallidos, bloqueado_hasta FROM looart1.usuarios WHERE nombre_usuario='ana'"
  );
  assert.deepEqual(
    [u.intentos_fallidos, u.bloqueado_hasta],
    [0, null],
    "entrar limpia el contador"
  );
});

test("una cuenta desactivada no entra (misma respuesta genérica)", async () => {
  await crearUsuario(pool, { usuario: "beto", activo: 0 });
  const r = await entrar(app, "beto");
  assert.equal(r.res.status, 401);
  assert.equal(r.res.body.error.codigo, "CREDENCIALES_INVALIDAS");
});

test("demasiados intentos desde una IP: 429 aunque cambie el usuario", async () => {
  app = nuevaApp({
    cotizaciones: { ventanaMs: 60000, max: 100 },
    pdf: { ventanaMs: 60000, max: 100 },
    login: { ventanaMs: 60000, max: 3 }
  });
  for (const u of ["x1", "x2", "x3"])
    assert.equal((await entrar(app, u, "nada nada nada")).res.status, 401);
  const r = await entrar(app, "ana");
  assert.equal(r.res.status, 429);
  assert.equal(r.res.body.error.codigo, "DEMASIADOS_INTENTOS");
});

test("sin sesión → 401 en todo /api/admin; con sesión, GET /sesion devuelve usuario y csrf sin caché", async () => {
  const sin = await request(app).get("/api/admin/sesion");
  assert.equal(sin.status, 401);
  assert.equal(sin.body.error.codigo, "SESION_REQUERIDA");
  assert.equal((await request(app).get("/api/admin/usuarios")).status, 401);

  const s = await entrar(app);
  const r = await conSesion(app, s).get("/api/admin/sesion");
  assert.equal(r.status, 200);
  assert.equal(r.headers["cache-control"], "no-store");
  assert.equal(r.body.usuario.usuario, "ana");
  assert.equal(r.body.csrf, s.csrf);
});

test("una cookie inventada o con formato raro → 401", async () => {
  for (const cookie of [
    "__Host-looart_sesion=" + "a".repeat(43),
    "__Host-looart_sesion=../../x",
    "otra=1"
  ]) {
    const r = await request(app).get("/api/admin/sesion").set("Cookie", cookie);
    assert.equal(r.status, 401, cookie);
  }
});

test("un cambio sin X-CSRF-Token o con otro Origin → 403", async () => {
  const s = await entrar(app);
  const sinCsrf = await request(app)
    .delete("/api/admin/sesion")
    .set("Cookie", s.cookie)
    .set("Origin", ORIGEN);
  assert.equal(sinCsrf.status, 403);
  assert.equal(sinCsrf.body.error.codigo, "CSRF_INVALIDO");

  const otroOrigen = await request(app)
    .delete("/api/admin/sesion")
    .set("Cookie", s.cookie)
    .set("X-CSRF-Token", s.csrf)
    .set("Origin", "https://sitio-malo.example");
  assert.equal(otroOrigen.status, 403);
  assert.equal(otroOrigen.body.error.codigo, "ORIGEN_INVALIDO");

  const sinOrigen = await request(app)
    .delete("/api/admin/sesion")
    .set("Cookie", s.cookie)
    .set("X-CSRF-Token", s.csrf);
  assert.equal(sinOrigen.status, 403, "un cambio sin Origin tampoco pasa");

  const loginSinOrigen = await request(app)
    .post("/api/admin/sesion")
    .send({ usuario: "ana", contrasena: CLAVE });
  assert.equal(loginSinOrigen.status, 403, "el login también exige Origin del sitio");
});

test("salir borra la sesión de la BD; la cookie vieja ya no sirve", async () => {
  const s = await entrar(app);
  const r = await conSesion(app, s).delete("/api/admin/sesion");
  assert.equal(r.status, 204);
  assert.match(r.headers["set-cookie"][0], /^__Host-looart_sesion=;.*Max-Age=0/);
  const [[{ n }]] = await pool.query("SELECT COUNT(*) n FROM looart1.sesiones");
  assert.equal(n, 0);
  assert.equal((await conSesion(app, s).get("/api/admin/sesion")).status, 401);
});

test("la sesión vence tras 8 h sin actividad, y el uso la renueva", async () => {
  const s = await entrar(app);
  avanzar(7 * 60);
  assert.equal((await conSesion(app, s).get("/api/admin/sesion")).status, 200, "uso a las 7 h");
  avanzar(7 * 60);
  assert.equal(
    (await conSesion(app, s).get("/api/admin/sesion")).status,
    200,
    "renovada: 7 h después del último uso"
  );
  avanzar(8 * 60 + 1);
  const r = await conSesion(app, s).get("/api/admin/sesion");
  assert.equal(r.status, 401, "8 h sin actividad");
});

test("ninguna sesión dura más de 24 h aunque se use sin parar", async () => {
  const s = await entrar(app);
  for (let h = 0; h < 24; h += 6) {
    avanzar(6 * 60);
    const r = await conSesion(app, s).get("/api/admin/sesion");
    if (h + 6 < 24) assert.equal(r.status, 200, `a las ${h + 6} h`);
    else assert.equal(r.status, 401, "a las 24 h");
  }
});

test("con contraseña temporal solo puede cambiarla; al cambiarla se cierran sus otras sesiones", async () => {
  await crearUsuario(pool, { usuario: "carla", debeCambiar: 1 });
  const s1 = await entrar(app, "carla");
  const s2 = await entrar(app, "carla");
  assert.equal(s1.res.body.usuario.debeCambiarClave, true);
  const bloqueada = await conSesion(app, s1).get("/api/admin/usuarios");
  assert.equal(bloqueada.status, 403);
  assert.equal(bloqueada.body.error.codigo, "CAMBIO_DE_CLAVE_REQUERIDO");

  const nueva = "otra frase larga y distinta";
  const mal = await conSesion(app, s1)
    .put("/api/admin/sesion/contrasena")
    .send({ actual: "no es la actual 123", nueva });
  assert.equal(mal.status, 401);
  assert.equal(mal.body.error.codigo, "CLAVE_ACTUAL_INCORRECTA");

  const debil = await conSesion(app, s1)
    .put("/api/admin/sesion/contrasena")
    .send({ actual: CLAVE, nueva: "corta" });
  assert.equal(debil.status, 400);
  assert.equal(debil.body.error.codigo, "CLAVE_DEBIL");

  const igual = await conSesion(app, s1)
    .put("/api/admin/sesion/contrasena")
    .send({ actual: CLAVE, nueva: CLAVE });
  assert.equal(igual.status, 400);

  const ok = await conSesion(app, s1)
    .put("/api/admin/sesion/contrasena")
    .send({ actual: CLAVE, nueva });
  assert.equal(ok.status, 204);
  assert.equal(
    (await conSesion(app, s1).get("/api/admin/usuarios")).status,
    200,
    "ya puede usar el panel"
  );
  assert.equal(
    (await conSesion(app, s2).get("/api/admin/sesion")).status,
    401,
    "la otra sesión se cerró"
  );
  assert.equal((await entrar(app, "carla", CLAVE)).res.status, 401, "la temporal ya no sirve");
  assert.equal((await entrar(app, "carla", nueva)).res.status, 200);
});

test("una cuenta desactivada pierde su sesión abierta al instante", async () => {
  const s = await entrar(app);
  await pool.query("UPDATE looart1.usuarios SET activo = 0 WHERE nombre_usuario = 'ana'");
  assert.equal((await conSesion(app, s).get("/api/admin/sesion")).status, 401);
});

test("cookieDe no encuentra cookie si el login falla (sanidad del ayudante)", async () => {
  const r = await request(app).post("/api/admin/sesion").set("Origin", ORIGEN).send({});
  assert.equal(r.status, 400);
  assert.equal(cookieDe(r), null);
});

test("una sesión robada no sirve para adivinar la contraseña: al bloquearse se cierran todas", async () => {
  await crearUsuario(pool, { usuario: "dora" });
  const s = await entrar(app, "dora");
  const nueva = "frase nueva bastante larga";
  for (let i = 1; i <= 5; i++) {
    const r = await conSesion(app, s)
      .put("/api/admin/sesion/contrasena")
      .send({ actual: "adivinanza numero " + i, nueva });
    assert.equal(r.status, i < 5 ? 401 : 429, `intento ${i}`);
  }
  // La sesión ya no existe y la contraseña correcta tampoco abre otra mientras dure el bloqueo
  assert.equal((await conSesion(app, s).get("/api/admin/sesion")).status, 401);
  const otra = await request(app)
    .post("/api/admin/sesion")
    .set("Origin", ORIGEN)
    .send({ usuario: "dora", contrasena: CLAVE });
  assert.equal(otra.status, 429);
});
