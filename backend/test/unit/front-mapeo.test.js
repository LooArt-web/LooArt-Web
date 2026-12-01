/**
 * Pruebas de js/mapeo-api.js (front). Se carga en un contexto aislado, igual
 * que lo haría el navegador con <script>, sin herramientas de compilación.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

function cargar() {
  const ventana = {};
  const codigo = readFileSync(new URL("../../../js/mapeo-api.js", import.meta.url), "utf8");
  vm.runInNewContext(codigo, { window: ventana, atob }); // el navegador ya trae atob
  return ventana.LooArt.mapeo;
}
const M = cargar();

const TERMO = {
  id: 7,
  nombre: "[Prueba] Termo",
  descripcion: "Producto de demostración.",
  maqueta: "termo",
  categoria: { id: 1, nombre: "[Prueba] Termos" },
  imagenPrincipal: null,
  recorte: null,
  colores: [{ nombre: "Negro", hex: "#2A2733" }],
  galeria: [],
  variantes: [
    {
      id: 31,
      nombre: "Presentación A",
      presentacion: "",
      material: "",
      cantidadMinima: 1,
      precios: [
        { desde: 12, hasta: null, precioUnitario: "160.00" },
        { desde: 1, hasta: 11, precioUnitario: "180.00" }
      ]
    },
    {
      id: 32,
      nombre: "Presentación B",
      presentacion: "",
      material: "",
      cantidadMinima: 1,
      precios: [{ desde: 1, hasta: null, precioUnitario: "200.00" }]
    }
  ]
};

test("productoDesdeApi da la forma que ya usan las vistas (id como texto)", () => {
  const p = M.productoDesdeApi(TERMO);
  assert.equal(p.id, "7");
  assert.equal(p.nombre, "[Prueba] Termo");
  assert.equal(p.categoria, "[Prueba] Termos");
  assert.equal(p.modelo, "termo");
  assert.equal(p.minimo, 1);
  assert.equal(p.imagen, null);
  assert.equal(p.visible, true);
  assert.deepEqual(JSON.parse(JSON.stringify(p.colores)), [{ nombre: "Negro", hex: "#2A2733" }]);
  assert.deepEqual(JSON.parse(JSON.stringify(p.presentaciones)), [
    "Presentación A",
    "Presentación B"
  ]);
});

test("precio y mayoreo salen de los rangos de la primera variante, ordenados", () => {
  const p = M.productoDesdeApi(TERMO);
  assert.equal(p.precio, 180);
  assert.deepEqual(JSON.parse(JSON.stringify(p.mayoreo)), { desde: 12, precio: 160 });
});

test("una sola variante 'Única' no muestra presentaciones para elegir", () => {
  const p = M.productoDesdeApi({
    ...TERMO,
    variantes: [{ ...TERMO.variantes[1], nombre: "Única" }]
  });
  assert.deepEqual(JSON.parse(JSON.stringify(p.presentaciones)), []);
  assert.equal(p.mayoreo, null);
});

test("el mínimo del producto es el menor de sus variantes", () => {
  const p = M.productoDesdeApi({
    ...TERMO,
    variantes: [
      { ...TERMO.variantes[0], cantidadMinima: 10 },
      { ...TERMO.variantes[1], cantidadMinima: 5 }
    ]
  });
  assert.equal(p.minimo, 5);
});

test("la foto principal del servidor se usa como imagen", () => {
  const p = M.productoDesdeApi({
    ...TERMO,
    imagenPrincipal: { url: "/api/archivos/productos/7/a.png", textoAlternativo: "Termo" }
  });
  assert.equal(p.imagen, "/api/archivos/productos/7/a.png");
});

test("tematicasDesdeApi da nombres, patrones por motivo o imagen, e ids", () => {
  const t = M.tematicasDesdeApi([
    { id: 4, nombre: "[Prueba] Temática 1", motivo: "puntos", imagen: null },
    { id: 5, nombre: "[Prueba] Temática 2", motivo: null, imagen: "/api/archivos/tematicas/x.png" },
    { id: 6, nombre: "[Prueba] Temática 3", motivo: null, imagen: null }
  ]);
  assert.deepEqual(JSON.parse(JSON.stringify(t.nombres)), [
    "[Prueba] Temática 1",
    "[Prueba] Temática 2",
    "[Prueba] Temática 3"
  ]);
  assert.deepEqual(JSON.parse(JSON.stringify(t.patrones)), {
    "[Prueba] Temática 1": { motivo: "puntos" },
    "[Prueba] Temática 2": { imagen: "/api/archivos/tematicas/x.png" }
  });
  assert.deepEqual(JSON.parse(JSON.stringify(t.ids)), {
    "[Prueba] Temática 1": 4,
    "[Prueba] Temática 2": 5,
    "[Prueba] Temática 3": 6
  });
});

const DISENO = {
  modo: "centro",
  tamano: 0.45,
  separacion: 0.2,
  intercalado: true,
  angulo: 0,
  escala: 1,
  posX: 0.3,
  posY: 0.5,
  cara: "frente"
};

test("renglonParaApi elige la variante por presentación y no manda precios", () => {
  const p = M.productoDesdeApi(TERMO);
  const r = M.renglonParaApi(
    { id: "7", presentacion: "Presentación B", cantidad: 3, color: "Negro" },
    p,
    {}
  );
  assert.deepEqual(JSON.parse(JSON.stringify(r)), { idVariante: 32, cantidad: 3, color: "Negro" });
});

test("sin presentación elegida usa la primera variante", () => {
  const p = M.productoDesdeApi(TERMO);
  assert.equal(M.renglonParaApi({ cantidad: 1 }, p, {}).idVariante, 31);
});

test("temática del catálogo va por id; la libre va como texto en `tema`", () => {
  const p = M.productoDesdeApi(TERMO);
  const ids = { "[Prueba] Temática 1": 4 };
  assert.equal(
    M.renglonParaApi({ cantidad: 1, tematica: "[Prueba] Temática 1" }, p, ids).idTematica,
    4
  );
  const libre = M.renglonParaApi(
    { cantidad: 1, tematica: "Otra (libre)", tematicaLibre: "  Dinosaurios  " },
    p,
    ids
  );
  assert.equal(libre.tema, "Dinosaurios");
  assert.equal(libre.idTematica, undefined);
});

test("texto e idea se recortan a los límites del servidor; los vacíos no se mandan", () => {
  const p = M.productoDesdeApi(TERMO);
  const r = M.renglonParaApi(
    { cantidad: 1, texto: "x".repeat(600), descripcion: "   ", color: "" },
    p,
    {}
  );
  assert.equal(r.texto.length, 500);
  assert.equal("descripcion" in r, false);
  assert.equal("color" in r, false);
});

test("el diseño viaja solo con imagen o texto y con exactamente las llaves que acepta el servidor", () => {
  const p = M.productoDesdeApi(TERMO);
  assert.equal("diseno" in M.renglonParaApi({ cantidad: 1, diseno: DISENO }, p, {}), false);
  const r = M.renglonParaApi(
    { cantidad: 1, texto: "Hola", diseno: { ...DISENO, extra: 1 } },
    p,
    {}
  );
  assert.deepEqual(Object.keys(r.diseno).sort(), Object.keys(DISENO).sort());
});

test("dataUrlABytes convierte la imagen del borrador en bytes con su tipo", () => {
  const png = "data:image/png;base64,iVBORw0KGgo=";
  const { tipo, bytes } = M.dataUrlABytes(png);
  assert.equal(tipo, "image/png");
  assert.deepEqual([...bytes.slice(0, 4)], [0x89, 0x50, 0x4e, 0x47]);
  assert.equal(M.dataUrlABytes("javascript:alert(1)"), null);
});

test("esDemostracion detecta el catálogo [Prueba]", () => {
  assert.equal(M.esDemostracion([{ nombre: "[Prueba] Termo" }]), true);
  assert.equal(M.esDemostracion([{ nombre: "Termo" }]), false);
});

test("productoParaPresentacion toma precio, mayoreo y mínimo de la variante elegida", () => {
  const p = M.productoDesdeApi({
    ...TERMO,
    variantes: [TERMO.variantes[0], { ...TERMO.variantes[1], cantidadMinima: 3 }]
  });
  const b = M.productoParaPresentacion(p, "Presentación B");
  assert.equal(b.precio, 200);
  assert.equal(b.mayoreo, null);
  assert.equal(b.minimo, 3);
  assert.equal(b.nombre, p.nombre);
  assert.equal(
    M.productoParaPresentacion(p, "No existe").precio,
    180,
    "sin coincidencia: la primera"
  );
  assert.equal(p.precio, 180, "no modifica el producto original");
});

test("un producto sin variantes activas no se muestra (no se podría cotizar)", () => {
  const p = M.productoDesdeApi({ ...TERMO, variantes: [] });
  assert.equal(p.visible, false);
  assert.equal(M.productoDesdeApi(TERMO).visible, true);
});

test("foto procesada en el panel: reverso de la galería y geometría del recorte", () => {
  const p = M.productoDesdeApi({
    ...TERMO,
    imagenPrincipal: { url: "/api/archivos/productos/7/a.png" },
    galeria: [
      { tipo: "IMAGEN", cara: "frente", orden: 1, url: "/api/archivos/productos/7/a.png" },
      { tipo: "IMAGEN", cara: "reverso", orden: 2, url: "/api/archivos/productos/7/b.png" }
    ],
    recorte: {
      imagenRecortada: true,
      imagenZonaCaja: [0.1, 0.2, 0.5, 0.4],
      imagen: "no se copia",
      otra: 1
    }
  });
  assert.equal(p.imagenReverso, "/api/archivos/productos/7/b.png");
  assert.equal(p.imagenRecortada, true);
  assert.deepEqual(JSON.parse(JSON.stringify(p.imagenZonaCaja)), [0.1, 0.2, 0.5, 0.4]);
  assert.equal(p.imagen, "/api/archivos/productos/7/a.png", "el recorte no pisa la foto");
  assert.equal("otra" in p, false, "solo campos imagen*");
  assert.equal(M.productoDesdeApi(TERMO).imagenReverso, null);
});

test("sin galería de trabajos realizados en la API: fotos vacías y la portada cae a la vista previa", () => {
  const p = M.productoDesdeApi(TERMO);
  assert.deepEqual([...p.fotos], []);
  assert.equal(p.descripcion, "Producto de demostración.");
});

test("galería de la API: fotos solo con la cara 'galeria', en su orden, sin frente ni reverso", () => {
  const p = M.productoDesdeApi({
    ...TERMO,
    galeria: [
      { tipo: "IMAGEN", cara: "frente", orden: 1, url: "/api/archivos/productos/7/base.png" },
      { tipo: "IMAGEN", cara: "galeria", orden: 4, url: "/api/archivos/productos/7/dos.jpg" },
      { tipo: "IMAGEN", cara: "reverso", orden: 2, url: "/api/archivos/productos/7/atras.png" },
      { tipo: "IMAGEN", cara: "galeria", orden: 3, url: "/api/archivos/productos/7/uno.jpg" }
    ]
  });
  assert.deepEqual(
    [...p.fotos],
    ["/api/archivos/productos/7/uno.jpg", "/api/archivos/productos/7/dos.jpg"]
  );
  assert.equal(p.imagen, null, "la portada no reemplaza la base de la vista previa");
});

test("solo portada (listado): fotos = [portada]", () => {
  const p = M.productoDesdeApi({
    ...TERMO,
    galeria: undefined,
    portada: { url: "/api/archivos/productos/7/uno.jpg" }
  });
  assert.deepEqual([...p.fotos], ["/api/archivos/productos/7/uno.jpg"]);
});
