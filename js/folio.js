/*
 * Vista 4: Folio, mensaje de WhatsApp y PDF.
 *
 * La cotización vive en el servidor y se abre con su token (folio.html?t=…),
 * el mismo enlace que va en el mensaje de WhatsApp. Folio, precios y total los
 * calcula el servidor; el enlace de WhatsApp y el PDF también los arma él
 * (el número del negocio no está en el sitio).
 */
(function () {
  var L = window.LooArt;
  var api = L.api;
  var precios = L.precios;

  function $(id) { return document.getElementById(id); }

  function crear(etiqueta, clase, texto) {
    var el = document.createElement(etiqueta);
    if (clase) el.className = clase;
    if (texto) el.textContent = texto;
    return el;
  }

  /* El token se toma de ?t=; los enlaces viejos con ?folio= se buscan en este navegador */
  var params = new URLSearchParams(window.location.search);
  var token = params.get("t");
  if (!token && params.get("folio")) {
    var local = L.cotizaciones.buscar(params.get("folio"));
    token = local && local.token;
  }
  if (!token || !/^[A-Za-z0-9_-]{32}$/.test(token)) {
    $("no-encontrado").hidden = false;
    return;
  }
  var base = "/cotizaciones/" + token;

  function money(texto) { return precios.formato(Number(texto)); }

  /* "2026-11-28 13:40:05" o "2026-12-28" → 28 nov 2026 (fecha de México, sin corrimiento) */
  function fecha(texto) {
    var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(texto || "");
    if (!m) return "—";
    var d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12));
    return new Intl.DateTimeFormat("es-MX", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(d);
  }

  function especificaciones(r) {
    var lista = [];
    var p = r.personalizacion || {};
    if (r.variante && r.variante !== "Única") lista.push(["Presentación", r.variante]);
    if (p.color) lista.push(["Color", p.color]);
    if (p.tematica) lista.push(["Temática", p.tematica]);
    if (p.tema) lista.push(["Temática", "Libre: " + p.tema]);
    if (p.texto) lista.push(["Texto en el producto", p.texto]);
    if (p.descripcion) lista.push(["Idea", p.descripcion]);
    if (p.tieneImagen) lista.push(["Imagen de referencia", "incluida"]);
    if (p.diseno && (p.tieneImagen || p.texto) && L.vistaPrevia) {
      lista.push(["Colocación", L.vistaPrevia.describirDiseno(p.diseno)]);
    }
    return lista;
  }

  function pintar(c) {
    $("vista").hidden = false;
    document.title = "Cotización " + c.folio + " | LooArt";
    $("aviso-demo").hidden = !L.mapeo.esDemostracion(c.renglones.map(function (r) { return { nombre: r.producto }; }));
    $("folio").textContent = c.folio;
    $("emision").textContent = fecha(c.fechaEmision);
    $("vence").textContent = fecha(c.fechaVencimiento);
    $("cuantos").textContent = c.renglones.length;
    $("total").textContent = money(c.total);

    c.renglones.forEach(function (r) {
      var li = crear("li", "linea");
      var cab = crear("div", "linea__cabecera");
      cab.appendChild(crear("span", "", r.producto + " × " + r.cantidad));
      cab.appendChild(crear("span", "", money(r.subtotal)));
      li.appendChild(cab);
      li.appendChild(crear("p", "linea__detalle", money(r.precioUnitario) + " c/u"));
      var specs = especificaciones(r).map(function (e) { return e[0] + ": " + e[1]; }).join(" · ");
      if (specs) li.appendChild(crear("p", "linea__detalle", specs));
      $("lineas").appendChild(li);
    });
    $("titulo").focus();

    /* ---------- Copiar folio ---------- */
    $("copiar").addEventListener("click", function () {
      var aviso = $("estado-copia");
      function fallo() { aviso.textContent = "No se pudo copiar. Escríbelo a mano: " + c.folio; }
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(c.folio).then(function () {
          aviso.textContent = "Folio copiado: " + c.folio;
          $("copiar").textContent = "Folio copiado";
        }, fallo);
      } else {
        fallo();
      }
    });
  }

  /* ---------- WhatsApp: el servidor arma el texto y el enlace con el número del negocio ---------- */
  var whatsapp = $("whatsapp");
  whatsapp.setAttribute("aria-disabled", "true");
  whatsapp.addEventListener("click", function (e) {
    if (whatsapp.getAttribute("aria-disabled") === "true") e.preventDefault();
  });

  function prepararWhatsapp() {
    return api.pedir(base + "/mensaje-whatsapp").then(function (m) {
      if (!/^https:\/\/wa\.me\//.test(m.enlace)) throw new Error("Enlace inesperado");
      whatsapp.href = m.enlace;
      whatsapp.removeAttribute("aria-disabled");
    }, function () {
      $("error-acciones").textContent = "No pudimos preparar el mensaje de WhatsApp. Recarga la página para intentarlo de nuevo.";
      $("error-acciones").hidden = false;
    });
  }

  /* ---------- PDF generado por el servidor ---------- */
  $("pdf").addEventListener("click", function () {
    var boton = this;
    var texto = boton.textContent;
    boton.disabled = true;
    boton.textContent = "Preparando PDF…";
    $("error-acciones").hidden = true;
    api.pedir(base + "/pdf", {}, "blob").then(function (archivo) {
      var url = URL.createObjectURL(archivo);
      var a = crear("a");
      a.href = url;
      a.download = "Cotizacion-" + $("folio").textContent + ".pdf";
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(function () { URL.revokeObjectURL(url); }, 10000);
    }, function (error) {
      $("error-acciones").textContent = error.message;
      $("error-acciones").hidden = false;
    }).then(function () {
      boton.disabled = false;
      boton.textContent = texto;
    });
  });

  api.pedir(base).then(function (c) {
    pintar(c);
    return prepararWhatsapp();
  }, function (error) {
    if (error.estado === 404) {
      $("no-encontrado").hidden = false;
      return;
    }
    var aviso = $("no-encontrado");
    aviso.querySelector("h1").textContent = "No pudimos abrir tu cotización";
    aviso.querySelector("p").textContent = error.message + " Tu folio no se perdió: vuelve a abrir este enlace en unos minutos.";
    aviso.hidden = false;
  });
})();
