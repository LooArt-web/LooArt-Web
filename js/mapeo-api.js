/*
 * Traducción entre la API (/api) y la forma de datos que ya usan las vistas.
 *
 * Las vistas (catálogo, producto, vista previa, 3D) se escribieron con objetos
 * como { id, nombre, categoria, minimo, modelo, precio, mayoreo, presentaciones,
 * colores }. Aquí se arma esa forma con lo que entrega el servidor, para no
 * reescribir las funciones de Luis. Solo funciones puras: sin red ni DOM.
 *
 * Los precios que se muestran son orientativos: el total que vale es el que
 * calcula el servidor al emitir la cotización.
 */
window.LooArt = window.LooArt || {};

window.LooArt.mapeo = (function () {
  var LIBRE = "Otra (libre)";
  var PREFIJO_DEMO = "[Prueba]";
  /* Límites del servidor (backend/src/modulos/cotizaciones/esquemas.js) */
  var MAX = { color: 80, tema: 150, texto: 500, descripcion: 2000 };
  var LLAVES_DISENO = ["modo", "tamano", "separacion", "intercalado", "angulo", "escala", "posX", "posY", "cara"];

  function rangosOrdenados(variante) {
    return (variante && variante.precios ? variante.precios.slice() : [])
      .sort(function (a, b) { return a.desde - b.desde; });
  }

  /* Fotos de trabajos realizados: cara "galeria" en su orden; en el listado, solo la portada */
  function fotosDe(d) {
    var galeria = (d.galeria || [])
      .filter(function (g) { return g.tipo === "IMAGEN" && g.cara === "galeria" && g.url; })
      .sort(function (a, b) { return a.orden - b.orden; })
      .map(function (g) { return g.url; });
    if (galeria.length) return galeria;
    return d.portada && d.portada.url ? [d.portada.url] : [];
  }

  function productoDesdeApi(d) {
    var variantes = (d.variantes || []).map(function (v) {
      return { id: v.id, nombre: v.nombre, minimo: v.cantidadMinima, precios: rangosOrdenados(v) };
    });
    var rangos = variantes.length ? variantes[0].precios : [];
    var soloUnica = variantes.length === 1 && variantes[0].nombre === "Única";
    var minimo = variantes.reduce(function (m, v) { return Math.min(m, v.minimo); }, Infinity);
    var reverso = (d.galeria || []).filter(function (g) { return g.tipo === "IMAGEN" && g.cara === "reverso"; })[0];
    var producto = {
      id: String(d.id),
      nombre: d.nombre,
      descripcion: d.descripcion || "",
      categoria: d.categoria ? d.categoria.nombre : "",
      minimo: isFinite(minimo) ? minimo : 1,
      modelo: d.maqueta || "caja",
      imagen: d.imagenPrincipal ? d.imagenPrincipal.url : null,
      visible: variantes.length > 0, /* sin variantes activas no se puede cotizar */
      colores: (d.colores || []).map(function (c) { return { nombre: c.nombre, hex: c.hex }; }),
      presentaciones: soloUnica ? [] : variantes.map(function (v) { return v.nombre; }),
      precio: rangos.length ? Number(rangos[0].precioUnitario) : 0,
      mayoreo: rangos.length > 1 ? { desde: rangos[1].desde, precio: Number(rangos[1].precioUnitario) } : null,
      imagenReverso: reverso ? reverso.url : null,
      /* Trabajos realizados (V005): la primera es la portada de la tarjeta */
      fotos: fotosDe(d),
      variantes: variantes
    };
    /* Geometría de la foto recortada en el panel (zonas, tamaños, borde): campos imagen* */
    var r = d.recorte && typeof d.recorte === "object" ? d.recorte : {};
    Object.keys(r).forEach(function (k) {
      if (/^imagen[A-Z]/.test(k) && k !== "imagenReverso") producto[k] = r[k];
    });
    return producto;
  }

  function varianteDe(producto, presentacion) {
    var variantes = producto.variantes || [];
    return variantes.filter(function (v) { return v.nombre === presentacion; })[0] || variantes[0];
  }

  /* Copia del producto con el precio, mayoreo y mínimo de la presentación elegida */
  function productoParaPresentacion(producto, presentacion) {
    var v = varianteDe(producto, presentacion);
    if (!v) return producto;
    var copia = Object.assign({}, producto);
    var r = v.precios;
    copia.precio = r.length ? Number(r[0].precioUnitario) : 0;
    copia.mayoreo = r.length > 1 ? { desde: r[1].desde, precio: Number(r[1].precioUnitario) } : null;
    copia.minimo = v.minimo;
    return copia;
  }

  function tematicasDesdeApi(lista) {
    var r = { nombres: [], patrones: {}, ids: {} };
    (lista || []).forEach(function (t) {
      r.nombres.push(t.nombre);
      r.ids[t.nombre] = t.id;
      if (t.imagen) r.patrones[t.nombre] = { imagen: t.imagen };
      else if (t.motivo) r.patrones[t.nombre] = { motivo: t.motivo };
    });
    return r;
  }

  function textoLimpio(valor, max) {
    var s = typeof valor === "string" ? valor.trim() : "";
    return s ? s.slice(0, max) : undefined;
  }

  /* Un renglón del borrador → renglón del POST. Nunca lleva precios (RN-014). */
  function renglonParaApi(item, producto, idsTematica) {
    var variante = varianteDe(producto, item.presentacion);
    var r = { idVariante: variante ? variante.id : 0, cantidad: Number(item.cantidad) };

    var extras = {
      color: textoLimpio(item.color, MAX.color),
      texto: textoLimpio(item.texto, MAX.texto),
      descripcion: textoLimpio(item.descripcion, MAX.descripcion)
    };
    if (item.tematica === LIBRE) extras.tema = textoLimpio(item.tematicaLibre, MAX.tema);
    else if (item.tematica && idsTematica && idsTematica[item.tematica]) extras.idTematica = idsTematica[item.tematica];
    Object.keys(extras).forEach(function (k) { if (extras[k] !== undefined) r[k] = extras[k]; });

    if (item.diseno && (item.imagen || r.texto)) {
      r.diseno = {};
      LLAVES_DISENO.forEach(function (k) { r.diseno[k] = item.diseno[k]; });
    }
    return r;
  }

  /* "data:image/png;base64,..." → { tipo, bytes }; null si no es una imagen en base64 */
  function dataUrlABytes(dataUrl) {
    var m = /^data:(image\/[a-z0-9.+-]+);base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl || "");
    if (!m) return null;
    var binario = atob(m[2]);
    var bytes = new Uint8Array(binario.length);
    for (var i = 0; i < binario.length; i++) bytes[i] = binario.charCodeAt(i);
    return { tipo: m[1], bytes: bytes };
  }

  function esDemostracion(productos) {
    return (productos || []).some(function (p) { return String(p.nombre).indexOf(PREFIJO_DEMO) === 0; });
  }

  return {
    LIBRE: LIBRE,
    productoDesdeApi: productoDesdeApi,
    tematicasDesdeApi: tematicasDesdeApi,
    renglonParaApi: renglonParaApi,
    productoParaPresentacion: productoParaPresentacion,
    dataUrlABytes: dataUrlABytes,
    esDemostracion: esDemostracion
  };
})();
