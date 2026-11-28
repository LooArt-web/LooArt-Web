/**
 * npm run usuario:crear — crea (o reinicia) una cuenta del panel con contraseña temporal.
 * Variables: PANEL_USUARIO, PANEL_NOMBRE, PANEL_CORREO, PANEL_ROL y PANEL_CLAVE_TEMPORAL.
 * Pensado para el workflow "Crear usuario del panel", donde la contraseña viene de un
 * secreto de GitHub. No imprime la contraseña ni el hash.
 */
import { leerConfig } from "../src/config.js";
import { crearPool } from "../src/db.js";
import { crearOReiniciarCuenta } from "../src/modulos/usuarios/cuenta-inicial.js";

const env = process.env;
const pool = crearPool(leerConfig(env));
try {
  const resultado = await crearOReiniciarCuenta(pool, {
    usuario: env.PANEL_USUARIO,
    nombre: env.PANEL_NOMBRE,
    correo: env.PANEL_CORREO,
    rol: env.PANEL_ROL,
    contrasenaTemporal: env.PANEL_CLAVE_TEMPORAL
  });
  console.log(
    `Cuenta ${String(env.PANEL_USUARIO).trim().toLowerCase()}: ${resultado}. Debe cambiar la contraseña al entrar.`
  );
} catch (e) {
  console.error(`No se pudo crear la cuenta: ${e.message}`);
  process.exitCode = 1;
} finally {
  await pool.end();
}
