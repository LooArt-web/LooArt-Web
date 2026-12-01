import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import request from "supertest";
import { crearApp } from "../../src/app.js";
import { baseLimpia, registroEnMemoria } from "./ayudantes.js";
import {
  almacenTemporal,
  archivosGuardados,
  CLIENTE,
  PNG,
  enviarCotizacion
} from "./ayudantes-cotizacion.js";
import { ORIGEN, crearUsuario, entrar, conSesion } from "./ayudantes-panel.js";

let pool, app, ana, dirAlmacen;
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
  const { almacen, dir } = await almacenTemporal();
  dirAlmacen = dir;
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

const subirGaleria = (id, nombre = "trabajo.png", buffer = PNG) =>
  ana
    .post(`/api/admin/productos/${id}/galeria`)
    .attach("archivo", buffer, { filename: nombre, contentType: "image/png" });

test("galería: las fotos se agregan en orden, la primera es la portada y conviven con frente y reverso", async () => {
  const id = (await ana.post("/api/admin/productos").send({ ...FICHA, nombre: "Con galería" })).body
    .id;
  const frente = await ana
    .put(`/api/admin/productos/${id}/foto/frente`)
    .attach("archivo", PNG, { filename: "base.png", contentType: "image/png" });
  assert.equal(frente.status, 200);

  const una = await subirGaleria(id, "a.png");
  assert.equal(una.status, 201);
  const dos = await subirGaleria(id, "b.png");
  assert.equal(dos.status, 201);
  assert.equal(dos.body.galeria.length, 2);
  const [primera, segunda] = dos.body.galeria;
  assert.match(primera.url, /\/productos\/\d+\/[0-9a-f]{24}\.png$/);
  assert.notEqual(primera.url, segunda.url);
  assert.ok(dos.body.foto.frente, "el frente sigue");

  const reverso = await ana
    .put(`/api/admin/productos/${id}/foto/reverso`)
    .attach("archivo", PNG, { filename: "atras.png", contentType: "image/png" });
  assert.equal(reverso.status, 200, "el reverso (orden 2) no choca con la galería (orden 3+)");
  assert.equal(reverso.body.galeria.length, 2);

  const lista = (await request(app).get("/api/catalogo/productos")).body.datos;
  const enLista = lista.find((p) => p.id === id);
  assert.deepEqual(enLista.portada, { url: primera.url });
  assert.equal(enLista.imagenPrincipal.url, frente.body.foto.frente.url, "la base no cambia");
  const sinFotos = lista.find((p) => p.nombre === "Termo deportivo");
  assert.equal(sinFotos.portada, null);

  const detalle = (await request(app).get(`/api/catalogo/productos/${id}`)).body;
  const galeria = detalle.galeria.filter((g) => g.cara === "galeria").map((g) => g.url);
  assert.deepEqual(galeria, [primera.url, segunda.url]);

  const quitar = await ana.delete(`/api/admin/productos/${id}/galeria/${primera.id}`);
  assert.equal(quitar.status, 200);
  assert.deepEqual(
    quitar.body.galeria.map((g) => g.id),
    [segunda.id]
  );
  const portada = (await request(app).get("/api/catalogo/productos")).body.datos.find(
    (p) => p.id === id
  ).portada;
  assert.deepEqual(portada, { url: segunda.url }, "la siguiente pasa a ser la portada");

  const tercera = await subirGaleria(id, "c.png");
  assert.equal(tercera.body.galeria.at(-1).url !== segunda.url, true, "se agrega al final");
});

test("galería: rechaza lo que no es imagen, la foto 13, ids ajenos y peticiones sin sesión", async () => {
  const id = (await ana.post("/api/admin/productos").send({ ...FICHA, nombre: "Límite" })).body.id;
  const otro = (await ana.post("/api/admin/productos").send({ ...FICHA, nombre: "Ajeno" })).body.id;
  const antes = (await archivosGuardados(dirAlmacen)).length;

  const exe = Buffer.concat([Buffer.from("MZ"), Buffer.alloc(40)]);
  const falsa = await subirGaleria(id, "virus.png", exe);
  assert.equal(falsa.status, 415);
  assert.equal(falsa.body.error.codigo, "ARCHIVO_NO_PERMITIDO");
  assert.equal((await ana.post(`/api/admin/productos/${id}/galeria`)).status, 400, "sin archivo");

  for (let i = 1; i <= 12; i++) assert.equal((await subirGaleria(id, `f${i}.png`)).status, 201);
  const trece = await subirGaleria(id, "f13.png");
  assert.equal(trece.status, 409);
  assert.equal(trece.body.error.codigo, "LIMITE_GALERIA");
  assert.equal(
    (await archivosGuardados(dirAlmacen)).length,
    antes + 12,
    "ni el .exe ni la foto 13 dejan archivos guardados"
  );

  const deOtro = (await subirGaleria(otro, "o.png")).body.galeria[0].id;
  assert.equal((await ana.delete(`/api/admin/productos/${id}/galeria/${deOtro}`)).status, 404);
  assert.equal((await ana.delete(`/api/admin/productos/${id}/galeria/abc`)).status, 404);
  assert.equal((await subirGaleria(999999)).status, 404);

  const anonimo = await request(app)
    .post(`/api/admin/productos/${id}/galeria`)
    .set("Origin", ORIGEN)
    .attach("archivo", PNG, "x.png");
  assert.equal(anonimo.status, 401);
});

test("galería: al borrar el producto también se borran sus fotos del almacén", async () => {
  const id = (await ana.post("/api/admin/productos").send({ ...FICHA, nombre: "Se va" })).body.id;
  const antes = (await archivosGuardados(dirAlmacen)).length;
  await subirGaleria(id, "1.png");
  await subirGaleria(id, "2.png");
  assert.equal((await archivosGuardados(dirAlmacen)).length, antes + 2);
  const borrar = await ana.delete(`/api/admin/productos/${id}`);
  assert.equal(borrar.status, 200);
  assert.equal(borrar.body.accion, "borrado");
  assert.equal((await archivosGuardados(dirAlmacen)).length, antes);
});

test("maqueta botella: el panel puede crear el termo tipo botella", async () => {
  const r = await ana
    .post("/api/admin/productos")
    .send({ ...FICHA, nombre: "Termo tipo botella", maqueta: "botella" });
  assert.equal(r.status, 201);
  assert.equal(r.body.maqueta, "botella");
  assert.deepEqual(r.body.galeria, []);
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

  // La galería queda detrás de las mismas guardias (sesión + Origin + CSRF)
  const id = (await ana.post("/api/admin/productos").send({ ...FICHA, nombre: "Con guardia" })).body
    .id;
  const foto = (await subirGaleria(id, "g.png")).body.galeria[0].id;
  const subirSinCsrf = await request(app)
    .post(`/api/admin/productos/${id}/galeria`)
    .set("Cookie", s.cookie)
    .set("Origin", ORIGEN)
    .attach("archivo", PNG, "x.png");
  assert.equal(subirSinCsrf.status, 403);
  const quitarSinCsrf = await request(app)
    .delete(`/api/admin/productos/${id}/galeria/${foto}`)
    .set("Cookie", s.cookie)
    .set("Origin", ORIGEN);
  assert.equal(quitarSinCsrf.status, 403);
  assert.equal(
    (await ana.get("/api/admin/catalogo")).body.productos.find((p) => p.id === id).galeria.length,
    1
  );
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
