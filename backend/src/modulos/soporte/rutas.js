/**
 * GET /api/admin/soporte — diagnóstico para el SUPERUSUARIO (soporte técnico).
 * Solo conteos y estado: ni datos personales ni secretos ni valores de configuración.
 */
import express from "express";
import { ahoraMx } from "../../dominio/fechas.js";

export function rutasSoporte({ config, db, reloj }) {
  const router = express.Router();

  router.get("/", async (_req, res, next) => {
    try {
      const ahora = ahoraMx(reloj());
      const contar = async (sql, params = []) => Number((await db.query(sql, params))[0][0].n);
      let migraciones = [];
      try {
        const [filas] = await db.query(
          "SELECT version, aplicada_en AS aplicada FROM migraciones_aplicadas ORDER BY version"
        );
        migraciones = filas;
      } catch {
        // Bases creadas sin `npm run migrar` (pruebas locales) no tienen el registro.
      }
      res.json({
        bd: "ok",
        horaServidor: ahora,
        entorno: config.entorno,
        almacen: config.almacen.tipo,
        migraciones,
        conteos: {
          cotizaciones: await contar("SELECT COUNT(*) n FROM cotizaciones"),
          productosActivos: await contar("SELECT COUNT(*) n FROM productos WHERE activo = 1"),
          usuarios: await contar("SELECT COUNT(*) n FROM usuarios"),
          sesionesAbiertas: await contar("SELECT COUNT(*) n FROM sesiones WHERE expira > ?", [
            ahora
          ]),
          archivos: await contar("SELECT COUNT(*) n FROM almacen_objeto")
        }
      });
    } catch (e) {
      next(e);
    }
  });
  return router;
}
