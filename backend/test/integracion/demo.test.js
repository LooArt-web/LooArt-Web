import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import request from "supertest";
import { crearApp } from "../../src/app.js";
import { baseLimpia, registroEnMemoria } from "./ayudantes.js";
import { almacenTemporal, CLIENTE } from "./ayudantes-cotizacion.js";
import { planDemo, sembrarDemo, borrarDemo } from "../../src/demo.js";

const RELOJ = () => new Date("2026-11-28T18:00:00Z");
const DATOS = {
  productos: [
    {
      id: "termo",
      nombre: "Termo",
      categoria: "Termos",
      minimo: 1,
      modelo: "termo",
      precio: 180,
      mayoreo: { desde: 12, precio: 160 },
      presentaciones: ["[Presentación A]", "[Presentación B]"],
      colores: [{ nombre: "Negro", hex: "#2A2733" }]
    },
    {
      id: "stickers",
      nombre: "Stickers",
      categoria: "Stickers",
      minimo: 10,
      modelo: "sticker",
      precio: 6,
      mayoreo: { desde: 50, precio: 4.5 },
      presentaciones: ["[Presentación A]"],
      colores: []
    }
  ],
  tematicas: ["[Temática 1]"],
  patrones: { "[Temática 1]": { motivo: "puntos" } }
};
const PLAN = planDemo(DATOS);

let pool, app;
const contar = async (sql) => (await pool.query(sql))[0][0].n;

before(async () => {
  let config;
  ({ config, pool } = await baseLimpia());
  const { almacen } = await almacenTemporal();
  app = crearApp({ config, db: pool, almacen, reloj: RELOJ, registro: registroEnMemoria() });
});
after(async () => {
  await pool?.end();
});

test("sembrar deja el catálogo de demostración visible en la API pública", async () => {
  const r = await sembrarDemo(pool, PLAN, RELOJ());
  assert.deepEqual(r, { categorias: 2, productos: 2, variantes: 3, precios: 6, tematicas: 1 });

  const productos = (await request(app).get("/api/catalogo/productos")).body.datos;
  assert.deepEqual(productos.map((p) => p.nombre).sort(), ["[Prueba] Stickers", "[Prueba] Termo"]);

  const termo = productos.find((p) => p.nombre === "[Prueba] Termo");
  const detalle = (await request(app).get(`/api/catalogo/productos/${termo.id}`)).body;
  assert.equal(detalle.maqueta, "termo");
  assert.deepEqual(detalle.colores, [{ nombre: "Negro", hex: "#2A2733" }]);
  assert.deepEqual(
    detalle.variantes.map((v) => [v.nombre, v.cantidadMinima, v.precios]),
    [
      [
        "Presentación A",
        1,
        [
          { desde: 1, hasta: 11, precioUnitario: "180.00" },
          { desde: 12, hasta: null, precioUnitario: "160.00" }
        ]
      ],
      [
        "Presentación B",
        1,
        [
          { desde: 1, hasta: 11, precioUnitario: "180.00" },
          { desde: 12, hasta: null, precioUnitario: "160.00" }
        ]
      ]
    ]
  );
  const tematicas = (await request(app).get("/api/tematicas")).body.datos;
  assert.deepEqual(
    tematicas.map((t) => [t.nombre, t.motivo]),
    [["[Prueba] Temática 1", "puntos"]]
  );
});

test("sembrar dos veces no duplica nada (idempotente)", async () => {
  const r = await sembrarDemo(pool, PLAN, RELOJ());
  assert.deepEqual(r, { categorias: 0, productos: 0, variantes: 0, precios: 0, tematicas: 0 });
  assert.equal(await contar("SELECT COUNT(*) n FROM looart1.productos"), 2);
  assert.equal(await contar("SELECT COUNT(*) n FROM looart1.precios"), 6);
});

test("con la demo sembrada se puede crear una cotización con precio del servidor", async () => {
  const termo = (await request(app).get("/api/catalogo/productos")).body.datos.find(
    (p) => p.nombre === "[Prueba] Termo"
  );
  const detalle = (await request(app).get(`/api/catalogo/productos/${termo.id}`)).body;
  const r = await request(app)
    .post("/api/cotizaciones")
    .field(
      "datos",
      JSON.stringify({
        cliente: CLIENTE,
        renglones: [{ idVariante: detalle.variantes[0].id, cantidad: 12 }]
      })
    );
  assert.equal(r.status, 201);
  assert.equal(r.body.total, "1920.00");
});

test("borrar quita solo lo [Prueba]; lo ya cotizado se desactiva en lugar de borrarse", async () => {
  await pool.query("INSERT INTO looart1.categorias (nombre) VALUES ('Termos reales')");
  const r = await borrarDemo(pool);
  assert.deepEqual(r, {
    productosBorrados: 1,
    productosDesactivados: 1,
    categoriasBorradas: 1,
    categoriasDesactivadas: 1,
    tematicasBorradas: 1,
    tematicasDesactivadas: 0
  });
  assert.deepEqual((await request(app).get("/api/catalogo/productos")).body.datos, []);
  assert.deepEqual(
    (await request(app).get("/api/catalogo/categorias")).body.datos.map((c) => c.nombre),
    ["Termos reales"]
  );
  assert.equal(
    await contar("SELECT COUNT(*) n FROM looart1.detalle_cotizacion"),
    1,
    "la cotización emitida conserva su renglón"
  );
});

test("borrar dos veces no falla ni toca nada más", async () => {
  const r = await borrarDemo(pool);
  assert.deepEqual(r, {
    productosBorrados: 0,
    productosDesactivados: 0,
    categoriasBorradas: 0,
    categoriasDesactivadas: 0,
    tematicasBorradas: 0,
    tematicasDesactivadas: 0
  });
});

test("sembrar después de borrar reactiva lo desactivado y repone lo borrado", async () => {
  const r = await sembrarDemo(pool, PLAN, RELOJ());
  // Termos y su producto vuelven a activarse (no son filas nuevas); Stickers se crea otra vez.
  assert.deepEqual(r, { categorias: 1, productos: 1, variantes: 1, precios: 6, tematicas: 1 });
  const productos = (await request(app).get("/api/catalogo/productos")).body.datos;
  assert.deepEqual(productos.map((p) => p.nombre).sort(), ["[Prueba] Stickers", "[Prueba] Termo"]);
  const termo = productos.find((p) => p.nombre === "[Prueba] Termo");
  const detalle = (await request(app).get(`/api/catalogo/productos/${termo.id}`)).body;
  assert.deepEqual(
    detalle.variantes.map((v) => v.precios.length),
    [2, 2]
  );
});
