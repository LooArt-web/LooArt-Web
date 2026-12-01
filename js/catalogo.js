/* Vista 1: Catálogo — búsqueda, filtro por categoría y contador de cotización */

/* Lógica pura del catálogo (sin DOM): búsqueda, categoría, favoritos y orden */
window.LooArt.catalogoUtil = (function () {
  function normalizar(texto) {
    return String(texto || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
  }

  /* Favoritos guardados en este navegador: solo una lista de ids de texto */
  function leerFavoritos(crudo) {
    try {
      var f = JSON.parse(crudo);
      return Array.isArray(f) ? f.filter(function (x) { return typeof x === "string"; }) : [];
    } catch (e) { return []; }
  }

  function filtrarYOrdenar(productos, estado, favoritos) {
    var buscado = normalizar(estado.texto);
    var lista = productos.filter(function (p) {
      if (estado.soloFavoritos && favoritos.indexOf(p.id) === -1) return false;
      var coincideCategoria = estado.categoria === "Todos" || p.categoria === estado.categoria;
      var coincideTexto = !buscado ||
        normalizar(p.nombre).indexOf(buscado) !== -1 ||
        normalizar(p.categoria).indexOf(buscado) !== -1;
      return coincideCategoria && coincideTexto;
    });
    if (estado.orden === "nombre") {
      lista.sort(function (a, b) { return a.nombre.localeCompare(b.nombre, "es"); });
    } else if (estado.orden === "minimo") {
      lista.sort(function (a, b) { return a.minimo - b.minimo; });
    }
    return lista;
  }

  /* Texto cuando no hay resultados: explica cuál filtro dejó la lista vacía */
  function mensajeVacio(productos, estado, favoritos) {
    var texto = String(estado.texto || "").trim();
    if (texto) return "No encontramos productos para “" + texto + "”. Prueba con otra palabra o quita el filtro.";
    if (estado.soloFavoritos) {
      var tieneFavoritos = productos.some(function (p) { return favoritos.indexOf(p.id) !== -1; });
      return tieneFavoritos
        ? "Ninguno de tus favoritos está en esta categoría. Elige “Todos” para verlos."
        : "Aún no marcas favoritos. Toca el ♡ de un producto para guardarlo aquí.";
    }
    return "No hay productos en esta categoría por ahora.";
  }

  /* Cuántas opciones del menú "Filtros" difieren de las de inicio */
  function filtrosActivos(estado) {
    return (estado.orden !== "recomendados" ? 1 : 0) + (estado.soloFavoritos ? 1 : 0);
  }

  return {
    normalizar: normalizar,
    leerFavoritos: leerFavoritos,
    filtrarYOrdenar: filtrarYOrdenar,
    mensajeVacio: mensajeVacio,
    filtrosActivos: filtrosActivos
  };
})();

window.LooArt.alCargarCatalogo(function () {
  var util = window.LooArt.catalogoUtil;
  /*
   * Las categorías salen del propio catálogo. Si un producto todavía trae un
   * nombre provisional ("Categoría 3", vacío…), se usa el de su tipo de
   * producto para no mostrar textos de relleno al cliente.
   */
  var POR_MODELO = { termo: "Termos", botella: "Termos", taza: "Tazas", sticker: "Stickers", pin: "Pines", caja: "Cajas", foto: "Otros" };
  function categoriaReal(p) {
    var c = (p.categoria || "").trim();
    if (!c || /^(categor[ií]a|category)\s*\d*$/i.test(c) || /^\[.*\]$/.test(c)) {
      return POR_MODELO[p.modelo] || "Otros";
    }
    return c;
  }

  var productos = window.LooArt.productos
    .filter(function (p) { return p.visible !== false; })
    .map(function (p) {
      var copia = Object.assign({}, p);
      copia.categoria = categoriaReal(p);
      return copia;
    });
  var borrador = window.LooArt.borrador;

  var estado = { categoria: "Todos", texto: "", orden: "recomendados", soloFavoritos: false };

  /* Favoritos (♡): se guardan en este navegador */
  var CLAVE_FAVORITOS = "looart.favoritos";
  var favoritos = (function () {
    try { return util.leerFavoritos(localStorage.getItem(CLAVE_FAVORITOS)); } catch (e) { return []; }
  })();
  function esFavorito(id) { return favoritos.indexOf(id) !== -1; }
  function alternarFavorito(id) {
    if (esFavorito(id)) favoritos.splice(favoritos.indexOf(id), 1); else favoritos.push(id);
    try { localStorage.setItem(CLAVE_FAVORITOS, JSON.stringify(favoritos)); } catch (e) { /* sin almacenamiento */ }
  }

  var listaCategorias = document.getElementById("categorias");
  var listaProductos = document.getElementById("productos");
  var campoBusqueda = document.getElementById("buscar");
  var avisoResultado = document.getElementById("resultado");
  var bloqueVacio = document.getElementById("vacio");
  var textoVacio = document.getElementById("vacio-texto");
  var botonLimpiar = document.getElementById("limpiar");

  var normalizar = util.normalizar;

  function piezas(n) {
    return n === 1 ? "1 pieza" : n + " piezas";
  }

  function crear(etiqueta, clase, texto) {
    var el = document.createElement(etiqueta);
    if (clase) el.className = clase;
    if (texto) el.textContent = texto;
    return el;
  }

  /* Categorías */
  function pintarCategorias() {
    var nombres = ["Todos"];
    productos.forEach(function (p) {
      if (nombres.indexOf(p.categoria) === -1) nombres.push(p.categoria);
    });

    listaCategorias.textContent = "";
    nombres.forEach(function (nombre) {
      var li = document.createElement("li");
      var boton = crear("button", "chip", nombre);
      boton.type = "button";
      boton.setAttribute("aria-pressed", String(nombre === estado.categoria));
      boton.addEventListener("click", function () {
        estado.categoria = nombre;
        pintarCategorias();
        pintarProductos();
      });
      li.appendChild(boton);
      listaCategorias.appendChild(li);
    });
  }

  /* Productos */
  function filtrar() {
    return util.filtrarYOrdenar(productos, estado, favoritos);
  }

  /*
   * Tarjeta: foto, nombre, mínimo y botón "Personalizar" (todo es un enlace),
   * más el botón ♡ de favoritos encima de la foto (fuera del enlace).
   */
  var ICONO_PINCEL = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20.5 3.5c-1-.7-2.4-.5-3.2.4l-7.4 8.4 1.8 1.8 8.4-7.4c.9-.8 1.1-2.2.4-3.2z" fill="currentColor"/><path d="M9 13.2c-2.2-.2-4 1.4-4.3 3.7-.2 1.4-1 2.3-2.2 2.7 3.8 1.6 8-.1 8.4-4.4z" fill="currentColor"/></svg>';
  var ICONO_CORAZON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20.3s-7.8-4.6-7.8-10.4A4.4 4.4 0 0 1 12 7.3a4.4 4.4 0 0 1 7.8 2.6c0 5.8-7.8 10.4-7.8 10.4z" fill="var(--relleno, none)" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"/></svg>';

  function crearTarjeta(p) {
    var li = document.createElement("li");
    var tarjeta = crear("article", "tarjeta");
    var enlace = crear("a", "tarjeta__enlace");
    enlace.href = "producto.html?id=" + encodeURIComponent(p.id);

    var foto = crear("div", "tarjeta__foto");
    var VP = window.LooArt.vistaPrevia;
    /* Portada: la primera foto de trabajos realizados; si no hay, la vista previa */
    var portada = p.fotos && p.fotos.length ? VP.urlImagenSegura(p.fotos[0]) : null;
    if (portada) {
      /* Producto completo (sin recortar) sobre un fondo difuminado de la misma foto */
      foto.classList.add("tarjeta__foto--real");
      /* Dirección completa: dentro del CSS una ruta relativa se tomaría desde /css/ */
      var completa = new URL(portada, window.location.href).href;
      foto.style.setProperty("--fondo-foto", "url(\"" + completa.replace(/["\\]/g, "") + "\")");
      var img = document.createElement("img");
      img.src = portada;
      img.alt = p.nombre + " personalizado por LooArt";
      img.loading = "lazy";
      img.decoding = "async";
      foto.appendChild(img);
    } else {
      var primerColor = p.colores[0];
      VP.crear(p, foto, {
        miniatura: true,
        estado: { colorHex: primerColor && primerColor.hex, colorNombre: primerColor && primerColor.nombre }
      });
    }

    enlace.appendChild(foto);
    enlace.appendChild(crear("h3", "tarjeta__nombre", p.nombre));
    enlace.appendChild(crear("p", "tarjeta__minimo", "Mínimo " + piezas(p.minimo)));
    var accion = crear("span", "tarjeta__accion");
    accion.innerHTML = ICONO_PINCEL;
    accion.appendChild(document.createTextNode("Personalizar"));
    enlace.appendChild(accion);
    tarjeta.appendChild(enlace);

    var corazon = crear("button", "tarjeta__favorito");
    corazon.type = "button";
    corazon.innerHTML = ICONO_CORAZON;
    function pintarCorazon() {
      var si = esFavorito(p.id);
      corazon.setAttribute("aria-pressed", String(si));
      corazon.setAttribute("aria-label", (si ? "Quitar de favoritos: " : "Agregar a favoritos: ") + p.nombre);
    }
    pintarCorazon();
    corazon.addEventListener("click", function () {
      alternarFavorito(p.id);
      pintarCorazon();
      if (estado.soloFavoritos) pintarProductos();
    });
    tarjeta.appendChild(corazon);

    li.appendChild(tarjeta);
    return li;
  }

  function pintarProductos() {
    var visibles = filtrar();

    listaProductos.textContent = "";
    visibles.forEach(function (p) { listaProductos.appendChild(crearTarjeta(p)); });

    var hayResultados = visibles.length > 0;
    listaProductos.hidden = !hayResultados;
    bloqueVacio.hidden = hayResultados;

    if (hayResultados) {
      avisoResultado.textContent = visibles.length === 1
        ? "1 producto encontrado"
        : visibles.length + " productos encontrados";
    } else {
      textoVacio.textContent = util.mensajeVacio(productos, estado, favoritos);
      avisoResultado.textContent = "Sin resultados";
    }
  }

  /* Contador de cotización */
  function pintarBorrador() {
    var n = borrador.contar();
    document.getElementById("conteo").textContent = n;
    var flotante = document.getElementById("conteo-flotante");
    if (flotante) {
      flotante.textContent = n;
      flotante.parentNode.setAttribute("aria-label", "Ver mi cotización: " + (n === 1 ? "1 producto" : n + " productos"));
    }
    document.getElementById("barra-conteo").textContent = n === 1 ? "1 producto" : n + " productos";
    document.getElementById("barra").hidden = n === 0;
  }

  campoBusqueda.addEventListener("input", function () {
    estado.texto = campoBusqueda.value;
    pintarProductos();
  });

  botonLimpiar.addEventListener("click", function () {
    estado.texto = "";
    estado.categoria = "Todos";
    estado.soloFavoritos = false;
    document.getElementById("solo-favoritos").checked = false;
    marcarFiltros();
    campoBusqueda.value = "";
    pintarCategorias();
    pintarProductos();
    campoBusqueda.focus();
  });

  /* Menú "Filtros": ordenar y ver solo favoritos */
  var botonFiltros = document.getElementById("boton-filtros");
  function marcarFiltros() {
    botonFiltros.classList.toggle("chip--marcado", util.filtrosActivos(estado) > 0);
  }
  var panelFiltros = document.getElementById("panel-filtros");
  function abrirFiltros(si) {
    panelFiltros.hidden = !si;
    botonFiltros.setAttribute("aria-expanded", String(si));
  }
  botonFiltros.addEventListener("click", function () { abrirFiltros(panelFiltros.hidden); });
  document.addEventListener("click", function (ev) {
    if (!panelFiltros.hidden && !ev.target.closest(".filtros-menu")) abrirFiltros(false);
  });
  document.addEventListener("keydown", function (ev) {
    if (ev.key === "Escape" && !panelFiltros.hidden) { abrirFiltros(false); botonFiltros.focus(); }
  });
  panelFiltros.addEventListener("change", function (ev) {
    if (ev.target.name === "orden") estado.orden = ev.target.value;
    if (ev.target.id === "solo-favoritos") estado.soloFavoritos = ev.target.checked;
    marcarFiltros();
    pintarProductos();
  });

  pintarCategorias();
  pintarProductos();
  pintarBorrador();
});
