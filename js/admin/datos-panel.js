/*
 * Datos del panel desde la API (/api/admin), en la forma que ya usan las
 * páginas (resumen, cotizaciones y reportes). El servidor manda en precios,
 * folios, totales y estados; aquí solo se traducen nombres y fechas.
 */
window.LooArt = window.LooArt || {};

window.LooArt.panel = (function () {
  var admin = window.LooArt.admin;

  /* Ids que usan las páginas (y las clases CSS de las insignias) ↔ claves del servidor */
  var ESTADOS = [
    { id: "nueva", clave: "NUEVA", nombre: "Nueva" },
    { id: "pendiente", clave: "PENDIENTE_REVISION", nombre: "Pendiente de revisión" },
    { id: "atendida", clave: "ATENDIDA", nombre: "Atendida" },
    { id: "aceptada", clave: "ACEPTADA", nombre: "Aceptada" },
    { id: "cancelada", clave: "CANCELADA", nombre: "Cancelada" }
  ];
  var SUSTITUIDA = { id: "sustituida", clave: "SUSTITUIDA", nombre: "Sustituida" };
  /* Mismo diagrama que el servidor (T3–T7); el servidor lo vuelve a revisar */
  var SIGUIENTES = {
    nueva: ["pendiente", "atendida", "cancelada"],
    pendiente: ["atendida", "cancelada"],
    atendida: ["aceptada", "cancelada"],
    aceptada: [],
    cancelada: [],
    sustituida: []
  };

  function porClave(clave) {
    return ESTADOS.concat([SUSTITUIDA]).filter(function (e) { return e.clave === clave; })[0] || SUSTITUIDA;
  }
  function porId(id) {
    return ESTADOS.concat([SUSTITUIDA]).filter(function (e) { return e.id === id; })[0] || null;
  }
  function nombreEstado(id) {
    var e = porId(id);
    return e ? e.nombre : id;
  }

  /* "2026-11-28 13:40:05" (hora de CDMX) → ISO local que entiende new Date() */
  function iso(texto) { return String(texto || "").replace(" ", "T"); }
  function numero(texto) { return texto === null || texto === undefined ? null : Number(texto); }

  function cotizacion(c) {
    return {
      id: c.id,
      folio: c.folio,
      estado: porClave(c.estatus).id,
      emision: iso(c.emision),
      vence: c.vence + "T12:00:00",
      moneda: c.moneda || "MXN",
      cliente: c.cliente,
      items: (c.renglones || []).map(function (r) {
        var p = r.personalizacion || {};
        return {
          nombre: r.producto,
          presentacion: r.variante === "Única" ? "" : r.variante,
          cantidad: r.cantidad,
          precioUnitario: Number(r.precioUnitario),
          subtotal: Number(r.subtotal),
          color: p.color || "",
          tematica: p.tematica || (p.tema ? "Libre: " + p.tema : ""),
          texto: p.texto || "",
          descripcion: p.descripcion || "",
          diseno: p.diseno || null,
          imagen: p.imagen || null
        };
      }),
      subtotal: Number(c.subtotal),
      costoEntrega: numero(c.costoEntrega),
      total: Number(c.total),
      preciosDeEjemplo: (c.renglones || []).some(function (r) { return String(r.producto).indexOf("[Prueba]") === 0; })
    };
  }

  /* Trae hasta 2 000 cotizaciones (el año de retención de un negocio pequeño cabe de sobra) */
  function cotizaciones() {
    var todas = [];
    function pagina(antes) {
      return admin.pedir("/cotizaciones?limite=500" + (antes ? "&antes=" + antes : "")).then(function (r) {
        todas = todas.concat(r.datos.map(cotizacion));
        return r.siguiente && todas.length < 2000 ? pagina(r.siguiente) : todas;
      });
    }
    return pagina(null);
  }

  function detalle(id) {
    return admin.pedir("/cotizaciones/" + encodeURIComponent(id)).then(function (c) {
      var d = cotizacion(c);
      d.historial = (c.historial || []).map(function (h) {
        return { estado: porClave(h.estatus).id, fecha: iso(h.fecha), usuario: h.usuario, observacion: h.observacion };
      });
      d.enlacePublico = c.enlacePublico;
      d.pdf = c.pdf;
      return d;
    });
  }

  function cambiarEstado(id, estado, observacion) {
    var e = porId(estado);
    var datos = { estatus: e.clave };
    if (observacion) datos.observacion = observacion;
    return admin.pedir("/cotizaciones/" + encodeURIComponent(id) + "/estatus", { metodo: "POST", datos: datos });
  }

  function cambiarEntrega(id, costo) {
    return admin.pedir("/cotizaciones/" + encodeURIComponent(id) + "/entrega", {
      metodo: "PUT",
      datos: { costoEntrega: costo === "" || costo === null ? null : costo }
    });
  }

  function eliminar(id) {
    return admin.pedirSinRespuesta("/cotizaciones/" + encodeURIComponent(id), { metodo: "DELETE" });
  }

  function formatoFecha(texto) {
    return new Intl.DateTimeFormat("es-MX", { day: "numeric", month: "short", year: "numeric" }).format(new Date(texto));
  }

  return {
    ESTADOS: ESTADOS,
    SIGUIENTES: SIGUIENTES,
    nombreEstado: nombreEstado,
    cotizaciones: cotizaciones,
    detalle: detalle,
    cambiarEstado: cambiarEstado,
    cambiarEntrega: cambiarEntrega,
    eliminar: eliminar,
    formatoFecha: formatoFecha
  };
})();
