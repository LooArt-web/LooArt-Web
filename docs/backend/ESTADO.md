# Estado del back-end — 1-dic-2026

- **En línea:** https://looart-web.pages.dev (Pages) → proxy `/api` → `looart-api` en Render (Oregon) → TiDB Starter `looart` (us-west-2). Monitor de cron-job.org cada 10 min. Cómo recrearlo: `DESPLIEGUE.md`.
- **main:** V001–V003, fases 1 a 4, bloque B (B1–B5, B7), C5 (catálogo `[Prueba]`), fase 10 y, con este PR, V004 y las fases 5, 6 y 7: el panel `admin/` ya trabaja contra el servidor (inicio de sesión seguro, cotizaciones, catálogo y precios, temáticas, usuarios y soporte técnico).
- **Diseño v10 de Luis** (PR #12, en línea) y, con el PR de la galería: **V005** (fotos de trabajos realizados y maqueta `botella`) y el **catálogo real** de Luis (11 productos, precios confirmados, 31 fotos) en `database/semillas/catalogo-luis/`.
- **Pruebas:** 250/250 con `npm ci` · restricciones V001 22 · V002 8 · V003 6 · V004 5 · V005 4 · flujo del visitante y recorrido completo del panel (acceso, cambio obligado de contraseña, estados, productos con foto y recorte, usuarios, soporte) probados en Chrome contra el proxy.
- **Ya funciona en línea:** catálogo, alta con imagen de referencia, folio `LA-2026-NNNNNN`, PDF y enlace de WhatsApp del servidor, Mis cotizaciones por token.
- **Siguiente:** crear la primera cuenta del panel en producción (secreto `PANEL_CLAVE_TEMPORAL` + workflow *Crear usuario del panel*) → catálogo real del cliente → fase 9 con el cron de B6.
- **Decisiones:** P1, P2, P3 (Administrador y Soporte técnico con los mismos permisos, incluida la gestión de usuarios; solo Soporte técnico ve el diagnóstico), P6 · cuentas nuevas con contraseña temporal obligatoria de cambiar · token mal formado → 404 · WhatsApp solo en `WHATSAPP_NEGOCIO` · sin reescribir historial · ADR-002 temporal (Render + TiDB + almacenamiento `bd`).
- **Aceptado tras la revisión del panel:** el bloqueo por intentos responde 429 solo a cuentas que existen (lo frena el límite de 10 intentos por IP) · un Administrador puede crear o restablecer cuentas de Soporte técnico (mismos permisos, P3) · borrar una cotización la elimina con su historial.
- **Abiertas (con dueño):**
  - ¿Se permite borrar cotizaciones aceptadas o solo cancelarlas? Hoy se pueden borrar todas. Dueño: Zoram (preguntar al cliente).
  - Temáticas reales: las de Luis también eran de ejemplo. Al borrar lo `[Prueba]` solo queda “Libre”; el cliente las agrega en *Productos → Temáticas*. Dueño: Zoram (pedirlas al cliente).
  - B6 (depuración programada y respaldos documentados). Dueño: Claude, con la fase 9.
- **Herramientas:** conector de GitHub salvo `.github/workflows/` (403): esos se editan en el navegador.

## Galería y catálogo real en producción (en este orden, después de fusionar)

Al fusionar, Render despliega el back-end nuevo solo. El sitio sigue funcionando con la base sin V005; **hasta terminar el paso 1, no uses en el panel la maqueta “Termo tipo botella” ni “Agregar fotos”** (la base todavía las rechazaría).

1. Actions → **Preparar BD de producción** → *Run workflow*. Aplica V005 (solo amplía valores permitidos; no toca datos).
2. Actions → **Cargar catálogo real** → escribir `CARGAR-CATALOGO`. Crea los 11 productos y sube sus 31 fotos. Si falla a la mitad, se vuelve a correr: no duplica. Si V005 falta, se detiene sin escribir nada.
3. Actions → **Catálogo de demostración** → `borrar`. Quita los productos, categorías y temáticas `[Prueba]`. Después solo queda la temática “Libre” hasta que el negocio agregue las suyas en *Productos → Temáticas*.
4. Revisar https://looart-web.pages.dev: 11 productos, 10 con su foto de portada y el “Termo tipo botella” con su vista 3D (aún no tiene fotos); en cada producto, la galería “Trabajos que hemos hecho”.

**Reversa:** en el panel, ocultar o eliminar los productos; para deshacer V005, primero quitar las fotos de galería y cambiar la maqueta `botella`, y después aplicar `database/migrations/reversion/V005__revertir.sql` (se niega, sin cambiar nada, si quedan datos que dependen de V005).
