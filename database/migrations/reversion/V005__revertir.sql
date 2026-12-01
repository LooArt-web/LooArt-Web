-- =====================================================================
--  looart1 · reversión de V005 · vuelve a las CHECK de V002
--  NO borra datos: si existe algún producto 'botella' o alguna foto 'galeria',
--  el primer ALTER falla (3819) y la base queda sin cambios. Antes de revertir,
--  cambia esas maquetas y quita esas fotos desde el panel.
--  Correr SIN --force, para que se detenga en el primer error.
-- =====================================================================
USE looart1;

-- 1. Comprobación sin cambios: las reglas viejas, con otro nombre, contra los datos actuales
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
