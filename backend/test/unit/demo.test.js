import { test } from "node:test";
import assert from "node:assert/strict";
import { planDemo, leerCatalogoFront, PREFIJO } from "../../src/demo.js";

const termo = {
  id: "termo",
  nombre: "Termo",
  categoria: "Termos",
  minimo: 1,
  modelo: "termo",
  precio: 180,
  mayoreo: { desde: 12, precio: 160 },
  presentaciones: ["[Presentación A]", "[Presentación B]"],
  colores: [
    { nombre: "Negro", hex: "#2A2733" },
    { nombre: "Blanco", hex: "#F4F1EC" }
  ]
};

test("cada nombre del catálogo de demostración lleva el prefijo [Prueba]", () => {
  const plan = planDemo({ productos: [termo], tematicas: ["[Temática 1]"], patrones: {} });
  assert.equal(PREFIJO, "[Prueba] ");
  assert.deepEqual(plan.categorias, ["[Prueba] Termos"]);
  assert.equal(plan.productos[0].nombre, "[Prueba] Termo");
  assert.equal(plan.productos[0].categoria, "[Prueba] Termos");
  assert.equal(plan.tematicas[0].nombre, "[Prueba] Temática 1");
});

test("las presentaciones son variantes con el mínimo del producto y sin corchetes", () => {
  const [p] = planDemo({ productos: [termo], tematicas: [], patrones: {} }).productos;
  assert.deepEqual(p.variantes, ["Presentación A", "Presentación B"]);
  assert.equal(p.minimo, 1);
  assert.equal(p.maqueta, "termo");
});

test("precio normal hasta una pieza antes del mayoreo y mayoreo sin tope, en texto decimal", () => {
  const [p] = planDemo({ productos: [termo], tematicas: [], patrones: {} }).productos;
  assert.deepEqual(p.precios, [
    { desde: 1, hasta: 11, precio: "180.00" },
    { desde: 12, hasta: null, precio: "160.00" }
  ]);
});

test("sin mayoreo queda un solo rango; los decimales se conservan exactos", () => {
  const sticker = { ...termo, mayoreo: null, precio: 4.5, presentaciones: [] };
  const [p] = planDemo({ productos: [sticker], tematicas: [], patrones: {} }).productos;
  assert.deepEqual(p.precios, [{ desde: 1, hasta: null, precio: "4.50" }]);
  assert.deepEqual(p.variantes, ["Única"], "un producto sin presentaciones tiene una variante");
});

test("la descripción avisa que los precios son de ejemplo, no confirmados", () => {
  const [p] = planDemo({ productos: [termo], tematicas: [], patrones: {} }).productos;
  assert.match(p.descripcion, /no confirmad/i);
});

test("los colores conservan su orden y la temática toma su motivo de patronesTematica", () => {
  const plan = planDemo({
    productos: [termo],
    tematicas: ["[Temática 1]", "[Temática 2]"],
    patrones: { "[Temática 1]": { motivo: "puntos" } }
  });
  assert.deepEqual(plan.productos[0].colores, [
    { nombre: "Negro", hex: "#2A2733", orden: 1 },
    { nombre: "Blanco", hex: "#F4F1EC", orden: 2 }
  ]);
  assert.deepEqual(plan.tematicas, [
    { nombre: "[Prueba] Temática 1", motivo: "puntos" },
    { nombre: "[Prueba] Temática 2", motivo: null }
  ]);
});

test("una maqueta desconocida se guarda como caja (la BD solo acepta las conocidas)", () => {
  const [p] = planDemo({
    productos: [{ ...termo, modelo: "playera" }],
    tematicas: [],
    patrones: {}
  }).productos;
  assert.equal(p.maqueta, "caja");
});

test("lee js/data/productos.js del front sin ejecutarlo en el proceso de Node", async () => {
  const datos = await leerCatalogoFront();
  assert.ok(datos.productos.length >= 1);
  assert.ok(datos.productos.some((p) => p.nombre === "Termo"));
  assert.ok(Array.isArray(datos.tematicas));
  assert.equal(typeof globalThis.LooArt, "undefined", "no contamina el global");
});
