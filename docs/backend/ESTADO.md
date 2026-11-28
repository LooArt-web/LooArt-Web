# Estado del back-end — 28-nov-2026

- **En línea:** https://looart-web.pages.dev (Pages) → proxy `/api` → `looart-api` en Render (Oregon) → TiDB Starter `looart` (us-west-2). Monitor de cron-job.org cada 10 min. Cómo recrearlo: `DESPLIEGUE.md`.
- **main:** V001–V003, fases 1 a 4, bloque B (B1–B5, B7), C5 (catálogo `[Prueba]`), fase 10 y, con este PR, V004 y las fases 5, 6 y 7: el panel `admin/` ya trabaja contra el servidor (inicio de sesión seguro, cotizaciones, catálogo y precios, temáticas, usuarios y soporte técnico).
- **Pruebas:** 231/231 con `npm ci` · restricciones V001 22 · V002 8 · V003 6 · V004 5, también contra TiDB · flujo del visitante y recorrido completo del panel (acceso, cambio obligado de contraseña, estados, productos con foto y recorte, usuarios, soporte) probados en Chrome contra el proxy.
- **Ya funciona en línea:** catálogo, alta con imagen de referencia, folio `LA-2026-NNNNNN`, PDF y enlace de WhatsApp del servidor, Mis cotizaciones por token.
- **Siguiente:** crear la primera cuenta del panel en producción (secreto `PANEL_CLAVE_TEMPORAL` + workflow *Crear usuario del panel*) → catálogo real del cliente → fase 9 con el cron de B6.
- **Decisiones:** P1, P2, P3 (Administrador y Soporte técnico con los mismos permisos, incluida la gestión de usuarios; solo Soporte técnico ve el diagnóstico), P6 · cuentas nuevas con contraseña temporal obligatoria de cambiar · token mal formado → 404 · WhatsApp solo en `WHATSAPP_NEGOCIO` · sin reescribir historial · ADR-002 temporal (Render + TiDB + almacenamiento `bd`).
- **Aceptado tras la revisión del panel:** el bloqueo por intentos responde 429 solo a cuentas que existen (lo frena el límite de 10 intentos por IP) · un Administrador puede crear o restablecer cuentas de Soporte técnico (mismos permisos, P3) · borrar una cotización la elimina con su historial.
- **Abiertas (con dueño):**
  - ¿Se permite borrar cotizaciones aceptadas o solo cancelarlas? Hoy se pueden borrar todas. Dueño: Zoram (preguntar al cliente).
  - Catálogo real y precios del cliente: el cliente o Zoram los cargan desde *Productos* y luego `demo:borrar`. Dueño: Zoram (pedirlo al cliente).
  - B6 (depuración programada y respaldos documentados). Dueño: Claude, con la fase 9.
- **Herramientas:** conector de GitHub salvo `.github/workflows/` (403): esos se editan en el navegador.
