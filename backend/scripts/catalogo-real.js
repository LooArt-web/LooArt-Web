/**
 * npm run catalogo:cargar — carga el catálogo real (database/semillas/catalogo-luis):
 * 11 productos con sus precios y 31 fotos de trabajos realizados.
 * Idempotente: lo que ya existe no se toca y no se duplican fotos.
 * Requiere V005 (galería y maqueta botella). Usa el almacén de ALMACEN (bd en producción).
 */
import { leerConfig } from "../src/config.js";
import { crearPool } from "../src/db.js";
import { crearAlmacen } from "../src/almacen/index.js";
import { cargarCatalogoReal, leerCatalogoReal } from "../src/catalogo-real.js";

const config = leerConfig(process.env);
const pool = crearPool(config);
try {
  const r = await cargarCatalogoReal(
    { db: pool, almacen: crearAlmacen(config, pool), reloj: () => new Date() },
    await leerCatalogoReal()
  );
  console.log(JSON.stringify({ accion: "cargar", almacen: config.almacen.tipo, ...r }));
} catch (e) {
  console.error(`No se pudo cargar el catálogo: ${e.message}`);
  process.exitCode = 1;
} finally {
  await pool.end();
}
