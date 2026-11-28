-- =====================================================================
--  Pruebas de restricciones · looart1 · migración V004 (sesiones del panel)
--  Ejecutar DESPUÉS de V001 a V004, con --force:
--     mysql -u root -p --force looart1 < tests/V004__pruebas_restricciones.sql
--  Total esperado: 5 errores (3819 = CHECK, 1062 = duplicado, 1452 = FK).
--  Las marcadas "DEBE PASAR" no muestran error. Al final todo se revierte.
-- =====================================================================
USE looart1;
START TRANSACTION;

-- DEBE PASAR: usuario de prueba y una sesión válida
INSERT INTO usuarios (id_usuario, id_rol, nombre_usuario, correo, password_hash, nombre_completo)
  VALUES (9001, 1, 'prueba.v004', 'prueba.v004@ejemplo.com', '$argon2id$prueba', 'Prueba V004');
INSERT INTO sesiones (id_sesion, id_usuario, creada, ultima_actividad, expira)
  VALUES (REPEAT('a', 64), 9001, '2026-11-28 10:00:00', '2026-11-28 10:00:00', '2026-11-28 18:00:00');

-- ERROR 1: misma sesión dos veces (1062)
INSERT INTO sesiones (id_sesion, id_usuario, creada, ultima_actividad, expira)
  VALUES (REPEAT('a', 64), 9001, '2026-11-28 10:00:00', '2026-11-28 10:00:00', '2026-11-28 18:00:00');

-- ERROR 2: el id no es un SHA-256 en hexadecimal minúsculo (3819)
INSERT INTO sesiones (id_sesion, id_usuario, creada, ultima_actividad, expira)
  VALUES (REPEAT('Z', 64), 9001, '2026-11-28 10:00:00', '2026-11-28 10:00:00', '2026-11-28 18:00:00');

-- ERROR 3: expira antes de crearse (3819)
INSERT INTO sesiones (id_sesion, id_usuario, creada, ultima_actividad, expira)
  VALUES (REPEAT('b', 64), 9001, '2026-11-28 10:00:00', '2026-11-28 10:00:00', '2026-11-28 09:00:00');

-- ERROR 4: usuario inexistente (1452)
INSERT INTO sesiones (id_sesion, id_usuario, creada, ultima_actividad, expira)
  VALUES (REPEAT('c', 64), 999999, '2026-11-28 10:00:00', '2026-11-28 10:00:00', '2026-11-28 18:00:00');

-- ERROR 5: debe_cambiar_clave fuera de 0/1 (3819)
UPDATE usuarios SET debe_cambiar_clave = 2 WHERE id_usuario = 9001;

-- DEBE PASAR: borrar el usuario borra sus sesiones (ON DELETE CASCADE)
DELETE FROM usuarios WHERE id_usuario = 9001;
SELECT COUNT(*) AS sesiones_restantes_debe_ser_0 FROM sesiones WHERE id_usuario = 9001;

ROLLBACK;
