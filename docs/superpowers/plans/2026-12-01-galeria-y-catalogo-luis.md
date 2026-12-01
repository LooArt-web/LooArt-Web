# Galería de trabajos, maqueta "botella" y catálogo de Luis — Plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Que el sitio público muestre los 11 productos de Luis con sus precios reales y sus 31 fotos de trabajos realizados (portada y galería), incluido el "Termo tipo botella".

**Architecture:**
- **BD.** Una migración aditiva, V005:
  - Agrega `botella` a `chk_productos_maqueta`.
  - Agrega la cara `galeria` a `producto_archivo`, con `orden >= 3`. Frente es 1 y reverso es 2; comparten la UNIQUE `(id_producto, tipo, orden)`.
- **API.** Endpoints de galería en el panel. El listado público gana un campo aditivo `portada`. El detalle público ya devuelve todos los archivos en `galeria`.
- **Front.** El front mapea `fotos` desde la API.
- **Carga del catálogo.** Un script idempotente lee `database/semillas/catalogo-luis/` (JSON con los datos + fotos) y usa el mismo servicio que el panel. Corre en GitHub Actions contra TiDB con `ALMACEN=bd`.

**Tech Stack:** Node 22, Express 5, mysql2, Zod, multer, MySQL 8 / TiDB, front ES5 sin build.

**Spec:** Mensaje del usuario del 2026-12-01 (zip `LooArt-Web-Visuales`, que es la v10 de Luis, árbol 79f2fb1) y sus respuestas: PR 2 completo, precios reales, incluir botella.

## Global Constraints
- Nunca editar V001–V004. Todo cambio de BD va en V005, con su reversión y sus pruebas de restricciones.
- No se aplica nada en producción sin la aprobación explícita del usuario en el chat. El PR se abre sin fusionar.
- El servidor manda en precios. Los precios se cargan como texto DECIMAL exacto desde los datos de Luis.
- Nada de carrito, checkout ni pagos, ni texto visible con "carrito".
- No hay secretos ni número de WhatsApp en el repo.
- Las fotos: JPG, PNG o WebP de hasta 5 MB, detectadas por su contenido y no por la extensión. Máximo 12 por producto.
- El catálogo de Luis va sin el prefijo "[Prueba]". Los productos [Prueba] se quitan después con el workflow existente `catalogo-demo` → `borrar`.
- Los workflows nuevos son manuales (`workflow_dispatch`), escriben con confirmación y usan `ALMACEN: bd`.

## Review Focus
1. **La carga corre dos veces** (reintento del workflow). No debe duplicar productos ni fotos. → Prueba de idempotencia en la Tarea 4.
2. **Un producto se borra.** Sus fotos de galería se borran del almacén, igual que frente y reverso. → Prueba en la Tarea 2.
3. **Se sube la foto 13 o un archivo que no es imagen.** Debe responder 409 o 415 y no quedar nada a medias en el almacén. → Tarea 2.
4. **Frente y reverso conviven con la galería**: la UNIQUE de `orden` no debe chocar al subir y quitar fotos intercaladas. → Tarea 2.
5. **Código nuevo con BD vieja.** Si Render despliega antes de correr V005, el catálogo público debe seguir funcionando. → Tarea 2: las consultas solo leen `cara = 'galeria'`, que en una BD vieja simplemente no tiene filas.

---

### Task 1: Migración V005

**Files:**
- Create: `database/migrations/V005__galeria_y_botella.sql`
- Create: `database/migrations/reversion/V005__revertir.sql`
- Create: `database/tests/V005__pruebas_restricciones.sql`, con 4 errores esperados (3819).
- Modify: `.github/workflows/backend.yml`, para aplicar V005, contar sus errores y probar la reversión.
- Modify: `database/README.md` y `database/docs/documentacion_datos.md`

- [ ] Pruebas SQL. Deben pasar:
  - una maqueta `botella`;
  - una foto `galeria` con orden 3.
- [ ] Pruebas SQL. Deben fallar (3819):
  - maqueta `playera`;
  - galería con orden 2;
  - galería de un `MODELO_3D`;
  - cara `lateral`.
- [ ] En MySQL local, sin V005, las pruebas dan errores distintos de los esperados. Con V005 dan exactamente 4.
- [ ] Reversión:
  - **Rechaza** revertir si existen productos `botella` o fotos `galeria`, para no borrar datos en silencio.
  - Si no existen, restaura las CHECK de V002.
- [ ] Commit.

### Task 2: API de galería, portada y botella

**Interfaces:**
- `MAQUETAS` incluye `"botella"` en `backend/src/modulos/gestion/catalogo.js` y en `backend/src/demo.js`.
- `subirGaleria(id, archivo) → ficha`: agrega la foto al final, con `orden = max(3, último + 1)`. Si ya hay 12, responde 409 `LIMITE_GALERIA`.
- `quitarGaleria(id, idArchivo) → ficha`: si la foto no es de ese producto o de la galería, responde 404.
- Rutas del panel:
  - `POST /api/admin/productos/:id/galeria` (multipart `archivo`);
  - `DELETE /api/admin/productos/:id/galeria/:idArchivo`.
- La ficha del panel gana `galeria: [{ id, url }]`, ordenada.
- El listado público gana `portada: { url } | null`: la foto de galería con menor `orden`.

- [ ] Pruebas de integración en `backend/test/integracion/catalogo-admin.test.js`:
  - subir 2 fotos y conservar el orden;
  - `portada` en `GET /api/catalogo/productos`;
  - `galeria` en el detalle con `cara: "galeria"`;
  - un `.exe` responde 415;
  - la foto 13 responde 409;
  - quitar una foto;
  - quitar un id ajeno responde 404;
  - borrar el producto borra sus objetos del almacén;
  - frente y reverso siguen funcionando junto a la galería;
  - crear con `maqueta: "botella"` responde 201.
- [ ] Verificar que fallan; implementar; verificar que pasan.
- [ ] Prueba de permisos: un usuario sin permiso sobre productos recibe 403 en las dos rutas, igual que en `foto`.
- [ ] Commit.

### Task 3: Front (sitio y panel)

**Interfaces:**
- `mapeo-api.productoDesdeApi(d)`:
  - `fotos` = las URL de `d.galeria` con `cara === "galeria"`, en orden;
  - si no hay galería pero hay `d.portada`, `fotos` = `[d.portada.url]`.
- `admin/productos.html`: vuelve la opción `<option value="botella">`. El test de contrato ya la exige.
- Panel, en la ficha de producto, sección **"Fotos de trabajos realizados"**:
  - miniaturas con un botón "Quitar" cada una;
  - un input múltiple "Agregar fotos";
  - la subida es secuencial, una petición por foto, y nunca se reintenta un POST;
  - se ve el progreso ("Subiendo 2 de 5…");
  - las fotos solo se pueden subir con el producto ya guardado; antes, se muestra un aviso.
- La tarjeta del panel usa `p.fotos[0]` como portada, con su URL de la API (sin el prefijo "../").

- [ ] Pruebas unitarias en `front-mapeo.test.js`:
  - `fotos` desde la galería, ignorando frente y reverso;
  - `fotos` desde `portada`.
- [ ] Prueba de contrato de maquetas con `botella`.
- [ ] E2E: con fotos cargadas, la tarjeta del catálogo muestra la foto real y el producto muestra la galería con el visor. En el panel, subir 2 fotos, quitar 1 y ver la portada en la tarjeta.
- [ ] Commit.

### Task 4: Carga del catálogo de Luis

**Files:**
- Create: `database/semillas/catalogo-luis/catalogo.json`, con los 11 productos de `js/data/productos.js` de la v10 tal cual: nombre, categoría, descripción, maqueta, mínimo, precio, mayoreo, presentaciones, colores y fotos (nombres de archivo).
- Create: `database/semillas/catalogo-luis/fotos/*.jpg`, las 31 fotos, sin cambios.
- Create: `backend/src/catalogo-real.js`:
  - `leerCatalogoReal(dir)` → `{ productos }`;
  - `fichaDe(p)` → cuerpo válido para `esquemaFicha`, función pura;
  - `cargarCatalogoReal({ db, almacen, reloj }, catalogo, dir)` → `{ productosNuevos, productosExistentes, fotosSubidas }`. Si el producto ya existe por nombre no lo duplica, y solo sube fotos si la galería del producto está vacía.
- Create: `backend/scripts/catalogo-real.js` (`npm run catalogo:cargar`).
- Create: `.github/workflows/catalogo-real.yml`: manual, con la entrada `confirmacion` = `CARGAR-CATALOGO` y `ALMACEN: bd`.

- [ ] Prueba unitaria de `fichaDe`:
  - precios como "180.00";
  - mayoreo `{ desde: 12, precio: "160.00" }`;
  - presentaciones vacías → `[]`;
  - colores;
  - `activo: true`;
  - `recorte: null`.
- [ ] Prueba unitaria: cada foto que menciona `catalogo.json` existe en `fotos/` y pesa 5 MB o menos.
- [ ] Prueba de integración: `cargarCatalogoReal` dos veces deja 11 productos y 31 fotos (la segunda corrida sube 0).
- [ ] Commit.

### Task 5: Verificación y documentación
- [ ] `npm test` y `npm run lint`.
- [ ] E2E (flujo, panel, catalogo-v10 y uno nuevo para la galería) en 390, 768 y 1280 px.
- [ ] Documentar en `ESTADO.md` o `docs`: el orden en producción y la reversa.
  - Orden: fusionar → **Preparar BD de producción** (aplica V005) → **Cargar catálogo real** → **catalogo-demo borrar**.
  - Reversa: quitar las fotos y la botella → `V005__revertir.sql`.
- [ ] Revisión independiente y PR sin fusionar.
