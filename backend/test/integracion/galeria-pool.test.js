/**
 * Galería con ALMACEN=bd (como en producción): guardar la foto usa otra conexión
 * del pool. Si se guardara con el producto bloqueado dentro de la transacción,
 * varias subidas al mismo tiempo agotarían el pool y la API se quedaría colgada.
 */
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { baseLimpia } from "./ayudantes.js";
import { PNG } from "./ayudantes-cotizacion.js";
import mysql from "mysql2/promise";
import { opcionesConexion } from "../../src/db.js";
import { crearAlmacenBd } from "../../src/almacen/bd.js";
import { crearGestionCatalogo } from "../../src/modulos/gestion/catalogo.js";

let pool, chico;
before(async () => {
  let config;
  ({ config, pool } = await baseLimpia());
  chico = mysql.createPool({
    ...opcionesConexion(config),
    database: config.db.nombre,
    connectionLimit: 2,
    supportBigNumbers: true,
    dateStrings: true
  });
});
after(async () => {
  await chico?.end();
  await pool?.end();
});

test("4 fotos de galería al mismo tiempo con un pool de 2 conexiones terminan (sin bloqueo)", async () => {
  const gestion = crearGestionCatalogo({
    db: chico,
    almacen: crearAlmacenBd({ db: chico }),
    reloj: () => new Date("2026-12-01T18:00:00Z")
  });
  const { id } = await gestion.crear({
    nombre: "Concurrente",
    categoria: "Pruebas",
    descripcion: "",
    maqueta: "termo",
    minimo: 1,
    precio: "10.00",
    mayoreo: null,
    presentaciones: [],
    colores: [],
    activo: true,
    recorte: null
  });
  const foto = (i) => ({ buffer: PNG, originalname: `f${i}.png`, size: PNG.length });
  let reloj;
  const limite = new Promise((_, rechazar) => {
    reloj = setTimeout(() => rechazar(new Error("las subidas se quedaron bloqueadas")), 15000);
  });
  try {
    await Promise.race([
      Promise.all([1, 2, 3, 4].map((i) => gestion.subirGaleria(id, foto(i)))),
      limite
    ]);
  } finally {
    clearTimeout(reloj);
  }
  const ficha = (await gestion.catalogo()).productos.find((p) => p.id === id);
  assert.equal(ficha.galeria.length, 4);
  const [[{ n }]] = await chico.query(
    "SELECT COUNT(*) AS n FROM almacen_objeto WHERE clave LIKE ?",
    [`productos/${id}/%`]
  );
  assert.equal(n, 4, "una por foto, sin huérfanas");
});
