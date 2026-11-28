import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import request from "supertest";
import { crearApp } from "../../src/app.js";
import { baseLimpia, registroEnMemoria } from "./ayudantes.js";
import { almacenTemporal, CLIENTE, PNG, enviarCotizacion } from "./ayudantes-cotizacion.js";
import { crearUsuario, entrar, conSesion } from "./ayudantes-panel.js";
import { planDemo, sembrarDemo } from "../../src/demo.js";

let pool, app, ana, idAna, variante, primera, segunda;
let ahora = new Date("2026-11-28T18:00:00Z");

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
  await sembrarDemo(
    pool,
    planDemo({
      productos: [
        {
          nombre: "Termo",
          categoria: "Termos",
          minimo: 1,
          modelo: "termo",
          precio: 180,
          mayoreo: { desde: 12, precio: 160 },
          presentaciones: ["A"],
          colores: []
        }
      ],
      tematicas: [],
      patrones: {}
    }),
    ahora
  );
  [[{ id: variante }]] = await pool.query(
    "SELECT id_variante AS id FROM looart1.variantes LIMIT 1"
  );
  idAna = await crearUsuario(pool, { usuario: "ana" });

  const alta = (cliente, extra = {}, imagenes = {}) =>
    enviarCotizacion(
      app,
      { cliente, renglones: [{ idVariante: variante, cantidad: 2, ...extra }] },
      imagenes
    );
  primera = (
    await alta(
      CLIENTE,
      { color: "Negro", texto: "Hola" },
      { imagen_0: { buffer: PNG, nombre: "logo.png", tipo: "image/png" } }
    )
  ).body;
  ahora = new Date("2026-11-29T18:00:00Z");
  segunda = (await alta({ ...CLIENTE, nombre: "Beto Ruiz", correo: "beto@ejemplo.com" })).body;
  ana = conSesion(app, await entrar(app, "ana"));
});
after(async () => {
  await pool?.end();
});

test("sin sesión no se ve ninguna cotización", async () => {
  assert.equal((await request(app).get("/api/admin/cotizaciones")).status, 401);
  assert.equal((await request(app).get("/api/admin/estatus")).status, 401);
});

test("lista: lo más reciente primero, con datos del comprador y renglones, sin caché", async () => {
  const r = await ana.get("/api/admin/cotizaciones");
  assert.equal(r.status, 200);
  assert.equal(r.headers["cache-control"], "no-store");
  assert.deepEqual(
    r.body.datos.map((c) => c.folio),
    [segunda.folio, primera.folio]
  );
  const c = r.body.datos[1];
  assert.equal(c.estatus, "NUEVA");
  assert.deepEqual(Object.keys(c.cliente).sort(), ["celular", "correo", "cp", "nombre"]);
  assert.equal(c.cliente.nombre, "Ana Pérez");
  assert.equal(c.cliente.correo, "ana@ejemplo.com");
  assert.equal(c.cliente.cp, "01000");
  assert.match(c.cliente.celular, /^\d{10}$/);
  assert.deepEqual(c.renglones, [
    {
      producto: "[Prueba] Termo",
      variante: "A",
      cantidad: 2,
      precioUnitario: "180.00",
      subtotal: "360.00"
    }
  ]);
  assert.equal(c.total, "360.00");
  assert.equal(r.body.siguiente, null);
  assert.ok(!("token" in c), "la lista no expone el token público");
});

test("filtros: estatus, fechas, texto y cursor", async () => {
  const porTexto = await ana.get("/api/admin/cotizaciones?q=beto");
  assert.deepEqual(
    porTexto.body.datos.map((c) => c.folio),
    [segunda.folio]
  );
  const porFolio = await ana.get(`/api/admin/cotizaciones?q=${primera.folio}`);
  assert.deepEqual(
    porFolio.body.datos.map((c) => c.folio),
    [primera.folio]
  );
  const comodin = await ana.get("/api/admin/cotizaciones?q=%25");
  assert.deepEqual(comodin.body.datos, [], "un % se busca literal");
  const porFecha = await ana.get("/api/admin/cotizaciones?desde=2026-11-29&hasta=2026-11-29");
  assert.deepEqual(
    porFecha.body.datos.map((c) => c.folio),
    [segunda.folio]
  );
  const pag = await ana.get("/api/admin/cotizaciones?limite=1");
  assert.equal(pag.body.datos.length, 1);
  const sig = await ana.get(`/api/admin/cotizaciones?limite=1&antes=${pag.body.siguiente}`);
  assert.deepEqual(
    sig.body.datos.map((c) => c.folio),
    [primera.folio]
  );
  assert.equal((await ana.get("/api/admin/cotizaciones?estatus=INVENTADO")).status, 400);
  assert.equal((await ana.get("/api/admin/cotizaciones?desde=ayer")).status, 400);
});

test("detalle: personalización, imagen de referencia privada, historial y enlaces", async () => {
  const id = (await ana.get(`/api/admin/cotizaciones?q=${primera.folio}`)).body.datos[0].id;
  const r = await ana.get(`/api/admin/cotizaciones/${id}`);
  assert.equal(r.status, 200);
  const p = r.body.renglones[0].personalizacion;
  assert.equal(p.color, "Negro");
  assert.equal(p.texto, "Hola");
  assert.equal(p.imagen.nombre, "logo.png");
  assert.match(p.imagen.url, /^\/api\/admin\/archivos\/referencias\/\d+$/);
  assert.deepEqual(
    r.body.historial.map((h) => [h.estatus, h.usuario]),
    [["NUEVA", null]]
  );
  assert.equal(r.body.enlacePublico, `https://looart-web.pages.dev/folio.html?t=${primera.token}`);

  const img = await ana.get(p.imagen.url);
  assert.equal(img.status, 200);
  assert.equal(img.headers["content-type"], "image/png");
  assert.equal(img.headers["cache-control"], "no-store");
  assert.deepEqual(Buffer.from(img.body), PNG);
  assert.equal((await request(app).get(p.imagen.url)).status, 401, "sin sesión no se ve la imagen");
  assert.equal((await ana.get("/api/admin/archivos/referencias/999999")).status, 404);
  assert.equal((await ana.get("/api/admin/cotizaciones/999999")).status, 404);
});

test("estatus: catálogo con las transiciones permitidas", async () => {
  const r = await ana.get("/api/admin/estatus");
  assert.deepEqual(
    r.body.datos.map((e) => [e.clave, e.siguientes]),
    [
      ["NUEVA", ["PENDIENTE_REVISION", "ATENDIDA", "CANCELADA"]],
      ["PENDIENTE_REVISION", ["ATENDIDA", "CANCELADA"]],
      ["ATENDIDA", ["ACEPTADA", "CANCELADA"]],
      ["ACEPTADA", []],
      ["CANCELADA", []],
      ["SUSTITUIDA", []]
    ]
  );
});

test("transiciones: T4 y T6 con historial firmado; una prohibida → 422 sin historial", async () => {
  const id = (await ana.get(`/api/admin/cotizaciones?q=${primera.folio}`)).body.datos[0].id;
  const prohibida = await ana
    .post(`/api/admin/cotizaciones/${id}/estatus`)
    .send({ estatus: "ACEPTADA" });
  assert.equal(prohibida.status, 422);
  assert.equal(prohibida.body.error.codigo, "TRANSICION_NO_PERMITIDA");

  assert.equal(
    (await ana.post(`/api/admin/cotizaciones/${id}/estatus`).send({ estatus: "ATENDIDA" })).status,
    200
  );
  const ok = await ana
    .post(`/api/admin/cotizaciones/${id}/estatus`)
    .send({ estatus: "ACEPTADA", observacion: "Pagó anticipo" });
  assert.equal(ok.status, 200);
  assert.equal(ok.body.estatus, "ACEPTADA");
  assert.deepEqual(
    ok.body.historial.map((h) => [h.estatus, h.usuario, h.observacion]),
    [
      ["NUEVA", null, "Creada por el comprador"],
      ["ATENDIDA", "Persona ana", null],
      ["ACEPTADA", "Persona ana", "Pagó anticipo"]
    ]
  );
  const final = await ana
    .post(`/api/admin/cotizaciones/${id}/estatus`)
    .send({ estatus: "CANCELADA", observacion: "x x x" });
  assert.equal(final.status, 422, "un estado final ya no cambia");
  const [[{ n }]] = await pool.query(
    "SELECT COUNT(*) n FROM looart1.historial_estatus WHERE id_cotizacion = ?",
    [id]
  );
  assert.equal(n, 3);
});

test("cancelar exige motivo; aceptar una cotización vencida → 422", async () => {
  const id = (await ana.get(`/api/admin/cotizaciones?q=${segunda.folio}`)).body.datos[0].id;
  const sinMotivo = await ana
    .post(`/api/admin/cotizaciones/${id}/estatus`)
    .send({ estatus: "CANCELADA" });
  assert.equal(sinMotivo.status, 400);
  assert.equal(
    (await ana.post(`/api/admin/cotizaciones/${id}/estatus`).send({ estatus: "ATENDIDA" })).status,
    200
  );
  const antes = ahora;
  ahora = new Date("2027-01-15T18:00:00Z");
  const otraSesion = conSesion(app, await entrar(app, "ana"));
  const vencida = await otraSesion
    .post(`/api/admin/cotizaciones/${id}/estatus`)
    .send({ estatus: "ACEPTADA" });
  ahora = antes;
  // Entrar en 2027 limpió las sesiones vencidas a esa fecha (incluida la de antes).
  ana = conSesion(app, await entrar(app, "ana"));
  assert.equal(vencida.status, 422);
  assert.equal(vencida.body.error.codigo, "COTIZACION_VENCIDA");
});

test("costo de entrega: recalcula el total; vacío lo quita; en estado final ya no se cambia", async () => {
  const id = (await ana.get(`/api/admin/cotizaciones?q=${segunda.folio}`)).body.datos[0].id;
  const r = await ana.put(`/api/admin/cotizaciones/${id}/entrega`).send({ costoEntrega: "150.50" });
  assert.equal(r.status, 200);
  assert.deepEqual(
    [r.body.subtotal, r.body.costoEntrega, r.body.total],
    ["360.00", "150.50", "510.50"]
  );
  const quitar = await ana
    .put(`/api/admin/cotizaciones/${id}/entrega`)
    .send({ costoEntrega: null });
  assert.deepEqual([quitar.body.costoEntrega, quitar.body.total], [null, "360.00"]);
  for (const malo of ["-1", "abc", "1.234", 5]) {
    assert.equal(
      (await ana.put(`/api/admin/cotizaciones/${id}/entrega`).send({ costoEntrega: malo })).status,
      400,
      String(malo)
    );
  }
  const aceptada = (await ana.get(`/api/admin/cotizaciones?q=${primera.folio}`)).body.datos[0].id;
  assert.equal(
    (await ana.put(`/api/admin/cotizaciones/${aceptada}/entrega`).send({ costoEntrega: "10.00" }))
      .status,
    422
  );
});

test("eliminar: borra cotización, comprador e imagen; pide CSRF", async () => {
  const nueva = (
    await enviarCotizacion(
      app,
      {
        cliente: { ...CLIENTE, nombre: "Para Borrar" },
        renglones: [{ idVariante: variante, cantidad: 1 }]
      },
      { imagen_0: { buffer: PNG, nombre: "x.png", tipo: "image/png" } }
    )
  ).body;
  const id = (await ana.get(`/api/admin/cotizaciones?q=${nueva.folio}`)).body.datos[0].id;
  const det = (await ana.get(`/api/admin/cotizaciones/${id}`)).body;
  const sinCsrf = await request(app)
    .delete(`/api/admin/cotizaciones/${id}`)
    .set("Cookie", (await entrar(app, "ana")).cookie)
    .set("Origin", "https://looart-web.pages.dev");
  assert.equal(sinCsrf.status, 403);
  assert.equal((await ana.delete(`/api/admin/cotizaciones/${id}`)).status, 204);
  assert.equal((await ana.get(`/api/admin/cotizaciones/${id}`)).status, 404);
  assert.equal((await ana.get(det.renglones[0].personalizacion.imagen.url)).status, 404);
  const [[{ n }]] = await pool.query(
    "SELECT COUNT(*) n FROM looart1.clientes WHERE nombre = 'Para Borrar'"
  );
  assert.equal(n, 0);
  assert.equal((await request(app).get(`/api/cotizaciones/${nueva.token}`)).status, 404);
  assert.ok(idAna > 0);
});
