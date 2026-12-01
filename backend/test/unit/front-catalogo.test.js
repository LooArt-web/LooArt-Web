/**
 * Búsqueda, categorías, favoritos y orden del catálogo (js/catalogo.js, v10 de Luis).
 * Se carga como en el navegador, en un contexto aislado y sin DOM.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

function cargar() {
  const ventana = { LooArt: { alCargarCatalogo() {} } };
  const codigo = readFileSync(new URL("../../../js/catalogo.js", import.meta.url), "utf8");
  vm.runInNewContext(codigo, { window: ventana });
  return ventana.LooArt.catalogoUtil;
}
const U = cargar();

const P = [
  { id: "1", nombre: "Termo", categoria: "Termos", minimo: 1 },
  { id: "2", nombre: "Álbum", categoria: "Papelería", minimo: 10 },
  { id: "3", nombre: "Pines", categoria: "Pines", minimo: 5 }
];
const base = { categoria: "Todos", texto: "", orden: "recomendados", soloFavoritos: false };
const ids = (l) => l.map((p) => p.id);

test("recomendados conserva el orden del servidor; nombre y mínimo ordenan", () => {
  assert.deepEqual(ids(U.filtrarYOrdenar(P, base, [])), ["1", "2", "3"]);
  assert.deepEqual(ids(U.filtrarYOrdenar(P, { ...base, orden: "nombre" }, [])), ["2", "3", "1"]);
  assert.deepEqual(ids(U.filtrarYOrdenar(P, { ...base, orden: "minimo" }, [])), ["1", "3", "2"]);
});

test("la búsqueda ignora acentos y mayúsculas, en nombre y categoría", () => {
  assert.deepEqual(ids(U.filtrarYOrdenar(P, { ...base, texto: "ALBUM" }, [])), ["2"]);
  assert.deepEqual(ids(U.filtrarYOrdenar(P, { ...base, texto: "papeleria" }, [])), ["2"]);
  assert.deepEqual(ids(U.filtrarYOrdenar(P, { ...base, categoria: "Pines" }, [])), ["3"]);
});

test("solo favoritos: ids que ya no existen no rompen ni agregan productos", () => {
  const r = U.filtrarYOrdenar(P, { ...base, soloFavoritos: true }, ["3", "termo", "999"]);
  assert.deepEqual(ids(r), ["3"]);
  assert.deepEqual(ids(U.filtrarYOrdenar(P, { ...base, soloFavoritos: true }, [])), []);
});

test("no modifica la lista original", () => {
  const copia = P.map((p) => p.id);
  U.filtrarYOrdenar(P, { ...base, orden: "nombre" }, []);
  assert.deepEqual(ids(P), copia);
});

test("leerFavoritos tolera datos dañados o de otro tipo", () => {
  assert.deepEqual([...U.leerFavoritos("no es json")], []);
  assert.deepEqual([...U.leerFavoritos('{"a":1}')], []);
  assert.deepEqual([...U.leerFavoritos('["1", 2, null, "3"]')], ["1", "3"]);
  assert.deepEqual([...U.leerFavoritos(null)], []);
});

test("mensaje sin resultados: distingue búsqueda, sin favoritos y favoritos fuera de la categoría", () => {
  assert.match(U.mensajeVacio(P, { ...base, texto: "xyz" }, []), /“xyz”/);
  assert.match(U.mensajeVacio(P, { ...base, soloFavoritos: true }, []), /Aún no marcas favoritos/);
  // Favoritos que ya no existen (o están ocultos) cuentan como "aún no marcas"
  assert.match(
    U.mensajeVacio(P, { ...base, soloFavoritos: true }, ["999"]),
    /Aún no marcas favoritos/
  );
  const fueraDeCategoria = U.mensajeVacio(P, { ...base, soloFavoritos: true, categoria: "Pines" }, [
    "1"
  ]);
  assert.match(fueraDeCategoria, /favoritos/);
  assert.doesNotMatch(fueraDeCategoria, /Aún no marcas/);
  assert.match(
    U.mensajeVacio(P, { ...base, categoria: "Vacía" }, []),
    /No hay productos en esta categoría/
  );
});

test("filtros activos: cuenta orden distinto y solo favoritos; Limpiar los deja en cero", () => {
  assert.equal(U.filtrosActivos(base), 0);
  assert.equal(U.filtrosActivos({ ...base, soloFavoritos: true }), 1);
  assert.equal(U.filtrosActivos({ ...base, orden: "nombre", soloFavoritos: true }), 2);
});
