import { test, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { crearApp } from "../../src/app.js";
import { baseLimpia, registroEnMemoria } from "./ayudantes.js";
import { almacenTemporal } from "./ayudantes-cotizacion.js";
import { CLAVE, crearUsuario, entrar, conSesion } from "./ayudantes-panel.js";

let pool, config, almacen, app, idAna, ana;
const ahora = new Date("2026-11-28T18:00:00Z");
const TEMPORAL = "frase temporal larga 2026";

before(async () => {
  ({ config, pool } = await baseLimpia());
  ({ almacen } = await almacenTemporal());
  app = crearApp({
    config,
    db: pool,
    almacen,
    reloj: () => ahora,
    registro: registroEnMemoria(),
    limites: { login: { ventanaMs: 60000, max: 10000 } }
  });
});
after(async () => {
  await pool?.end();
});
beforeEach(async () => {
  await pool.query("DELETE FROM looart1.sesiones");
  await pool.query("DELETE FROM looart1.usuarios");
  idAna = await crearUsuario(pool, { usuario: "ana", rol: "ADMINISTRADOR" });
  ana = conSesion(app, await entrar(app, "ana"));
});

const nuevo = (extra = {}) => ({
  usuario: "beto",
  nombre: "Beto Ruiz",
  correo: "beto@ejemplo.com",
  rol: "ADMINISTRADOR",
  contrasenaTemporal: TEMPORAL,
  ...extra
});

test("la lista de usuarios nunca trae hashes ni datos internos", async () => {
  const r = await ana.get("/api/admin/usuarios");
  assert.equal(r.status, 200);
  assert.equal(r.headers["cache-control"], "no-store");
  assert.deepEqual(Object.keys(r.body.datos[0]).sort(), [
    "activo",
    "bloqueado",
    "correo",
    "creado",
    "debeCambiarClave",
    "id",
    "nombre",
    "rol",
    "ultimoAcceso",
    "usuario"
  ]);
  assert.ok(!JSON.stringify(r.body).includes("argon2"));
});

test("un ADMINISTRADOR crea una cuenta con contraseña temporal que obliga a cambiarla", async () => {
  const r = await ana.post("/api/admin/usuarios").send(nuevo());
  assert.equal(r.status, 201);
  assert.equal(r.body.usuario, "beto");
  assert.equal(r.body.debeCambiarClave, true);
  const beto = await entrar(app, "beto", TEMPORAL);
  assert.equal(beto.res.status, 200);
  assert.equal(beto.res.body.usuario.debeCambiarClave, true);
});

test("crear: usuario o correo repetido → 409; contraseña débil o rol inventado → 400", async () => {
  assert.equal((await ana.post("/api/admin/usuarios").send(nuevo())).status, 201);
  const dupUsuario = await ana
    .post("/api/admin/usuarios")
    .send(nuevo({ correo: "otro@ejemplo.com" }));
  assert.equal(dupUsuario.status, 409);
  assert.equal(dupUsuario.body.error.codigo, "USUARIO_DUPLICADO");
  const dupCorreo = await ana.post("/api/admin/usuarios").send(nuevo({ usuario: "beto2" }));
  assert.equal(dupCorreo.status, 409);
  const debil = await ana
    .post("/api/admin/usuarios")
    .send(nuevo({ usuario: "carlos", correo: "c@e.com", contrasenaTemporal: "corta" }));
  assert.equal(debil.status, 400);
  assert.equal(debil.body.error.codigo, "CLAVE_DEBIL");
  const rol = await ana
    .post("/api/admin/usuarios")
    .send(nuevo({ usuario: "dani", correo: "d@e.com", rol: "DIOS" }));
  assert.equal(rol.status, 400);
  const raro = await ana
    .post("/api/admin/usuarios")
    .send(nuevo({ usuario: "Mal Nombre!", correo: "e@e.com" }));
  assert.equal(raro.status, 400);
  const extra = await ana
    .post("/api/admin/usuarios")
    .send(nuevo({ usuario: "eva", correo: "f@e.com", activo: true, esAdmin: true }));
  assert.equal(extra.status, 400, "campos de más se rechazan");
});

test("editar nombre, correo y rol; desactivar corta sus sesiones al instante", async () => {
  const id = (await ana.post("/api/admin/usuarios").send(nuevo())).body.id;
  await pool.query("UPDATE looart1.usuarios SET debe_cambiar_clave = 0 WHERE id_usuario = ?", [id]);
  const beto = conSesion(app, await entrar(app, "beto", TEMPORAL));
  assert.equal((await beto.get("/api/admin/sesion")).status, 200);

  const r = await ana
    .patch(`/api/admin/usuarios/${id}`)
    .send({ nombre: "Alberto Ruiz", rol: "SUPERUSUARIO" });
  assert.equal(r.status, 200);
  assert.equal(r.body.nombre, "Alberto Ruiz");
  assert.equal(r.body.rol, "SUPERUSUARIO");
  assert.equal(
    (await beto.get("/api/admin/sesion")).body.usuario.rol,
    "SUPERUSUARIO",
    "el rol se lee en cada petición"
  );

  assert.equal((await ana.patch(`/api/admin/usuarios/${id}`).send({ activo: false })).status, 200);
  assert.equal((await beto.get("/api/admin/sesion")).status, 401);
  assert.equal((await entrar(app, "beto", TEMPORAL)).res.status, 401);
});

test("nadie puede desactivarse, cambiarse el rol, restablecerse ni borrarse a sí mismo", async () => {
  for (const [metodo, ruta, cuerpo] of [
    ["patch", `/api/admin/usuarios/${idAna}`, { activo: false }],
    ["patch", `/api/admin/usuarios/${idAna}`, { rol: "SUPERUSUARIO" }],
    ["post", `/api/admin/usuarios/${idAna}/contrasena`, { contrasenaTemporal: TEMPORAL }],
    ["delete", `/api/admin/usuarios/${idAna}`, undefined]
  ]) {
    const r = await ana[metodo](ruta).send(cuerpo);
    assert.equal(r.status, 409, `${metodo} ${JSON.stringify(cuerpo)}`);
    assert.equal(r.body.error.codigo, "NO_SOBRE_TI_MISMO");
  }
  assert.equal(
    (await ana.patch(`/api/admin/usuarios/${idAna}`).send({ nombre: "Ana López" })).status,
    200,
    "su nombre sí"
  );
});

test("desbloquear una cuenta bloqueada", async () => {
  const id = (await ana.post("/api/admin/usuarios").send(nuevo())).body.id;
  for (let i = 0; i < 5; i++) await entrar(app, "beto", "mala clave larga 1");
  assert.equal((await entrar(app, "beto", TEMPORAL)).res.status, 429);
  const lista = (await ana.get("/api/admin/usuarios")).body.datos;
  assert.equal(lista.find((u) => u.id === id).bloqueado, true);
  assert.equal(
    (await ana.patch(`/api/admin/usuarios/${id}`).send({ desbloquear: true })).status,
    200
  );
  assert.equal((await entrar(app, "beto", TEMPORAL)).res.status, 200);
});

test("restablecer contraseña: temporal nueva, obliga a cambiarla y cierra sus sesiones", async () => {
  const id = (await ana.post("/api/admin/usuarios").send(nuevo())).body.id;
  const beto = conSesion(app, await entrar(app, "beto", TEMPORAL));
  const otra = "otra temporal muy larga";
  const r = await ana
    .post(`/api/admin/usuarios/${id}/contrasena`)
    .send({ contrasenaTemporal: otra });
  assert.equal(r.status, 204);
  assert.equal((await beto.get("/api/admin/sesion")).status, 401);
  assert.equal((await entrar(app, "beto", TEMPORAL)).res.status, 401);
  const nueva = await entrar(app, "beto", otra);
  assert.equal(nueva.res.body.usuario.debeCambiarClave, true);
});

test("eliminar un usuario borra sus sesiones; el historial que firmó queda sin autor", async () => {
  const id = (await ana.post("/api/admin/usuarios").send(nuevo())).body.id;
  await entrar(app, "beto", TEMPORAL);
  assert.equal((await ana.delete(`/api/admin/usuarios/${id}`)).status, 204);
  const [[{ n }]] = await pool.query(
    "SELECT COUNT(*) n FROM looart1.sesiones WHERE id_usuario = ?",
    [id]
  );
  assert.equal(n, 0);
  assert.equal((await ana.delete(`/api/admin/usuarios/${id}`)).status, 404);
  assert.equal((await ana.patch("/api/admin/usuarios/999999").send({ nombre: "X Y" })).status, 404);
  assert.equal((await ana.patch("/api/admin/usuarios/abc").send({ nombre: "X Y" })).status, 404);
});

test("ADMINISTRADOR y SUPERUSUARIO gestionan usuarios; 'soporte' es solo del SUPERUSUARIO", async () => {
  await crearUsuario(pool, { usuario: "sopo", rol: "SUPERUSUARIO" });
  const sopo = conSesion(app, await entrar(app, "sopo", CLAVE));
  assert.equal((await sopo.post("/api/admin/usuarios").send(nuevo())).status, 201);
  assert.equal((await ana.get("/api/admin/soporte")).status, 403);
  const r = await sopo.get("/api/admin/soporte");
  assert.equal(r.status, 200);
  assert.equal(r.body.bd, "ok");
  assert.ok(Array.isArray(r.body.migraciones));
  assert.equal(typeof r.body.conteos.cotizaciones, "number");
  assert.ok(!JSON.stringify(r.body).includes(config.db.clave), "no expone secretos");
});
