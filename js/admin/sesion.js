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

  function pintarCabecera(activo) {
    var cab = document.getElementById("cabecera");
    cab.className = "admin-lateral";
    cab.textContent = "";
    document.body.classList.add("admin-app");

    /* Logo construido con nodos, sin innerHTML */
    var logo = document.createElement("a");
    logo.className = "logo";
    logo.href = "dashboard.html";
    var acento = document.createElement("span");
    acento.textContent = "Art";
    var sufijo = document.createElement("small");
    sufijo.textContent = "Admin";
    logo.appendChild(document.createTextNode("Loo"));
    logo.appendChild(acento);
    logo.appendChild(document.createTextNode(" "));
    logo.appendChild(sufijo);
    cab.appendChild(logo);

    var nav = document.createElement("nav");
    nav.setAttribute("aria-label", "Secciones del panel");
    var ul = document.createElement("ul");
    ul.className = "admin-nav";
    SECCIONES.forEach(function (s) {
      if (!puede(s.id)) return;
      var li = document.createElement("li");
      if (s.exclusiva) li.className = "admin-nav__exclusiva";
      var a = document.createElement("a");
      a.className = "chip" + (s.id === activo ? " chip--activo" : "");
      a.href = s.id + ".html";
      a.appendChild(icono(s.id));
      a.appendChild(document.createTextNode(s.nombre));
      if (s.id === activo) a.setAttribute("aria-current", "page");
      li.appendChild(a);
      ul.appendChild(li);
    });
    nav.appendChild(ul);
    cab.appendChild(nav);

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
    cab.appendChild(acciones);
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
