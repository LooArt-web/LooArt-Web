-- =====================================================================
--  looart1 · reversión de V005 · vuelve a las CHECK de V002
--  NO borra datos: si existe algún producto 'botella' o alguna foto 'galeria',
--  el primer ALTER falla (3819) y la base queda sin cambios. Antes de revertir,
--  cambia esas maquetas y quita esas fotos desde el panel.
--  Correr SIN --force, para que se detenga en el primer error.
--  El registro de V005 en migraciones_aplicadas no se borra aquí: si después
--  se quiere volver a aplicar con `npm run migrar`, hay que quitar esa fila.
-- =====================================================================
USE looart1;

-- 0. Si hay datos que dependen de V005, error 1242 a propósito y nada cambia.
--    (Mensaje: "Subquery returns more than 1 row" = quita antes las fotos de galería
--    y cambia la maqueta 'botella'.)
--    La subconsulta devuelve 1 fila (la constante) si no hay datos y más de una si
--    los hay; no depende de que el motor evalúe solo una rama de un IF (TiDB evalúa
--    las dos).
SELECT (SELECT 1 FROM (
          SELECT 1 AS x FROM productos WHERE maqueta = 'botella'
          UNION ALL SELECT 1 FROM producto_archivo WHERE cara = 'galeria'
          UNION ALL SELECT 1
        ) AS v005) AS hay_datos_de_v005;

-- 1. Segunda comprobación sin cambios: las reglas viejas, con otro nombre, contra los datos
ALTER TABLE productos
  ADD CONSTRAINT chk_v005_revertir_maqueta
    CHECK (maqueta IN ('termo', 'taza', 'pin', 'caja', 'sticker', 'foto'));
ALTER TABLE producto_archivo
  ADD CONSTRAINT chk_v005_revertir_cara
    CHECK (cara IN ('frente', 'reverso') AND (cara = 'frente' OR tipo = 'IMAGEN'));
ALTER TABLE productos DROP CHECK chk_v005_revertir_maqueta;
ALTER TABLE producto_archivo DROP CHECK chk_v005_revertir_cara;

-- 2. Las CHECK de V002, con su nombre original
ALTER TABLE productos DROP CHECK chk_productos_maqueta;
ALTER TABLE productos
  ADD CONSTRAINT chk_productos_maqueta
    CHECK (maqueta IN ('termo', 'taza', 'pin', 'caja', 'sticker', 'foto'));

ALTER TABLE producto_archivo DROP CHECK chk_producto_archivo_cara;
ALTER TABLE producto_archivo
  ADD CONSTRAINT chk_producto_archivo_cara
    CHECK (cara IN ('frente', 'reverso') AND (cara = 'frente' OR tipo = 'IMAGEN'));
