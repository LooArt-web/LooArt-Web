/*
 * Soporte técnico (solo rol SUPERUSUARIO): estado del servidor y la base de
 * datos, almacenamiento de este navegador y diagnóstico copiable.
 * Todo el contenido se arma con nodos DOM y textContent (sin innerHTML).
 */
window.LooArt.admin.alEntrar("soporte", function () {
  var L = window.LooArt;
  var admin = L.admin;

  function $(id) { return document.getElementById(id); }

  function crear(etiqueta, clase, texto) {
    var el = document.createElement(etiqueta);
    if (clase) el.className = clase;
    if (texto !== undefined && texto !== null && texto !== "") el.textContent = texto;
    return el;
  }

  var temporizadorAviso = null;
  function avisar(texto) {
    var a = $("aviso");
    a.textContent = texto;
    a.hidden = !texto;
    clearTimeout(temporizadorAviso);
    if (texto) temporizadorAviso = setTimeout(function () { a.hidden = true; }, 8000);
  }

  /* =========================================================
   * Almacenamiento
   * ======================================================= */
  var LIMITE = 5 * 1024 * 1024; /* aproximado: la mayoría de navegadores da ~5 MB por sitio */
  var SESION = "looart.admin.sesion";

  /* Qué es cada dato y qué se puede hacer con él */
  var DATOS = {
    "looart.cotizacion": { nombre: "Cotización en curso", accion: "Vaciar", confirmar: "¿Vaciar la cotización en curso de este navegador?" },
    "looart.cliente": { nombre: "Datos del cliente recordados", accion: "Borrar", confirmar: "¿Borrar los datos de contacto recordados del cliente?" },
    "looart.cotizaciones": { nombre: "Cotizaciones de la versión sin servidor", accion: "Borrar", confirmar: "¿Borrar las cotizaciones que quedaron en este navegador de la versión anterior? Las del servidor no se tocan." },
    "looart.catalogo": { nombre: "Catálogo de la versión sin servidor", accion: "Borrar", confirmar: "¿Borrar el catálogo que quedó en este navegador de la versión anterior? El del servidor no se toca." },
    "looart.usuarios": { nombre: "Usuarios de la versión sin servidor", accion: "Borrar", confirmar: "¿Borrar las cuentas que quedaron en este navegador de la versión anterior? Las cuentas reales viven en el servidor." }
  };

  function tamano(bytes) {
    if (bytes < 1024) return bytes + " B";
    if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + " KB";
    return (bytes / 1024 / 1024).toFixed(2) + " MB";
  }

  function clavesSitio() {
    var lista = [];
    try {
      for (var i = 0; i < localStorage.length; i++) {
        var k = localStorage.key(i);
        if (k && k.indexOf("looart.") === 0) {
          var v = localStorage.getItem(k) || "";
          lista.push({ clave: k, bytes: (k.length + v.length) * 2 }); /* UTF-16 */
        }
      }
    } catch (e) { /* sin acceso a localStorage */ }
    return lista.sort(function (a, b) { return b.bytes - a.bytes; });
  }

  function usoTotal() {
    var total = 0;
    try {
      for (var i = 0; i < localStorage.length; i++) {
        var k = localStorage.key(i) || "";
        total += (k.length + (localStorage.getItem(k) || "").length) * 2;
      }
    } catch (e) { /* sin acceso */ }
    return total;
  }

  function pintarAlmacen() {
    var total = usoTotal();
    var proporcion = Math.min(1, total / LIMITE);
    $("almacen-nota").textContent = "Usado: " + tamano(total) + " de unos 5 MB (" + Math.round(proporcion * 100) + "%).";

    var medidor = $("almacen-medidor");
    medidor.textContent = "";
    var pista = crear("div", "barra-h__pista");
    pista.setAttribute("role", "meter");
    pista.setAttribute("aria-label", "Espacio usado");
    pista.setAttribute("aria-valuemin", "0");
    pista.setAttribute("aria-valuemax", "100");
    pista.setAttribute("aria-valuenow", String(Math.round(proporcion * 100)));
    var relleno = crear("div", "barra-h__relleno" + (proporcion >= 0.9 ? " barra-h__relleno--alerta" : ""));
    relleno.style.width = Math.max(proporcion * 100, total ? 2 : 0) + "%";
    pista.appendChild(relleno);
    medidor.appendChild(pista);

    var lista = $("almacen");
    lista.textContent = "";
    var claves = clavesSitio();
    if (!claves.length) lista.appendChild(crear("li", "almacen__vacio", "No hay datos de LooArt guardados en este navegador."));

    claves.forEach(function (c) {
      var info = DATOS[c.clave] || { nombre: "Otro dato", accion: "Borrar", confirmar: "¿Borrar el dato “" + c.clave + "”?" };
      var li = crear("li", "almacen__fila");
      var texto = crear("div", "almacen__texto");
      texto.appendChild(crear("strong", "", info.nombre));
      texto.appendChild(crear("span", "", c.clave + " · " + tamano(c.bytes)));
      li.appendChild(texto);

      {
        var b = crear("button", "btn btn--secundario btn--chico", info.accion);
        b.type = "button";
        b.setAttribute("aria-label", info.accion + ": " + info.nombre);
        b.addEventListener("click", function () {
          if (!window.confirm(info.confirmar)) return;
          try { localStorage.removeItem(c.clave); } catch (e) { /* sin acceso */ }
          avisar("Listo: " + info.nombre.toLowerCase() + " (" + info.accion.toLowerCase() + ").");
          pintarAlmacen();
          revisar();
        });
        li.appendChild(b);
      }
      lista.appendChild(li);
    });
  }

  $("limpiar-cache").addEventListener("click", function () {
    var tareas = [];
    if (window.caches && caches.keys) {
      tareas.push(caches.keys().then(function (nombres) {
        return Promise.all(nombres.map(function (n) { return caches.delete(n); })).then(function () { return nombres.length; });
      }));
    } else {
      tareas.push(Promise.resolve(0));
    }
    if (navigator.serviceWorker && navigator.serviceWorker.getRegistrations) {
      tareas.push(navigator.serviceWorker.getRegistrations().then(function (regs) {
        return Promise.all(regs.map(function (r) { return r.unregister(); })).then(function () { return regs.length; });
      }));
    } else {
      tareas.push(Promise.resolve(0));
    }
    /* Datos temporales de la pestaña, excepto la sesión abierta */
    try {
      Object.keys(sessionStorage).forEach(function (k) { if (k !== SESION) sessionStorage.removeItem(k); });
    } catch (e) { /* sin acceso */ }

    Promise.all(tareas).then(function (r) {
      avisar("Caché limpia: " + r[0] + " almacenes de caché y " + r[1] + " service workers eliminados. Recarga las páginas abiertas del sitio para ver los archivos más recientes.");
      revisar();
    }, function () {
      avisar("El navegador no permitió limpiar la caché desde aquí. Usa “Borrar datos de navegación” en la configuración del navegador.");
    });
  });

  $("borrar-todo").addEventListener("click", function () {
    if (!window.confirm("¿Borrar todos los datos de LooArt en este navegador? Se eliminan la cotización en curso, los datos de cliente recordados y lo que quedó de la versión sin servidor. Nada del servidor se borra y tu sesión sigue abierta.")) return;
    clavesSitio().forEach(function (c) {
      try { localStorage.removeItem(c.clave); } catch (e) { /* sin acceso */ }
    });
    avisar("Se borraron los datos de LooArt de este navegador.");
    pintarAlmacen();
    revisar();
  });

  /* =========================================================
   * Diagnóstico: servidor (GET /api/admin/soporte) + este navegador
   * ======================================================= */
  var ESTADOS = {
    ok: { texto: "Correcto", clase: "insignia--aceptada" },
    revisar: { texto: "Revisar", clase: "insignia--pendiente" },
    error: { texto: "Error", clase: "insignia--cancelada" },
    info: { texto: "Información", clase: "insignia--atendida" }
  };
  var ultimo = [];

  function leerJSON(clave) {
    var crudo = localStorage.getItem(clave);
    if (crudo === null) return { existe: false };
    try { return { existe: true, valor: JSON.parse(crudo) }; } catch (e) { return { existe: true, danado: true }; }
  }

  function plural(n, uno, varios) { return n + " " + (n === 1 ? uno : varios); }

  function delServidor(s) {
    var r = [];
    r.push(["ok", "Servidor y base de datos", "Responden. Hora del servidor (Ciudad de México): " + s.horaServidor + "."]);
    r.push([s.entorno === "production" ? "ok" : "revisar", "Entorno", s.entorno === "production" ? "Producción." : "Entorno " + s.entorno + "."]);
    r.push(["info", "Almacén de archivos", ({ bd: "Fotos y PDF guardados en la base de datos.", r2: "Fotos y PDF en Cloudflare R2.", disco: "Fotos y PDF en el disco del servidor (se pierden al reiniciar en Render)." })[s.almacen] || s.almacen]);
    var v = s.migraciones.map(function (m) { return m.version; });
    r.push([v.length ? "ok" : "revisar", "Migraciones", v.length ? "Aplicadas: " + v.join(", ") + "." : "Sin registro de migraciones (base creada a mano o de pruebas)."]);
    var c = s.conteos;
    r.push(["info", "Datos", plural(c.cotizaciones, "cotización", "cotizaciones") + ", " +
      plural(c.productosActivos, "producto activo", "productos activos") + ", " +
      plural(c.usuarios, "usuario", "usuarios") + ", " + plural(c.sesionesAbiertas, "sesión abierta", "sesiones abiertas") + " y " +
      plural(c.archivos, "archivo", "archivos") + "."]);
    return r;
  }

  function delNavegador() {
    var r = [];
    var escribe = false;
    try { localStorage.setItem("looart.diagnostico", "1"); localStorage.removeItem("looart.diagnostico"); escribe = true; } catch (e) { escribe = false; }
    r.push(escribe
      ? ["ok", "Almacenamiento local", "Se puede leer y escribir (lo usa la cotización en curso del cliente)."]
      : ["error", "Almacenamiento local", "No se puede escribir. Puede estar lleno o bloqueado (modo privado)."]);
    var danados = clavesSitio().filter(function (c) { return leerJSON(c.clave).danado; });
    r.push(danados.length
      ? ["error", "Datos dañados", danados.map(function (c) { return c.clave; }).join(", ") + ". Bórralos en Almacenamiento."]
      : ["ok", "Datos guardados", "Todos los datos de este navegador se leen correctamente."]);
    var viejos = clavesSitio().filter(function (c) { return ["looart.cotizaciones", "looart.catalogo", "looart.usuarios"].indexOf(c.clave) !== -1; });
    if (viejos.length) r.push(["revisar", "Restos de la versión sin servidor", "Este navegador conserva datos antiguos que ya no se usan. Puedes borrarlos en Almacenamiento."]);
    r.push([navigator.onLine ? "ok" : "revisar", "Conexión", navigator.onLine ? "En línea." : "Sin conexión."]);
    r.push(["info", "Navegador", navigator.userAgent]);
    return r;
  }

  function pintarDiagnostico() {
    var ul = $("diagnostico");
    ul.textContent = "";
    ultimo.forEach(function (c) {
      var est = ESTADOS[c[0]];
      var li = crear("li", "diagnostico__fila");
      li.appendChild(crear("span", "insignia " + est.clase, est.texto));
      var t = crear("div", "diagnostico__texto");
      t.appendChild(crear("strong", "", c[1]));
      t.appendChild(crear("span", "", c[2]));
      li.appendChild(t);
      ul.appendChild(li);
    });
    var problemas = ultimo.filter(function (c) { return c[0] === "error" || c[0] === "revisar"; }).length;
    $("diagnostico-nota").textContent = (problemas ? problemas + (problemas === 1 ? " punto por revisar" : " puntos por revisar") : "Todo en orden") +
      ". Revisado a las " + new Date().toLocaleTimeString("es-MX", { hour: "2-digit", minute: "2-digit" });
  }

  function revisar() {
    $("diagnostico-nota").textContent = "Revisando…";
    return admin.pedir("/soporte").then(delServidor, function (error) {
      return [["error", "Servidor y base de datos", "No respondieron: " + error.message]];
    }).then(function (servidor) {
      ultimo = servidor.concat(delNavegador());
      pintarDiagnostico();
    });
  }

  $("revisar").addEventListener("click", function () { pintarAlmacen(); revisar().then(function () { avisar("Diagnóstico actualizado."); }); });

  $("copiar").addEventListener("click", function () {
    var texto = "Diagnóstico LooArt · " + new Date().toLocaleString("es-MX") + "\n" +
      ultimo.map(function (c) { return "[" + ESTADOS[c[0]].texto + "] " + c[1] + ": " + c[2]; }).join("\n");
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(texto).then(function () { avisar("Diagnóstico copiado."); },
        function () { avisar("No se pudo copiar automáticamente. Selecciona el texto y cópialo a mano."); });
    } else {
      avisar("Este navegador no permite copiar automáticamente.");
    }
  });

  pintarAlmacen();
  revisar();
});
