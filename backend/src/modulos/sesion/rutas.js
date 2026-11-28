import express from "express";
import { rateLimit } from "express-rate-limit";
import { ErrorApi } from "../../errores.js";
import { cookieSesion, COOKIE_BORRADA } from "../../middleware/panel.js";
import { crearServicioSesion } from "./servicio.js";

/** POST /api/admin/sesion (entrar). Va antes de exigirSesion. */
export function rutaEntrar({ db, reloj, config, limite }) {
  const servicio = crearServicioSesion({ db, reloj, config });
  const router = express.Router();
  const limiteLogin = rateLimit({
    windowMs: limite.ventanaMs,
    limit: limite.max,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    handler: (_req, _res, next) =>
      next(new ErrorApi(429, "DEMASIADOS_INTENTOS", "Demasiados intentos. Espera unos minutos."))
  });

  router.post("/", limiteLogin, async (req, res, next) => {
    try {
      const { token, usuario, csrf } = await servicio.entrar(req.body);
      res.append("Set-Cookie", cookieSesion(token));
      res.json({ usuario, csrf });
    } catch (e) {
      next(e);
    }
  });
  return router;
}

/** GET, DELETE /api/admin/sesion y PUT /api/admin/sesion/contrasena (ya con sesión). */
export function rutasSesion({ db, reloj, config }) {
  const servicio = crearServicioSesion({ db, reloj, config });
  const router = express.Router();

  router.get("/", (req, res) => res.json({ usuario: req.usuario, csrf: req.sesion.csrf }));

  router.delete("/", async (req, res, next) => {
    try {
      await servicio.salir(req.sesion.id);
      res.append("Set-Cookie", COOKIE_BORRADA);
      res.status(204).end();
    } catch (e) {
      next(e);
    }
  });

  router.put("/contrasena", async (req, res, next) => {
    try {
      await servicio.cambiarClave(req.usuario, req.sesion.id, req.body);
      res.status(204).end();
    } catch (e) {
      next(e);
    }
  });
  return router;
}
