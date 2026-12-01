/*
 * Almacén del catálogo.
 * Si el administrador editó el catálogo desde el panel, esos cambios (guardados
 * en localStorage) reemplazan a los datos de ejemplo de js/data/productos.js.
 * Debe cargarse justo después de productos.js.
 *
 * Cuando exista servidor, solo hay que cambiar este archivo para leer y
 * guardar el catálogo por API en lugar de localStorage.
 */
(function () {
  var L = window.LooArt;
  var CLAVE = "looart.catalogo";

  /* Copia de los datos originales, para poder restaurarlos */
  L.patronesTematica = L.patronesTematica || {};
  var base = JSON.parse(JSON.stringify({ productos: L.productos, tematicas: L.tematicas, patrones: L.patronesTematica }));

  function leer() {
    try {
      var d = JSON.parse(localStorage.getItem(CLAVE));
      if (d && Array.isArray(d.productos) && Array.isArray(d.tematicas)) return d;
    } catch (e) { /* datos dañados: se usan los de ejemplo */ }
    return null;
  }

  var guardado = leer();
  if (guardado) {
    /*
     * El catálogo guardado desde el panel puede ser de antes de que existieran
     * las fotos reales o algunos productos. Se completa con los datos base:
     *  - productos guardados sin fotos ni descripción las toman del producto base;
     *  - productos base nuevos se agregan, salvo los que el admin eliminó;
     *  - se quitan los marcadores de ejemplo (`pendiente`) que ya no existen.
     */
    var porId = {};
    base.productos.forEach(function (p) { porId[p.id] = p; });
    var eliminados = Array.isArray(guardado.eliminados) ? guardado.eliminados : [];
    var ids = {};
    guardado.productos = guardado.productos.filter(function (p) {
      return !(p && p.pendiente && !porId[p.id]);
    });
    guardado.productos.forEach(function (p) {
      ids[p.id] = true;
      var b = porId[p.id];
      if (!b) return;
      if ((!Array.isArray(p.fotos) || !p.fotos.length) && b.fotos && b.fotos.length) p.fotos = b.fotos.slice();
      if (!p.descripcion && b.descripcion) p.descripcion = b.descripcion;
    });
    base.productos.forEach(function (b) {
      if (!ids[b.id] && eliminados.indexOf(b.id) === -1) guardado.productos.push(JSON.parse(JSON.stringify(b)));
    });
    L.productos = guardado.productos;
    L.tematicas = guardado.tematicas;
    /* Catálogos guardados antes de existir los patrones conservan los de ejemplo */
    if (guardado.patrones && typeof guardado.patrones === "object") L.patronesTematica = guardado.patrones;
  }

  /* `visible: false` oculta un producto del catálogo (productos de temporada).
   * También se normalizan datos guardados con versiones anteriores:
   * los colores eran texto y ahora son { nombre, hex }. */
  L.productos.forEach(function (p) {
    if (p.visible === undefined) p.visible = true;
    p.presentaciones = p.presentaciones || [];
    p.colores = (p.colores || []).map(function (c) {
      return typeof c === "string" ? { nombre: c, hex: null } : c;
    });
    p.modelo = p.modelo || "caja";
  });

  L.catalogo = {
    base: base,
    personalizado: !!guardado,
    /* `patrones` es opcional: si no se pasa, se conservan los actuales */
    guardar: function (productos, tematicas, patrones) {
      if (patrones) L.patronesTematica = patrones;
      try {
        /* Productos base que el admin quitó: no se vuelven a agregar solos */
        var actuales = productos.map(function (p) { return p.id; });
        var eliminados = base.productos.map(function (p) { return p.id; })
          .filter(function (id) { return actuales.indexOf(id) === -1; });
        localStorage.setItem(CLAVE, JSON.stringify({ productos: productos, tematicas: tematicas, patrones: L.patronesTematica, eliminados: eliminados }));
        return true;
      } catch (e) {
        return false;
      }
    },
    restaurar: function () {
      try { localStorage.removeItem(CLAVE); } catch (e) { /* sin acceso */ }
    }
  };
})();
