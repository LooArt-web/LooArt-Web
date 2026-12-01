/**
 * Contrato panel ↔ servidor: el selector "Tipo de vista previa" del panel solo
 * ofrece maquetas que el servidor y la BD aceptan (Zod y chk_productos_maqueta).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { MAQUETAS } from "../../src/modulos/gestion/catalogo.js";

test("las opciones de modelo del panel son exactamente las maquetas del servidor", () => {
  const html = readFileSync(new URL("../../../admin/productos.html", import.meta.url), "utf8");
  const select = /<select id="modelo"[\s\S]*?<\/select>/.exec(html)[0];
  const opciones = [...select.matchAll(/<option value="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual([...opciones].sort(), [...MAQUETAS].sort());
});
