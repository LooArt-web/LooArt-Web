/**
 * LooArt solo cotiza: no hay carrito, checkout ni pagos. Ningún texto que vea el
 * cliente o el personal (contenido, aria-label, title, alt, placeholder ni
 * cadenas que el JS pone en pantalla) debe hablar de "carrito".
 * Los nombres internos (clases CSS como .carrito-flotante) no se ven y se permiten.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const RAIZ = new URL("../../../", import.meta.url).pathname;
const html = (dir) =>
  readdirSync(join(RAIZ, dir))
    .filter((f) => f.endsWith(".html"))
    .map((f) => join(dir, f));
const js = (dir) =>
  readdirSync(join(RAIZ, dir))
    .filter((f) => f.endsWith(".js"))
    .map((f) => join(dir, f));

/** Texto visible de un HTML: sin etiquetas, comentarios ni atributos internos. */
function textoVisibleHtml(fuente) {
  const visibles = [];
  for (const m of fuente.matchAll(/(?:aria-label|title|alt|placeholder)="([^"]*)"/g))
    visibles.push(m[1]);
  const sinCodigo = fuente
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<script[\s\S]*?<\/script>/g, " ")
    .replace(/<style[\s\S]*?<\/style>/g, " ")
    .replace(/<[^>]+>/g, " ");
  visibles.push(sinCodigo);
  return visibles.join("\n");
}

/** Cadenas literales de un JS (lo que puede acabar en pantalla), sin comentarios. */
function cadenasJs(fuente) {
  const sinComentarios = fuente.replace(/\/\*[\s\S]*?\*\//g, " ").replace(/^\s*\/\/.*$/gm, " ");
  return [...sinComentarios.matchAll(/"((?:[^"\\\n]|\\.)*)"/g)]
    .map((m) => m[1])
    .filter((s) => !/^[.#]?[a-z0-9_-]+(__[a-z0-9-]+)?$/.test(s)) // selectores y clases
    .join("\n");
}

test('ningún texto visible del sitio ni del panel dice "carrito"', () => {
  const hallazgos = [];
  for (const f of [...html("."), ...html("admin")]) {
    const t = textoVisibleHtml(readFileSync(join(RAIZ, f), "utf8"));
    if (/carrito/i.test(t)) hallazgos.push(f);
  }
  for (const f of [...js("js"), ...js("js/admin")]) {
    const t = cadenasJs(readFileSync(join(RAIZ, f), "utf8"));
    if (/carrito/i.test(t)) hallazgos.push(f);
  }
  assert.deepEqual(hallazgos, [], `Textos con "carrito" en: ${hallazgos.join(", ")}`);
});
