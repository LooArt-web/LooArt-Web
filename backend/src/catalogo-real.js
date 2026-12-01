/**
 * Catálogo real del negocio (database/semillas/catalogo-luis).
 *
 * Son los 11 productos del diseño v10 de Luis, con los precios que el equipo
 * confirmó como reales (2026-12-01), y sus fotos de trabajos realizados.
 * Se cargan con el MISMO servicio que usa el panel (validación Zod, precios en
 * DECIMAL, fotos revisadas por sus bytes), así que no hay un segundo camino de
 * escritura que pueda dejar datos distintos.
 *
 * Idempotente: un producto que ya existe (por nombre) no se toca, y de cada
 * producto solo se suben las fotos cuyo nombre de archivo aún no está en su
 * galería. Si una corrida falla a la mitad, la siguiente completa lo que faltó.
 */
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { crearGestionCatalogo } from "./modulos/gestion/catalogo.js";

export const DIR_CATALOGO_REAL = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../database/semillas/catalogo-luis"
);

/** Pesos (número del archivo de datos) → texto DECIMAL exacto. */
const decimal = (pesos) => (Math.round(Number(pesos) * 100) / 100).toFixed(2);

export async function leerCatalogoReal(dir = DIR_CATALOGO_REAL) {
  const datos = JSON.parse(await readFile(path.join(dir, "catalogo.json"), "utf8"));
  return { productos: datos.productos ?? [] };
}

/** Producto del archivo de datos → cuerpo de la ficha del panel. Función pura. */
export function fichaDe(p) {
  return {
    nombre: p.nombre,
    categoria: p.categoria,
    descripcion: p.descripcion || "",
    maqueta: p.maqueta,
    minimo: p.minimo,
    precio: decimal(p.precio),
    mayoreo: p.mayoreo ? { desde: p.mayoreo.desde, precio: decimal(p.mayoreo.precio) } : null,
    presentaciones: p.presentaciones ?? [],
    colores: (p.colores ?? []).map((c) => ({ nombre: c.nombre, hex: c.hex })),
    activo: true,
    recorte: null
  };
}

/**
 * La galería y la maqueta 'botella' necesitan V005. Si la base lleva registro de
 * migraciones (producción) y no la tiene, se detiene antes de escribir nada.
 */
export async function exigirV005(db) {
  const [[{ n }]] = await db.query(
    `SELECT COUNT(*) AS n FROM information_schema.tables
      WHERE table_schema = 'looart1' AND table_name = 'migraciones_aplicadas'`
  );
  if (!n) return;
  const [filas] = await db.query("SELECT version FROM looart1.migraciones_aplicadas");
  if (!filas.some((f) => f.version === "V005")) {
    throw new Error(
      "La base no tiene V005 (galería y maqueta botella). Corre antes el workflow “Preparar BD de producción”."
    );
  }
}

export async function cargarCatalogoReal(
  { db, almacen, reloj },
  { productos },
  dir = DIR_CATALOGO_REAL
) {
  await exigirV005(db);
  const gestion = crearGestionCatalogo({ db, almacen, reloj });
  const r = { productosNuevos: 0, productosExistentes: 0, fotosSubidas: 0 };

  for (const p of productos) {
    const [[hay]] = await db.query("SELECT id_producto AS id FROM productos WHERE nombre = ?", [
      p.nombre
    ]);
    let id = hay?.id;
    if (id) r.productosExistentes++;
    else {
      id = (await gestion.crear(fichaDe(p))).id;
      r.productosNuevos++;
    }

    const [ya] = await db.query(
      `SELECT nombre_original AS nombre FROM producto_archivo
        WHERE id_producto = ? AND tipo = 'IMAGEN' AND cara = 'galeria'`,
      [id]
    );
    const subidas = new Set(ya.map((f) => f.nombre));
    for (const archivo of p.fotos ?? []) {
      if (subidas.has(archivo)) continue;
      const buffer = await readFile(path.join(dir, "fotos", path.basename(archivo)));
      await gestion.subirGaleria(id, { buffer, originalname: archivo, size: buffer.length });
      r.fotosSubidas++;
    }
  }
  return r;
}
