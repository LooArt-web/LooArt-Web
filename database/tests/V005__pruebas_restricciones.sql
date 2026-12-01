-- =====================================================================
--  Pruebas de restricciones · looart1 · migración V005 (galería y botella)
--  Ejecutar DESPUÉS de V001 a V005, con --force:
--     mysql -u root -p --force looart1 < tests/V005__pruebas_restricciones.sql
--  Total esperado: 4 errores (todos 3819 = CHECK).
--  Las marcadas "DEBE PASAR" no muestran error. Al final todo se revierte.
-- =====================================================================
USE looart1;
START TRANSACTION;

INSERT INTO categorias (id_categoria, nombre) VALUES (950, 'Prueba V005');

-- DEBE PASAR: el termo tipo botella
INSERT INTO productos (id_producto, id_categoria, nombre, maqueta)
  VALUES (950, 950, 'Botella prueba', 'botella');

-- DEBE PASAR: frente (orden 1), reverso (orden 2) y dos fotos de galería (orden 3 y 4)
INSERT INTO producto_archivo (id_producto, tipo, cara, ruta, nombre_original, tipo_mime, tamano_bytes, orden) VALUES
  (950, 'IMAGEN', 'frente',  'productos/950/f.jpg',  'f.jpg',  'image/jpeg', 1000, 1),
  (950, 'IMAGEN', 'reverso', 'productos/950/r.jpg',  'r.jpg',  'image/jpeg', 1000, 2),
  (950, 'IMAGEN', 'galeria', 'productos/950/g1.jpg', 'g1.jpg', 'image/jpeg', 1000, 3),
  (950, 'IMAGEN', 'galeria', 'productos/950/g2.jpg', 'g2.jpg', 'image/jpeg', 1000, 4);

-- DEBE FALLAR ---------------------------------------------------------------
-- ERROR 1: maqueta desconocida (3819)
UPDATE productos SET maqueta = 'playera' WHERE id_producto = 950;

-- ERROR 2: la galería empieza en orden 3, aunque el producto no tenga frente ni reverso (3819).
-- Se usa otro producto sin fotos para que solo pueda fallar la CHECK (no la UNIQUE de orden).
INSERT INTO productos (id_producto, id_categoria, nombre, maqueta) VALUES (951, 950, 'Sin fotos', 'caja');
INSERT INTO producto_archivo (id_producto, tipo, cara, ruta, nombre_original, tipo_mime, tamano_bytes, orden)
  VALUES (951, 'IMAGEN', 'galeria', 'productos/951/g0.jpg', 'g0.jpg', 'image/jpeg', 1000, 2);

-- ERROR 3: la galería solo lleva imágenes, no modelos 3D (3819)
INSERT INTO producto_archivo (id_producto, tipo, cara, ruta, nombre_original, tipo_mime, tamano_bytes, orden)
  VALUES (950, 'MODELO_3D', 'galeria', 'productos/950/m.glb', 'm.glb', 'model/gltf-binary', 1000, 5);

-- ERROR 4: cara desconocida (3819)
INSERT INTO producto_archivo (id_producto, tipo, cara, ruta, nombre_original, tipo_mime, tamano_bytes, orden)
  VALUES (950, 'IMAGEN', 'lateral', 'productos/950/l.jpg', 'l.jpg', 'image/jpeg', 1000, 6);

SELECT COUNT(*) AS 'DEBE SER 4 (frente, reverso y 2 de galería)'
  FROM producto_archivo WHERE id_producto = 950;

ROLLBACK;
