# Integración del diseño v10 de Luis — Plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Incorporar al repositorio principal el diseño y las funciones nuevas de la v10 de Luis (`luis2624/LooArt-Web@10dd3bd`), adaptándolas a la API, la seguridad y la persistencia del servidor, sin cambiar `main` ni producción.

**Architecture:** Fusión de tres vías real (`git merge` de `luis/main` sobre `origin/main`, base común `8b4fb87` = v9 de Luis, que ya está en nuestra historia). Se toma el marcado y los estilos de Luis y se conservan nuestros scripts de datos (`mapeo-api.js`, `api.js`, `borrador-cotizacion.js`) y nuestro módulo de sesión contra el servidor. Lo que el back-end aún no soporta (modelo `botella`, galería de trabajos realizados) va en un PR 2 con migración V005, si se aprueba.

**Tech Stack:** HTML + CSS + JS ES5 sin compilación (front), Node 22 + Express 5 + mysql2 + Zod (back), node:test + supertest, Playwright para E2E local.

**Spec:** `MASTER SOFTWARE INTEGRATION PROMPT` (adjunto del 01-dic-2026, Zoram).

## Global Constraints

- Rama de trabajo: `feature/integracion-visual-funcional-luis` en el worktree `/home/claude/worktrees/integracion-luis`. Base: `origin/main` = `7db95f5`.
- Prohibido: commits o push a `main`, merges a `main`, despliegues, migraciones sobre producción, tocar `render.yaml`, secretos o variables de entorno, force push, reescribir historia.
- El PR se abre hacia `main` y **no se fusiona**.
- El servidor manda en precios, folios y totales. Los datos administrativos viven en la BD, nunca en localStorage.
- El número de WhatsApp nunca entra al repositorio (la v10 de Luis lo trae escrito en `js/data/productos.js`: no se copia).
- Sin carrito ni pagos: en textos visibles se dice "Mi cotización", no "Mi carrito".
- No se borran pruebas. Línea base: **231/231** y lint limpio.
- Sin dependencias nuevas (la v10 no agrega ninguna; solo la fuente Poppins de Google Fonts, igual que ya cargamos Inter).

## Review Focus

1. **Catálogo sin fotos de trabajos:** la API no manda `fotos`. La tarjeta y la ficha deben caer a la vista previa sin errores ni huecos.
2. **Favoritos con ids que ya no existen** (producto borrado u oculto): el filtro "Solo favoritos" no debe romperse ni mostrar productos ocultos.
3. **Menú ☰ y contador** en páginas sin `#conteo` (folio, mis cotizaciones): `menu.js` no debe lanzar errores.
4. **Termo existente (`maqueta = termo`)**: en la v10 cambia de forma (vaso cónico). Debe seguir mostrándose, personalizándose y cotizándose igual.
5. **Panel:** el menú nuevo de Luis debe conservar "Mi contraseña", "Cerrar sesión" contra el servidor y la sección Usuarios; con contraseña temporal el cambio sigue siendo obligatorio.

---

## Fase 0 — Skills

| Skill | Uso |
|---|---|
| using-superpowers | Reglas generales (en contexto). |
| using-git-worktrees | Worktree aislado fuera del repo, para no tocar `.gitignore` de `main`. |
| writing-plans | Este documento. |
| test-driven-development | Cada cambio de comportamiento: prueba primero. |
| systematic-debugging | Ya aplicada: los 116 fallos iniciales eran MySQL apagado, no código. |
| verification-before-completion | Antes de afirmar resultados. |
| requesting-code-review | Revisor independiente antes del PR. |
| finishing-a-development-branch | Al cerrar: PR sin fusionar. |

No se usan agentes en paralelo para implementar: los cambios tocan los mismos archivos HTML/JS.

## Fase 1 — Auditoría (resumen)

- **Principal (`7db95f5`)**: sitio público y panel contra `/api` (proxy de Cloudflare Pages → Render → TiDB). Sesión segura, catálogo y cotizaciones en BD, 231 pruebas, CI en MySQL y TiDB.
- **Luis (`10dd3bd`, 30-nov)**: mismo front con localStorage. Comparte historia con nosotros hasta v9 (`8b4fb87`), así que **lo único nuevo es v9 → v10**: 62 archivos, +1847/−152, de los cuales 31 son fotos (3 MB).
- **Qué trae v10:**
  1. Tema visual nuevo: `css/tema.css` (646 líneas), `css/admin-tema.css` (211), tokens naranjas, fuente Poppins y logo con paleta.
  2. Catálogo: favoritos (♡, localStorage), menú "Filtros" (ordenar por nombre o mínimo, solo favoritos), tarjetas `article` con portada de trabajos realizados y contador flotante.
  3. Menú ☰ en celular con cajón accesible (foco atrapado, Esc) y contadores `data-conteo`.
  4. Ficha de producto: descripción y galería de trabajos realizados con visor.
  5. 3D y maqueta: `termo` pasa a ser vaso cónico y aparece `botella` (el termo recto anterior); función `esCilindrico()`.
  6. Panel: menú lateral oscuro y barra inferior en celular, logo nuevo y color de gráficas.
  7. Datos: 11 productos reales con fotos y precios **aún de ejemplo**, y el WhatsApp escrito en el código.
  8. `almacen-catalogo.js`: fusión de catálogos en localStorage (no aplica: nosotros usamos la API).

## Fase 2 — Matriz diferencial

| Elemento | Principal | Luis v10 | Riesgo | Clase | Estrategia |
|---|---|---|---|---|---|
| `css/tema.css`, `admin-tema.css`, tokens, base | — | Nuevo tema | Bajo | A | Tomar tal cual |
| `index.html` marcado | IDs + scripts API | Mismos IDs + scripts locales | Medio (conflicto) | B | Marcado de Luis, scripts nuestros |
| `producto.html`, `cotizacion.html`, `mis-cotizaciones.html` | Igual | Igual | Medio (conflicto) | B | Igual que index |
| Textos "Mi carrito" | "Mi cotización" | "Mi carrito" | Bajo | B | Cambiar a "Mi cotización" |
| `js/catalogo.js` favoritos/filtros | — | localStorage solo de preferencias | Bajo | A | Fusión automática ya usa nuestro `borrador` |
| Portada y galería `p.fotos` | No existe en la API | Datos locales | Medio | F/C | PR 1: oculta sin fotos. PR 2: galería en BD |
| `js/menu.js` cajón ☰ | — | Nuevo | Bajo | A | Tomar |
| `js/producto.js` | Datos de API | + descripción y galería | Medio (conflicto) | B | Unir: nuestro flujo + bloque de galería |
| `vista-previa.js`, `visor-3d.js` termo vaso + botella | Con nuestro ajuste horizontal | Formas nuevas | Medio | B | Fusión automática; verificar 3D |
| Modelo `botella` | CHECK en BD y Zod sin `botella` | Sí | Alto si se guarda | C | PR 2: V005 + Zod; PR 1: el panel no lo ofrece |
| `js/admin/sesion.js` | Sesión de servidor | Solo menú nuevo (localStorage) | Alto (conflicto) | B | Nuestra lógica + su `pintarCabecera`, conservando "Mi contraseña" |
| `js/admin/productos.js` | API | Portada `p.fotos` y `esCilindrico` | Bajo | B | Tomar `esCilindrico`; portada solo si hay fotos |
| `js/almacen-catalogo.js` | No se carga | Fusión en localStorage | Nulo | E | Se fusiona pero no se usa (ya así hoy) |
| `js/data/productos.js` | 4 productos (semilla `[Prueba]`) | 11 reales con `botella` y WhatsApp | **Alto**: rompe `demo:sembrar` (CHECK) | D/E | Conservar el nuestro en PR 1 |
| Fotos `assets/img/productos` (31, 3 MB) | — | Trabajos del negocio | Medio (personajes con licencia, nombres de clientes) | F | Decisión de Zoram/cliente |
| Contrato API | — | No cambia en PR 1 | — | — | Sin cambios de back-end en PR 1 |

Sin conflictos de nombres globales: `window.LooArt.*` conserva `borrador`, `api`, `mapeo`, `panel` y `admin`.

## Fase 3 — Línea base (comandos reales, 01-dic-2026)

- `npm ci` → 209 paquetes; `npm run lint` → limpio.
- `npm test` → primero **116 fallos por `ECONNREFUSED 127.0.0.1:3306`**: el MySQL local estaba apagado tras la pausa (es del entorno, no del código). Con `service mysql start` → **231/231**.
- `git merge-tree` en seco (sin tocar ramas) → conflictos en `cotizacion.html`, `index.html`, `mis-cotizaciones.html`, `producto.html`, `js/admin/sesion.js` y `js/producto.js`. El resto se fusiona solo.
- **Limitaciones:** no hay TiDB de pruebas (el workflow `tidb-compat` **borra la BD de producción**: no se usa). El E2E se hace con MySQL local y el proxy local `/home/claude/e2e/sitio.mjs`.

---

## Fase 4 — Tareas (PR 1: diseño y funciones sin cambios de back-end)

### Task 1: Fusión controlada y resolución de conflictos

**Files:** los 6 en conflicto, más los que se fusionan solos.

**Interfaces:** Consumes `window.LooArt.borrador.contar()`, `LooArt.alCargarCatalogo(fn)`, `LooArt.admin.{alEntrar, pedir, abrirCambioClave, salir}`. Produces el mismo contrato (nada cambia de nombre).

- [ ] `git merge --no-ff --no-commit luis/main` en la rama de integración.
- [ ] HTML (4 páginas): marcado de Luis y **nuestros** `<script>` (`mapeo-api.js`, `api.js`, `borrador-cotizacion.js`). Sin `data/productos.js`, `almacen-catalogo.js` ni `carrito.js`.
- [ ] `js/admin/sesion.js`: nuestra versión completa + `svgDe`, `crearLogo`, `crearSecciones`, `crearAcciones` (con "Mi contraseña") y el `pintarCabecera` con cajón de Luis.
- [ ] `js/producto.js`: nuestra versión + bloque de descripción y galería + `VP.esCilindrico`.
- [ ] `js/data/productos.js`: conservar el nuestro (`git checkout HEAD -- js/data/productos.js`).
- [ ] Fotos `assets/img/productos/*`: según la decisión de Zoram (ver preguntas).
- [ ] Verificar: ningún `<script src>` apunta a un archivo inexistente; `grep` sin el número de WhatsApp.
- [ ] Commit de fusión (merge, no squash): `merge: diseño v10 de Luis adaptado a la API`.

### Task 2: Textos sin "carrito"

- [ ] Prueba (`backend/test/unit/front-textos.test.js`): recorre `*.html` y `js/*.js` y falla si un texto visible o `aria-label` dice "carrito".
- [ ] Ver que falla y reemplazar por "Mi cotización" / "Ver mi cotización". Las clases CSS (`.carrito-flotante`) se quedan como están: no se ven.
- [ ] Commit `fix(ui): "Mi cotización" en lugar de "carrito" en el tema nuevo`.

### Task 3: Favoritos y filtros robustos

- [ ] Prueba unitaria del filtro: favoritos con ids que ya no vienen de la API, más el orden por nombre y por mínimo (extraer `ordenarYFiltrar(productos, estado, favoritos)` a una función pura en `js/catalogo.js`, expuesta en `LooArt.catalogoUtil` para probarla con `vm`, como `front-mapeo.test.js`).
- [ ] Implementar y verificar.
- [ ] Commit `feat(catalogo): favoritos y orden con datos de la API`.

### Task 4: `mapeo-api.js` — descripción y fotos opcionales

- [ ] Prueba en `front-mapeo.test.js`: `productoDesdeApi` deja `fotos: []` cuando la API no trae galería de trabajos, y conserva `descripcion`.
- [ ] Implementar (sin `fotos`, la portada cae a la vista previa).
- [ ] Commit `feat(producto): descripción y galería opcionales desde la API`.

### Task 5: Panel — selector de modelo sin `botella` mientras la BD no lo acepte

- [ ] El `<select id="modelo">` de `admin/productos.html` no ofrece `botella` en PR 1. `esCilindrico` se usa igual.
- [ ] Verificar en E2E que guardar un termo sigue funcionando.
- [ ] Commit `feat(admin): menú y tema nuevos del panel`.

### Task 6: Verificación

- [ ] `npm test` y `npm run lint` en verde.
- [ ] E2E local (`/home/claude/e2e/flujo.mjs`, `panel.mjs` y `recorte.mjs`) más un E2E nuevo `catalogo-v10.mjs`: favoritos, filtros, menú ☰ con teclado, ficha con y sin fotos y termo 3D. Tamaños 390 px, 768 px y 1280 px.
- [ ] Capturas para la revisión manual.

### Task 7: Revisión independiente y PR

- [ ] Revisor independiente sobre `git diff origin/main..HEAD`.
- [ ] Corregir solo lo demostrable.
- [ ] Publicar la rama y abrir el PR hacia `main` **sin fusionar**, con las 14 secciones del prompt y el plan de reversión (`git revert -m 1 <merge>` o cerrar el PR).

---

## PR 2 (propuesto, requiere aprobación aparte): modelo `botella` y galería de trabajos

- **V005:**
  - `chk_productos_maqueta` admite `botella`.
  - `chk_producto_archivo_cara` admite `galeria`, con `orden` para la posición.
  - Incluye su reversión y su prueba de restricciones, igual que V001–V004.
- **API:**
  - El panel podrá subir, quitar y reordenar fotos de galería (5 MB, bytes revisados).
  - `GET /api/catalogo/productos` agrega `portada`. Es un campo nuevo, así que no rompe nada.
  - `mapeo-api.js` arma `fotos`.
- **Datos reales:** el cliente o Zoram los cargan desde el panel, con fotos. No se commitean al repo.
- **Producción:** la migración la corre Zoram con *Preparar BD de producción*, después de aprobar.

## Riesgos y reversión

- **Todo vive en una rama.** Para revertir basta con cerrar el PR, o hacer `git revert -m 1` del merge si ya se hubiera fusionado.
- **Riesgo principal: regresiones visuales del sitio público.** Las mitiga el E2E en tres tamaños de pantalla con capturas.
- **Riesgo de datos: nulo en PR 1.** No hay migraciones y la semilla demo se conserva.
