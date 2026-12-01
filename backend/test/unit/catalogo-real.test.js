/**
 * Catálogo real (database/semillas/catalogo-luis): datos de Luis → fichas del panel.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { stat } from "node:fs/promises";
import path from "node:path";
import { DIR_CATALOGO_REAL, fichaDe, leerCatalogoReal } from "../../src/catalogo-real.js";
import { MAQUETAS } from "../../src/modulos/gestion/catalogo.js";

test("fichaDe: precios como texto exacto, mayoreo, presentaciones y colores tal cual", () => {
  const f = fichaDe({
    nombre: "Stickers",
    categoria: "Stickers",
    descripcion: "Stickers de vinil.",
    maqueta: "sticker",
    minimo: 10,
    precio: 6,
    mayoreo: { desde: 50, precio: 4.5 },
    presentaciones: ["5 cm", "7 cm"],
    colores: [{ nombre: "Negro", hex: "#1E1E22" }],
    fotos: ["stickers.jpg"]
  });
  assert.deepEqual(f, {
    nombre: "Stickers",
    categoria: "Stickers",
    descripcion: "Stickers de vinil.",
    maqueta: "sticker",
    minimo: 10,
    precio: "6.00",
    mayoreo: { desde: 50, precio: "4.50" },
    presentaciones: ["5 cm", "7 cm"],
    colores: [{ nombre: "Negro", hex: "#1E1E22" }],
    activo: true,
    recorte: null
  });
  const sinMayoreo = fichaDe({
    nombre: "Cuadro",
    categoria: "Cuadros",
    maqueta: "caja",
    minimo: 5,
    precio: 450,
    mayoreo: null
  });
  assert.equal(sinMayoreo.mayoreo, null);
  assert.equal(sinMayoreo.precio, "450.00");
  assert.deepEqual(sinMayoreo.presentaciones, []);
  assert.deepEqual(sinMayoreo.colores, []);
  assert.equal(sinMayoreo.descripcion, "");
});

test("el catálogo de Luis: 11 productos, maquetas válidas y cada foto existe (≤ 5 MB)", async () => {
  const { productos } = await leerCatalogoReal();
  assert.equal(productos.length, 11);
  assert.equal(new Set(productos.map((p) => p.nombre)).size, 11, "nombres únicos");
  let fotos = 0;
  for (const p of productos) {
    assert.ok(MAQUETAS.includes(p.maqueta), `${p.nombre}: maqueta ${p.maqueta}`);
    assert.ok(p.fotos.length <= 12, `${p.nombre}: máximo 12 fotos`);
    for (const archivo of p.fotos) {
      assert.match(archivo, /^[a-z0-9-]+\.jpg$/, "solo el nombre del archivo, sin rutas");
      const s = await stat(path.join(DIR_CATALOGO_REAL, "fotos", archivo));
      assert.ok(s.size > 0 && s.size <= 5 * 1024 * 1024, `${archivo}: ${s.size} bytes`);
      fotos++;
    }
  }
  assert.equal(fotos, 31);
  const termo = productos.find((p) => p.nombre === "Termo tipo vaso");
  assert.deepEqual(fichaDe(termo).mayoreo, { desde: 12, precio: "160.00" });
  assert.equal(fichaDe(termo).precio, "180.00");
});

test("exigirV005: con registro de migraciones sin V005 se detiene con un mensaje claro", async () => {
  const { exigirV005 } = await import("../../src/catalogo-real.js");
  const bd = (tabla, versiones) => ({
    query: async (sql) =>
      /information_schema/.test(sql)
        ? [[{ n: tabla ? 1 : 0 }]]
        : [versiones.map((version) => ({ version }))]
  });
  await assert.rejects(exigirV005(bd(true, ["V001", "V004"])), /Preparar BD de producción/);
  await exigirV005(bd(true, ["V004", "V005"]));
  await exigirV005(bd(false, [])); // sin registro (bases de prueba): decide la propia BD
});
