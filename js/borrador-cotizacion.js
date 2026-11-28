/*
 * Borrador de la cotización en curso.
 * Guarda los productos elegidos en el navegador (localStorage) para que la
 * cotización no se pierda al cambiar de vista. No requiere cuenta.
 * No es una compra: al terminar se emite una cotización en el
 * servidor (POST /api/cotizaciones); aquí no hay pagos.
 * Cada elemento tendrá la forma: { id, cantidad, ...características }.
 */
window.LooArt = window.LooArt || {};

window.LooArt.borrador = (function () {
  var CLAVE = "looart.cotizacion";

  function leer() {
    try {
      var datos = JSON.parse(localStorage.getItem(CLAVE));
      return Array.isArray(datos) ? datos : [];
    } catch (e) {
      return [];
    }
  }

  function guardar(items) {
    try {
      localStorage.setItem(CLAVE, JSON.stringify(items));
      return true;
    } catch (e) {
      return false; /* almacenamiento lleno o no disponible */
    }
  }

  return {
    leer: leer,
    guardar: guardar,
    contar: function () { return leer().length; }
  };
})();
