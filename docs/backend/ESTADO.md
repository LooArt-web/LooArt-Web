# Estado del back-end — 28-nov-2026

- **En línea:** https://looart-web.pages.dev (Pages) → proxy `/api` → `looart-api` en Render (Oregon) → TiDB Starter `looart` (us-west-2). Monitor de cron-job.org cada 10 min. Cómo recrearlo: `DESPLIEGUE.md`.
- **main:** V001–V003, fases 1 a 4, bloque B (B1–B5, B7) y, con este PR, C5 (catálogo `[Prueba]`), fase 10 (el sitio público usa la API) y el movimiento lateral del diseño en termos 3D.
- **Pruebas:** 174/174 con `npm ci` · restricciones V001 22 · V002 8 · V003 6, también contra TiDB · flujo completo del visitante probado en Chrome contra el proxy real.
- **Ya funciona en línea:** catálogo, alta con imagen de referencia, folio `LA-2026-NNNNNN`, PDF y enlace de WhatsApp del servidor, Mis cotizaciones por token.
- **Siguiente:** fase 5 (inicio de sesión del panel; antes, Zoram responde P3) → fases 6 y 7 (el panel `admin/` aún usa datos locales del navegador) → 9 con el cron de B6.
- **Decisiones:** P1, P2, P6 · token mal formado → 404 · WhatsApp solo en `WHATSAPP_NEGOCIO` · sin reescribir historial · ADR-002 temporal (Render + TiDB + almacenamiento `bd`).
- **Abiertas (con dueño):**
  - P3 SUPERUSUARIO, al iniciar la fase 5. Dueño: Zoram.
  - Catálogo real y precios del cliente: se cargan con el panel (fase 6) y luego `demo:borrar`. Dueño: Zoram (pedirlo al cliente).
  - B6 (depuración programada y respaldos documentados). Dueño: Claude, con la fase 9.
- **Herramientas:** conector de GitHub salvo `.github/workflows/` (403): esos se editan en el navegador.
