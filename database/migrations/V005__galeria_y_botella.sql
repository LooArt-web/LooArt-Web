-- =====================================================================
--  looart1 · migración V005 · galería de trabajos y maqueta "botella"
--  Requiere V001 a V004. Reversión: migrations/reversion/V005__revertir.sql
--  Pruebas: tests/V005__pruebas_restricciones.sql (4 errores esperados)
--
--  Objetivo: lo que el diseño v10 de Luis ya muestra y la BD aún no guardaba.
--    productos.maqueta     → se agrega 'botella' (termo recto con tapa de rosca;
--                            'termo' es el termo tipo vaso, cónico)
--    producto_archivo.cara → se agrega 'galeria': fotos de trabajos realizados.
--                            La primera (menor orden) es la portada del catálogo.
--  La UNIQUE (id_producto, tipo, orden) es compartida por todas las caras:
--  frente = 1 y reverso = 2, así que la galería empieza en 3.
--  Solo amplía los valores permitidos: ninguna fila existente deja de ser válida.
--  TiDB: cada CHECK se quita y se vuelve a poner en ALTER separados.
-- =====================================================================
USE looart1;

ALTER TABLE productos DROP CHECK chk_productos_maqueta;
ALTER TABLE productos
  ADD CONSTRAINT chk_productos_maqueta
    CHECK (maqueta IN ('termo', 'botella', 'taza', 'pin', 'caja', 'sticker', 'foto'));

ALTER TABLE producto_archivo DROP CHECK chk_producto_archivo_cara;
ALTER TABLE producto_archivo
  ADD CONSTRAINT chk_producto_archivo_cara
    CHECK (cara IN ('frente', 'reverso', 'galeria')
           AND (cara = 'frente' OR tipo = 'IMAGEN')
           AND (cara <> 'galeria' OR orden >= 3));
