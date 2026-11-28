/**
 * npm run demo:sembrar — carga el catálogo [Prueba] desde js/data/productos.js.
 * npm run demo:borrar  — quita solo lo [Prueba] (lo ya cotizado se desactiva).
 *
 * Ambos son idempotentes: correrlos dos veces no cambia nada la segunda vez.
 */
import { leerConfig } from "../src/config.js";
import { crearPool } from "../src/db.js";
import { borrarDemo, leerCatalogoFront, planDemo, sembrarDemo } from "../src/demo.js";

const accion = process.argv[2];
if (accion !== "sembrar" && accion !== "borrar") {
  console.error("Uso: node scripts/catalogo-demo.js sembrar|borrar");
  process.exit(2);
}

const pool = crearPool(leerConfig(process.env));
try {
  const r =
    accion === "sembrar"
      ? await sembrarDemo(pool, planDemo(await leerCatalogoFront()))
      : await borrarDemo(pool);
  console.log(JSON.stringify({ accion, ...r }));
} catch (e) {
  console.error(`No se pudo ${accion}: ${e.message}`);
  process.exitCode = 1;
} finally {
  await pool.end();
}
