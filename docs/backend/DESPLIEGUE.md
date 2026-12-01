# Despliegue de LooArt (recrear todo desde cero en menos de 1 hora)

Arquitectura (ADR-002, temporal y sin tarjeta):

```
Visitante → looart-web.pages.dev (Cloudflare Pages: sitio estático)
              └─ /api/* → functions/api/[[ruta]].js (proxy, agrega X-Origen-Secreto)
                            └─ looart-api.onrender.com (Render, Node 22, render.yaml)
                                  └─ TiDB Cloud Starter "looart" (us-west-2, TLS obligatorio)
cron-job.org → GET looart-web.pages.dev/api/salud cada 10 min (lo mantiene despierto)
```

**Regla de secretos:** ninguna contraseña, secreto ni el número de WhatsApp va al repositorio, al chat ni a los logs. Se pegan directamente en el panel de cada servicio.

## 1. TiDB Cloud (≈10 min)

1. tidbcloud.com → *Create Cluster* → **Starter**, AWS **Oregon (us-west-2)**, nombre `looart`, límite de gasto **$0**.
2. *Connect* → *Generate Password*. Anota host, puerto (4000) y usuario `<prefijo>.root`.
3. *Networking*: conexiones públicas permitidas (Render gratis no tiene IP fija). La protección es TLS + contraseña larga.

## 2. Secretos de GitHub Actions (≈5 min)

Repositorio → *Settings → Secrets and variables → Actions → New repository secret*:

| Secreto | Valor |
|---|---|
| `TIDB_HOST` | host de TiDB |
| `TIDB_PUERTO` | `4000` |
| `TIDB_USUARIO` | `<prefijo>.root` |
| `TIDB_CLAVE` | contraseña de root (la de TiDB) |
| `TIDB_CLAVE_APP` | contraseña nueva, de 16 caracteres o más, para el usuario de la app |

## 3. Base de datos (≈5 min)

En *Actions*:

1. **Preparar BD de producción** → *Run workflow*. Activa los `CHECK`, aplica las migraciones pendientes (`npm run migrar`) y crea `<prefijo>.looart_app` con solo `SELECT, INSERT, UPDATE, DELETE` y `REQUIRE SSL`. Se puede repetir sin riesgo.
2. **Cargar catálogo real** → *Run workflow* → escribir `CARGAR-CATALOGO`. Crea los 11 productos del negocio con sus precios y sube sus 31 fotos de trabajos (`database/semillas/catalogo-luis/`). Requiere V005 (paso 1). Se puede repetir: no duplica productos ni fotos.
   - Opcional, solo para demostraciones: **Catálogo de demostración** → `sembrar` carga el catálogo `[Prueba]` de `js/data/productos.js`; con `borrar` se quita solo lo `[Prueba]` (lo que ya está en una cotización se desactiva).
3. **Cuenta del panel** (la primera, y cada vez que alguien olvide su contraseña y no haya otra cuenta para restablecerla):
   1. Secreto nuevo `PANEL_CLAVE_TEMPORAL`: una contraseña temporal de 12 caracteres o más. Lo crea la persona dueña del repositorio; nunca se escribe en chats ni en el código.
   2. **Crear usuario del panel** → *Run workflow* con usuario, nombre, correo y rol (`SUPERUSUARIO` para soporte técnico, `ADMINISTRADOR` para el negocio). Si la cuenta ya existe, la reactiva, la desbloquea, le pone esa contraseña temporal y cierra sus sesiones (en ese caso ignora nombre, correo y rol: esos se cambian desde el panel).
   3. Entrar en `https://looart-web.pages.dev/admin/` con esa contraseña: el panel obliga a crear una propia antes de continuar. Después, **borra el secreto** (o cámbialo antes de volver a usar el workflow), para que la misma temporal no sirva dos veces.
   4. Las demás cuentas se crean desde el panel, en *Usuarios*.

## 4. Render (≈10 min)

1. render.com → entrar con GitHub → instalar la app de Render **solo** en `LooArt-Web`.
2. *New → Blueprint* → `LooArt-Web`, rama `main` (usa `render.yaml`: plan free, Oregon, `rootDir: backend`, health check `/api/salud`).
3. Variables que pide (`sync: false`):

| Variable | Valor |
|---|---|
| `DB_HOST` | host de TiDB |
| `DB_USUARIO` | `<prefijo>.looart_app` |
| `DB_CLAVE` | la misma que `TIDB_CLAVE_APP` |
| `WHATSAPP_NEGOCIO` | número del negocio con lada, solo dígitos (12 o 13) |

`SECRETO_ORIGEN` lo genera Render (`generateValue`). Las demás (`DB_TLS=true`, `ALMACEN=bd`, `URL_SITIO`, etc.) vienen en `render.yaml`.

4. *Deploy Blueprint*. Comprobación: `https://looart-api.onrender.com/api/salud` → `{"estado":"ok","bd":"ok"}`. Cualquier otra ruta directa debe dar **403** (solo el proxy tiene el secreto).

## 5. Cloudflare Pages (≈10 min)

1. *Workers & Pages → Create → Pages → Connect to Git* → `LooArt-Web`, rama `main`.
2. Build command: `mkdir -p dist && cp -r *.html css js admin dist/` · Output: `dist` · Root: vacío (así Pages encuentra `functions/`; `backend/` nunca se publica).
3. *Settings → Variables and secrets* (Production):
   - `API_ORIGEN` (Text) = `https://looart-api.onrender.com`
   - `SECRETO_ORIGEN` (Secret) = el valor generado en Render (*Environment* del servicio).
4. *Deployments* → último → *Retry deployment* (las variables aplican en el siguiente despliegue).

## 6. Monitor (≈3 min)

cron-job.org → *Create cronjob*: `https://looart-web.pages.dev/api/salud`, cada **10 minutos**.

## 7. Prueba de humo (≈5 min)

- `https://looart-web.pages.dev/api/salud` → `{"estado":"ok","bd":"ok"}`.
- El catálogo muestra los productos `[Prueba]`.
- Cotizar un termo con imagen de referencia → folio `LA-AAAA-NNNNNN`, botón de WhatsApp con el número del negocio y PDF descargable.
- *Mis cotizaciones* muestra el folio y lo vuelve a abrir.
- `/admin/`: entrar, cambiar la contraseña temporal, ver la cotización recién creada y cambiar su estado.

## Operación diaria

- **Publicar:** fusionar a `main`. Pages y Render se actualizan solos. Las migraciones nuevas se aplican con el workflow *Preparar BD de producción*, nunca al arrancar.
- **Servidor dormido:** si el monitor falla, la primera visita tarda ~1 min; el sitio muestra "Estamos despertando el servidor…" y reintenta solo.
- **Seguridad del panel:** sesiones de 8 h sin actividad (24 h como máximo), cookie `__Host-` HttpOnly/Secure/SameSite=Strict, CSRF por cabecera, 5 intentos fallidos bloquean la cuenta 15 min y 10 intentos por IP cada 15 min. Para cerrar todas las sesiones de alguien: *Usuarios → Nueva contraseña* o *Desactivar*.
- **Rotar secretos:** cambiar `TIDB_CLAVE_APP` y `DB_CLAVE` juntos y volver a correr *Preparar BD de producción*; para `SECRETO_ORIGEN`, generar otro en Render y copiarlo a Pages.
- **Respaldos:** pendiente (B6, con la fase 9). No subir volcados con datos personales al repositorio ni a Actions.
- **Ruta definitiva:** cuando haya método de pago, Oracle/VPS o Render de pago + R2 cambiando solo variables de entorno (`ALMACEN=r2`).
