import express from "express";
import { idSolicitud } from "./middleware/idSolicitud.js";
import { seguridadBase } from "./middleware/seguridad.js";
import { validarOrigen } from "./middleware/origen.js";
import { manejadorErrores, noEncontrado } from "./errores.js";
import { rutasSalud } from "./modulos/salud/rutas.js";
import { rutasCatalogo } from "./modulos/catalogo/rutas.js";
import { rutasCotizaciones } from "./modulos/cotizaciones/rutas.js";
import { crearAlmacen } from "./almacen/index.js";
import { rutasArchivos } from "./modulos/archivos/rutas.js";
import { rutasPanel } from "./modulos/panel.js";

/**
 * Por IP cada 15 minutos: 10 altas de cotización, 20 descargas de PDF y 10 intentos
 * de inicio de sesión del panel (configurable en pruebas).
 */
const LIMITES = {
  cotizaciones: { ventanaMs: 15 * 60 * 1000, max: 10 },
  pdf: { ventanaMs: 15 * 60 * 1000, max: 20 },
  login: { ventanaMs: 15 * 60 * 1000, max: 10 }
};

const registroConsola = {
  error: (obj) => console.error(JSON.stringify(obj)),
  info: (obj) => console.log(JSON.stringify(obj))
};

/**
 * Arma la aplicación. Las dependencias se inyectan para poder probarla
 * con un MySQL real o con uno que simula estar caído.
 * @param {{ config: object, db: { query: Function }, almacen?: object,
 *           reloj?: () => Date, limites?: object, registro?: object }} deps
 */
export function crearApp({
  config,
  db,
  almacen = crearAlmacen(config, db),
  reloj = () => new Date(),
  limites = LIMITES,
  registro = registroConsola
}) {
  // Lo que no se indique (en pruebas) usa el valor por omisión.
  limites = { ...LIMITES, ...limites };
  const app = express();
  app.disable("x-powered-by");
  // Render pone un balanceador delante: la IP del cliente directo llega en X-Forwarded-For.
  app.set("trust proxy", 1);

  app.use(idSolicitud);
  // El secreto del proxy se revisa antes de leer el cuerpo: sin él no se procesa nada.
  app.use(validarOrigen(config));
  app.use(seguridadBase(config));

  app.use("/api/salud", rutasSalud({ db, registro }));
  const { catalogo, tematicas } = rutasCatalogo({ db, almacen, reloj });
  app.use("/api/catalogo", catalogo);
  app.use("/api/tematicas", tematicas);
  app.use(
    "/api/cotizaciones",
    rutasCotizaciones({ db, almacen, reloj, limites, registro, config })
  );

  app.use("/api/archivos", rutasArchivos({ almacen }));
  app.use("/api/admin", rutasPanel({ config, db, almacen, reloj, limites }));

  app.use(noEncontrado);
  app.use(manejadorErrores(registro));
  return app;
}
