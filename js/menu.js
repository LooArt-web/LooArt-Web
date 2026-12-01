/*
 * Menú compartido de las vistas del cliente.
 * Solo completa datos: contador de "Mi cotización" y nombre del cliente.
 * Cada vista sigue actualizando el contador con su propia lógica.
 */
(function () {
  var L = window.LooArt || {};
  var conteo = document.getElementById("conteo");
  if (conteo && L.borrador) conteo.textContent = L.borrador.contar();

  /*
   * Otros contadores de la cotización en curso (ícono de arriba en celular, menú ☰):
   * copian siempre el valor de #conteo, aunque cada vista lo cambie después.
   */
  function copiarConteo() {
    var valor = conteo ? conteo.textContent : "0";
    [].forEach.call(document.querySelectorAll("[data-conteo]"), function (e) { e.textContent = valor; });
    var carritoArriba = document.querySelector(".menu-app__carrito");
    if (carritoArriba) carritoArriba.setAttribute("aria-label", "Ver mi cotización: " + (valor === "1" ? "1 producto" : valor + " productos"));
  }
  copiarConteo();
  if (conteo && window.MutationObserver) {
    new MutationObserver(copiarConteo).observe(conteo, { childList: true, characterData: true, subtree: true });
  }

  /* Menú ☰ del celular */
  var abrir = document.querySelector(".menu-app__hamburguesa");
  var cajon = document.getElementById("cajon-menu");
  if (abrir && cajon) {
    var cerrar = cajon.querySelector(".cajon__cerrar");
    var mostrar = function (si) {
      cajon.hidden = !si;
      abrir.setAttribute("aria-expanded", String(si));
      document.body.classList.toggle("sin-scroll", si);
      if (si) cerrar.focus(); else abrir.focus();
    };
    abrir.addEventListener("click", function () { mostrar(true); });
    cerrar.addEventListener("click", function () { mostrar(false); });
    /* Tocar fuera del panel lo cierra */
    cajon.addEventListener("click", function (ev) { if (ev.target === cajon) mostrar(false); });
    document.addEventListener("keydown", function (ev) {
      if (ev.key === "Escape" && !cajon.hidden) mostrar(false);
      /* Mantener el foco dentro del panel abierto */
      if (ev.key === "Tab" && !cajon.hidden) {
        var focos = cajon.querySelectorAll("a, button");
        var primero = focos[0], ultimo = focos[focos.length - 1];
        if (ev.shiftKey && document.activeElement === primero) { ev.preventDefault(); ultimo.focus(); }
        else if (!ev.shiftKey && document.activeElement === ultimo) { ev.preventDefault(); primero.focus(); }
      }
    });
  }

  var usuario = document.getElementById("menu-usuario");
  if (!usuario || !L.cotizaciones) return;
  var cliente = L.cotizaciones.leerCliente() || {};
  var nombre = (cliente.nombre || "").trim();
  if (!nombre) return;
  var n = L.cotizaciones.leer().length;
  var fuerte = document.createElement("strong");
  fuerte.textContent = nombre;
  var detalle = document.createElement("span");
  detalle.textContent = n === 1 ? "1 cotización enviada" : n + " cotizaciones enviadas";
  usuario.appendChild(fuerte);
  usuario.appendChild(detalle);
})();
