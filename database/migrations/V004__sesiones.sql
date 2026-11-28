-- =====================================================================
--  looart1 · migración V004 · sesiones del panel (fase 5, decisión A3)
--  La cookie lleva un token opaco de 256 bits; aquí solo se guarda su SHA-256
--  (hex). Si alguien lee esta tabla, no puede usar esas sesiones.
--  Cerrar sesión, cambiar la contraseña o dar de baja al usuario borra sus
--  filas y la sesión deja de servir al instante.
--  usuarios.debe_cambiar_clave = 1 obliga a cambiar la contraseña temporal
--  antes de usar el panel (cuentas nuevas o restablecidas).
--  TiDB: una columna nueva y su CHECK van en ALTER separados.
-- =====================================================================
USE looart1;

CREATE TABLE sesiones (
  id_sesion         CHAR(64)        NOT NULL,
  id_usuario        BIGINT UNSIGNED NOT NULL,
  creada            DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ultima_actividad  DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP,
  expira            DATETIME        NOT NULL,
  PRIMARY KEY (id_sesion),
  KEY idx_sesiones_usuario (id_usuario),
  KEY idx_sesiones_expira (expira),
  CONSTRAINT fk_sesiones_usuario FOREIGN KEY (id_usuario)
    REFERENCES usuarios (id_usuario) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT chk_sesiones_id CHECK (REGEXP_LIKE(id_sesion, '^[0-9a-f]{64}$', 'c')),
  CONSTRAINT chk_sesiones_fechas CHECK (expira > creada AND ultima_actividad >= creada)
) ENGINE=InnoDB;

ALTER TABLE usuarios
  ADD COLUMN debe_cambiar_clave TINYINT(1) NOT NULL DEFAULT 0 AFTER password_hash;

ALTER TABLE usuarios
  ADD CONSTRAINT chk_usuarios_debe_cambiar_clave CHECK (debe_cambiar_clave IN (0, 1));
