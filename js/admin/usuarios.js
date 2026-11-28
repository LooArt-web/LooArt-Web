/*
 * Usuarios del panel (Administrador y Soporte técnico): alta con contraseña
 * temporal, edición, activar/desactivar, desbloquear, nueva contraseña temporal
 * y eliminación. El servidor impide actuar sobre la propia cuenta.
 */
window.LooArt.admin.alEntrar("usuarios", function (yo) {
  var admin = window.LooArt.admin;
  var NOMBRE_ROL = { ADMINISTRADOR: "Administrador", SUPERUSUARIO: "Soporte técnico" };
  var MESES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
  var usuarios = [];
  var elegido = null;

  function $(id) { return document.getElementById(id); }

  function crear(etiqueta, clase, texto) {
    var el = document.createElement(etiqueta);
    if (clase) el.className = clase;
    if (texto) el.textContent = texto;
    return el;
  }

  function celda(etiqueta, contenido) {
    var td = crear("td");
    td.setAttribute("data-etiqueta", etiqueta);
    if (typeof contenido === "string") td.textContent = contenido;
    else td.appendChild(contenido);
    return td;
  }

  function boton(texto, etiqueta, accion) {
    var b = crear("button", "chip", texto);
    b.type = "button";
    b.setAttribute("aria-label", etiqueta);
    b.addEventListener("click", function () { accion(b); });
    return b;
  }

  /* "2026-11-28 10:05:00" (hora de la Ciudad de México) → "28 nov 2026, 10:05" */
  function fecha(texto) {
    var m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/.exec(texto || "");
    return m ? Number(m[3]) + " " + MESES[Number(m[2]) - 1] + " " + m[1] + ", " + m[4] + ":" + m[5] : "Nunca";
  }

  function avisar(texto) {
    var a = $("aviso");
    a.textContent = texto;
    a.hidden = !texto;
    $("error-general").hidden = true;
  }

  function fallo(texto) {
    var e = $("error-general");
    e.textContent = texto;
    e.hidden = false;
  }

  function errorEn(id, texto) {
    var e = $(id);
    e.textContent = texto || "";
    e.hidden = !texto;
  }

  function cargar() {
    return admin.pedir("/usuarios").then(function (r) {
      usuarios = r.datos;
      pintar();
    }, function (error) { fallo("No pudimos cargar los usuarios: " + error.message); });
  }

  /* Cambios de una cuenta: PATCH y recarga */
  function cambiar(u, datos, mensaje, b) {
    if (b) b.disabled = true;
    return admin.pedir("/usuarios/" + u.id, { metodo: "PATCH", datos: datos }).then(function () {
      avisar(mensaje);
      return cargar();
    }, function (error) {
      if (b) b.disabled = false;
      fallo(error.message);
    });
  }

  function pintar() {
    var cuerpo = $("usuarios");
    cuerpo.textContent = "";
    usuarios.forEach(function (u) {
      var propia = u.id === yo.id;
      var tr = crear("tr");

      var nombreUsuario = crear("span", "", u.usuario);
      if (propia) nombreUsuario.appendChild(crear("span", "etiqueta-chica", "Tu cuenta"));
      tr.appendChild(celda("Usuario", nombreUsuario));

      var contacto = crear("span");
      contacto.appendChild(crear("span", "", u.nombre));
      contacto.appendChild(crear("br"));
      contacto.appendChild(crear("span", "ayuda", u.correo));
      tr.appendChild(celda("Nombre y correo", contacto));
      tr.appendChild(celda("Rol", NOMBRE_ROL[u.rol] || u.rol));

      var estado = !u.activo ? "Desactivada" : u.bloqueado ? "Bloqueada temporalmente"
        : u.debeCambiarClave ? "Activa · debe cambiar su contraseña" : "Activa";
      tr.appendChild(celda("Estado", estado));
      tr.appendChild(celda("Último acceso", fecha(u.ultimoAcceso)));

      var acc = crear("div", "acciones");
      acc.appendChild(boton("Editar", "Editar " + u.usuario, function () { abrirEditar(u); }));
      if (u.bloqueado) {
        acc.appendChild(boton("Desbloquear", "Desbloquear " + u.usuario, function (b) {
          cambiar(u, { desbloquear: true }, "Desbloqueamos a “" + u.usuario + "”.", b);
        }));
      }
      if (!propia) {
        acc.appendChild(boton(u.activo ? "Desactivar" : "Activar", (u.activo ? "Desactivar " : "Activar ") + u.usuario, function (b) {
          if (u.activo && !window.confirm("¿Desactivar a “" + u.usuario + "”? Se cerrarán sus sesiones y no podrá entrar hasta que la actives.")) return;
          cambiar(u, { activo: !u.activo }, (u.activo ? "Desactivamos" : "Activamos") + " a “" + u.usuario + "”.", b);
        }));
        acc.appendChild(boton("Nueva contraseña", "Nueva contraseña temporal para " + u.usuario, function () { abrirTemporal(u); }));
        acc.appendChild(boton("Eliminar", "Eliminar " + u.usuario, function (b) {
          if (!window.confirm("¿Eliminar la cuenta “" + u.usuario + "”? No se puede deshacer. Si solo quieres impedir que entre, usa “Desactivar”.")) return;
          b.disabled = true;
          admin.pedir("/usuarios/" + u.id, { metodo: "DELETE", como: "vacio" }).then(function () {
            avisar("Eliminamos la cuenta “" + u.usuario + "”.");
            return cargar();
          }, function (error) { b.disabled = false; fallo(error.message); });
        }));
      }
      tr.appendChild(celda("Acciones", acc));
      cuerpo.appendChild(tr);
    });
  }

  /* ---------- Alta ---------- */
  $("alta").addEventListener("submit", function (e) {
    e.preventDefault();
    errorEn("error-alta", "");
    var datos = {
      usuario: $("nuevo-usuario").value.trim().toLowerCase(),
      nombre: $("nuevo-nombre").value.trim(),
      correo: $("nuevo-correo").value.trim(),
      rol: $("nuevo-rol").value,
      contrasenaTemporal: $("nueva-temporal").value
    };
    var falta = !/^[a-z0-9._-]{3,30}$/.test(datos.usuario) ? ["nuevo-usuario", "El usuario debe tener de 3 a 30 caracteres: letras sin acentos, números, punto, guion o guion bajo."]
      : datos.nombre.length < 2 ? ["nuevo-nombre", "Escribe el nombre de la persona."]
      : !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(datos.correo) ? ["nuevo-correo", "Escribe un correo válido."]
      : datos.contrasenaTemporal.length < 12 ? ["nueva-temporal", "La contraseña temporal debe tener al menos 12 caracteres."]
      : null;
    if (falta) { errorEn("error-alta", falta[1]); $(falta[0]).focus(); return; }

    $("agregar").disabled = true;
    admin.pedir("/usuarios", { metodo: "POST", datos: datos }).then(function () {
      $("alta").reset();
      avisar("Agregamos a “" + datos.usuario + "” como " + NOMBRE_ROL[datos.rol] + ". Comparte la contraseña temporal por un medio seguro.");
      return cargar();
    }, function (error) {
      errorEn("error-alta", error.message);
    }).then(function () { $("agregar").disabled = false; });
  });

  /* ---------- Editar ---------- */
  function abrirEditar(u) {
    elegido = u;
    errorEn("error-editar", "");
    $("titulo-editar").textContent = "Editar a " + u.usuario;
    $("editar-nombre").value = u.nombre;
    $("editar-correo").value = u.correo;
    $("editar-rol").value = u.rol;
    /* El servidor no deja cambiar el rol propio: así nadie se queda sin acceso por error */
    $("editar-rol").disabled = u.id === yo.id;
    $("ventana-editar").showModal();
    $("editar-nombre").focus();
  }

  $("cancelar-editar").addEventListener("click", function () { $("ventana-editar").close(); });
  $("form-editar").addEventListener("submit", function (e) {
    e.preventDefault();
    var u = elegido;
    var datos = {};
    var nombre = $("editar-nombre").value.trim();
    var correo = $("editar-correo").value.trim();
    if (nombre !== u.nombre) datos.nombre = nombre;
    if (correo.toLowerCase() !== u.correo) datos.correo = correo;
    if (!$("editar-rol").disabled && $("editar-rol").value !== u.rol) datos.rol = $("editar-rol").value;
    if (!Object.keys(datos).length) { $("ventana-editar").close(); return; }
    admin.pedir("/usuarios/" + u.id, { metodo: "PATCH", datos: datos }).then(function () {
      $("ventana-editar").close();
      avisar("Guardamos los cambios de “" + u.usuario + "”.");
      return cargar();
    }, function (error) { errorEn("error-editar", error.message); });
  });

  /* ---------- Contraseña temporal ---------- */
  function abrirTemporal(u) {
    elegido = u;
    errorEn("error-temporal", "");
    $("titulo-temporal").textContent = "Nueva contraseña temporal para " + u.usuario;
    $("temporal").value = "";
    $("ventana-temporal").showModal();
    $("temporal").focus();
  }

  $("cancelar-temporal").addEventListener("click", function () { $("ventana-temporal").close(); });
  $("form-temporal").addEventListener("submit", function (e) {
    e.preventDefault();
    var u = elegido;
    var clave = $("temporal").value;
    if (clave.length < 12) { errorEn("error-temporal", "Debe tener al menos 12 caracteres."); return; }
    admin.pedir("/usuarios/" + u.id + "/contrasena", { metodo: "POST", datos: { contrasenaTemporal: clave }, como: "vacio" }).then(function () {
      $("temporal").value = "";
      $("ventana-temporal").close();
      avisar("“" + u.usuario + "” tiene una contraseña temporal nueva; sus sesiones abiertas se cerraron.");
      return cargar();
    }, function (error) { errorEn("error-temporal", error.message); });
  });

  cargar();
});
