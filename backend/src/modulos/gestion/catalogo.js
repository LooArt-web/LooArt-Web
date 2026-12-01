/**
 * Catálogo desde el panel (fase 6).
 *
 * El editor del panel trabaja con una "ficha" por producto: nombre, categoría,
 * maqueta, mínimo, precio, mayoreo, presentaciones, colores, foto (con recorte)
 * y si está visible. Aquí la ficha se traduce a categorías, variantes y rangos
 * de precio en UNA transacción que bloquea el producto (FOR UPDATE), así que dos
 * guardados al mismo tiempo no dejan rangos traslapados (RN-003).
 *
 * - Cambiar precios no borra los anteriores: se desactivan (historial, RN-015).
 * - Quitar una presentación la desactiva; si vuelve, se reactiva la misma.
 * - Eliminar un producto ya cotizado solo lo desactiva (RN-007).
 * - Fotos: se revisan sus bytes reales, 5 MB como máximo (RN-033).
 * - Galería (V005): fotos de trabajos realizados, aparte de frente y reverso
 *   (que son la base de la vista previa). Orden 3 en adelante; la primera es
 *   la portada del catálogo. Máximo MAX_GALERIA por producto.
 */
import express from "express";
import multer from "multer";
import { randomBytes } from "node:crypto";
import { z } from "zod";
import { ErrorApi } from "../../errores.js";
import { conTransaccion } from "../../db.js";
import { aCentavos, aTextoDecimal } from "../../dominio/dinero.js";
import { hoyMx } from "../../dominio/fechas.js";
import { detectarImagen, EXTENSION } from "../../dominio/archivos.js";

export const MAQUETAS = ["termo", "botella", "taza", "pin", "caja", "sticker", "foto"];
const MOTIVOS = ["puntos", "estrellas", "flores", "rayas", "cuadros", "corazones", "ondas"];
const CARAS = { frente: 1, reverso: 2 };
/** La galería empieza después de frente (1) y reverso (2): la UNIQUE de orden es compartida. */
const ORDEN_GALERIA = 3;
export const MAX_GALERIA = 12;
const importe = z.string().regex(/^\d{1,9}(\.\d{1,2})?$/);

/**
 * El recorte guarda la geometría de la foto procesada en el panel (zonas, tamaños,
 * bordes). Las únicas imágenes permitidas son las máscaras PNG de la zona
 * imprimible (imagenZona e imagenReversoZona); las fotos van como archivos.
 */
const MASCARAS = new Set(["imagenZona", "imagenReversoZona"]);
const MASCARA_PNG = /^data:image\/png;base64,[A-Za-z0-9+/=]+$/;
const MAX_MASCARA = 400000;

function recorteValido(v, profundidad = 0, clave = "") {
  if (v === null || typeof v === "number" || typeof v === "boolean") return true;
  if (typeof v === "string") {
    if (profundidad === 1 && MASCARAS.has(clave))
      return v.length <= MAX_MASCARA && MASCARA_PNG.test(v);
    return v.length <= 200 && !v.startsWith("data:");
  }
  if (profundidad > 6) return false;
  if (Array.isArray(v)) return v.length <= 500 && v.every((x) => recorteValido(x, profundidad + 1));
  if (typeof v === "object") {
    const e = Object.entries(v);
    return (
      e.length <= 50 && e.every(([k, x]) => k.length <= 60 && recorteValido(x, profundidad + 1, k))
    );
  }
  return false;
}

const esquemaFicha = z
  .object({
    nombre: z.string().trim().min(1).max(150),
    descripcion: z.string().trim().max(2000).optional().default(""),
    categoria: z.string().trim().min(1).max(100),
    maqueta: z.enum(MAQUETAS),
    minimo: z.number().int().min(1).max(100000),
    precio: importe,
    mayoreo: z.union([
      z.null(),
      z.object({ desde: z.number().int().min(2).max(1000000), precio: importe }).strict()
    ]),
    presentaciones: z
      .array(z.string().trim().min(1).max(120))
      .max(20)
      .refine((l) => new Set(l.map((x) => x.toLowerCase())).size === l.length, "repetidas"),
    colores: z
      .array(
        z
          .object({
            nombre: z.string().trim().min(1).max(40),
            hex: z.string().regex(/^#[0-9A-Fa-f]{6}$/)
          })
          .strict()
      )
      .max(30)
      .refine((l) => new Set(l.map((c) => c.nombre.toLowerCase())).size === l.length, "repetidos"),
    activo: z.boolean(),
    recorte: z
      .union([z.null(), z.record(z.string(), z.unknown())])
      .refine(
        (r) =>
          r === null || (recorteValido(r) && JSON.stringify(r).length <= 2 * MAX_MASCARA + 50000),
        "recorte"
      )
  })
  .strict();

const esquemaTematicas = z
  .object({
    tematicas: z
      .array(
        z
          .object({
            nombre: z.string().trim().min(1).max(100),
            motivo: z.union([z.null(), z.enum(MOTIVOS)])
          })
          .strict()
      )
      .max(100)
  })
  .strict();

const noExiste = () => new ErrorApi(404, "NO_ENCONTRADO", "Ese producto no existe.");

function validar(esquema, cuerpo) {
  const r = esquema.safeParse(cuerpo ?? {});
  if (!r.success) {
    const campos = [...new Set(r.error.issues.map((i) => String(i.path[0] ?? "")))].filter(Boolean);
    throw new ErrorApi(
      400,
      "DATOS_INVALIDOS",
      campos.length ? `Revisa: ${campos.join(", ")}.` : "Revisa los datos."
    );
  }
  return r.data;
}

function idValido(texto) {
  const n = Number(texto);
  if (!Number.isSafeInteger(n) || n < 1) throw noExiste();
  return n;
}

/** Precio normal hasta una pieza antes del mayoreo; mayoreo sin tope. En centavos. */
function rangosDe(f) {
  if (f.mayoreo && f.mayoreo.desde <= f.minimo) {
    throw new ErrorApi(
      400,
      "DATOS_INVALIDOS",
      "El mayoreo debe empezar arriba del mínimo de piezas."
    );
  }
  const normal = aCentavos(f.precio);
  if (!f.mayoreo) return [{ desde: 1, hasta: null, precio: normal }];
  return [
    { desde: 1, hasta: f.mayoreo.desde - 1, precio: normal },
    { desde: f.mayoreo.desde, hasta: null, precio: aCentavos(f.mayoreo.precio) }
  ];
}

const mismosRangos = (a, b) =>
  a.length === b.length &&
  a.every((r, i) => r.desde === b[i].desde && r.hasta === b[i].hasta && r.precio === b[i].precio);

export function crearGestionCatalogo({ db, almacen, reloj }) {
  const url = (ruta) => (ruta ? almacen.urlPublica(ruta) : null);

  async function fichas(id = null) {
    const [productos] = await db.query(
      `SELECT p.id_producto AS id, p.nombre, IFNULL(p.descripcion, '') AS descripcion, p.maqueta, p.recorte,
              p.activo, c.nombre AS categoria,
              EXISTS (SELECT 1 FROM detalle_cotizacion d JOIN variantes v ON v.id_variante = d.id_variante
                       WHERE v.id_producto = p.id_producto) AS cotizado
         FROM productos p JOIN categorias c ON c.id_categoria = p.id_categoria
        ${id ? "WHERE p.id_producto = ?" : ""}
        ORDER BY p.nombre`,
      id ? [id] : []
    );
    if (!productos.length) return [];
    const ids = productos.map((p) => p.id);
    const hoy = hoyMx(reloj());
    const [variantes] = await db.query(
      `SELECT id_producto AS idProducto, id_variante AS id, nombre, cantidad_minima AS minimo
         FROM variantes WHERE id_producto IN (?) AND activa = 1 ORDER BY id_variante`,
      [ids]
    );
    const [precios] = await db.query(
      `SELECT id_variante AS idVariante, cantidad_desde AS desde, cantidad_hasta AS hasta, precio_unitario AS precio
         FROM precios
        WHERE id_variante IN (?) AND activo = 1 AND vigente_desde <= ? AND (vigente_hasta IS NULL OR vigente_hasta >= ?)
        ORDER BY cantidad_desde`,
      [variantes.length ? variantes.map((v) => v.id) : [0], hoy, hoy]
    );
    const [colores] = await db.query(
      `SELECT id_producto AS idProducto, nombre, hex FROM producto_color
        WHERE id_producto IN (?) AND activo = 1 ORDER BY orden, id_color`,
      [ids]
    );
    const [fotos] = await db.query(
      `SELECT id_producto AS idProducto, id_archivo_producto AS id, cara, ruta FROM producto_archivo
        WHERE id_producto IN (?) AND tipo = 'IMAGEN' AND activo = 1
        ORDER BY orden`,
      [ids]
    );
    return productos.map((p) => {
      const vs = variantes.filter((v) => v.idProducto === p.id);
      const rangos = vs.length ? precios.filter((r) => r.idVariante === vs[0].id) : [];
      const foto = (cara) => {
        const f = fotos.find((x) => x.idProducto === p.id && x.cara === cara);
        return f ? { id: f.id, url: url(f.ruta) } : null;
      };
      return {
        id: p.id,
        nombre: p.nombre,
        descripcion: p.descripcion,
        categoria: p.categoria,
        maqueta: p.maqueta,
        minimo: vs.length ? Math.min(...vs.map((v) => v.minimo)) : 1,
        precio: rangos[0]?.precio ?? "0.00",
        mayoreo: rangos[1] ? { desde: rangos[1].desde, precio: rangos[1].precio } : null,
        presentaciones: vs.length === 1 && vs[0].nombre === "Única" ? [] : vs.map((v) => v.nombre),
        colores: colores
          .filter((c) => c.idProducto === p.id)
          .map(({ nombre, hex }) => ({ nombre, hex })),
        activo: Boolean(p.activo),
        recorte: p.recorte,
        foto: { frente: foto("frente"), reverso: foto("reverso") },
        galeria: fotos
          .filter((x) => x.idProducto === p.id && x.cara === "galeria")
          .map((f) => ({ id: f.id, url: url(f.ruta) })),
        cotizado: Boolean(p.cotizado)
      };
    });
  }

  async function ficha(id) {
    const [f] = await fichas(id);
    if (!f) throw noExiste();
    return f;
  }

  async function catalogo() {
    const [tematicas] = await db.query(
      "SELECT id_tematica AS id, nombre, motivo, activa FROM tematicas ORDER BY nombre"
    );
    return {
      productos: await fichas(),
      tematicas: tematicas.map((t) => ({ ...t, activa: Boolean(t.activa) }))
    };
  }

  /** Guarda la ficha completa dentro de la transacción `cx` (producto ya bloqueado si existe). */
  async function aplicar(cx, idProducto, f) {
    const hoy = hoyMx(reloj());
    const rangos = rangosDe(f);

    await cx.query(
      "INSERT INTO categorias (nombre) VALUES (?) ON DUPLICATE KEY UPDATE activa = 1",
      [f.categoria]
    );
    const [[cat]] = await cx.query("SELECT id_categoria AS id FROM categorias WHERE nombre = ?", [
      f.categoria
    ]);
    const campos = {
      id_categoria: cat.id,
      nombre: f.nombre,
      descripcion: f.descripcion || null,
      maqueta: f.maqueta,
      recorte: f.recorte ? JSON.stringify(f.recorte) : null,
      activo: f.activo ? 1 : 0
    };
    try {
      if (idProducto) {
        await cx.query("UPDATE productos SET ? WHERE id_producto = ?", [campos, idProducto]);
      } else {
        idProducto = (await cx.query("INSERT INTO productos SET ?", [campos]))[0].insertId;
      }
    } catch (e) {
      if (e.code === "ER_DUP_ENTRY") {
        throw new ErrorApi(
          409,
          "PRODUCTO_DUPLICADO",
          "Ya hay un producto con ese nombre en esa categoría."
        );
      }
      throw e;
    }

    // Colores: se reemplazan (lo ya cotizado guarda el color como texto).
    await cx.query("DELETE FROM producto_color WHERE id_producto = ?", [idProducto]);
    for (const [i, c] of f.colores.entries()) {
      await cx.query(
        "INSERT INTO producto_color (id_producto, nombre, hex, orden) VALUES (?, ?, ?, ?)",
        [idProducto, c.nombre, c.hex, i + 1]
      );
    }

    // Variantes: las de la lista quedan activas (se crean o reactivan); las demás se desactivan.
    const nombres = f.presentaciones.length ? f.presentaciones : ["Única"];
    const [existentes] = await cx.query(
      "SELECT id_variante AS id, nombre FROM variantes WHERE id_producto = ? AND presentacion = '' AND material = ''",
      [idProducto]
    );
    const activas = [];
    for (const nombre of nombres) {
      const v = existentes.find((x) => x.nombre.toLowerCase() === nombre.toLowerCase());
      if (v) {
        await cx.query(
          "UPDATE variantes SET nombre = ?, cantidad_minima = ?, activa = 1 WHERE id_variante = ?",
          [nombre, f.minimo, v.id]
        );
        activas.push(v.id);
      } else {
        const [r] = await cx.query(
          "INSERT INTO variantes (id_producto, nombre, cantidad_minima) VALUES (?, ?, ?)",
          [idProducto, nombre, f.minimo]
        );
        activas.push(r.insertId);
      }
    }
    await cx.query(
      "UPDATE variantes SET activa = 0 WHERE id_producto = ? AND id_variante NOT IN (?)",
      [idProducto, activas]
    );

    // Precios: si cambiaron, los activos se cierran hoy y entran los nuevos desde hoy.
    for (const idVariante of activas) {
      const [actuales] = await cx.query(
        `SELECT cantidad_desde AS desde, cantidad_hasta AS hasta, precio_unitario AS precio
           FROM precios WHERE id_variante = ? AND activo = 1 ORDER BY cantidad_desde`,
        [idVariante]
      );
      const enCentavos = actuales.map((r) => ({ ...r, precio: aCentavos(r.precio) }));
      if (mismosRangos(enCentavos, rangos)) continue;
      await cx.query(
        `UPDATE precios SET activo = 0, vigente_hasta = GREATEST(vigente_desde, ?)
          WHERE id_variante = ? AND activo = 1`,
        [hoy, idVariante]
      );
      for (const r of rangos) {
        await cx.query(
          `INSERT INTO precios (id_variante, precio_unitario, cantidad_desde, cantidad_hasta, vigente_desde)
           VALUES (?, ?, ?, ?, ?)`,
          [idVariante, aTextoDecimal(r.precio), r.desde, r.hasta, hoy]
        );
      }
    }
    return idProducto;
  }

  async function crear(cuerpo) {
    const f = validar(esquemaFicha, cuerpo);
    const id = await conTransaccion(db, (cx) => aplicar(cx, null, f));
    return ficha(id);
  }

  async function bloquear(cx, id) {
    const [[p]] = await cx.query(
      "SELECT id_producto FROM productos WHERE id_producto = ? FOR UPDATE",
      [id]
    );
    if (!p) throw noExiste();
  }

  async function editar(idTexto, cuerpo) {
    const id = idValido(idTexto);
    const f = validar(esquemaFicha, cuerpo);
    await conTransaccion(db, async (cx) => {
      await bloquear(cx, id);
      await aplicar(cx, id, f);
    });
    return ficha(id);
  }

  async function eliminar(idTexto) {
    const id = idValido(idTexto);
    const resultado = await conTransaccion(db, async (cx) => {
      await bloquear(cx, id);
      const [[{ cotizado }]] = await cx.query(
        `SELECT EXISTS (SELECT 1 FROM detalle_cotizacion d JOIN variantes v ON v.id_variante = d.id_variante
                         WHERE v.id_producto = ?) AS cotizado`,
        [id]
      );
      if (cotizado) {
        await cx.query("UPDATE productos SET activo = 0 WHERE id_producto = ?", [id]);
        return { accion: "desactivado", archivos: [] };
      }
      const [archivos] = await cx.query("SELECT ruta FROM producto_archivo WHERE id_producto = ?", [
        id
      ]);
      await cx.query(
        "DELETE FROM precios WHERE id_variante IN (SELECT id_variante FROM variantes WHERE id_producto = ?)",
        [id]
      );
      await cx.query("DELETE FROM variantes WHERE id_producto = ?", [id]);
      await cx.query("DELETE FROM productos WHERE id_producto = ?", [id]); // colores y archivos: CASCADE
      return { accion: "borrado", archivos: archivos.map((a) => a.ruta) };
    });
    await Promise.allSettled(resultado.archivos.map((r) => almacen.borrar(r)));
    return { accion: resultado.accion };
  }

  async function subirFoto(idTexto, cara, archivo) {
    const id = idValido(idTexto);
    if (!(cara in CARAS))
      throw new ErrorApi(404, "NO_ENCONTRADO", "Solo hay foto de frente y de reverso.");
    if (!archivo) throw new ErrorApi(400, "DATOS_INVALIDOS", "Falta la imagen.");
    const tipo = detectarImagen(archivo.buffer);
    if (!tipo) throw new ErrorApi(415, "ARCHIVO_NO_PERMITIDO", "La foto debe ser JPG, PNG o WebP.");
    const ruta = `productos/${id}/${randomBytes(12).toString("hex")}.${EXTENSION[tipo]}`;
    await almacen.guardar(ruta, archivo.buffer, tipo);
    let anterior = null;
    try {
      await conTransaccion(db, async (cx) => {
        await bloquear(cx, id);
        const [[vieja]] = await cx.query(
          "SELECT ruta FROM producto_archivo WHERE id_producto = ? AND tipo = 'IMAGEN' AND cara = ?",
          [id, cara]
        );
        anterior = vieja?.ruta ?? null;
        await cx.query(
          "DELETE FROM producto_archivo WHERE id_producto = ? AND tipo = 'IMAGEN' AND cara = ?",
          [id, cara]
        );
        await cx.query(
          `INSERT INTO producto_archivo (id_producto, tipo, cara, ruta, nombre_original, tipo_mime, tamano_bytes, orden)
           VALUES (?, 'IMAGEN', ?, ?, ?, ?, ?, ?)`,
          [
            id,
            cara,
            ruta,
            String(archivo.originalname || "foto").slice(0, 255),
            tipo,
            archivo.size,
            CARAS[cara]
          ]
        );
      });
    } catch (e) {
      await almacen.borrar(ruta).catch(() => {});
      throw e;
    }
    if (anterior) await almacen.borrar(anterior).catch(() => {});
    return ficha(id);
  }

  /**
   * Agrega una foto al final de la galería. Igual que subirFoto: el archivo se
   * guarda FUERA de la transacción (con ALMACEN=bd, guardar usa otra conexión
   * del pool; hacerlo con el producto bloqueado podría agotar el pool). El
   * límite se revisa antes (respuesta rápida, sin guardar nada) y otra vez con
   * el producto bloqueado (la que vale). Si algo falla, se borra lo guardado.
   */
  async function subirGaleria(idTexto, archivo) {
    const id = idValido(idTexto);
    if (!archivo) throw new ErrorApi(400, "DATOS_INVALIDOS", "Falta la imagen.");
    const tipo = detectarImagen(archivo.buffer);
    if (!tipo) throw new ErrorApi(415, "ARCHIVO_NO_PERMITIDO", "La foto debe ser JPG, PNG o WebP.");
    const contar = async (cx, bloqueo = "") => {
      const [[g]] = await cx.query(
        `SELECT COUNT(*) AS n, MAX(orden) AS ultimo FROM producto_archivo
          WHERE id_producto = ? AND tipo = 'IMAGEN' AND cara = 'galeria'${bloqueo}`,
        [id]
      );
      if (g.n >= MAX_GALERIA) {
        throw new ErrorApi(
          409,
          "LIMITE_GALERIA",
          `La galería admite hasta ${MAX_GALERIA} fotos. Quita alguna para agregar otra.`
        );
      }
      return g;
    };
    const [[existe]] = await db.query("SELECT 1 AS si FROM productos WHERE id_producto = ?", [id]);
    if (!existe) throw noExiste();
    await contar(db);

    const ruta = `productos/${id}/${randomBytes(12).toString("hex")}.${EXTENSION[tipo]}`;
    await almacen.guardar(ruta, archivo.buffer, tipo);
    try {
      await conTransaccion(db, async (cx) => {
        await bloquear(cx, id);
        const g = await contar(cx, " FOR UPDATE");
        await cx.query(
          `INSERT INTO producto_archivo (id_producto, tipo, cara, ruta, nombre_original, tipo_mime, tamano_bytes, orden)
           VALUES (?, 'IMAGEN', 'galeria', ?, ?, ?, ?, ?)`,
          [
            id,
            ruta,
            String(archivo.originalname || "foto").slice(0, 255),
            tipo,
            archivo.size,
            Math.max(ORDEN_GALERIA, Number(g.ultimo ?? 0) + 1)
          ]
        );
      });
    } catch (e) {
      await almacen.borrar(ruta).catch(() => {});
      throw e;
    }
    return ficha(id);
  }

  async function quitarGaleria(idTexto, idArchivoTexto) {
    const id = idValido(idTexto);
    const idArchivo = /^[1-9]\d{0,18}$/.test(String(idArchivoTexto)) ? idArchivoTexto : null;
    const ruta = await conTransaccion(db, async (cx) => {
      await bloquear(cx, id);
      if (!idArchivo) return null;
      const [[f]] = await cx.query(
        `SELECT ruta FROM producto_archivo
          WHERE id_archivo_producto = ? AND id_producto = ? AND tipo = 'IMAGEN' AND cara = 'galeria'`,
        [idArchivo, id]
      );
      if (!f) return null;
      await cx.query("DELETE FROM producto_archivo WHERE id_archivo_producto = ?", [idArchivo]);
      return f.ruta;
    });
    if (!ruta)
      throw new ErrorApi(404, "NO_ENCONTRADO", "Esa foto no está en la galería del producto.");
    await almacen.borrar(ruta).catch(() => {});
    return ficha(id);
  }

  async function quitarFoto(idTexto, cara) {
    const id = idValido(idTexto);
    if (!(cara in CARAS))
      throw new ErrorApi(404, "NO_ENCONTRADO", "Solo hay foto de frente y de reverso.");
    const rutas = await conTransaccion(db, async (cx) => {
      await bloquear(cx, id);
      const [filas] = await cx.query(
        "SELECT ruta FROM producto_archivo WHERE id_producto = ? AND tipo = 'IMAGEN' AND cara = ?",
        [id, cara]
      );
      await cx.query(
        "DELETE FROM producto_archivo WHERE id_producto = ? AND tipo = 'IMAGEN' AND cara = ?",
        [id, cara]
      );
      return filas.map((f) => f.ruta);
    });
    await Promise.allSettled(rutas.map((r) => almacen.borrar(r)));
    return ficha(id);
  }

  async function guardarTematicas(cuerpo) {
    const { tematicas } = validar(esquemaTematicas, cuerpo);
    const nombres = new Set(tematicas.map((t) => t.nombre.toLowerCase()));
    if (nombres.size !== tematicas.length)
      throw new ErrorApi(400, "DATOS_INVALIDOS", "Hay temáticas repetidas.");
    try {
      await conTransaccion(db, async (cx) => {
        const [actuales] = await cx.query(
          "SELECT id_tematica AS id, nombre FROM tematicas FOR UPDATE"
        );
        for (const t of tematicas) {
          const existe = actuales.find((a) => a.nombre.toLowerCase() === t.nombre.toLowerCase());
          if (existe) {
            await cx.query(
              "UPDATE tematicas SET nombre = ?, motivo = ?, activa = 1 WHERE id_tematica = ?",
              [t.nombre, t.motivo, existe.id]
            );
          } else {
            await cx.query("INSERT INTO tematicas (nombre, motivo) VALUES (?, ?)", [
              t.nombre,
              t.motivo
            ]);
          }
        }
        // Las que ya no están se desactivan: las cotizaciones que las usaron las siguen mostrando.
        for (const a of actuales) {
          if (!nombres.has(a.nombre.toLowerCase())) {
            await cx.query("UPDATE tematicas SET activa = 0 WHERE id_tematica = ?", [a.id]);
          }
        }
      });
    } catch (e) {
      // Dos personas guardando a la vez la misma temática nueva: la segunda reintenta.
      if (e.code === "ER_DUP_ENTRY") {
        throw new ErrorApi(
          409,
          "TEMATICA_DUPLICADA",
          "Alguien más guardó las temáticas al mismo tiempo. Recarga e inténtalo de nuevo."
        );
      }
      throw e;
    }
    return catalogo();
  }

  return {
    catalogo,
    crear,
    editar,
    eliminar,
    subirFoto,
    quitarFoto,
    subirGaleria,
    quitarGaleria,
    guardarTematicas
  };
}

const envolver = (fn) => (req, res, next) => fn(req, res).catch(next);

export function rutasGestionCatalogo(deps) {
  const s = crearGestionCatalogo(deps);
  const subida = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 5 * 1024 * 1024, files: 1, fields: 0, parts: 1 }
  });

  const catalogo = express.Router();
  catalogo.get(
    "/",
    envolver(async (_req, res) => res.json(await s.catalogo()))
  );

  const productos = express.Router();
  productos.post(
    "/",
    envolver(async (req, res) => res.status(201).json(await s.crear(req.body)))
  );
  productos.put(
    "/:id",
    envolver(async (req, res) => res.json(await s.editar(req.params.id, req.body)))
  );
  productos.delete(
    "/:id",
    envolver(async (req, res) => res.json(await s.eliminar(req.params.id)))
  );
  productos.put(
    "/:id/foto/:cara",
    subida.single("archivo"),
    envolver(async (req, res) =>
      res.json(await s.subirFoto(req.params.id, req.params.cara, req.file))
    )
  );
  productos.post(
    "/:id/galeria",
    subida.single("archivo"),
    envolver(async (req, res) =>
      res.status(201).json(await s.subirGaleria(req.params.id, req.file))
    )
  );
  productos.delete(
    "/:id/galeria/:idArchivo",
    envolver(async (req, res) =>
      res.json(await s.quitarGaleria(req.params.id, req.params.idArchivo))
    )
  );
  productos.delete(
    "/:id/foto/:cara",
    envolver(async (req, res) => res.json(await s.quitarFoto(req.params.id, req.params.cara)))
  );

  const tematicas = express.Router();
  tematicas.put(
    "/",
    envolver(async (req, res) => res.json(await s.guardarTematicas(req.body)))
  );
  return { catalogo, productos, tematicas };
}
