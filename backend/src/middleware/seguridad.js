import helmet from "helmet";
import cors from "cors";
import express from "express";

/**
 * Cabeceras de seguridad, CORS con lista explícita y límite de tamaño del cuerpo.
 * @param {{ origenesPermitidos: string[] }} config
 */
export function seguridadBase(config) {
  return [
    helmet(),
    cors({
      // Lista exacta: nunca "*" junto con credenciales (la cookie del panel).
      origin: [...config.origenesPermitidos],
      credentials: true
    }),
    // 100 KB en todo. La ficha de producto del panel (con las máscaras del recorte) se lee
    // dentro del panel, con 1 MB y solo después de comprobar sesión y CSRF.
    jsonSegunRuta()
  ];
}

const jsonChico = express.json({ limit: "100kb" });
export const jsonFicha = express.json({ limit: "1mb" });

function jsonSegunRuta() {
  return (req, res, next) =>
    req.path.startsWith("/api/admin/productos") ? next() : jsonChico(req, res, next);
}
