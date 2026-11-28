/*
 * Conexión con el servidor (/api, mismo origen gracias al proxy de Pages).
 *
 * - pedir(ruta, opciones): JSON del servidor o un error { estado, codigo, mensaje }.
 * - Si el servidor gratuito está dormido, el proxy responde 503
 *   SERVIDOR_DESPERTANDO: las lecturas (GET) muestran un aviso y se reintentan
 *   hasta 2 minutos. Un POST nunca se repite solo (ver pedir).
 * - cargarCatalogo(): trae productos y temáticas y los deja en la forma que
 *   usan las vistas (ver mapeo-api.js). Las vistas esperan con alCargarCatalogo().
 */
window.LooArt = window.LooArt || {};

window.LooArt.api = (function () {
  var L = window.LooArt;
  var ESPERA_MAX = 120000;
  var PAUSA = 5000;
  var aviso = null;

  function mostrarAviso(texto) {
    if (!texto) {
      if (aviso) aviso.hidden = true;
      return;
    }
    if (!aviso) {
      aviso = document.createElement("div");
      aviso.className = "aviso-servidor";
      aviso.setAttribute("role", "status");
      aviso.style.cssText = "position:fixed;left:50%;bottom:1rem;transform:translateX(-50%);z-index:1000;" +
        "max-width:min(92vw,28rem);padding:.75rem 1rem;border-radius:.75rem;background:#2A2733;color:#fff;" +
        "box-shadow:0 6px 24px rgba(0,0,0,.25);font:inherit;text-align:center";
      document.body.appendChild(aviso);
    }
    aviso.textContent = texto;
    aviso.hidden = false;
  }

  function crearError(estado, codigo, mensaje) {
    var e = new Error(mensaje || "Algo salió mal. Inténtalo de nuevo.");
    e.estado = estado;
    e.codigo = codigo || "ERROR";
    return e;
  }

  function esperar(ms) {
    return new Promise(function (listo) { setTimeout(listo, ms); });
  }

  /*
   * `como`: "json" (por defecto), "blob" o "vacio" (204 sin cuerpo).
   * Solo las lecturas (GET) se reintentan mientras el servidor despierta. Un POST
   * nunca se repite solo: el proxy también responde SERVIDOR_DESPERTANDO si la
   * conexión se corta después de que la app ya guardó, y repetirlo duplicaría la
   * cotización. Para eso, antes de un POST se llama a despertar().
   */
  function pedir(ruta, opciones, como) {
    var inicio = Date.now();
    var metodo = ((opciones && opciones.method) || "GET").toUpperCase();

    function intento() {
      return fetch("/api" + ruta, opciones || {}).then(function (r) {
        var esJson = (r.headers.get("content-type") || "").indexOf("application/json") !== -1;
        if (r.ok) {
          mostrarAviso("");
          if (r.status === 204 || como === "vacio") return null;
          return como === "blob" ? r.blob() : r.json();
        }
        return (esJson ? r.json() : Promise.resolve(null)).catch(function () { return null; }).then(function (cuerpo) {
          var error = (cuerpo && cuerpo.error) || {};
          if (error.codigo === "SERVIDOR_DESPERTANDO" && metodo === "GET" && Date.now() - inicio < ESPERA_MAX) {
            mostrarAviso("Estamos despertando el servidor… puede tardar hasta un minuto. No cierres la página.");
            return esperar(PAUSA).then(intento);
          }
          mostrarAviso("");
          throw crearError(r.status, error.codigo, error.mensaje);
        });
      }, function () {
        mostrarAviso("");
        throw crearError(0, "SIN_CONEXION", "No pudimos conectar con LooArt. Revisa tu internet e inténtalo de nuevo.");
      });
    }
    return intento();
  }

  /* ---------- Catálogo ---------- */
  var catalogo = null;

  function cargarCatalogo() {
    if (catalogo) return catalogo;
    var M = L.mapeo;
    catalogo = Promise.all([pedir("/catalogo/productos"), pedir("/tematicas")]).then(function (r) {
      var tematicas = M.tematicasDesdeApi(r[1].datos);
      return Promise.all(r[0].datos.map(function (p) {
        return pedir("/catalogo/productos/" + encodeURIComponent(p.id));
      })).then(function (detalles) {
        L.productos = detalles.map(M.productoDesdeApi);
        L.tematicas = tematicas.nombres;
        L.patronesTematica = tematicas.patrones;
        L.idsTematica = tematicas.ids;
        L.config = { preciosDeEjemplo: M.esDemostracion(L.productos), vigenciaMeses: 1 };
        return L.productos;
      });
    });
    return catalogo;
  }

  function mostrarFallaCatalogo(error) {
    var caja = document.createElement("div");
    caja.className = "aviso-falla";
    caja.setAttribute("role", "alert");
    caja.style.cssText = "margin:2rem auto;max-width:32rem;padding:1.25rem;border-radius:.75rem;" +
      "background:#FFF4F2;color:#5B1A12;text-align:center";
    var p = document.createElement("p");
    p.textContent = (error && error.codigo === "SIN_CONEXION" ? error.message
      : "No pudimos cargar el catálogo en este momento.") + " ";
    var boton = document.createElement("button");
    boton.type = "button";
    boton.className = "boton";
    boton.textContent = "Volver a intentar";
    boton.addEventListener("click", function () { window.location.reload(); });
    caja.appendChild(p);
    caja.appendChild(boton);
    var main = document.querySelector("main") || document.body;
    main.insertBefore(caja, main.firstChild);
  }

  /* Ejecuta `inicio` cuando el catálogo ya está listo (o avisa si no se pudo cargar). */
  L.alCargarCatalogo = function (inicio) {
    cargarCatalogo().then(function () { inicio(); }, mostrarFallaCatalogo);
  };

  /* Espera (con aviso) a que el servidor responda; se usa antes de un POST */
  function despertar() {
    return pedir("/salud");
  }

  return { pedir: pedir, despertar: despertar, cargarCatalogo: cargarCatalogo };
})();
