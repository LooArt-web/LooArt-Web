/**
 * Catálogo de demostración (C5 del prompt v4).
 *
 * Mientras el cliente no entregue su catálogo real, se carga el del equipo
 * (js/data/productos.js) con el prefijo "[Prueba]" en cada nombre. Todos sus
 * precios son de ejemplo: no se marcan como confirmados en ningún lado.
 * `borrarDemo` quita solo lo que lleva el prefijo, así que el catálogo real
 * se carga después sin tocar el código.
 */
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import { hoyMx } from "./dominio/fechas.js";

export const PREFIJO = "[Prueba] ";
const ARCHIVO_FRONT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../js/data/productos.js"
);
const MAQUETAS = new Set(["termo", "botella", "taza", "pin", "caja", "sticker", "foto"]);
const MOTIVOS = new Set([
  "puntos",
  "estrellas",
  "flores",
  "rayas",
  "cuadros",
  "corazones",
  "ondas"
]);
const DESCRIPCION = "Producto de demostración. Precios de ejemplo, no confirmados por el negocio.";

/** "[Presentación A]" → "Presentación A": los corchetes marcaban un dato pendiente. */
const sinCorchetes = (s) =>
  String(s)
    .trim()
    .replace(/^\[(.*)\]$/, "$1")
    .trim();
const conPrefijo = (s) => PREFIJO + sinCorchetes(s);
/** Pesos (número del archivo del front) → texto DECIMAL exacto. */
const decimal = (pesos) => (Math.round(Number(pesos) * 100) / 100).toFixed(2);

/**
 * Lee el catálogo del front en un contexto aislado (no toca el global de Node).
 * El archivo es del propio repositorio; aun así se ejecuta sin acceso a nada.
 */
export async function leerCatalogoFront(archivo = ARCHIVO_FRONT) {
  const codigo = await readFile(archivo, "utf8");
  const ventana = {};
  vm.runInNewContext(codigo, { window: ventana }, { filename: archivo, timeout: 1000 });
  const L = ventana.LooArt ?? {};
  return {
    productos: L.productos ?? [],
    tematicas: L.tematicas ?? [],
    patrones: L.patronesTematica ?? {}
  };
}

function rangos(p) {
  const desde = p.mayoreo && Number(p.mayoreo.desde);
  if (!desde || desde <= 1) return [{ desde: 1, hasta: null, precio: decimal(p.precio) }];
  return [
    { desde: 1, hasta: desde - 1, precio: decimal(p.precio) },
    { desde, hasta: null, precio: decimal(p.mayoreo.precio) }
  ];
}

/** Datos del front → filas para la BD. Función pura. */
export function planDemo({ productos, tematicas, patrones }) {
  const categorias = [...new Set(productos.map((p) => conPrefijo(p.categoria || "Otros")))];
  return {
    categorias,
    productos: productos.map((p) => ({
      nombre: conPrefijo(p.nombre),
      categoria: conPrefijo(p.categoria || "Otros"),
      descripcion: DESCRIPCION,
      maqueta: MAQUETAS.has(p.modelo) ? p.modelo : "caja",
      minimo: Math.max(1, Number(p.minimo) || 1),
      variantes: p.presentaciones?.length ? p.presentaciones.map(sinCorchetes) : ["Única"],
      precios: rangos(p),
      colores: (p.colores ?? [])
        .filter((c) => c && /^#[0-9A-Fa-f]{6}$/.test(c.hex ?? ""))
        .map((c, i) => ({ nombre: c.nombre, hex: c.hex, orden: i + 1 }))
    })),
    tematicas: tematicas.map((t) => {
      const motivo = patrones?.[t]?.motivo;
      return { nombre: conPrefijo(t), motivo: MOTIVOS.has(motivo) ? motivo : null };
    })
  };
}

/**
 * Inserta lo que falte, en una transacción. Devuelve cuántas filas nuevas puso.
 * Se busca antes de insertar (con FOR UPDATE): mysql2 activa CLIENT_FOUND_ROWS,
 * así que affectedRows no distingue una fila nueva de una que ya existía.
 */
export async function sembrarDemo(pool, plan, ahora = new Date()) {
  const hoy = hoyMx(ahora);
  const cuenta = { categorias: 0, productos: 0, variantes: 0, precios: 0, tematicas: 0 };
  const cx = await pool.getConnection();
  try {
    await cx.beginTransaction();
    /**
     * Id de la fila que cumple `donde`; si no existe, la inserta y la cuenta.
     * Si existe pero `borrarDemo` la desactivó (columna `activa`), se reactiva:
     * es la misma fila [Prueba], no una nueva.
     */
    const obtenerOCrear = async (tabla, id, donde, fila, clave, activa) => {
      const columnas = Object.keys(donde);
      const [[hay]] = await cx.query(
        `SELECT ${id} AS id FROM ${tabla} WHERE ${columnas.map((c) => `${c} = ?`).join(" AND ")} FOR UPDATE`,
        Object.values(donde)
      );
      if (hay) {
        if (activa) {
          await cx.query(`UPDATE ${tabla} SET ${activa} = 1 WHERE ${id} = ? AND ${activa} = 0`, [
            hay.id
          ]);
        }
        return hay.id;
      }
      const [r] = await cx.query(`INSERT INTO ${tabla} SET ?`, [{ ...donde, ...fila }]);
      if (clave) cuenta[clave]++;
      return r.insertId;
    };

    const idCategoria = new Map();
    for (const nombre of plan.categorias) {
      idCategoria.set(
        nombre,
        await obtenerOCrear(
          "categorias",
          "id_categoria",
          { nombre },
          { descripcion: "Categoría de demostración." },
          "categorias",
          "activa"
        )
      );
    }

    for (const p of plan.productos) {
      const idProducto = await obtenerOCrear(
        "productos",
        "id_producto",
        { id_categoria: idCategoria.get(p.categoria), nombre: p.nombre },
        { descripcion: p.descripcion, maqueta: p.maqueta },
        "productos",
        "activo"
      );
      for (const c of p.colores) {
        await obtenerOCrear(
          "producto_color",
          "id_color",
          { id_producto: idProducto, nombre: c.nombre },
          { hex: c.hex, orden: c.orden },
          null,
          "activo"
        );
      }
      for (const nombre of p.variantes) {
        const idVariante = await obtenerOCrear(
          "variantes",
          "id_variante",
          { id_producto: idProducto, nombre, presentacion: "", material: "" },
          { cantidad_minima: p.minimo },
          "variantes",
          "activa"
        );
        // Sin UNIQUE en precios: solo se siembran si la variante no tiene ninguno activo
        // (los desactivados por borrarDemo quedan como historial).
        const [[{ n }]] = await cx.query(
          "SELECT COUNT(*) AS n FROM precios WHERE id_variante = ? AND activo = 1 FOR UPDATE",
          [idVariante]
        );
        if (n > 0) continue;
        for (const r of p.precios) {
          await cx.query(
            `INSERT INTO precios (id_variante, precio_unitario, cantidad_desde, cantidad_hasta, vigente_desde)
             VALUES (?, ?, ?, ?, ?)`,
            [idVariante, r.precio, r.desde, r.hasta, hoy]
          );
          cuenta.precios++;
        }
      }
    }

    for (const t of plan.tematicas) {
      await obtenerOCrear(
        "tematicas",
        "id_tematica",
        { nombre: t.nombre },
        { descripcion: "Temática de demostración.", motivo: t.motivo },
        "tematicas",
        "activa"
      );
    }

    await cx.commit();
    return cuenta;
  } catch (e) {
    await cx.rollback();
    throw e;
  } finally {
    cx.release();
  }
}

const ES_DEMO = (col) => `LEFT(${col}, ${PREFIJO.length}) = '${PREFIJO}'`;

/**
 * Quita el catálogo [Prueba]. Lo que ya aparece en una cotización emitida
 * no se borra (las cotizaciones guardan su renglón): se desactiva.
 */
export async function borrarDemo(pool) {
  const r = {
    productosBorrados: 0,
    productosDesactivados: 0,
    categoriasBorradas: 0,
    categoriasDesactivadas: 0,
    tematicasBorradas: 0,
    tematicasDesactivadas: 0
  };
  const cx = await pool.getConnection();
  try {
    await cx.beginTransaction();
    const [productos] = await cx.query(
      `SELECT p.id_producto AS id, p.activo,
              EXISTS (SELECT 1 FROM detalle_cotizacion d JOIN variantes v ON v.id_variante = d.id_variante
                       WHERE v.id_producto = p.id_producto) AS cotizado
         FROM productos p WHERE ${ES_DEMO("p.nombre")} FOR UPDATE`
    );
    for (const p of productos) {
      if (p.cotizado) {
        await cx.query(
          `UPDATE precios SET activo = 0 WHERE activo = 1
              AND id_variante IN (SELECT id_variante FROM variantes WHERE id_producto = ?)`,
          [p.id]
        );
        await cx.query("UPDATE variantes SET activa = 0 WHERE id_producto = ? AND activa = 1", [
          p.id
        ]);
        const [u] = await cx.query(
          "UPDATE productos SET activo = 0 WHERE id_producto = ? AND activo = 1",
          [p.id]
        );
        r.productosDesactivados += u.affectedRows;
        continue;
      }
      await cx.query(
        "DELETE FROM precios WHERE id_variante IN (SELECT id_variante FROM variantes WHERE id_producto = ?)",
        [p.id]
      );
      await cx.query("DELETE FROM variantes WHERE id_producto = ?", [p.id]);
      // producto_color y producto_archivo se van por ON DELETE CASCADE. Los objetos del
      // almacén de un producto [Prueba] con fotos subidas desde el panel (fase 6) quedarían
      // huérfanos: la limpieza programada de huérfanos (fase 9, B6) los recoge.
      await cx.query("DELETE FROM productos WHERE id_producto = ?", [p.id]);
      r.productosBorrados++;
    }

    const [borradas] = await cx.query(
      `DELETE FROM categorias WHERE ${ES_DEMO("nombre")}
          AND id_categoria NOT IN (SELECT id_categoria FROM productos)`
    );
    r.categoriasBorradas = borradas.affectedRows;
    const [desactivadas] = await cx.query(
      `UPDATE categorias SET activa = 0 WHERE ${ES_DEMO("nombre")} AND activa = 1`
    );
    r.categoriasDesactivadas = desactivadas.affectedRows;

    const [tBorradas] = await cx.query(
      `DELETE FROM tematicas WHERE ${ES_DEMO("nombre")}
          AND id_tematica NOT IN (SELECT id_tematica FROM personalizaciones WHERE id_tematica IS NOT NULL)`
    );
    r.tematicasBorradas = tBorradas.affectedRows;
    const [tDesactivadas] = await cx.query(
      `UPDATE tematicas SET activa = 0 WHERE ${ES_DEMO("nombre")} AND activa = 1`
    );
    r.tematicasDesactivadas = tDesactivadas.affectedRows;

    await cx.commit();
    return r;
  } catch (e) {
    await cx.rollback();
    throw e;
  } finally {
    cx.release();
  }
}
