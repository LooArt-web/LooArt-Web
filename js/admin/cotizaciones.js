/* Panel: lista de cotizaciones, filtros, estados y detalle (datos del servidor) */
window.LooArt.admin.alEntrar("cotizaciones", function () {
  var datos = window.LooArt;
  var panel = datos.panel;
  var precios = datos.precios;

  var filtros = { estado: "todas", texto: "", producto: "", desde: "", hasta: "" };
  var lista = [];

  function $(id) { return document.getElementById(id); }

  function crear(etiqueta, clase, texto) {
    var el = document.createElement(etiqueta);
    if (clase) el.className = clase;
    if (texto !== undefined && texto !== null && texto !== "") el.textContent = texto;
    return el;
  }

  /* ---------- Saneado antes de usar datos del comprador en enlaces ----------
     Los textos se pintan con textContent; esto cubre href, donde un dato manipulado
     podría colar un esquema como javascript:. */
  function celularSeguro(t) { var d = String(t || "").replace(/\D/g, ""); return d.length === 10 ? d : null; }
  function correoSeguro(t) { return typeof t === "string" && /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/i.test(t) ? t : null; }
  function rutaPropia(u) { return typeof u === "string" && /^\/api\/[a-z0-9/_-]+$/i.test(u) ? u : null; }

  function fechaLocal(iso) { return String(iso).slice(0, 10); }

  function fechaHora(iso) {
    return new Intl.DateTimeFormat("es-MX", { dateStyle: "medium", timeStyle: "short" }).format(new Date(iso));
  }

  function normalizar(t) {
    return String(t).normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  }

  function insignia(estado) {
    return crear("span", "insignia insignia--" + estado, panel.nombreEstado(estado));
  }

  function avisar(texto) {
    var a = $("aviso");
    a.textContent = texto;
    a.hidden = !texto;
  }

  /* ---------- Datos y filtros ---------- */
  function cargar() {
    return panel.cotizaciones().then(function (l) {
      lista = l;
      llenarProductos();
      pintar();
    }, function (e) { avisar(e.message); });
  }

  function coincide(c, ignorarEstado) {
    if (!ignorarEstado && filtros.estado !== "todas" && c.estado !== filtros.estado) return false;
    var dia = fechaLocal(c.emision);
    if (filtros.desde && dia < filtros.desde) return false;
    if (filtros.hasta && dia > filtros.hasta) return false;
    if (filtros.producto && !c.items.some(function (i) { return i.nombre === filtros.producto; })) return false;
    if (filtros.texto) {
      var pajar = normalizar([c.folio, c.cliente.nombre, c.cliente.celular, c.cliente.correo].join(" "));
      if (pajar.indexOf(normalizar(filtros.texto.trim())) === -1) return false;
    }
    return true;
  }

  function llenarProductos() {
    var nombres = [];
    lista.forEach(function (c) {
      c.items.forEach(function (i) { if (nombres.indexOf(i.nombre) === -1) nombres.push(i.nombre); });
    });
    nombres.sort();
    var sel = $("producto");
    sel.textContent = "";
    var todos = crear("option", "", "Todos");
    todos.value = "";
    sel.appendChild(todos);
    nombres.forEach(function (n) {
      var o = crear("option", "", n);
      o.value = n;
      sel.appendChild(o);
    });
    sel.value = nombres.indexOf(filtros.producto) === -1 ? "" : filtros.producto;
    filtros.producto = sel.value;
  }

  /* ---------- Cambio de estado (solo los permitidos; el servidor lo vuelve a revisar) ---------- */
  function selectorEstado(c, id) {
    var sel = document.createElement("select");
    if (id) sel.id = id;
    sel.setAttribute("aria-label", "Estado de la cotización " + c.folio);
    [c.estado].concat(panel.SIGUIENTES[c.estado] || []).forEach(function (e) {
      var o = crear("option", "", panel.nombreEstado(e));
      o.value = e;
      sel.appendChild(o);
    });
    sel.value = c.estado;
    sel.disabled = !(panel.SIGUIENTES[c.estado] || []).length;
    sel.addEventListener("change", function () {
      var nuevo = sel.value;
      var motivo = null;
      if (nuevo === "cancelada") {
        motivo = window.prompt("Motivo de la cancelación (por ejemplo: el cliente desistió):", "");
        if (!motivo || motivo.trim().length < 3) { sel.value = c.estado; return; }
      }
      sel.disabled = true;
      panel.cambiarEstado(c.id, nuevo, motivo && motivo.trim()).then(function () {
        avisar("La cotización " + c.folio + " ahora está: " + panel.nombreEstado(nuevo) + ".");
        return cargar().then(function () {
          if (ventana.open) abrirDetalle(c.id);
        });
      }, function (e) {
        sel.value = c.estado;
        sel.disabled = false;
        avisar(e.message);
      });
    });
    return sel;
  }

  /* ---------- Pintar ---------- */
  function pintarChips() {
    var cont = $("chips");
    cont.textContent = "";
    [{ id: "todas", nombre: "Todas" }].concat(panel.ESTADOS).forEach(function (op) {
      var n = lista.filter(function (c) { return coincide(c, true) && (op.id === "todas" || c.estado === op.id); }).length;
      var b = crear("button", "chip", op.nombre);
      b.type = "button";
      b.setAttribute("aria-pressed", String(filtros.estado === op.id));
      b.appendChild(crear("span", "", "(" + n + ")"));
      b.addEventListener("click", function () { filtros.estado = op.id; pintar(); });
      cont.appendChild(b);
    });
  }

  function celda(etiqueta, contenido, clase) {
    var td = crear("td", clase || "");
    td.setAttribute("data-etiqueta", etiqueta);
    if (typeof contenido === "string") td.textContent = contenido;
    else td.appendChild(contenido);
    return td;
  }

  function crearFila(c) {
    var tr = document.createElement("tr");
    var ver = crear("button", "enlace-folio", c.folio);
    ver.type = "button";
    ver.setAttribute("aria-label", "Ver detalle de la cotización " + c.folio);
    ver.addEventListener("click", function () { abrirDetalle(c.id); });
    tr.appendChild(celda("Folio", ver));
    tr.appendChild(celda("Fecha", panel.formatoFecha(c.emision)));
    tr.appendChild(celda("Cliente", c.cliente.nombre));
    tr.appendChild(celda("Productos", c.items.map(function (i) { return i.nombre + " ×" + i.cantidad; }).join(", ")));
    tr.appendChild(celda("Total", precios.formato(c.total), "num"));
    tr.appendChild(celda("Estado", selectorEstado(c)));
    return tr;
  }

  function pintar() {
    var visibles = lista.filter(function (c) { return coincide(c, false); });
    pintarChips();
    var filas = $("filas");
    filas.textContent = "";
    visibles.forEach(function (c) { filas.appendChild(crearFila(c)); });
    var hay = visibles.length > 0;
    $("tabla-envoltura").hidden = !hay;
    $("vacio").hidden = hay;
    $("cuenta").textContent = hay
      ? (visibles.length === 1 ? "1 cotización" : visibles.length + " cotizaciones") + " de " + lista.length
      : "";
    if (!hay) {
      $("vacio-texto").textContent = lista.length
        ? "Ninguna cotización coincide con los filtros. Prueba limpiándolos."
        : "Aún no hay cotizaciones. Aparecerán aquí cuando un cliente genere su folio.";
    }
  }

  /* ---------- Detalle ---------- */
  var ventana = $("detalle");

  function lista2(dl, pares) {
    pares.forEach(function (p) {
      if (!p[1]) return;
      dl.appendChild(crear("dt", "", p[0]));
      var dd = document.createElement("dd");
      if (typeof p[1] === "string") dd.textContent = p[1]; else dd.appendChild(p[1]);
      dl.appendChild(dd);
    });
  }

  function enlace(texto, href, nueva) {
    if (!href) return crear("span", "", texto);
    var a = crear("a", "", texto);
    a.href = href;
    if (nueva) { a.target = "_blank"; a.rel = "noopener noreferrer"; }
    return a;
  }

  function pintarDetalle(c) {
    var cuerpo = crear("div", "ventana__cuerpo");

    var cab = crear("div", "ventana__cabecera");
    var h = crear("h2", "", c.folio);
    h.id = "detalle-titulo";
    cab.appendChild(h);
    cab.appendChild(insignia(c.estado));
    cuerpo.appendChild(cab);

    if (c.preciosDeEjemplo) cuerpo.appendChild(crear("p", "aviso-admin", "Esta cotización usa productos de demostración ([Prueba])."));

    /* Cotización */
    var b1 = crear("div", "ventana__bloque");
    b1.appendChild(crear("h3", "", "Cotización"));
    var dl1 = crear("dl", "datos-lista");
    var acciones = crear("span", "");
    var pdf = rutaPropia(c.pdf);
    if (pdf) acciones.appendChild(enlace("Descargar PDF", pdf, true));
    if (c.enlacePublico && /^https?:\/\//.test(c.enlacePublico)) {
      acciones.appendChild(document.createTextNode(" · "));
      acciones.appendChild(enlace("Ver como el cliente", c.enlacePublico, true));
    }
    lista2(dl1, [["Emitida", fechaHora(c.emision)], ["Vence", panel.formatoFecha(c.vence)], ["Documentos", acciones]]);
    b1.appendChild(dl1);
    var campo = crear("div", "campo");
    var et = crear("label", "", "Estado");
    et.setAttribute("for", "detalle-estado");
    campo.appendChild(et);
    campo.appendChild(selectorEstado(c, "detalle-estado"));
    b1.appendChild(campo);
    cuerpo.appendChild(b1);

    /* Cliente */
    var b2 = crear("div", "ventana__bloque");
    b2.appendChild(crear("h3", "", "Cliente"));
    var dl2 = crear("dl", "datos-lista");
    var celular = celularSeguro(c.cliente.celular);
    var correo = correoSeguro(c.cliente.correo);
    lista2(dl2, [
      ["Nombre", c.cliente.nombre],
      ["Celular", enlace(String(c.cliente.celular || "") + (celular ? " (abrir WhatsApp)" : ""), celular ? "https://wa.me/52" + celular : null, true)],
      ["Correo", enlace(String(c.cliente.correo || ""), correo ? "mailto:" + correo : null)],
      ["Código postal", c.cliente.cp]
    ]);
    b2.appendChild(dl2);
    cuerpo.appendChild(b2);

    /* Productos */
    var b3 = crear("div", "ventana__bloque");
    b3.appendChild(crear("h3", "", "Productos"));
    c.items.forEach(function (it) {
      var d = crear("div", "detalle-item");
      var linea = crear("div", "ventana__cabecera");
      linea.appendChild(crear("strong", "", it.nombre + " × " + it.cantidad));
      linea.appendChild(crear("span", "", precios.formato(it.subtotal)));
      d.appendChild(linea);
      d.appendChild(crear("p", "ayuda", precios.formato(it.precioUnitario) + " c/u"));
      var dl = crear("dl", "datos-lista");
      lista2(dl, [
        ["Presentación", it.presentacion],
        ["Color", it.color],
        ["Temática", it.tematica],
        ["Texto", it.texto],
        ["Idea", it.descripcion],
        ["Colocación", (it.imagen || it.texto) && it.diseno && datos.vistaPrevia ? datos.vistaPrevia.describirDiseno(it.diseno) : ""]
      ]);
      d.appendChild(dl);
      var src = it.imagen ? rutaPropia(it.imagen.url) : null;
      if (src) {
        var img = document.createElement("img");
        img.src = src;
        img.alt = "Imagen de referencia: " + it.imagen.nombre;
        img.loading = "lazy";
        d.appendChild(img);
        d.appendChild(enlace("Abrir imagen (" + it.imagen.nombre + ")", src, true));
      }
      b3.appendChild(d);
    });

    /* Envío: se acuerda por WhatsApp y recalcula el total en el servidor */
    var tot = crear("dl", "datos-lista");
    lista2(tot, [
      ["Subtotal", precios.formato(c.subtotal)],
      ["Envío", c.costoEntrega === null ? "Sin definir (se acuerda por WhatsApp)" : precios.formato(c.costoEntrega)],
      ["Total", precios.formato(c.total)]
    ]);
    b3.appendChild(tot);
    if ((panel.SIGUIENTES[c.estado] || []).length) {
      var envio = crear("form", "formulario-admin");
      envio.noValidate = true;
      var ce = crear("div", "campo");
      var le = crear("label", "", "Costo de envío (MXN)");
      le.setAttribute("for", "costo-entrega");
      var ie = document.createElement("input");
      ie.id = "costo-entrega";
      ie.inputMode = "decimal";
      ie.placeholder = "Ej. 150.00 (vacío = sin definir)";
      ie.value = c.costoEntrega === null ? "" : c.costoEntrega.toFixed(2);
      ce.appendChild(le);
      ce.appendChild(ie);
      var be = crear("button", "btn btn--secundario btn--chico", "Guardar envío");
      be.type = "submit";
      envio.appendChild(ce);
      envio.appendChild(be);
      envio.addEventListener("submit", function (e) {
        e.preventDefault();
        var valor = ie.value.trim().replace(",", ".");
        be.disabled = true;
        panel.cambiarEntrega(c.id, valor).then(function () {
          avisar("Se guardó el costo de envío de " + c.folio + ".");
          return cargar().then(function () { abrirDetalle(c.id); });
        }, function (err) { avisar(err.message); be.disabled = false; });
      });
      b3.appendChild(envio);
    }
    cuerpo.appendChild(b3);

    /* Historial de estados */
    if (c.historial && c.historial.length) {
      var b4 = crear("div", "ventana__bloque");
      b4.appendChild(crear("h3", "", "Historial de estados"));
      var h4 = crear("ul", "historial");
      c.historial.slice().reverse().forEach(function (e) {
        h4.appendChild(crear("li", "", panel.nombreEstado(e.estado) + " · " + fechaHora(e.fecha) +
          (e.usuario ? " · " + e.usuario : "") + (e.observacion ? " · " + e.observacion : "")));
      });
      b4.appendChild(h4);
      cuerpo.appendChild(b4);
    }

    /* Pie */
    var pie = crear("div", "ventana__pie");
    var eliminar = crear("button", "btn btn--peligro btn--chico", "Eliminar cotización");
    eliminar.type = "button";
    eliminar.addEventListener("click", function () {
      if (!window.confirm("¿Eliminar la cotización " + c.folio + " y los datos del cliente? Esta acción no se puede deshacer.")) return;
      eliminar.disabled = true;
      panel.eliminar(c.id).then(function () {
        ventana.close();
        avisar("Se eliminó la cotización " + c.folio + ".");
        cargar();
      }, function (err) { avisar(err.message); eliminar.disabled = false; });
    });
    var cerrar = crear("button", "btn btn--secundario btn--chico", "Cerrar");
    cerrar.type = "button";
    cerrar.addEventListener("click", function () { ventana.close(); });
    pie.appendChild(eliminar);
    pie.appendChild(cerrar);
    cuerpo.appendChild(pie);

    ventana.textContent = "";
    ventana.appendChild(cuerpo);
  }

  function abrirDetalle(id) {
    panel.detalle(id).then(function (c) {
      pintarDetalle(c);
      if (!ventana.open) ventana.showModal();
    }, function (e) { avisar(e.message); });
  }

  /* ---------- Filtros ---------- */
  $("filtros").addEventListener("submit", function (e) { e.preventDefault(); });
  $("texto").addEventListener("input", function () { filtros.texto = this.value; pintar(); });
  $("producto").addEventListener("change", function () { filtros.producto = this.value; pintar(); });
  $("desde").addEventListener("change", function () { filtros.desde = this.value; pintar(); });
  $("hasta").addEventListener("change", function () { filtros.hasta = this.value; pintar(); });
  $("limpiar").addEventListener("click", function () {
    filtros = { estado: "todas", texto: "", producto: "", desde: "", hasta: "" };
    $("texto").value = "";
    $("producto").value = "";
    $("desde").value = "";
    $("hasta").value = "";
    pintar();
  });
  /* Ya no hay cotizaciones de ejemplo locales: los datos vienen del servidor */
  ["cargar-ejemplos", "borrar-ejemplos"].forEach(function (id) { if ($(id)) $(id).hidden = true; });

  /* Enlaces desde el resumen: ?estado=nueva filtra, ?folio=... abre el detalle */
  var params = new URLSearchParams(window.location.search);
  var estadoParam = params.get("estado");
  if (panel.ESTADOS.some(function (e) { return e.id === estadoParam; })) filtros.estado = estadoParam;
  var folioParam = params.get("folio");

  cargar().then(function () {
    var c = folioParam && lista.filter(function (x) { return x.folio === folioParam; })[0];
    if (c) abrirDetalle(c.id);
  });
});
