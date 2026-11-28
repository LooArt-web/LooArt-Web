import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { crearApp } from "../../src/app.js";
import { baseLimpia, registroEnMemoria } from "./ayudantes.js";
import { almacenTemporal } from "./ayudantes-cotizacion.js";
import { entrar } from "./ayudantes-panel.js";
import { crearOReiniciarCuenta } from "../../src/modulos/usuarios/cuenta-inicial.js";

let pool, app;
const DATOS = {
  usuario: "Zoram",
  nombre: "Zoram (soporte)",
  correo: "zoram@ejemplo.com",
  rol: "SUPERUSUARIO",
  contrasenaTemporal: "frase temporal inicial 2026"
};

before(async () => {
  let config;
  ({ config, pool } = await baseLimpia());
  const { almacen } = await almacenTemporal();
  app = crearApp({ config, db: pool, almacen, registro: registroEnMemoria() });
});
after(async () => {
  await pool?.end();
});

test("crea la cuenta con contraseña temporal; luego exige cambiarla", async () => {
  assert.equal(await crearOReiniciarCuenta(pool, DATOS), "creada");
  const s = await entrar(app, "zoram", DATOS.contrasenaTemporal);
  assert.equal(s.res.status, 200);
  assert.equal(s.res.body.usuario.rol, "SUPERUSUARIO");
  assert.equal(s.res.body.usuario.debeCambiarClave, true);
});

test("si ya existe, la reactiva, la desbloquea y le pone otra temporal (recuperación)", async () => {
  await pool.query(
    "UPDATE looart1.usuarios SET activo = 0, debe_cambiar_clave = 0, bloqueado_hasta = '2099-01-01 00:00:00'"
  );
  const otra = "otra frase temporal 2027";
  assert.equal(
    await crearOReiniciarCuenta(pool, { ...DATOS, contrasenaTemporal: otra }),
    "reiniciada"
  );
  assert.equal((await entrar(app, "zoram", DATOS.contrasenaTemporal)).res.status, 401);
  const s = await entrar(app, "zoram", otra);
  assert.equal(s.res.status, 200);
  assert.equal(s.res.body.usuario.debeCambiarClave, true);
});

test("rechaza datos inválidos o contraseña débil sin tocar la BD", async () => {
  await assert.rejects(
    crearOReiniciarCuenta(pool, { ...DATOS, contrasenaTemporal: "corta" }),
    /al menos 12/
  );
  await assert.rejects(crearOReiniciarCuenta(pool, { ...DATOS, rol: "DIOS" }), /Datos inválidos/);
});
