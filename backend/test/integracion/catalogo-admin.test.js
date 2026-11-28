import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import request from "supertest";
import { crearApp } from "../../src/app.js";
import { baseLimpia, registroEnMemoria } from "./ayudantes.js";
import { almacenTemporal, CLIENTE, PNG, enviarCotizacion } from "./ayudantes-cotizacion.js";
import { ORIGEN, crearUsuario, entrar, conSesion } from "./ayudantes-panel.js";

let pool, app, ana;
const ahora = new Date("2026-11-28T18:00:00Z");

const FICHA = {
  nombre: "Termo deportivo",
  descripcion: "Acero inoxidable, 750 ml.",
  categoria: "Termos",
  maqueta: "termo",
  minimo: 1,
  precio: "180.00",
  mayoreo: { desde: 12, precio: "160.00" },
  presentaciones: ["750 ml", "1 L"],
  colores: [
    { nombre: "Negro", hex: "#2A2733" },
    { nombre: "Blanco", hex: "#F4F1EC" }
  ],
  activo: true,
  recorte: null
};

before(async () => {
  let config;
  ({ config, pool } = await baseLimpia());
  const { almacen } = await almacenTemporal();
  app = crearApp({
    config,
    db: pool,
    almacen,
    reloj: () => ahora,
    registro: registroEnMemoria(),
    limites: {
      cotizaciones: { ventanaMs: 60000, max: 1000 },
      login: { ventanaMs: 60000, max: 1000 }
    }
  });
  await crearUsuario(pool, { usuario: "ana" });
  ana = conSesion(app, await entrar(app, "ana"));
});
after(async () => {
  await pool?.end();
});

const publico = async (nombre) => {
  const lista = (await request(app).get("/api/catalogo/productos")).body.datos;
  const p = lista.find((x) => x.nombre === nombre);
  return p ? (await request(app).get(`/api/catalogo/productos/${p.id}`)).body : null;
};

test("crear una ficha la publica en el catálogo con sus variantes, precios y colores", async () => {
  const r = await ana.post("/api/admin/productos").send(FICHA);
  assert.equal(r.status, 201);
  assert.equal(r.body.precio, "180.00");
  assert.deepEqual(r.body.mayoreo, { desde: 12, precio: "160.00" });
  assert.deepEqual(r.body.presentaciones, ["750 ml", "1 L"]);
  assert.equal(r.body.cotizado, false);

  const p = await publico("Termo deportivo");
  assert.equal(p.categoria.nombre, "Termos");
  assert.equal(p.maqueta, "termo");
  assert.deepEqual(p.colores, FICHA.colores);
  assert.deepEqual(
    p.variantes.map((v) => [v.nombre, v.cantidadMinima, v.precios]).sort(),
    ["1 L", "750 ml"].map((n) => [
      n,
      1,
      [
        { desde: 1, hasta: 11, precioUnitario: "180.00" },
        { desde: 12, hasta: null, precioUnitario: "160.00" }
      ]
    ])
  );
});

test("la lista del panel trae también los inactivos y no requiere publicarlos", async () => {
  const oculto = await ana
    .post("/api/admin/productos")
    .send({ ...FICHA, nombre: "Oculto", activo: false });
  assert.equal(oculto.status, 201);
  const r = await ana.get("/api/admin/catalogo");
  assert.equal(r.status, 200);
  assert.deepEqual(
    r.body.productos.map((p) => [p.nombre, p.activo]),
    [
      ["Oculto", false],
      ["Termo deportivo", true]
    ]
  );
  assert.equal(await publico("Oculto"), null);
});

test("cambiar precio: los rangos viejos se desactivan y las cotizaciones emitidas no cambian", async () => {
  const id = (await ana.get("/api/admin/catalogo")).body.productos.find(
    (p) => p.nombre === "Termo deportivo"
  ).id;
  const det = await publico("Termo deportivo");
  const cot = await enviarCotizacion(app, {
    cliente: CLIENTE,
    renglones: [{ idVariante: det.variantes[0].id, cantidad: 2 }]
  });
  assert.equal(cot.body.total, "360.00");

  const r = await ana
    .put(`/api/admin/productos/${id}`)
    .send({ ...FICHA, precio: "200.00", mayoreo: null });
  assert.equal(r.status, 200);
  assert.equal(r.body.cotizado, true);
  const p = await publico("Termo deportivo");
  assert.deepEqual(p.variantes[0].precios, [{ desde: 1, hasta: null, precioUnitario: "200.00" }]);
  const [[{ activos }]] = await pool.query(
    "SELECT COUNT(*) activos FROM looart1.precios WHERE id_variante = ? AND activo = 1",
    [det.variantes[0].id]
  );
  assert.equal(activos, 1);
  assert.equal(
    (await request(app).get(`/api/cotizaciones/${cot.body.token}`)).body.total,
    "360.00"
  );
});

test("quitar una presentación la desactiva (las cotizaciones la siguen mostrando)", async () => {
  const id = (await ana.get("/api/admin/catalogo")).body.productos.find(
    (p) => p.nombre === "Termo deportivo"
  ).id;
  const r = await ana.put(`/api/admin/productos/${id}`).send({ ...FICHA, presentaciones: ["1 L"] });
  assert.deepEqual(r.body.presentaciones, ["1 L"]);
  assert.deepEqual(
    (await publico("Termo deportivo")).variantes.map((v) => v.nombre),
    ["1 L"]
  );
  const vuelve = await ana.put(`/api/admin/productos/${id}`).send(FICHA);
  assert.deepEqual(vuelve.body.presentaciones, ["750 ml", "1 L"], "reactivar no duplica");
  const [[{ n }]] = await pool.query(
    "SELECT COUNT(*) n FROM looart1.variantes WHERE id_producto = ?",
    [id]
  );
  assert.equal(n, 2);
});

test("validación: nombre repetido 409, mayoreo incoherente o color raro 400", async () => {
  const dup = await ana.post("/api/admin/productos").send(FICHA);
  assert.equal(dup.status, 409);
  assert.equal(dup.body.error.codigo, "PRODUCTO_DUPLICADO");
  for (const malo of [
    { mayoreo: { desde: 1, precio: "10.00" } },
    { mayoreo: { desde: 12, precio: "-1" } },
    { precio: "1.999" },
    { colores: [{ nombre: "Rojo", hex: "red" }] },
    { maqueta: "nave" },
    { minimo: 0 },
    { presentaciones: ["A", "A"] },
    { recorte: "texto" },
    { extra: 1 }
  ]) {
    const r = await ana.post("/api/admin/productos").send({ ...FICHA, nombre: "Otro", ...malo });
    assert.equal(r.status, 400, JSON.stringify(malo));
  }
});

test("dos guardados al mismo tiempo dejan un solo juego de precios activo (sin traslape)", async () => {
  const id = (await ana.post("/api/admin/productos").send({ ...FICHA, nombre: "Concurrente" })).body
    .id;
  const [a, b] = await Promise.all([
    ana
      .put(`/api/admin/productos/${id}`)
      .send({ ...FICHA, nombre: "Concurrente", precio: "190.00" }),
    ana
      .put(`/api/admin/productos/${id}`)
      .send({ ...FICHA, nombre: "Concurrente", precio: "210.00" })
  ]);
  assert.deepEqual([a.status, b.status], [200, 200]);
  const [filas] = await pool.query(
    `SELECT v.nombre, COUNT(*) n FROM looart1.precios p JOIN looart1.variantes v ON v.id_variante = p.id_variante
      WHERE v.id_producto = ? AND p.activo = 1 GROUP BY v.nombre`,
    [id]
  );
  assert.deepEqual(
    filas.map((f) => Number(f.n)),
    [2, 2],
    "dos rangos (normal y mayoreo) por variante"
  );
});

test("foto: PNG real se sube y se publica; un .exe con extensión .png → 415; se puede quitar", async () => {
  const id = (await ana.get("/api/admin/catalogo")).body.productos.find(
    (p) => p.nombre === "Termo deportivo"
  ).id;
  const sube = await ana
    .put(`/api/admin/productos/${id}/foto/frente`)
    .attach("archivo", PNG, { filename: "termo.png", contentType: "image/png" });
  assert.equal(sube.status, 200);
  assert.match(sube.body.foto.frente.url, /\/productos\/\d+\/[0-9a-f]{24}\.png$/);
  const p = await publico("Termo deportivo");
  assert.equal(p.imagenPrincipal.url, sube.body.foto.frente.url);

  const exe = Buffer.concat([Buffer.from("MZ"), Buffer.alloc(40)]);
  const falsa = await ana
    .put(`/api/admin/productos/${id}/foto/frente`)
    .attach("archivo", exe, { filename: "virus.png", contentType: "image/png" });
  assert.equal(falsa.status, 415);
  assert.equal(falsa.body.error.codigo, "ARCHIVO_NO_PERMITIDO");

  const reverso = await ana
    .put(`/api/admin/productos/${id}/foto/reverso`)
    .attach("archivo", PNG, { filename: "atras.png", contentType: "image/png" });
  assert.ok(reverso.body.foto.reverso);
  const quitar = await ana.delete(`/api/admin/productos/${id}/foto/reverso`);
  assert.equal(quitar.status, 200);
  assert.equal(quitar.body.foto.reverso, null);
  assert.ok(quitar.body.foto.frente, "el frente sigue");
  assert.equal(
    (await ana.put(`/api/admin/productos/${id}/foto/lado`).attach("archivo", PNG, "x.png")).status,
    404
  );
});

test("eliminar: sin cotizaciones se borra; con cotizaciones se desactiva (RN-007)", async () => {
  const libre = (await ana.post("/api/admin/productos").send({ ...FICHA, nombre: "Libre" })).body
    .id;
  const r1 = await ana.delete(`/api/admin/productos/${libre}`);
  assert.deepEqual([r1.status, r1.body.accion], [200, "borrado"]);
  const cotizado = (await ana.get("/api/admin/catalogo")).body.productos.find(
    (p) => p.nombre === "Termo deportivo"
  ).id;
  const r2 = await ana.delete(`/api/admin/productos/${cotizado}`);
  assert.deepEqual([r2.status, r2.body.accion], [200, "desactivado"]);
  assert.equal(await publico("Termo deportivo"), null);
  assert.equal((await ana.delete("/api/admin/productos/999999")).status, 404);
});

test("temáticas: se reemplaza la lista; las que se quitan se desactivan", async () => {
  const r = await ana.put("/api/admin/tematicas").send({
    tematicas: [
      { nombre: "Cumpleaños", motivo: "estrellas" },
      { nombre: "Boda", motivo: null }
    ]
  });
  assert.equal(r.status, 200);
  assert.deepEqual(
    (await request(app).get("/api/tematicas")).body.datos.map((t) => [t.nombre, t.motivo]),
    [
      ["Boda", null],
      ["Cumpleaños", "estrellas"]
    ]
  );
  await ana.put("/api/admin/tematicas").send({ tematicas: [{ nombre: "Boda", motivo: "flores" }] });
  assert.deepEqual(
    (await request(app).get("/api/tematicas")).body.datos.map((t) => [t.nombre, t.motivo]),
    [["Boda", "flores"]]
  );
  const malo = await ana
    .put("/api/admin/tematicas")
    .send({ tematicas: [{ nombre: "X", motivo: "lasers" }] });
  assert.equal(malo.status, 400);
});

test("sin sesión o sin CSRF no se toca el catálogo", async () => {
  assert.equal((await request(app).get("/api/admin/catalogo")).status, 401);
  const s = await entrar(app, "ana");
  const sinCsrf = await request(app)
    .post("/api/admin/productos")
    .set("Cookie", s.cookie)
    .set("Origin", "https://looart-web.pages.dev")
    .send({ ...FICHA, nombre: "Intruso" });
  assert.equal(sinCsrf.status, 403);
});

test("recorte: geometría y máscaras PNG de la zona imprimible sí; otras imágenes en texto no", async () => {
  const mascara = "data:image/png;base64," + "A".repeat(150000);
  const recorte = {
    imagenRecortada: true,
    imagenZona: mascara,
    imagenZonaCaja: [0.1, 0.2, 0.5, 0.4],
    imagenBorde: "#9A9A9A",
    imagenCara: 230,
    imagenTam: { w: 800, h: 600 },
    imagenReversoZona: null
  };
  const ok = await ana
    .post("/api/admin/productos")
    .send({ ...FICHA, nombre: "Con recorte", recorte });
  assert.equal(ok.status, 201, "una ficha de ~150 KB con máscara se acepta");
  assert.equal(ok.body.recorte.imagenZona.length, mascara.length);
  assert.equal((await publico("Con recorte")).recorte.imagenBorde, "#9A9A9A");

  const foto = await ana.post("/api/admin/productos").send({
    ...FICHA,
    nombre: "Foto en texto",
    recorte: { imagenBorde: "data:image/png;base64,AAAA" }
  });
  assert.equal(foto.status, 400, "solo las máscaras pueden ser imagen");
  const otroTipo = await ana
    .post("/api/admin/productos")
    .send({ ...FICHA, nombre: "Otro tipo", recorte: { imagenZona: "data:text/html;base64,AAAA" } });
  assert.equal(otroTipo.status, 400);
  const enorme = await ana.post("/api/admin/productos").send({
    ...FICHA,
    nombre: "Enorme",
    recorte: { imagenZona: "data:image/png;base64," + "A".repeat(600000) }
  });
  assert.equal(enorme.status, 400);
});

test("fuera de /api/admin/productos el JSON sigue limitado a 100 KB", async () => {
  const r = await request(app)
    .post("/api/admin/sesion")
    .set("Origin", "https://looart-web.pages.dev")
    .send({ usuario: "ana", contrasena: "x".repeat(200000) });
  assert.equal(r.status, 413);
});

test("sin sesión no se lee el cuerpo grande de la ficha: 401 antes de procesar el JSON", async () => {
  const r = await request(app)
    .post("/api/admin/productos")
    .set("Origin", ORIGEN)
    .set("Content-Type", "application/json")
    .send('{"nombre":"' + "x".repeat(500000) + '",roto');
  assert.equal(r.status, 401);
});
