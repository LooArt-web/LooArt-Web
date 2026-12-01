/*
 * Catálogo de productos.
 *
 * Productos y fotos reales de LooArt (fotos en assets/img/productos).
 * Mínimos confirmados: termos 1 pza, stickers 10 pzas, resto 5 pzas.
 * PENDIENTE de confirmar con LooArt: TODOS LOS PRECIOS, las presentaciones
 * y los colores de cada producto (ver `config.preciosDeEjemplo`).
 *
 * Campos de cada producto:
 *   modelo  = vista previa para personalizar: "termo" (tipo vaso), "botella"
 *             (termo tipo botella), "taza", "pin", "sticker", "caja" o "foto".
 *   colores = [{ nombre, hex }]. El `hex` tiñe la vista previa.
 *   precio  = precio unitario normal (MXN).
 *   mayoreo = { desde, precio }: a partir de `desde` piezas aplica `precio`.
 *   imagen  = ruta o data URL de una foto en blanco para la vista previa (opcional).
 *   fotos   = trabajos realizados: portada del catálogo y galería del producto.
 *   descripcion = texto corto que se muestra en la página del producto.
 */
window.LooArt = window.LooArt || {};

window.LooArt.config = {
  preciosDeEjemplo: true,   /* pon false cuando el cliente entregue precios reales */
  vigenciaMeses: 1,         /* vigencia de la cotización */
  whatsapp: "525661939690"  /* número del negocio, con lada de país */
};

/*
 * Productos reales de LooArt. `fotos` son trabajos ya realizados: la primera
 * es la portada en el catálogo y todas se ven en la galería del producto.
 * La personalización usa el modelo 3D / maqueta en blanco (`modelo`), para que
 * el diseño del cliente no se encime con el de la foto.
 */
window.LooArt.productos = [
  {
    id: "termo", nombre: "Termo tipo vaso", categoria: "Termos", minimo: 1, imagen: null, modelo: "termo",
    descripcion: "Termo de acero inoxidable con tapa, personalizado con vinil (holográfico, dorado o de color) o grabado.",
    precio: 180, mayoreo: { desde: 12, precio: 160 },
    presentaciones: ["20 oz", "30 oz"],
    colores: [
      { nombre: "Negro", hex: "#1E1E22" },
      { nombre: "Azul marino", hex: "#1F2F4F" },
      { nombre: "Rosa", hex: "#F29CB8" },
      { nombre: "Rojo", hex: "#C8202B" },
      { nombre: "Blanco", hex: "#F4F1EC" }
    ],
    fotos: ["termo-bandidos", "termo-josafat", "termo-allisson", "termo-jimena", "termo-ingenieria", "termo-madison", "termo-tecnologico", "termo-rosa"]
  },
  {
    id: "vaso-popote", nombre: "Vaso con popote", categoria: "Vasos", minimo: 5, imagen: null, modelo: "termo",
    descripcion: "Vaso reutilizable con tapa y popote. Ideal para fiestas, graduaciones y recuerdos.",
    precio: 85, mayoreo: { desde: 20, precio: 70 },
    presentaciones: ["Vaso de color", "Vaso escarchado"],
    colores: [
      { nombre: "Rosa neón", hex: "#FF2EA6" },
      { nombre: "Blanco escarchado", hex: "#E9ECEF" },
      { nombre: "Negro", hex: "#1E1E22" }
    ],
    fotos: ["vaso-popote-danna", "vaso-popote-ingenieria", "vasos-escarchados-lagi", "vaso-escarchado", "vaso-escarchado-patriots"]
  },
  {
    id: "tarro", nombre: "Tarro cervecero", categoria: "Tarros y vasos de vidrio", minimo: 5, imagen: null, modelo: "taza",
    descripcion: "Tarro de vidrio con asa, personalizado con vinil. Perfecto para el Día del Padre o regalos de equipo.",
    precio: 120, mayoreo: { desde: 12, precio: 105 },
    presentaciones: [],
    colores: [],
    fotos: ["tarro-dia-del-padre", "tarro-cruz-azul"]
  },
  {
    id: "vaso-lata", nombre: "Vaso de vidrio tipo lata", categoria: "Tarros y vasos de vidrio", minimo: 5, imagen: null, modelo: "termo",
    descripcion: "Vaso de vidrio tipo lata con tapa de bambú y popote, personalizado con vinil holográfico o de color.",
    precio: 110, mayoreo: { desde: 12, precio: 95 },
    presentaciones: [],
    colores: [],
    fotos: ["vaso-lata-maestro"]
  },
  {
    id: "llaveros", nombre: "Llaveros", categoria: "Llaveros", minimo: 5, imagen: null, modelo: "sticker",
    descripcion: "Llaveros de acrílico impresos por ambos lados, con argolla metálica.",
    precio: 35, mayoreo: { desde: 25, precio: 28 },
    presentaciones: ["Rectangular", "Con la forma del diseño"],
    colores: [],
    fotos: ["llaveros", "llaveros-spiderman"]
  },
  {
    id: "pines", nombre: "Pines (botones)", categoria: "Pines", minimo: 5, imagen: null, modelo: "pin",
    descripcion: "Botones metálicos con tu diseño y broche de seguridad al reverso.",
    precio: 20, mayoreo: { desde: 50, precio: 15 },
    presentaciones: ["5.8 cm"],
    colores: [],
    fotos: ["pines", "pines-staphylo"]
  },
  {
    id: "toppers", nombre: "Toppers para pastel", categoria: "Fiestas", minimo: 5, imagen: null, modelo: "sticker",
    descripcion: "Toppers con nombre y edad, o caritas recortadas con la foto del festejado.",
    precio: 25, mayoreo: { desde: 20, precio: 20 },
    presentaciones: ["Nombre y edad", "Caritas con foto"],
    colores: [],
    fotos: ["topper-felices-65", "topper-felices-18", "topper-caritas", "topper-caritas-2", "topper-caritas-3"]
  },
  {
    id: "gorritos", nombre: "Gorritos de fiesta", categoria: "Fiestas", minimo: 5, imagen: null, modelo: "sticker",
    descripcion: "Gorritos de cumpleaños con pompón, personalizados con el nombre, la edad o la temática de la fiesta.",
    precio: 30, mayoreo: { desde: 20, precio: 25 },
    presentaciones: [],
    colores: [
      { nombre: "Rosa", hex: "#F7B6CF" },
      { nombre: "Amarillo", hex: "#F6C445" },
      { nombre: "Azul", hex: "#4C7BD9" }
    ],
    fotos: ["gorritos-24", "gorritos-amarillos"]
  },
  {
    id: "cuadro-luz", nombre: "Cuadro con luz", categoria: "Cuadros", minimo: 5, imagen: null, modelo: "caja",
    descripcion: "Cuadro de capas con luz LED: el nombre al frente y un fondo con la temática que elijas.",
    precio: 450, mayoreo: null,
    presentaciones: [],
    colores: [],
    fotos: ["cuadro-luz-yare", "cuadro-luz-spiderman", "cuadro-luz-pokemon"]
  },
  {
    id: "stickers", nombre: "Stickers", categoria: "Stickers", minimo: 10, imagen: null, modelo: "sticker",
    descripcion: "Stickers de vinil resistentes al agua, recortados con la forma de cada diseño.",
    precio: 6, mayoreo: { desde: 50, precio: 4.5 },
    presentaciones: ["5 cm", "7 cm", "10 cm"],
    colores: [],
    fotos: ["stickers"]
  },
  {
    id: "termo-botella", nombre: "Termo tipo botella", categoria: "Termos", minimo: 1, imagen: null, modelo: "botella",
    descripcion: "Termo de acero inoxidable tipo botella con tapa de rosca, personalizado con vinil o grabado.",
    precio: 190, mayoreo: { desde: 12, precio: 170 },
    presentaciones: ["500 ml", "750 ml"],
    colores: [
      { nombre: "Negro", hex: "#1E1E22" },
      { nombre: "Blanco", hex: "#F4F1EC" },
      { nombre: "Azul marino", hex: "#1F2F4F" },
      { nombre: "Rosa", hex: "#F29CB8" },
      { nombre: "Rojo", hex: "#C8202B" }
    ],
    fotos: []
  }
];
(function () {
  var CARPETA = "assets/img/productos/";
  window.LooArt.productos.forEach(function (p) {
    p.fotos = (p.fotos || []).map(function (f) { return CARPETA + f + ".jpg"; });
  });
})();

/*
 * Temáticas prediseñadas. Según el cliente, para este proyecto están
 * disponibles en todos los productos. "Otra (libre)" se agrega al final
 * desde la vista y permite escribir una temática propia.
 */
window.LooArt.tematicas = ["[Temática 1]", "[Temática 2]", "[Temática 3]"];

/*
 * Patrón de cada temática para la vista previa (se edita desde el panel,
 * sección Temáticas). Cada entrada es { motivo } con uno de los motivos
 * incluidos (puntos, estrellas, flores, rayas, cuadros, corazones, ondas)
 * o { imagen } con un patrón subido por el administrador.
 * Las temáticas sin entrada no pintan patrón: se muestran solo por su nombre.
 * Estos tres son de ejemplo, igual que las temáticas.
 */
window.LooArt.patronesTematica = {
  "[Temática 1]": { motivo: "puntos" },
  "[Temática 2]": { motivo: "estrellas" },
  "[Temática 3]": { motivo: "flores" }
};
