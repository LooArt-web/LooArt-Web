/**
 * Consultas de usuarios y sesiones del panel. Las fechas van como texto
 * "AAAA-MM-DD HH:MM:SS" (hora de la Ciudad de México), igual que el resto de la BD.
 */

const COLUMNAS_USUARIO = `u.id_usuario AS id, u.nombre_usuario AS usuario, u.nombre_completo AS nombre,
  u.correo, r.nombre AS rol, u.activo, u.debe_cambiar_clave AS debeCambiarClave`;

export async function usuarioParaEntrar(db, nombreUsuario) {
  const [[u]] = await db.query(
    `SELECT ${COLUMNAS_USUARIO}, u.password_hash AS hash, u.intentos_fallidos AS intentos,
            u.bloqueado_hasta AS bloqueadoHasta
       FROM usuarios u JOIN roles r ON r.id_rol = u.id_rol
      WHERE u.nombre_usuario = ?`,
    [nombreUsuario]
  );
  return u ?? null;
}

/**
 * Suma un intento fallido; al llegar a `maximo` bloquea hasta `hasta` y reinicia
 * el contador. En MySQL las asignaciones de un UPDATE se evalúan en orden, por eso
 * bloqueado_hasta va antes que intentos_fallidos. Es atómico: dos intentos al mismo
 * tiempo no se pierden.
 */
export async function registrarFallo(db, idUsuario, maximo, hasta) {
  await db.query(
    `UPDATE usuarios
        SET bloqueado_hasta = IF(intentos_fallidos + 1 >= ?, ?, bloqueado_hasta),
            intentos_fallidos = IF(intentos_fallidos + 1 >= ?, 0, intentos_fallidos + 1)
      WHERE id_usuario = ?`,
    [maximo, hasta, maximo, idUsuario]
  );
}

export async function registrarEntrada(db, idUsuario, ahora) {
  await db.query(
    `UPDATE usuarios SET intentos_fallidos = 0, bloqueado_hasta = NULL, ultimo_acceso = ?
      WHERE id_usuario = ?`,
    [ahora, idUsuario]
  );
}

export async function crearSesion(db, { idSesion, idUsuario, ahora, expira }) {
  await db.query(
    `INSERT INTO sesiones (id_sesion, id_usuario, creada, ultima_actividad, expira)
     VALUES (?, ?, ?, ?, ?)`,
    [idSesion, idUsuario, ahora, ahora, expira]
  );
}

export async function sesionConUsuario(db, idSesion) {
  const [[s]] = await db.query(
    `SELECT s.id_sesion AS idSesion, s.creada, s.ultima_actividad AS ultimaActividad, s.expira,
            ${COLUMNAS_USUARIO}
       FROM sesiones s
       JOIN usuarios u ON u.id_usuario = s.id_usuario
       JOIN roles r ON r.id_rol = u.id_rol
      WHERE s.id_sesion = ?`,
    [idSesion]
  );
  return s ?? null;
}

export async function renovarSesion(db, idSesion, ahora, expira) {
  await db.query("UPDATE sesiones SET ultima_actividad = ?, expira = ? WHERE id_sesion = ?", [
    ahora,
    expira,
    idSesion
  ]);
}

export async function borrarSesion(db, idSesion) {
  await db.query("DELETE FROM sesiones WHERE id_sesion = ?", [idSesion]);
}

/** Cierra todas las sesiones del usuario, salvo `excepto` (la actual) si se indica. */
export async function borrarSesionesDe(db, idUsuario, excepto = null) {
  await db.query("DELETE FROM sesiones WHERE id_usuario = ? AND id_sesion <> IFNULL(?, '')", [
    idUsuario,
    excepto
  ]);
}

/** Limpieza oportunista: sesiones ya vencidas (no hace falta un cron para esto). */
export async function borrarVencidas(db, ahora) {
  await db.query("DELETE FROM sesiones WHERE expira <= ? LIMIT 500", [ahora]);
}

export async function claveYBloqueo(db, idUsuario) {
  const [[u]] = await db.query(
    "SELECT password_hash AS hash, bloqueado_hasta AS bloqueadoHasta FROM usuarios WHERE id_usuario = ?",
    [idUsuario]
  );
  return { hash: u?.hash ?? null, bloqueadoHasta: u?.bloqueadoHasta ?? null };
}

export async function cambiarHash(db, idUsuario, hash, debeCambiar) {
  await db.query(
    `UPDATE usuarios SET password_hash = ?, debe_cambiar_clave = ?, intentos_fallidos = 0,
            bloqueado_hasta = NULL
      WHERE id_usuario = ?`,
    [hash, debeCambiar ? 1 : 0, idUsuario]
  );
}
