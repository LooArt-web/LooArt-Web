/*
 * Panel: alta, edición, ocultar y eliminación de productos; temáticas.
 * Todo se guarda en el servidor (/api/admin/catalogo, /productos, /tematicas):
 * la ficha va como JSON y las fotos de frente y reverso como archivos aparte.
 */
window.LooArt.admin.alEntrar("productos", function () {
  var datos = window.LooArt;
  var admin = datos.admin;
  var precios = datos.precios;

  var LIBRE = "Otra (libre)";
  var MAX_LADO_FOTO = 800;
  /* Galería de trabajos realizados (V005): fotos reales, más grandes que la base de la vista previa */
  var MAX_LADO_GALERIA = 1600;
  var MAX_GALERIA = 12;
  var subiendoGaleria = false;

  /* Geometría de la foto recortada que se guarda en la ficha (sin las fotos) */
  var CAMPOS_RECORTE = ["imagenRecortada", "imagenZona", "imagenZonaCaja", "imagenBorde", "imagenCara",
    "imagenTam", "imagenReversoTam", "imagenReversoZona", "imagenReversoZonaCaja", "imagenReversoCara"];

  var productos = [];
  var tematicas = [];
  var patrones = {};
  var editando = -1; /* posición del producto en edición, -1 = nuevo */
  var foto = null;   /* imagen en formato data URL */
  /* Foto recortada: { frente: Pieza, reverso: Pieza | null } (ver js/recorte.js) */
  var recorte = null;

  function $(id) { return document.getElementById(id); }

  function crear(etiqueta, clase, texto) {
    var el = document.createElement(etiqueta);
    if (clase) el.className = clase;
    if (texto) el.textContent = texto;
    return el;
  }

  function piezas(n) { return n === 1 ? "1 pieza" : n + " piezas"; }

  /* ---------- Servidor ---------- */
  function errorGeneral(texto) {
    var e = $("error-general");
    e.textContent = texto || "";
    e.hidden = !texto;
  }

  function estado(texto) { $("estado").textContent = texto; }

  /* Ficha del servidor → forma que usan la lista, el formulario y la vista previa */
  function desdeFicha(f) {
    var p = {
      id: f.id,
      nombre: f.nombre,
      descripcion: f.descripcion || "",
      categoria: f.categoria,
      modelo: f.maqueta,
      minimo: f.minimo,
      precio: Number(f.precio),
      mayoreo: f.mayoreo ? { desde: f.mayoreo.desde, precio: Number(f.mayoreo.precio) } : null,
      presentaciones: f.presentaciones.slice(),
      colores: f.colores.map(function (c) { return { nombre: c.nombre, hex: c.hex }; }),
      visible: f.activo,
      cotizado: !!f.cotizado,
      imagen: f.foto && f.foto.frente ? f.foto.frente.url : null,
      imagenReverso: f.foto && f.foto.reverso ? f.foto.reverso.url : null
    };
    asignarGaleria(p, f);
    var r = f.recorte && typeof f.recorte === "object" ? f.recorte : {};
    CAMPOS_RECORTE.forEach(function (k) { if (r[k] !== undefined) p[k] = r[k]; });
    return p;
  }

  /* Fotos de trabajos realizados de la ficha: la primera es la portada */
  function asignarGaleria(p, f) {
    p.galeria = (f.galeria || []).map(function (g) { return { id: g.id, url: g.url }; });
    p.fotos = p.galeria.map(function (g) { return g.url; });
  }

  function importe(n) { return (Math.round(n * 100) / 100).toFixed(2); }

  /* Forma del panel → ficha que valida el servidor */
  function aFicha(p) {
    var recorteFicha = null;
    if (p.imagenRecortada) {
      recorteFicha = {};
      CAMPOS_RECORTE.forEach(function (k) { if (p[k] !== null && p[k] !== undefined) recorteFicha[k] = p[k]; });
    }
    return {
      nombre: p.nombre,
      descripcion: p.descripcion || "",
      categoria: p.categoria,
      maqueta: p.modelo,
      minimo: p.minimo,
      precio: importe(p.precio),
      mayoreo: p.mayoreo ? { desde: p.mayoreo.desde, precio: importe(p.mayoreo.precio) } : null,
      presentaciones: p.presentaciones,
      colores: p.colores,
      activo: p.visible !== false,
      recorte: recorteFicha
    };
  }

  function cargar() {
    return admin.pedir("/catalogo").then(function (r) {
      productos = r.productos.map(desdeFicha);
      tematicas = [];
      patrones = {};
      r.tematicas.forEach(function (t) {
        if (!t.activa) return;
        tematicas.push(t.nombre);
        if (t.motivo) patrones[t.nombre] = { motivo: t.motivo };
      });
      datos.patronesTematica = patrones; /* la vista previa dibuja las muestras con esto */
      $("tematicas").value = tematicas.join("\n");
      errorGeneral("");
      pintarLista();
      llenarCategorias();
      pintarPatrones();
    }, function (error) {
      errorGeneral("No pudimos cargar el catálogo: " + error.message);
    });
  }

  /* data URL → archivo para subirlo como multipart */
  function archivoDeDataUrl(url) {
    var m = /^data:([^;,]+)(;base64)?,(.*)$/.exec(url);
    var crudo = m[2] ? atob(m[3]) : decodeURIComponent(m[3]);
    var bytes = new Uint8Array(crudo.length);
    for (var i = 0; i < crudo.length; i++) bytes[i] = crudo.charCodeAt(i);
    var ext = m[1] === "image/png" ? "png" : m[1] === "image/webp" ? "webp" : "jpg";
    return new File([bytes], "foto." + ext, { type: m[1] });
  }

  /* Sube, quita o deja la foto de una cara según cambió */
  function sincronizarFoto(id, cara, nueva, anterior) {
    if (nueva === anterior) return Promise.resolve();
    if (!nueva) {
      return anterior ? admin.pedir("/productos/" + id + "/foto/" + cara, { metodo: "DELETE", como: "vacio" }) : Promise.resolve();
    }
    if (nueva.indexOf("data:") !== 0) return Promise.resolve(); /* ya está en el servidor */
    var forma = new FormData();
    forma.append("archivo", archivoDeDataUrl(nueva));
    return admin.pedir("/productos/" + id + "/foto/" + cara, { metodo: "PUT", forma: forma });
  }

  /* ---------- Lista ---------- */
  function resumen(p) {
    var t = p.categoria + " · Mínimo " + piezas(p.minimo) + " · " + precios.formato(p.precio);
    if (p.mayoreo) t += " · Mayoreo desde " + piezas(p.mayoreo.desde) + ": " + precios.formato(p.mayoreo.precio);
    return t;
  }

  function pintarLista() {
    var ul = $("lista");
    ul.textContent = "";

    if (!productos.length) {
      ul.appendChild(crear("li", "aviso-admin", "No hay productos. Agrega el primero con el botón “Agregar producto”."));
    }

    productos.forEach(function (p, i) {
      var li = crear("li", "producto-fila" + (p.visible === false ? " producto-fila--oculto" : ""));

      var cajaFoto = crear("div", "producto-fila__foto");
      /* Portada: la primera foto de trabajos realizados, igual que en el catálogo */
      var portada = p.fotos && p.fotos[0] ? datos.vistaPrevia.urlImagenSegura(p.fotos[0]) : null;
      if (portada) {
        var img = document.createElement("img");
        /* Rutas relativas del sitio: el panel está en /admin/ (las de la API ya empiezan con /) */
        img.src = /^(data:|https:|\/)/i.test(portada) ? portada : "../" + portada;
        img.alt = "";
        img.style.cssText = "width:100%;height:100%;object-fit:cover;border-radius:10px";
        cajaFoto.appendChild(img);
      } else {
        datos.vistaPrevia.crear(p, cajaFoto, {
          miniatura: true,
          estado: { colorHex: p.colores[0] && p.colores[0].hex }
        });
      }
      li.appendChild(cajaFoto);

      var info = crear("div", "producto-fila__info");
      var h = crear("h3", "", p.nombre);
      if (p.visible === false) h.appendChild(crear("span", "etiqueta-chica", "Oculto"));
      info.appendChild(h);
      info.appendChild(crear("p", "", resumen(p)));
      li.appendChild(info);

      var acc = crear("div", "producto-fila__acciones");

      var editar = crear("button", "chip", "Editar");
      editar.type = "button";
      editar.setAttribute("aria-label", "Editar " + p.nombre);
      editar.addEventListener("click", function () { abrirFormulario(i); });

      var visible = crear("button", "chip", p.visible === false ? "Mostrar" : "Ocultar");
      visible.type = "button";
      visible.setAttribute("aria-label", (p.visible === false ? "Mostrar " : "Ocultar ") + p.nombre + " en el catálogo");
      visible.addEventListener("click", function () {
        var ficha = aFicha(Object.assign({}, p, { visible: p.visible === false }));
        visible.disabled = true;
        admin.pedir("/productos/" + p.id, { metodo: "PUT", datos: ficha }).then(function () {
          estado(p.nombre + (ficha.activo ? " ahora es visible en el catálogo." : " ahora está oculto del catálogo."));
          return cargar();
        }, function (error) {
          visible.disabled = false;
          errorGeneral("No pudimos cambiar " + p.nombre + ": " + error.message);
        });
      });

      var borrar = crear("button", "chip", "Eliminar");
      borrar.type = "button";
      borrar.setAttribute("aria-label", "Eliminar " + p.nombre);
      borrar.addEventListener("click", function () {
        var aviso = p.cotizado
          ? "“" + p.nombre + "” ya aparece en cotizaciones: para no perder ese historial, se ocultará del catálogo en lugar de borrarse. ¿Continuar?"
          : "¿Eliminar “" + p.nombre + "” del catálogo? Se borran también sus fotos. Si solo es de temporada, mejor usa “Ocultar”.";
        if (!window.confirm(aviso)) return;
        borrar.disabled = true;
        admin.pedir("/productos/" + p.id, { metodo: "DELETE" }).then(function (r) {
          estado(r && r.accion === "desactivado"
            ? p.nombre + " tiene cotizaciones: quedó oculto del catálogo."
            : "Eliminamos " + p.nombre + ".");
          return cargar();
        }, function (error) {
          borrar.disabled = false;
          errorGeneral("No pudimos eliminar " + p.nombre + ": " + error.message);
        });
      });

      acc.appendChild(editar);
      acc.appendChild(visible);
      acc.appendChild(borrar);
      li.appendChild(acc);
      ul.appendChild(li);
    });
  }

  function llenarCategorias() {
    var lista = $("categorias");
    lista.textContent = "";
    var vistas = [];
    productos.forEach(function (p) {
      if (vistas.indexOf(p.categoria) === -1) {
        vistas.push(p.categoria);
        var o = document.createElement("option");
        o.value = p.categoria;
        lista.appendChild(o);
      }
    });
  }

  /* ---------- Formulario de producto ---------- */
  var ventana = $("ventana-producto");

  function mostrarError(campo, mensaje) {
    var p = $("error-" + campo);
    p.textContent = mensaje;
    p.hidden = !mensaje;
  }

  function limpiarErrores() {
    ["nombre", "categoria", "minimo", "precio", "mayoreo", "colores", "foto", "guardar"].forEach(function (c) { mostrarError(c, ""); });
    ["nombre", "categoria", "minimo", "precio", "mayoreo-desde", "mayoreo-precio", "colores"].forEach(function (id) {
      $(id).removeAttribute("aria-invalid");
    });
  }

  function pintarFoto() {
    var sinRecorteTipo = datos.vistaPrevia.esCilindrico($("modelo").value);
    var segura = recorte && !sinRecorteTipo ? null : datos.vistaPrevia.urlImagenSegura(foto);
    $("foto-vista").hidden = !segura;
    if (segura) $("foto-vista").src = segura;
    $("quitar-foto").hidden = !foto && !recorte;

    /* Termos y tazas giran el diseño: no necesitan reverso */
    var cilindro = datos.vistaPrevia.esCilindrico($("modelo").value);
    $("piezas-foto").hidden = !recorte || cilindro;
    $("intercambiar-foto").hidden = !(recorte && recorte.reverso) || cilindro;
    $("subir-reverso").hidden = !recorte || cilindro;
    $("subir-reverso").textContent = recorte && recorte.reverso ? "Cambiar reverso" : "Subir reverso aparte";
    $("quitar-reverso").hidden = !(recorte && recorte.reverso);
    ["frente", "reverso"].forEach(function (lado) {
      var caja = $("pieza-" + lado);
      caja.textContent = "";
      var pieza = recorte && recorte[lado];
      if (pieza) {
        var img = document.createElement("img");
        img.src = datos.vistaPrevia.urlImagenSegura(pieza.imagen);
        img.alt = lado === "frente" ? "Frente recortado" : "Reverso recortado";
        caja.appendChild(img);
      } else {
        caja.appendChild(crear("span", "", lado === "frente" ? "Sin foto"
          : cilindro ? "No hace falta: en termos y tazas el diseño gira alrededor del cuerpo"
          : "Sin reverso: el producto no se voltea"));
      }
    });
  }

  /* Pieza guardada en el producto → formato de js/recorte.js (para editar) */
  function recorteDeProducto(p) {
    if (!p || !p.imagenRecortada || !p.imagen) return null;
    var t = p.imagenTam || {}, tr = p.imagenReversoTam || {};
    return {
      frente: { imagen: p.imagen, ancho: t.w, alto: t.h, zona: p.imagenZona || null, zonaCaja: p.imagenZonaCaja || null,
        borde: p.imagenBorde, cara: p.imagenCara },
      reverso: p.imagenReverso ? { imagen: p.imagenReverso, ancho: tr.w, alto: tr.h,
        zona: p.imagenReversoZona || null, zonaCaja: p.imagenReversoZonaCaja || null,
        borde: p.imagenBorde, cara: p.imagenReversoCara || p.imagenCara } : null
    };
  }

  /* Campos del producto a partir de la foto (recortada o normal) */
  function camposFoto() {
    if (!recorte) {
      return { imagen: foto, imagenRecortada: false, imagenReverso: null, imagenZona: null, imagenZonaCaja: null,
        imagenBorde: null, imagenCara: null, imagenTam: null, imagenReversoTam: null,
        imagenReversoZona: null, imagenReversoZonaCaja: null, imagenReversoCara: null };
    }
    var f = recorte.frente, r = recorte.reverso;
    return {
      imagen: f.imagen,
      imagenRecortada: true,
      imagenReverso: r ? r.imagen : null,
      imagenZona: f.zona || null,
      imagenZonaCaja: f.zonaCaja || null,
      imagenBorde: f.borde || null,
      imagenCara: f.cara || null,
      imagenTam: { w: f.ancho, h: f.alto },
      imagenReversoTam: r ? { w: r.ancho, h: r.alto } : null,
      /* Zona imprimible del reverso: así el color y el diseño también se ven atrás */
      imagenReversoZona: r && r.zona ? r.zona : null,
      imagenReversoZonaCaja: r && r.zonaCaja ? r.zonaCaja : null,
      imagenReversoCara: r && r.cara ? r.cara : null
    };
  }

  function lineas(texto) {
    var vistos = [];
    texto.split(/\r?\n/).forEach(function (l) {
      var t = l.trim().replace(/\s{2,}/g, " ");
      if (t && vistos.indexOf(t) === -1) vistos.push(t.slice(0, 40));
    });
    return vistos;
  }

  /* Colores: cada línea es "Nombre" o "Nombre #RRGGBB" */
  var PATRON_COLOR = /^(.*?)\s*(#[0-9a-fA-F]{6})$/;

  function colores(texto) {
    return lineas(texto).map(function (l) {
      var m = l.match(PATRON_COLOR);
      return m && m[1] ? { nombre: m[1], hex: m[2].toUpperCase() } : { nombre: l, hex: null };
    });
  }

  function coloresATexto(lista) {
    return lista.map(function (c) { return c.nombre + (c.hex ? " " + c.hex : ""); }).join("\n");
  }

  function abrirFormulario(indice) {
    editando = indice;
    limpiarErrores();
    var p = indice >= 0 ? productos[indice] : null;

    $("titulo-ventana").textContent = p ? "Editar producto" : "Agregar producto";
    $("nombre").value = p ? p.nombre : "";
    $("categoria").value = p ? p.categoria : "";
    $("modelo").value = p ? p.modelo : "caja";
    $("minimo").value = p ? p.minimo : 5;
    $("precio").value = p ? p.precio : "";
    $("mayoreo-desde").value = p && p.mayoreo ? p.mayoreo.desde : "";
    $("mayoreo-precio").value = p && p.mayoreo ? p.mayoreo.precio : "";
    $("presentaciones").value = p ? p.presentaciones.join("\n") : "";
    $("colores").value = p ? coloresATexto(p.colores) : "";
    $("visible").checked = p ? p.visible !== false : true;
    foto = p && p.imagen ? datos.vistaPrevia.urlImagenSegura(p.imagen) : null;
    recorte = recorteDeProducto(p);
    ultimoArchivo = null;
    modeloAnterior = null;
    pintarModelo();
    $("foto").value = "";
    $("foto-reverso").value = "";
    $("estado-foto").textContent = "";
    pintarFoto();
    $("estado-galeria").textContent = "";
    pintarGaleria();

    ventana.showModal();
    $("nombre").focus();
  }

  function reducirImagen(archivo, maxLado, calidad) {
    maxLado = maxLado || MAX_LADO_FOTO;
    return new Promise(function (resolver, rechazar) {
      var lector = new FileReader();
      lector.onerror = function () { rechazar(new Error("lectura")); };
      lector.onload = function () {
        var img = new Image();
        img.onerror = function () { rechazar(new Error("imagen")); };
        img.onload = function () {
          var escala = Math.min(1, maxLado / Math.max(img.width, img.height));
          var lienzo = document.createElement("canvas");
          lienzo.width = Math.max(1, Math.round(img.width * escala));
          lienzo.height = Math.max(1, Math.round(img.height * escala));
          var ctx = lienzo.getContext("2d");
          ctx.fillStyle = "#fff"; /* evita fondo negro en PNG con transparencia */
          ctx.fillRect(0, 0, lienzo.width, lienzo.height);
          ctx.drawImage(img, 0, 0, lienzo.width, lienzo.height);
          resolver(lienzo.toDataURL("image/jpeg", calidad || 0.8));
        };
        img.src = lector.result;
      };
      lector.readAsDataURL(archivo);
    });
  }

  /* Último archivo elegido: permite recortarlo o no al cambiar la casilla, sin volver a subirlo */
  var ultimoArchivo = null;

  /* Mensaje según por qué falló el recorte */
  function errorFoto(err, sinProducto) {
    var m = err && err.message;
    if (m === "imagen" || m === "lectura") {
      return "No pudimos leer esa imagen: puede estar dañada o en un formato que el navegador no abre. Prueba con JPG o PNG.";
    }
    return sinProducto;
  }

  /* Fotos muy chicas se ven borrosas en la tienda */
  function avisoTamano(pieza) {
    var lado = pieza ? Math.max(pieza.ancho || 0, pieza.alto || 0) : 0;
    return lado && lado < 300
      ? " Ojo: el producto mide solo " + lado + " px en la foto y se verá borroso. Usa una foto de al menos 600 px."
      : "";
  }

  function procesarFoto(archivo) {
    mostrarError("foto", "");
    if ($("quitar-fondo").checked && !$("quitar-fondo").disabled && datos.recorte) {
      $("estado-foto").textContent = "Quitando el fondo…";
      datos.recorte.procesar(archivo).then(function (r) {
        recorte = { frente: r.frente, reverso: r.reverso };
        foto = r.frente.imagen;
        $("estado-foto").textContent = (r.reverso
          ? "Listo: encontramos frente y reverso. Revisa que el frente sea la cara donde va el diseño."
          : "Listo: encontramos una sola pieza. Si tienes la foto del reverso, súbela aparte.") + avisoTamano(r.frente);
        pintarFoto();
      }, function (err) {
        $("estado-foto").textContent = "";
        mostrarError("foto", errorFoto(err, "No encontramos el producto en la foto. Prueba con otra o desmarca “Quitar el fondo”."));
      });
      return;
    }
    if (typeof archivo === "string") {
      foto = archivo;
      recorte = null;
      $("estado-foto").textContent = "";
      pintarFoto();
      return;
    }
    reducirImagen(archivo).then(function (data) {
      foto = data;
      recorte = null;
      $("estado-foto").textContent = "";
      pintarFoto();
    }, function () {
      mostrarError("foto", "No pudimos leer esa imagen. Prueba con otra.");
    });
  }

  $("foto").addEventListener("change", function () {
    var archivo = this.files[0];
    mostrarError("foto", "");
    if (!archivo) return;
    if (archivo.type.indexOf("image/") !== 0) {
      mostrarError("foto", "El archivo debe ser una imagen (JPG, PNG, etc.).");
      this.value = "";
      return;
    }
    ultimoArchivo = archivo;
    procesarFoto(archivo);
  });

  /* Marcar o desmarcar la casilla vuelve a procesar la foto que ya se eligió */
  $("quitar-fondo").addEventListener("change", function () {
    recorteElegido = this.checked;
    pintarModelo();
    if (ultimoArchivo) { procesarFoto(ultimoArchivo); return; }
    if (!this.checked && recorte) {
      /* Volver a la foto completa (el frente recortado si no hay otra) */
      recorte = null;
      $("estado-foto").textContent = "Usaremos la foto tal cual, sin recortar.";
      pintarFoto();
    } else if (this.checked && foto && !recorte) {
      /* Producto ya guardado: se recorta la foto que tiene, sin volver a subirla */
      procesarFoto(foto);
    }
  });

  /* Reverso en una foto aparte: se recorta y se usa su pieza principal */
  $("foto-reverso").addEventListener("change", function () {
    var archivo = this.files[0];
    mostrarError("foto", "");
    if (!archivo || !recorte) return;
    if (archivo.type.indexOf("image/") !== 0) {
      mostrarError("foto", "El archivo debe ser una imagen (JPG, PNG, etc.).");
      return;
    }
    $("estado-foto").textContent = "Quitando el fondo del reverso…";
    datos.recorte.procesar(archivo).then(function (r) {
      recorte.reverso = r.frente;
      $("estado-foto").textContent = "Listo: agregamos el reverso." + avisoTamano(r.frente);
      pintarFoto();
    }, function (err) {
      $("estado-foto").textContent = "";
      mostrarError("foto", errorFoto(err, "No encontramos el producto en la foto del reverso. Prueba con otra."));
    });
    this.value = "";
  });

  /*
   * Según el tipo de vista previa:
   *  - termo y taza: modelo 3D completo; la foto no se recorta (solo se usa en el catálogo);
   *  - foto libre: la foto se muestra tal cual, con inclinación 3D;
   *  - pin, caja y sticker: se puede recortar frente y reverso.
   */
  var AYUDA_MODELO = {
    termo: "El cliente verá un termo tipo vaso en 3D (más ancho arriba, con tapa baja) que gira 360°, con su color y su diseño envolviendo el cuerpo.",
    botella: "El cliente verá un termo tipo botella en 3D (cuerpo recto, tapa alta) que gira 360°, con su color y su diseño envolviendo el cuerpo.",
    taza: "El cliente verá una taza 3D con asa que gira 360°, con su color y su diseño alrededor.",
    pin: "Pin redondo con frente y reverso. Si subes un mockup con las dos caras, se recortan y se voltea.",
    caja: "Prisma 3D con el diseño al frente. Con fotos de frente y reverso se usa el visor de doble cara.",
    sticker: "Lámina 3D con el diseño al frente y el papel protector atrás.",
    foto: "Tu foto con inclinación 3D y el diseño del cliente encima. Si trae frente y reverso, se pueden separar para voltearla."
  };
  var recorteElegido = true;
  var modeloAnterior = null;
  function pintarModelo() {
    var m = $("modelo").value;
    var bloqueado = datos.vistaPrevia.esCilindrico(m);
    var casilla = $("quitar-fondo");
    if (bloqueado) {
      if (!casilla.disabled) recorteElegido = casilla.checked;
      casilla.checked = false;
      casilla.disabled = true;
    } else {
      casilla.disabled = false;
      /* Foto libre empieza sin recorte; se puede marcar si la foto trae frente y reverso */
      if (m !== modeloAnterior) casilla.checked = m === "foto" ? !!recorte : recorteElegido;
    }
    modeloAnterior = m;
    $("ayuda-modelo").textContent = AYUDA_MODELO[m] || "";
    var aviso = $("aviso-recorte");
    aviso.hidden = !bloqueado && !(m === "foto" && !casilla.checked);
    aviso.textContent = bloqueado
      ? "Sin recorte: se usará el modelo 3D cilíndrico completo. La foto solo aparece en el catálogo."
      : "La foto se usará tal cual, con inclinación 3D. Si trae frente y reverso (como una playera por los dos lados), marca la casilla para separarlos y que se pueda voltear.";
    pintarFoto();
  }
  $("modelo").addEventListener("change", pintarModelo);

  $("intercambiar-foto").addEventListener("click", function () {
    if (!recorte || !recorte.reverso) return;
    var t = recorte.frente; recorte.frente = recorte.reverso; recorte.reverso = t;
    foto = recorte.frente.imagen;
    $("estado-foto").textContent = "Intercambiamos frente y reverso.";
    pintarFoto();
  });

  $("quitar-reverso").addEventListener("click", function () {
    if (!recorte) return;
    recorte.reverso = null;
    $("estado-foto").textContent = "Quitamos el reverso: el producto se mostrará sin voltear.";
    pintarFoto();
  });

  $("quitar-foto").addEventListener("click", function () {
    foto = null;
    recorte = null;
    $("foto").value = "";
    $("estado-foto").textContent = "";
    pintarFoto();
  });

  $("agregar").addEventListener("click", function () { abrirFormulario(-1); });
  $("cancelar").addEventListener("click", function () { ventana.close(); });

  function validar() {
    var fallos = [];
    function falla(campo, mensaje, foco) { fallos.push({ campo: campo, mensaje: mensaje, foco: $(foco || campo) }); }

    var nombre = $("nombre").value.trim();
    var categoria = $("categoria").value.trim();
    var minimo = Number($("minimo").value);
    var precio = Number($("precio").value);
    var desdeTxt = $("mayoreo-desde").value;
    var precioMTxt = $("mayoreo-precio").value;

    if (nombre.length < 2) falla("nombre", "Escribe el nombre del producto.");
    else if (productos.some(function (p, i) { return i !== editando && p.nombre.toLowerCase() === nombre.toLowerCase(); })) {
      falla("nombre", "Ya existe un producto con ese nombre.");
    }
    if (categoria.length < 2) falla("categoria", "Escribe la categoría.");
    if (!Number.isInteger(minimo) || minimo < 1) falla("minimo", "El mínimo debe ser un número entero de 1 o más.");
    if (!(precio > 0)) falla("precio", "Escribe un precio mayor a 0.");

    var colorMal = lineas($("colores").value).filter(function (l) {
      return l.indexOf("#") !== -1 && !PATRON_COLOR.test(l);
    })[0];
    if (colorMal) falla("colores", "Revisa “" + colorMal + "”: el tono va como #RRGGBB, por ejemplo Rojo #C0392B.");
    else {
      var sinTono = colores($("colores").value).filter(function (c) { return !c.hex; })[0];
      if (sinTono) falla("colores", "Agrega el tono a “" + sinTono.nombre + "”, por ejemplo " + sinTono.nombre + " #C0392B: así el cliente lo ve en la vista previa.");
    }

    if (desdeTxt || precioMTxt) {
      var desde = Number(desdeTxt);
      var precioM = Number(precioMTxt);
      if (!desdeTxt || !precioMTxt) falla("mayoreo", "Para el mayoreo llena las piezas y el precio, o deja ambos vacíos.", "mayoreo-desde");
      else if (!Number.isInteger(desde) || desde <= minimo) falla("mayoreo", "El mayoreo debe empezar en más piezas que el mínimo (" + minimo + ").", "mayoreo-desde");
      else if (!(precioM > 0) || precioM >= precio) falla("mayoreo", "El precio de mayoreo debe ser mayor a 0 y menor al precio unitario.", "mayoreo-precio");
    }
    return fallos;
  }

  $("formulario").addEventListener("submit", function (e) {
    e.preventDefault();
    limpiarErrores();

    var fallos = validar();
    if (fallos.length) {
      fallos.forEach(function (f) {
        mostrarError(f.campo, f.mensaje);
        f.foco.setAttribute("aria-invalid", "true");
      });
      fallos[0].foco.focus();
      return;
    }

    var nombre = $("nombre").value.trim();
    var existente = editando >= 0 ? productos[editando] : {};
    var p = Object.assign({}, existente, {
      nombre: nombre,
      categoria: $("categoria").value.trim(),
      minimo: Number($("minimo").value),
      precio: Math.round(Number($("precio").value) * 100) / 100,
      mayoreo: $("mayoreo-desde").value
        ? { desde: Number($("mayoreo-desde").value), precio: Math.round(Number($("mayoreo-precio").value) * 100) / 100 }
        : null,
      presentaciones: lineas($("presentaciones").value),
      colores: colores($("colores").value),
      modelo: $("modelo").value,
      visible: $("visible").checked
    }, camposFoto());

    var boton = $("formulario").querySelector("button[type=submit]");
    boton.disabled = true;
    var nuevo = !existente.id;
    var guardarFicha = nuevo
      ? admin.pedir("/productos", { metodo: "POST", datos: aFicha(p) })
      : admin.pedir("/productos/" + existente.id, { metodo: "PUT", datos: aFicha(p) });

    guardarFicha.then(function (r) {
      var id = nuevo ? r.id : existente.id;
      /* La ficha ya quedó; las fotos se suben después, una por cara */
      return sincronizarFoto(id, "frente", p.imagen, existente.imagen || null)
        .then(function () { return sincronizarFoto(id, "reverso", p.imagenReverso, existente.imagenReverso || null); })
        .then(function () {
          ventana.close();
          estado("Guardamos " + p.nombre + ".");
          return cargar();
        }, function (error) {
          mostrarError("guardar", "Guardamos los datos de " + p.nombre + ", pero no la foto: " + error.message
            + (error.codigo === "ARCHIVO_NO_PERMITIDO" ? " Usa JPG, PNG o WebP de hasta 5 MB." : ""));
          return cargar().then(function () {
            editando = productos.map(function (x) { return x.id; }).indexOf(id);
          });
        });
    }, function (error) {
      if (error.codigo === "PRODUCTO_DUPLICADO") {
        mostrarError("nombre", "Ya existe un producto con ese nombre.");
        $("nombre").setAttribute("aria-invalid", "true");
        $("nombre").focus();
      } else {
        mostrarError("guardar", "No se pudo guardar: " + error.message);
      }
    }).then(function () { boton.disabled = false; });
  });

  /* ---------- Galería de trabajos realizados ---------- */
  /* Cada foto se sube o se quita al momento (no espera a "Guardar producto") */
  function productoEnEdicion() { return editando >= 0 ? productos[editando] : null; }

  function pintarGaleria() {
    /* Mientras suben fotos no se guarda ni se cierra: la ficha y la galería no se pisan */
    $("formulario").querySelector("button[type=submit]").disabled = subiendoGaleria;
    $("cancelar").disabled = subiendoGaleria;
    var p = productoEnEdicion();
    var ul = $("galeria-admin");
    ul.textContent = "";
    var guardado = !!(p && p.id);
    var lista = guardado ? p.galeria || [] : [];
    var lleno = lista.length >= MAX_GALERIA;
    $("galeria-archivos").disabled = !guardado || subiendoGaleria || lleno;
    $("agregar-galeria").setAttribute("aria-disabled", String($("galeria-archivos").disabled));
    $("agregar-galeria").classList.toggle("btn--deshabilitado", $("galeria-archivos").disabled);
    if (!guardado) {
      $("estado-galeria").textContent = "Guarda el producto primero; después podrás agregar sus fotos.";
      return;
    }
    lista.forEach(function (g, i) {
      var li = crear("li", "galeria-admin__foto");
      var img = document.createElement("img");
      img.src = g.url;
      img.alt = "Foto " + (i + 1) + " de trabajos realizados de " + p.nombre;
      img.loading = "lazy";
      li.appendChild(img);
      if (i === 0) li.appendChild(crear("span", "etiqueta-chica", "Portada"));
      var quitar = crear("button", "chip", "Quitar");
      quitar.type = "button";
      quitar.disabled = subiendoGaleria;
      quitar.setAttribute("aria-label", "Quitar la foto " + (i + 1));
      quitar.addEventListener("click", function () { quitarDeGaleria(p, g, i); });
      li.appendChild(quitar);
      ul.appendChild(li);
    });
    if (lleno && !subiendoGaleria) {
      $("estado-galeria").textContent = "Ya hay " + MAX_GALERIA + " fotos: quita alguna para agregar otra.";
    }
  }

  function quitarDeGaleria(p, g, i) {
    if (!window.confirm("¿Quitar la foto " + (i + 1) + " de " + p.nombre + "? Se borra del catálogo al momento.")) return;
    subiendoGaleria = true;
    pintarGaleria();
    admin.pedir("/productos/" + p.id + "/galeria/" + g.id, { metodo: "DELETE" }).then(function (ficha) {
      asignarGaleria(p, ficha);
      $("estado-galeria").textContent = "Quitamos la foto " + (i + 1) + ".";
    }, function (error) {
      $("estado-galeria").textContent = "No pudimos quitar la foto: " + error.message;
    }).then(function () {
      subiendoGaleria = false;
      pintarGaleria();
      pintarLista();
      var botones = $("galeria-admin").querySelectorAll("button");
      (botones[Math.min(i, botones.length - 1)] || $("galeria-archivos")).focus();
    });
  }

  ventana.addEventListener("cancel", function (e) { if (subiendoGaleria) e.preventDefault(); });

  $("galeria-archivos").addEventListener("change", function () {
    var p = productoEnEdicion();
    var archivos = Array.prototype.slice.call(this.files || []);
    this.value = "";
    if (!p || !p.id || !archivos.length) return;
    var libres = MAX_GALERIA - (p.galeria || []).length;
    var sobran = Math.max(0, archivos.length - libres);
    archivos = archivos.slice(0, Math.max(0, libres));
    if (!archivos.length) { pintarGaleria(); return; }

    subiendoGaleria = true;
    pintarGaleria();
    var subidas = 0;
    var fallos = [];
    /* Una por una y sin reintentos: si una falla, se avisa y se sigue con la siguiente */
    archivos.reduce(function (cadena, archivo, i) {
      return cadena.then(function () {
        $("estado-galeria").textContent = "Subiendo " + (i + 1) + " de " + archivos.length + "…";
        return reducirImagen(archivo, MAX_LADO_GALERIA, 0.85).then(function (data) {
          var forma = new FormData();
          forma.append("archivo", archivoDeDataUrl(data));
          return admin.pedir("/productos/" + p.id + "/galeria", { metodo: "POST", forma: forma });
        }).then(function (ficha) {
          asignarGaleria(p, ficha);
          subidas++;
          pintarGaleria();
        }, function (error) {
          var m = error && (error.message === "imagen" || error.message === "lectura")
            ? "no se pudo leer la imagen"
            : (error && error.message) || "error";
          fallos.push("“" + archivo.name + "” (" + m + ")");
        });
      });
    }, Promise.resolve()).then(function () {
      subiendoGaleria = false;
      var texto = subidas === 1 ? "Agregamos 1 foto." : "Agregamos " + subidas + " fotos.";
      if (fallos.length) texto += " No se pudieron subir: " + fallos.join(", ") + ".";
      if (sobran) texto += " " + sobran + (sobran === 1 ? " foto quedó" : " fotos quedaron") + " fuera: el máximo es " + MAX_GALERIA + ".";
      pintarGaleria();
      $("estado-galeria").textContent = texto;
      pintarLista();
    });
  });

  /* ---------- Temáticas ---------- */
  /* El servidor recibe la lista completa: las que ya no aparecen se desactivan */
  function guardarTematicas(lista, nuevosPatrones, mensaje, $estado) {
    var cuerpo = {
      tematicas: lista.map(function (t) {
        return { nombre: t, motivo: nuevosPatrones[t] ? nuevosPatrones[t].motivo : null };
      })
    };
    return admin.pedir("/tematicas", { metodo: "PUT", datos: cuerpo }).then(function () {
      return cargar().then(function () { $estado.textContent = mensaje; });
    }, function (error) {
      $estado.textContent = "No pudimos guardar: " + error.message;
    });
  }

  $("guardar-tematicas").addEventListener("click", function () {
    mostrarError("tematicas", "");
    var lista = lineas($("tematicas").value);
    if (lista.some(function (t) { return t.toLowerCase() === LIBRE.toLowerCase(); })) {
      mostrarError("tematicas", "“" + LIBRE + "” se agrega sola; quítala de la lista.");
      return;
    }
    guardarTematicas(lista, patrones,
      "Guardamos " + (lista.length === 1 ? "1 temática." : lista.length + " temáticas."), $("estado"));
  });

  /* ---------- Patrón de cada temática ---------- */
  function pintarPatrones() {
    var lista = $("patrones");
    lista.textContent = "";
    if (!tematicas.length) {
      lista.appendChild(crear("li", "ayuda", "Agrega temáticas en la lista de arriba para asignarles un patrón."));
      return;
    }
    tematicas.forEach(function (t, i) {
      var actual = patrones[t] || null;
      var li = crear("li", "patron-fila");

      var muestra = crear("div", "patron-fila__muestra");
      var svg = datos.vistaPrevia.muestraTematica(t, "#F4F1EC");
      if (svg) muestra.appendChild(svg); else muestra.textContent = "Sin patrón";
      li.appendChild(muestra);

      var info = crear("div", "patron-fila__info");
      var idSel = "patron-" + i;
      var etiqueta = crear("label", "", t);
      etiqueta.htmlFor = idSel;
      info.appendChild(etiqueta);

      var sel = document.createElement("select");
      sel.id = idSel;
      sel.appendChild(new Option("Sin patrón", ""));
      datos.vistaPrevia.MOTIVOS.forEach(function (m) { sel.appendChild(new Option(m.nombre, m.id)); });
      sel.value = actual && actual.motivo ? actual.motivo : "";
      sel.addEventListener("change", function () {
        var copia = Object.assign({}, patrones);
        if (sel.value) copia[t] = { motivo: sel.value }; else delete copia[t];
        sel.disabled = true;
        guardarTematicas(tematicas, copia,
          sel.value ? "Guardamos el patrón de " + t + "." : "Quitamos el patrón de " + t + ".", $("estado-patrones"));
      });
      info.appendChild(sel);
      li.appendChild(info);
      lista.appendChild(li);
    });
  }

  cargar();
});
