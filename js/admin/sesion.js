/*
 * Sesión, roles y menú compartido del panel (fase 5).
 *
 * La sesión vive en el servidor: una cookie HttpOnly que este código no puede
 * leer (ni un script inyectado). Aquí solo se guarda en memoria el usuario y el
 * token CSRF que devuelve GET /api/admin/sesion; todo cambio lo manda en
 * X-CSRF-Token. Ocultar una sección no es seguridad: el servidor revisa la
 * sesión y el rol en cada petición.
 *
 * Roles (P3, 28-nov-2026): Administrador y Superusuario tienen los mismos
 * permisos (cotizaciones, productos, usuarios); el Superusuario además ve
 * "Soporte técnico" para el mantenimiento del sitio.
 *
 * Uso en cada página:  LooArt.admin.alEntrar("cotizaciones", function (usuario) { … });
 */
window.LooArt = window.LooArt || {};

window.LooArt.admin = (function () {
  var L = window.LooArt;
  var ROLES = {
    ADMINISTRADOR: { nombre: "Administrador" },
    SUPERUSUARIO: { nombre: "Soporte técnico" }
  };
  var SECCIONES = [
    { id: "dashboard", nombre: "Resumen", roles: ["ADMINISTRADOR", "SUPERUSUARIO"] },
    { id: "cotizaciones", nombre: "Cotizaciones", roles: ["ADMINISTRADOR", "SUPERUSUARIO"] },
    { id: "reportes", nombre: "Reportes", roles: ["ADMINISTRADOR", "SUPERUSUARIO"] },
    { id: "productos", nombre: "Productos", roles: ["ADMINISTRADOR", "SUPERUSUARIO"] },
    { id: "usuarios", nombre: "Usuarios", roles: ["ADMINISTRADOR", "SUPERUSUARIO"] },
    { id: "soporte", nombre: "Soporte técnico", roles: ["SUPERUSUARIO"], exclusiva: true }
  ];

  var actual = null;   /* { id, usuario, nombre, correo, rol, debeCambiarClave } */
  var csrf = null;

  /* ---------- Peticiones a /api/admin ---------- */
  function irAlAcceso() {
    window.location.replace("index.html");
  }

  /*
   * pedir("/cotizaciones") → JSON. Para JSON manda `datos`; para archivos, `forma`.
   * 401 → vuelve al acceso; 403 CAMBIO_DE_CLAVE_REQUERIDO → pide cambiar la contraseña.
   */
  function pedir(ruta, opciones) {
    opciones = opciones || {};
    var metodo = opciones.metodo || "GET";
    var cabeceras = {};
    var cuerpo;
    if (opciones.datos !== undefined) {
      cabeceras["Content-Type"] = "application/json";
      cuerpo = JSON.stringify(opciones.datos);
    } else if (opciones.forma) {
      cuerpo = opciones.forma;
    }
    if (metodo !== "GET" && csrf) cabeceras["X-CSRF-Token"] = csrf;
    return L.api.pedir("/admin" + ruta, {
      method: metodo,
      headers: cabeceras,
      body: cuerpo,
      credentials: "same-origin"
    }, opciones.como).then(null, function (error) {
      if (error.estado === 401 && ruta !== "/sesion") irAlAcceso();
      if (error.codigo === "CAMBIO_DE_CLAVE_REQUERIDO") abrirCambioClave(true);
      throw error;
    });
  }

  /* Pide 204: no hay cuerpo que leer */
  function pedirSinRespuesta(ruta, opciones) {
    return pedir(ruta, Object.assign({}, opciones, { como: "vacio" }));
  }

  function cargarSesion() {
    return L.api.pedir("/admin/sesion", { credentials: "same-origin" }).then(function (s) {
      actual = s.usuario;
      csrf = s.csrf;
      return actual;
    });
  }

  function entrar(usuario, contrasena) {
    return L.api.pedir("/admin/sesion", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ usuario: usuario, contrasena: contrasena }),
      credentials: "same-origin"
    }).then(function (s) {
      actual = s.usuario;
      csrf = s.csrf;
      return actual;
    });
  }

  function salir() {
    pedirSinRespuesta("/sesion", { metodo: "DELETE" }).then(null, function () {}).then(irAlAcceso);
  }

  function cambiarMiClave(actualClave, nueva) {
    return pedirSinRespuesta("/sesion/contrasena", { metodo: "PUT", datos: { actual: actualClave, nueva: nueva } })
      .then(function () { if (actual) actual.debeCambiarClave = false; });
  }

  function puede(seccion) {
    var s = SECCIONES.filter(function (x) { return x.id === seccion; })[0];
    return !!(actual && s && s.roles.indexOf(actual.rol) !== -1);
  }

  /*
   * Arranque de cada página: sin sesión → acceso; sin permiso → resumen;
   * con contraseña temporal → primero hay que cambiarla.
   */
  function alEntrar(seccion, inicio) {
    cargarSesion().then(function (u) {
      if (!puede(seccion)) { window.location.replace("dashboard.html"); return; }
      pintarCabecera(seccion);
      var principal = document.getElementById("principal");
      if (principal) principal.hidden = false;
      if (u.debeCambiarClave) {
        abrirCambioClave(true).then(function () { inicio(u); });
        return;
      }
      inicio(u);
    }, function (error) {
      if (error.estado === 401) irAlAcceso();
      else mostrarFalla(error);
    });
  }

  function mostrarFalla(error) {
    var p = document.createElement("p");
    p.className = "aviso-admin";
    p.setAttribute("role", "alert");
    p.textContent = (error && error.message) || "No pudimos cargar el panel. Recarga la página.";
    document.body.insertBefore(p, document.body.firstChild);
  }

  /* ---------- Cambiar mi contraseña (obligatorio con contraseña temporal) ---------- */
  var ventanaClave = null;

  function campo(id, etiqueta, autocompletar) {
    var div = document.createElement("div");
    div.className = "campo";
    var l = document.createElement("label");
    l.setAttribute("for", id);
    l.textContent = etiqueta;
    var i = document.createElement("input");
    i.id = id;
    i.type = "password";
    i.autocomplete = autocompletar;
    i.maxLength = 128;
    div.appendChild(l);
    div.appendChild(i);
    return div;
  }

  function abrirCambioClave(obligatorio) {
    return new Promise(function (resolver) {
      if (ventanaClave && ventanaClave.open) return;
      ventanaClave = document.createElement("dialog");
      ventanaClave.className = "ventana";
      ventanaClave.setAttribute("aria-labelledby", "titulo-mi-clave");
      var forma = document.createElement("form");
      forma.className = "ventana__cuerpo formulario-admin";
      forma.noValidate = true;
      var h = document.createElement("h2");
      h.id = "titulo-mi-clave";
      h.textContent = obligatorio ? "Crea tu contraseña" : "Cambiar mi contraseña";
      var ayuda = document.createElement("p");
      ayuda.className = "ayuda";
      ayuda.textContent = obligatorio
        ? "Entraste con una contraseña temporal. Antes de continuar, crea una propia de al menos 12 caracteres (puede ser una frase)."
        : "Mínimo 12 caracteres. Una frase de varias palabras es fácil de recordar y difícil de adivinar.";
      var error = document.createElement("p");
      error.className = "error";
      error.setAttribute("role", "alert");
      error.hidden = true;
      var pie = document.createElement("div");
      pie.className = "ventana__pie";
      if (!obligatorio) {
        var cancelar = document.createElement("button");
        cancelar.type = "button";
        cancelar.className = "btn btn--secundario btn--chico";
        cancelar.textContent = "Cancelar";
        cancelar.addEventListener("click", function () { ventanaClave.close(); });
        pie.appendChild(cancelar);
      }
      var guardar = document.createElement("button");
      guardar.type = "submit";
      guardar.className = "btn btn--chico";
      guardar.textContent = "Guardar contraseña";
      pie.appendChild(guardar);

      forma.appendChild(h);
      forma.appendChild(ayuda);
      forma.appendChild(campo("mi-clave-actual", obligatorio ? "Contraseña temporal" : "Contraseña actual", "current-password"));
      forma.appendChild(campo("mi-clave-nueva", "Contraseña nueva", "new-password"));
      forma.appendChild(campo("mi-clave-repetir", "Repite la contraseña nueva", "new-password"));
      forma.appendChild(error);
      forma.appendChild(pie);
      ventanaClave.appendChild(forma);
      document.body.appendChild(ventanaClave);

      /* Con contraseña temporal no se puede cerrar con Esc */
      ventanaClave.addEventListener("cancel", function (e) { if (obligatorio) e.preventDefault(); });
      ventanaClave.addEventListener("close", function () { ventanaClave.remove(); });

      forma.addEventListener("submit", function (e) {
        e.preventDefault();
        var anterior = document.getElementById("mi-clave-actual").value;
        var nueva = document.getElementById("mi-clave-nueva").value;
        error.hidden = true;
        if (nueva !== document.getElementById("mi-clave-repetir").value) {
          error.textContent = "Las contraseñas nuevas no coinciden.";
          error.hidden = false;
          return;
        }
        guardar.disabled = true;
        cambiarMiClave(anterior, nueva).then(function () {
          ventanaClave.close();
          resolver();
        }, function (err) {
          error.textContent = err.message;
          error.hidden = false;
        }).then(function () { guardar.disabled = false; });
      });
      ventanaClave.showModal();
    });
  }

  /* ---------- Menú (barra superior en celular, lateral en escritorio) ---------- */
  var SVG = "http://www.w3.org/2000/svg";

  /* Iconos como datos (sin HTML): [etiqueta, atributos] */
  var ICONOS = {
    dashboard: [["path", { d: "M3 3h8v8H3zM13 3h8v5h-8zM13 10h8v11h-8zM3 13h8v8H3z" }]],
    cotizaciones: [["path", { d: "M6 3h9l4 4v14H6z" }], ["path", { d: "M14 3v5h5M9 13h6M9 17h6" }]],
    reportes: [["path", { d: "M4 20V4M4 20h16M8 16v-5M13 16V8M18 16v-3" }]],
    productos: [["path", { d: "M12 3l8 4.5v9L12 21l-8-4.5v-9zM4 7.5l8 4.5 8-4.5M12 12v9" }]],
    usuarios: [["circle", { cx: "9", cy: "8", r: "3.5" }], ["path", { d: "M2.5 20c.6-3.6 3.3-5.5 6.5-5.5s5.9 1.9 6.5 5.5M16 4.5a3.5 3.5 0 0 1 0 7M18 14.8c2 .7 3.2 2.5 3.5 5.2" }]],
    soporte: [
      ["circle", { cx: "12", cy: "12", r: "9" }],
      ["circle", { cx: "12", cy: "12", r: "4" }],
      ["path", { d: "M5.6 5.6l3.6 3.6M14.8 14.8l3.6 3.6M18.4 5.6l-3.6 3.6M9.2 14.8l-3.6 3.6" }]
    ]
  };

  function icono(nombre) {
    var svg = document.createElementNS(SVG, "svg");
    var base = { viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", "stroke-width": "1.8",
      "stroke-linecap": "round", "stroke-linejoin": "round", "aria-hidden": "true" };
    Object.keys(base).forEach(function (k) { svg.setAttribute(k, base[k]); });
    (ICONOS[nombre] || []).forEach(function (parte) {
      var e = document.createElementNS(SVG, parte[0]);
      Object.keys(parte[1]).forEach(function (k) { e.setAttribute(k, parte[1][k]); });
      svg.appendChild(e);
    });
    return svg;
  }

  /* SVG a partir de datos: [[etiqueta, atributos], ...] */
  function svgDe(atributos, partes) {
    var svg = document.createElementNS(SVG, "svg");
    Object.keys(atributos).forEach(function (k) { svg.setAttribute(k, atributos[k]); });
    partes.forEach(function (parte) {
      var e = document.createElementNS(SVG, parte[0]);
      Object.keys(parte[1]).forEach(function (k) { e.setAttribute(k, parte[1][k]); });
      svg.appendChild(e);
    });
    return svg;
  }

  /* Logo: paleta con pincel + "LooArt" + etiqueta "Admin" */
  function crearLogo() {
    var logo = document.createElement("a");
    logo.className = "logo logo--marca";
    logo.href = "dashboard.html";
    logo.setAttribute("aria-label", "LooArt Admin, ir al resumen");
    logo.appendChild(svgDe({ class: "logo__icono", viewBox: "0 0 48 48", "aria-hidden": "true", focusable: "false" }, [
      ["path", { d: "M23.5 4.5C12.7 4.5 4.5 12.8 4.5 23.2c0 10.2 7.8 18.3 17.4 18.3 2.6 0 4-1.6 4-3.5 0-2.3-1.9-2.9-1.9-5 0-1.9 1.5-3.3 3.6-3.3h4.6c5.6 0 9.8-4.3 9.8-9.8 0-8.6-8.2-15.4-18.5-15.4z", fill: "#F26B21" }],
      ["circle", { cx: "13.5", cy: "22", r: "3.1", fill: "#16151E" }], ["circle", { cx: "17.5", cy: "13.2", r: "3", fill: "#16151E" }],
      ["circle", { cx: "27", cy: "11", r: "3", fill: "#16151E" }], ["circle", { cx: "34.6", cy: "17.4", r: "2.7", fill: "#16151E" }],
      ["path", { d: "M45 9.5 31.2 27.3", stroke: "#FFFFFF", "stroke-width": "3.6", "stroke-linecap": "round" }],
      ["path", { d: "M30.3 26.4c-2.8-.5-5.2 1.4-5.6 4.3-.3 2.1-1.6 3.4-3.3 3.9 5 2 10.6-.2 11.5-5.4z", fill: "#FF9A4D" }]
    ]));
    var texto = document.createElement("strong");
    texto.className = "logo__texto";
    texto.appendChild(document.createTextNode("Loo"));
    var acento = document.createElement("em");
    acento.textContent = "Art";
    texto.appendChild(acento);
    logo.appendChild(texto);
    var sufijo = document.createElement("small");
    sufijo.className = "logo__admin";
    sufijo.textContent = "Admin";
    logo.appendChild(sufijo);
    return logo;
  }

  /* Lista de secciones según el rol; `clase` distingue menú lateral / barra de abajo / panel ☰ */
  function crearSecciones(activo, clase) {
    var ul = document.createElement("ul");
    ul.className = clase;
    SECCIONES.forEach(function (s) {
      if (!puede(s.id)) return;
      var li = document.createElement("li");
      if (s.exclusiva) li.className = "admin-nav__exclusiva";
      var a = document.createElement("a");
      a.className = "admin-enlace";
      a.href = s.id + ".html";
      a.appendChild(icono(s.id));
      var nombre = document.createElement("span");
      nombre.textContent = s.nombre;
      a.appendChild(nombre);
      if (s.id === activo) a.setAttribute("aria-current", "page");
      li.appendChild(a);
      ul.appendChild(li);
    });
    return ul;
  }

  /* Usuario + "Ver sitio" + "Cerrar sesión" */
  function crearAcciones() {
    var acciones = document.createElement("div");
    acciones.className = "admin-acciones";
    var quien = document.createElement("p");
    quien.className = "admin-usuario";
    var nombre = document.createElement("strong");
    nombre.textContent = actual ? actual.nombre : "";
    var etiquetaRol = document.createElement("span");
    etiquetaRol.textContent = actual && ROLES[actual.rol] ? ROLES[actual.rol].nombre : "";
    quien.appendChild(nombre);
    quien.appendChild(etiquetaRol);
    var sitio = document.createElement("a");
    sitio.className = "chip";
    sitio.href = "../index.html";
    sitio.textContent = "Ver sitio";
    var clave = document.createElement("button");
    clave.className = "chip";
    clave.type = "button";
    clave.textContent = "Mi contraseña";
    clave.addEventListener("click", function () { abrirCambioClave(false); });
    var boton = document.createElement("button");
    boton.className = "chip";
    boton.type = "button";
    boton.textContent = "Cerrar sesión";
    boton.addEventListener("click", salir);
    acciones.appendChild(quien);
    acciones.appendChild(sitio);
    acciones.appendChild(clave);
    acciones.appendChild(boton);
    return acciones;
  }

  function botonIcono(clase, etiqueta, d) {
    var b = document.createElement("button");
    b.type = "button";
    b.className = clase;
    b.setAttribute("aria-label", etiqueta);
    b.appendChild(svgDe({ viewBox: "0 0 24 24", "aria-hidden": "true" },
      [["path", { d: d, stroke: "currentColor", "stroke-width": "2.2", "stroke-linecap": "round", fill: "none" }]]));
    return b;
  }

  /*
   * Menú del panel (mismo estilo que el sitio del cliente):
   *  - Escritorio: menú lateral oscuro con logo, secciones y acciones.
   *  - Celular: barra superior (☰ · logo · salir), barra de secciones abajo
   *    y panel ☰ con secciones, usuario, "Ver sitio" y "Cerrar sesión".
   */
  function pintarCabecera(activo) {
    var cab = document.getElementById("cabecera");
    cab.className = "admin-lateral";
    cab.textContent = "";
    document.body.classList.add("admin-app");

    var abrir = botonIcono("admin-lateral__hamburguesa", "Abrir menú", "M4 6.5h16M4 12h16M4 17.5h16");
    abrir.setAttribute("aria-expanded", "false");
    abrir.setAttribute("aria-controls", "cajon-admin");
    cab.appendChild(abrir);
    cab.appendChild(crearLogo());

    var salirRapido = botonIcono("admin-lateral__salir", "Cerrar sesión", "M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3M10 16l-4-4 4-4M6 12h10");
    salirRapido.addEventListener("click", salir);
    cab.appendChild(salirRapido);

    var nav = document.createElement("nav");
    nav.className = "admin-lateral__nav";
    nav.setAttribute("aria-label", "Secciones del panel");
    nav.appendChild(crearSecciones(activo, "admin-nav"));
    cab.appendChild(nav);
    cab.appendChild(crearAcciones());

    /* Panel ☰ del celular */
    var cajon = document.createElement("div");
    cajon.className = "cajon cajon--admin";
    cajon.id = "cajon-admin";
    cajon.hidden = true;
    var panel = document.createElement("div");
    panel.className = "cajon__panel";
    panel.setAttribute("role", "dialog");
    panel.setAttribute("aria-modal", "true");
    panel.setAttribute("aria-label", "Menú del panel");
    var cabCajon = document.createElement("div");
    cabCajon.className = "cajon__cabecera";
    cabCajon.appendChild(crearLogo());
    var cerrar = botonIcono("cajon__cerrar", "Cerrar menú", "M6 6l12 12M18 6 6 18");
    cabCajon.appendChild(cerrar);
    panel.appendChild(cabCajon);
    var navCajon = document.createElement("nav");
    navCajon.setAttribute("aria-label", "Secciones");
    navCajon.appendChild(crearSecciones(activo, "cajon__nav"));
    panel.appendChild(navCajon);
    panel.appendChild(crearAcciones());
    cajon.appendChild(panel);
    cab.appendChild(cajon);

    function mostrar(si) {
      cajon.hidden = !si;
      abrir.setAttribute("aria-expanded", String(si));
      document.body.classList.toggle("sin-scroll", si);
      if (si) cerrar.focus(); else abrir.focus();
    }
    abrir.addEventListener("click", function () { mostrar(true); });
    cerrar.addEventListener("click", function () { mostrar(false); });
    cajon.addEventListener("click", function (ev) { if (ev.target === cajon) mostrar(false); });
    document.addEventListener("keydown", function (ev) {
      /* Un diálogo abierto (p. ej. "Mi contraseña") maneja sus propias teclas */
      if (cajon.hidden || (ev.target.closest && ev.target.closest("dialog"))) return;
      if (ev.key === "Escape") mostrar(false);
      if (ev.key === "Tab") {
        var focos = panel.querySelectorAll("a, button");
        var primero = focos[0], ultimo = focos[focos.length - 1];
        if (ev.shiftKey && document.activeElement === primero) { ev.preventDefault(); ultimo.focus(); }
        else if (!ev.shiftKey && document.activeElement === ultimo) { ev.preventDefault(); primero.focus(); }
      }
    });
  }

  return {
    ROLES: ROLES,
    alEntrar: alEntrar,
    cargarSesion: cargarSesion,
    entrar: entrar,
    salir: salir,
    cambiarMiClave: cambiarMiClave,
    abrirCambioClave: abrirCambioClave,
    usuario: function () { return actual; },
    puede: puede,
    pedir: pedir,
    pedirSinRespuesta: pedirSinRespuesta,
    pintarCabecera: pintarCabecera
  };
})();
