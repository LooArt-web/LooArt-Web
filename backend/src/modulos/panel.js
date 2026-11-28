/**
 * /api/admin: todo lo del panel del negocio (fases 5 a 7).
 * Cada ruta de aquí exige sesión; los cambios exigen además Origin del sitio y
 * X-CSRF-Token; con contraseña temporal solo se puede cambiar la contraseña.
 */
import express from "express";
import { jsonFicha } from "../middleware/seguridad.js";
import { crearGuardias } from "../middleware/panel.js";
import { rutaEntrar, rutasSesion } from "./sesion/rutas.js";
import { rutasUsuarios } from "./usuarios/rutas.js";
import { rutasSoporte } from "./soporte/rutas.js";
import { rutasGestionCotizaciones } from "./gestion/cotizaciones.js";
import { rutasGestionCatalogo } from "./gestion/catalogo.js";

export function rutasPanel({ config, db, almacen, reloj, limites }) {
  const g = crearGuardias({ config, db, reloj });
  const router = express.Router();
  router.use(g.sinCache, g.exigirOrigen);

  router.use("/sesion", rutaEntrar({ db, reloj, config, limite: limites.login }));
  router.use(g.exigirSesion, g.exigirCsrf);
  router.use("/sesion", rutasSesion({ db, reloj, config }));

  router.use(g.exigirClaveDefinitiva);
  router.use("/usuarios", rutasUsuarios({ db, reloj }));
  const gestion = rutasGestionCotizaciones({ db, almacen, reloj, config });
  router.use("/cotizaciones", gestion.cotizaciones);
  router.use("/estatus", gestion.estatus);
  router.use("/archivos/referencias", gestion.referencias);
  const catalogo = rutasGestionCatalogo({ db, almacen, reloj });
  router.use("/catalogo", catalogo.catalogo);
  router.use("/productos", jsonFicha, catalogo.productos);
  router.use("/tematicas", catalogo.tematicas);
  router.use("/soporte", g.exigirRol("SUPERUSUARIO"), rutasSoporte({ config, db, almacen, reloj }));
  return router;
}
