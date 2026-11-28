import express from "express";
import { crearServicioUsuarios } from "./servicio.js";

const envolver = (fn) => (req, res, next) => fn(req, res).catch(next);

export function rutasUsuarios({ db, reloj }) {
  const s = crearServicioUsuarios({ db, reloj });
  const router = express.Router();

  router.get(
    "/",
    envolver(async (_req, res) => res.json({ datos: await s.listar() }))
  );
  router.post(
    "/",
    envolver(async (req, res) => res.status(201).json(await s.crear(req.body)))
  );
  router.patch(
    "/:id",
    envolver(async (req, res) => res.json(await s.editar(req.usuario, req.params.id, req.body)))
  );
  router.post(
    "/:id/contrasena",
    envolver(async (req, res) => {
      await s.restablecer(req.usuario, req.params.id, req.body);
      res.status(204).end();
    })
  );
  router.delete(
    "/:id",
    envolver(async (req, res) => {
      await s.eliminar(req.usuario, req.params.id);
      res.status(204).end();
    })
  );
  return router;
}
