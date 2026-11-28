-- =====================================================================
--  looart1 · reversión de V004 · quita las sesiones del panel
--  Cierra todas las sesiones abiertas (el personal tendrá que volver a entrar).
-- =====================================================================
USE looart1;

DROP TABLE IF EXISTS sesiones;

ALTER TABLE usuarios DROP CHECK chk_usuarios_debe_cambiar_clave;

ALTER TABLE usuarios DROP COLUMN debe_cambiar_clave;
