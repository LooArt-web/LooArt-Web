/**
 * Carga del catálogo real (npm run catalogo:cargar): 11 productos y 31 fotos de
 * galería, con el mismo servicio que usa el panel. Correrla dos veces no duplica.
 */
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { baseLimpia } from "./ayudantes.js";
import { almacenTemporal, archivosGuardados } from "./ayudantes-cotizacion.js";
import { cargarCatalogoReal, leerCatalogoReal } from "../../src/catalogo-real.js";
import { crearServicioCatalogo } from "../../src/modulos/catalogo/servicio.js";

let pool, almacen, dir;
const reloj = () => new Date("2026-12-01T18:00:00Z");

before(async () => {
  ({ pool } = await baseLimpia());
  ({ almacen, dir } = await almacenTemporal());
});
after(async () => {
  await pool?.end();
});

test("carga 11 productos con sus 31 fotos; la segunda vez no agrega nada", async () => {
  const catalogo = await leerCatalogoReal();
  const deps = { db: pool, almacen, reloj };

  const primera = await cargarCatalogoReal(deps, catalogo);
  assert.deepEqual(primera, { productosNuevos: 11, productosExistentes: 0, fotosSubidas: 31 });
  assert.equal((await archivosGuardados(dir)).length, 31);

  const segunda = await cargarCatalogoReal(deps, catalogo);
  assert.deepEqual(segunda, { productosNuevos: 0, productosExistentes: 11, fotosSubidas: 0 });
  assert.equal((await archivosGuardados(dir)).length, 31, "sin fotos duplicadas");

  const publico = crearServicioCatalogo(deps);
  const lista = await publico.productos({});
  assert.equal(lista.length, 11);
  assert.equal(lista.filter((p) => p.portada).length, 10, "todos menos la botella tienen portada");
  const termo = lista.find((p) => p.nombre === "Termo tipo vaso");
  const detalle = await publico.producto(termo.id);
  assert.equal(detalle.galeria.filter((g) => g.cara === "galeria").length, 8);
  assert.equal(detalle.maqueta, "termo");
  assert.deepEqual(
    detalle.variantes.map((v) => v.nombre),
    ["20 oz", "30 oz"]
  );
  assert.deepEqual(detalle.variantes[0].precios, [
    { desde: 1, hasta: 11, precioUnitario: "180.00" },
    { desde: 12, hasta: null, precioUnitario: "160.00" }
  ]);
  const botella = lista.find((p) => p.nombre === "Termo tipo botella");
  assert.equal(botella.maqueta, "botella");
  assert.equal(botella.portada, null);
});
