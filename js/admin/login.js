/*
 * Acceso al panel. Solo el personal del negocio inicia sesión; los compradores
 * cotizan sin cuenta. Las cuentas las crea alguien del panel (sección Usuarios)
 * con una contraseña temporal que se cambia al entrar por primera vez.
 */
(function () {
  var admin = window.LooArt.admin;
  var DESTINO = "dashboard.html";

  function $(id) { return document.getElementById(id); }

  function error(texto, campo) {
    var p = $("error-acceso");
    p.textContent = texto;
    p.hidden = !texto;
    ["usuario", "contrasena"].forEach(function (id) {
      $(id).setAttribute("aria-invalid", texto && (!campo || campo === id) ? "true" : "false");
    });
    if (campo) $(campo).focus();
  }

  function continuar(usuario) {
    if (usuario.debeCambiarClave) {
      admin.abrirCambioClave(true).then(function () { window.location.href = DESTINO; });
      return;
    }
    window.location.href = DESTINO;
  }

  /* Si ya hay sesión, directo al panel */
  admin.cargarSesion().then(continuar, function () {
    $("formulario").hidden = false;
    $("usuario").focus();
  });

  var ocupado = false;
  $("formulario").addEventListener("submit", function (e) {
    e.preventDefault();
    if (ocupado) return;
    error("");
    var usuario = $("usuario").value.trim().toLowerCase();
    var contrasena = $("contrasena").value;
    if (!usuario) { error("Escribe tu usuario.", "usuario"); return; }
    if (!contrasena) { error("Escribe tu contraseña.", "contrasena"); return; }

    ocupado = true;
    $("enviar").disabled = true;
    admin.entrar(usuario, contrasena).then(function (u) {
      $("contrasena").value = "";
      continuar(u);
    }, function (err) {
      error(err.message || "No pudimos iniciar sesión. Inténtalo de nuevo.", "contrasena");
      $("contrasena").select();
    }).then(function () {
      ocupado = false;
      $("enviar").disabled = false;
    });
  });
})();
