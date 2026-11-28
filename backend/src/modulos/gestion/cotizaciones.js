/**
 * Gestión de cotizaciones del panel (fase 7): lista con filtros y cursor,
 * detalle con los datos del comprador, cambios de estatus (RN-028, RN-029),
 * costo de entrega (RN-017) y eliminación.
 *
 * Todo pasa por /api/admin: exige sesión, CSRF en cambios y nunca se cachea.
 */
import express from "express";
import { z } from "zod";
import { ErrorApi } from "../../errores.js";
import { conTransaccion } from "../../db.js";
import { aCentavos, aTextoDecimal } from "../../dominio/dinero.js";
import { ahoraMx, hoyMx } from "../../dominio/fechas.js";

/** Diagrama de estados (documentacion_datos.md, T3–T7). T8 (sustituida) no está activa (P4). */
export const TRANSICIONES = {
  NUEVA: ["PENDIENTE_REVISION", "ATENDIDA", "CANCELADA"],
  PENDIENTE_REVISION: ["ATENDIDA", "CANCELADA"],
  ATENDIDA: ["ACEPTADA", "CANCELADA"],
  ACEPTADA: [],
  CANCELADA: [],
  SUSTITUIDA: []
};
const CLAVES = Object.keys(TRANSICIONES);
const FECHA = /^\d{4}-\d{2}-\d{2}$/;

const esquemaFiltros = z
  .object({
    estatus: z.enum(CLAVES).optional(),
    desde: z.string().regex(FECHA).optional(),
    hasta: z.string().regex(FECHA).optional(),
    q: z.string().trim().max(100).optional(),
    antes: z.coerce.number().int().positive().optional(),
    limite: z.coerce.number().int().min(1).max(500).default(200)
  })
  .strict();

const esquemaEstatus = z
  .object({
    estatus: z.enum(CLAVES),
    observacion: z.string().trim().max(500).optional()
  })
  .strict();

const esquemaEntrega = z
  .object({ costoEntrega: z.union([z.null(), z.string().regex(/^\d{1,9}(\.\d{1,2})?$/)]) })
  .strict();

const noExiste = () => new ErrorApi(404, "NO_ENCONTRADO", "Esa cotización no existe.");

function validar(esquema, datos, mensaje = "Revisa los datos enviados.") {
  const r = esquema.safeParse(datos ?? {});
  if (!r.success) throw new ErrorApi(400, "DATOS_INVALIDOS", mensaje);
  return r.data;
}

function idValido(texto) {
  const n = Number(texto);
  if (!Number.isSafeInteger(n) || n < 1) throw noExiste();
  return n;
}

const SELECT_COTIZACION = `
  SELECT c.id_cotizacion AS id, c.folio, e.clave AS estatus, e.nombre AS estatusNombre,
         DATE_FORMAT(c.fecha_emision, '%Y-%m-%d %H:%i:%s') AS emision,
         DATE_FORMAT(c.fecha_vencimiento, '%Y-%m-%d') AS vence,
         c.subtotal, c.costo_entrega AS costoEntrega, c.total, c.moneda,
         cl.nombre AS clienteNombre, cl.telefono AS clienteCelular, cl.email AS clienteCorreo,
         cl.codigo_postal AS clienteCp
    FROM cotizaciones c
    JOIN estatus_cotizacion e ON e.id_estatus = c.id_estatus
    JOIN clientes cl ON cl.id_cliente = c.id_cliente`;

function vista(c, renglones) {
  return {
    id: c.id,
    folio: c.folio,
    estatus: c.estatus,
    estatusNombre: c.estatusNombre,
    emision: c.emision,
    vence: c.vence,
    cliente: {
      nombre: c.clienteNombre,
      celular: c.clienteCelular,
      correo: c.clienteCorreo,
      cp: c.clienteCp
    },
    renglones,
    subtotal: c.subtotal,
    costoEntrega: c.costoEntrega,
    total: c.total,
    moneda: c.moneda
  };
}

/** % y _ se buscan literalmente. */
const literal = (texto) => texto.replace(/[\\%_]/g, (m) => `\\${m}`);

export function crearGestionCotizaciones({ db, almacen, reloj, config }) {
  async function renglonesDe(ids) {
    if (!ids.length) return new Map();
    const [filas] = await db.query(
      `SELECT d.id_cotizacion AS idCotizacion, d.producto_snapshot AS producto, d.variante_snapshot AS variante,
              d.cantidad, d.precio_unitario_snapshot AS precioUnitario, d.subtotal
         FROM detalle_cotizacion d
        WHERE d.id_cotizacion IN (?)
        ORDER BY d.id_detalle`,
      [ids]
    );
    const mapa = new Map(ids.map((id) => [id, []]));
    for (const { idCotizacion, ...r } of filas) mapa.get(idCotizacion).push(r);
    return mapa;
  }

  async function listar(query) {
    const f = validar(esquemaFiltros, query, "Revisa los filtros.");
    const donde = [];
    const params = [];
    if (f.estatus) donde.push("e.clave = ?") && params.push(f.estatus);
    if (f.desde) donde.push("c.fecha_emision >= ?") && params.push(`${f.desde} 00:00:00`);
    if (f.hasta) donde.push("c.fecha_emision <= ?") && params.push(`${f.hasta} 23:59:59`);
    if (f.antes) donde.push("c.id_cotizacion < ?") && params.push(f.antes);
    if (f.q) {
      const t = `%${literal(f.q)}%`;
      donde.push("(c.folio LIKE ? OR cl.nombre LIKE ? OR cl.telefono LIKE ? OR cl.email LIKE ?)");
      params.push(t, t, t, t);
    }
    const [filas] = await db.query(
      `${SELECT_COTIZACION}
       ${donde.length ? `WHERE ${donde.join(" AND ")}` : ""}
       ORDER BY c.id_cotizacion DESC
       LIMIT ?`,
      [...params, f.limite + 1]
    );
    const pagina = filas.slice(0, f.limite);
    const renglones = await renglonesDe(pagina.map((c) => c.id));
    return {
      datos: pagina.map((c) => vista(c, renglones.get(c.id))),
      siguiente: filas.length > f.limite ? pagina.at(-1).id : null
    };
  }

  async function detalle(idTexto) {
    const id = idValido(idTexto);
    const [[c]] = await db.query(`${SELECT_COTIZACION} WHERE c.id_cotizacion = ?`, [id]);
    if (!c) throw noExiste();
    const [[{ token }]] = await db.query(
      "SELECT token_publico AS token FROM cotizaciones WHERE id_cotizacion = ?",
      [id]
    );
    const [renglones] = await db.query(
      `SELECT d.producto_snapshot AS producto, d.variante_snapshot AS variante, d.cantidad,
              d.precio_unitario_snapshot AS precioUnitario, d.subtotal,
              p.id_personalizacion AS idPers, p.color, t.nombre AS tematica, p.tema,
              p.texto_personalizado AS texto, p.descripcion, p.diseno,
              a.id_archivo AS idImagen, a.nombre_archivo AS nombreImagen, a.tipo_mime AS tipoImagen,
              a.tamano_bytes AS tamanoImagen
         FROM detalle_cotizacion d
         LEFT JOIN personalizaciones p ON p.id_detalle = d.id_detalle
         LEFT JOIN tematicas t ON t.id_tematica = p.id_tematica
         LEFT JOIN archivos_referencia a ON a.id_personalizacion = p.id_personalizacion
        WHERE d.id_cotizacion = ?
        ORDER BY d.id_detalle`,
      [id]
    );
    const [historial] = await db.query(
      `SELECT e.clave AS estatus, e.nombre AS estatusNombre,
              DATE_FORMAT(h.fecha_cambio, '%Y-%m-%d %H:%i:%s') AS fecha,
              u.nombre_completo AS usuario, h.observacion
         FROM historial_estatus h
         JOIN estatus_cotizacion e ON e.id_estatus = h.id_estatus_nuevo
         LEFT JOIN usuarios u ON u.id_usuario = h.id_usuario
        WHERE h.id_cotizacion = ?
        ORDER BY h.fecha_cambio, h.id_historial`,
      [id]
    );
    return {
      ...vista(
        c,
        renglones.map((r) => ({
          producto: r.producto,
          variante: r.variante,
          cantidad: r.cantidad,
          precioUnitario: r.precioUnitario,
          subtotal: r.subtotal,
          personalizacion: r.idPers
            ? {
                color: r.color,
                tematica: r.tematica,
                tema: r.tema,
                texto: r.texto,
                descripcion: r.descripcion,
                diseno: r.diseno,
                imagen: r.idImagen
                  ? {
                      id: r.idImagen,
                      nombre: r.nombreImagen,
                      tipo: r.tipoImagen,
                      tamano: r.tamanoImagen,
                      url: `/api/admin/archivos/referencias/${r.idImagen}`
                    }
                  : null
              }
            : null
        }))
      ),
      siguientes: TRANSICIONES[c.estatus] ?? [],
      historial,
      enlacePublico: `${config.urlSitio}/folio.html?t=${token}`,
      pdf: `/api/cotizaciones/${token}/pdf`
    };
  }

  async function cambiarEstatus(usuario, idTexto, cuerpo) {
    const id = idValido(idTexto);
    const { estatus, observacion } = validar(esquemaEstatus, cuerpo);
    if (estatus === "CANCELADA" && (!observacion || observacion.length < 3)) {
      throw new ErrorApi(400, "DATOS_INVALIDOS", "Escribe el motivo de la cancelación.");
    }
    await conTransaccion(db, async (cx) => {
      const [[c]] = await cx.query(
        `SELECT c.id_cotizacion AS id, c.id_estatus AS idEstatus, e.clave,
                DATE_FORMAT(c.fecha_vencimiento, '%Y-%m-%d') AS vence
           FROM cotizaciones c JOIN estatus_cotizacion e ON e.id_estatus = c.id_estatus
          WHERE c.id_cotizacion = ? FOR UPDATE`,
        [id]
      );
      if (!c) throw noExiste();
      if (!(TRANSICIONES[c.clave] ?? []).includes(estatus)) {
        throw new ErrorApi(
          422,
          "TRANSICION_NO_PERMITIDA",
          `Una cotización en este estado no puede pasar a ese estado.`
        );
      }
      if (estatus === "ACEPTADA" && c.vence < hoyMx(reloj())) {
        throw new ErrorApi(
          422,
          "COTIZACION_VENCIDA",
          "La cotización ya venció: no se puede aceptar."
        );
      }
      const [[nuevo]] = await cx.query(
        "SELECT id_estatus AS id FROM estatus_cotizacion WHERE clave = ?",
        [estatus]
      );
      await cx.query("UPDATE cotizaciones SET id_estatus = ? WHERE id_cotizacion = ?", [
        nuevo.id,
        id
      ]);
      await cx.query(
        `INSERT INTO historial_estatus
           (id_cotizacion, id_usuario, id_estatus_anterior, id_estatus_nuevo, fecha_cambio, observacion)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [id, usuario.id, c.idEstatus, nuevo.id, ahoraMx(reloj()), observacion || null]
      );
    });
    return detalle(id);
  }

  async function cambiarEntrega(idTexto, cuerpo) {
    const id = idValido(idTexto);
    const { costoEntrega } = validar(
      esquemaEntrega,
      cuerpo,
      "El costo de entrega debe ser un importe como 150.00."
    );
    await conTransaccion(db, async (cx) => {
      const [[c]] = await cx.query(
        `SELECT c.subtotal, e.es_final AS final
           FROM cotizaciones c JOIN estatus_cotizacion e ON e.id_estatus = c.id_estatus
          WHERE c.id_cotizacion = ? FOR UPDATE`,
        [id]
      );
      if (!c) throw noExiste();
      if (c.final) {
        throw new ErrorApi(
          422,
          "COTIZACION_CERRADA",
          "La cotización ya está cerrada: no se puede cambiar."
        );
      }
      const entrega = costoEntrega === null ? null : aCentavos(costoEntrega);
      const total = aCentavos(c.subtotal) + (entrega ?? 0);
      await cx.query(
        "UPDATE cotizaciones SET costo_entrega = ?, total = ? WHERE id_cotizacion = ?",
        [entrega === null ? null : aTextoDecimal(entrega), aTextoDecimal(total), id]
      );
    });
    return detalle(id);
  }

  async function eliminar(idTexto) {
    const id = idValido(idTexto);
    const archivos = await conTransaccion(db, async (cx) => {
      const [[c]] = await cx.query(
        "SELECT id_cliente AS idCliente, pdf_ruta AS pdf FROM cotizaciones WHERE id_cotizacion = ? FOR UPDATE",
        [id]
      );
      if (!c) throw noExiste();
      const [refs] = await cx.query(
        `SELECT a.ruta FROM archivos_referencia a
           JOIN personalizaciones p ON p.id_personalizacion = a.id_personalizacion
           JOIN detalle_cotizacion d ON d.id_detalle = p.id_detalle
          WHERE d.id_cotizacion = ?`,
        [id]
      );
      // detalle, personalizaciones, archivos_referencia e historial: ON DELETE CASCADE
      await cx.query("DELETE FROM cotizaciones WHERE id_cotizacion = ?", [id]);
      // P2: un cliente por cotización; se borra si ya no lo usa otra.
      await cx.query(
        `DELETE FROM clientes WHERE id_cliente = ?
            AND NOT EXISTS (SELECT 1 FROM cotizaciones WHERE id_cliente = ?)`,
        [c.idCliente, c.idCliente]
      );
      return [...refs.map((r) => r.ruta), c.pdf].filter(Boolean);
    });
    // Los archivos se borran después del COMMIT; si alguno falla queda huérfano (lo limpia la fase 9).
    await Promise.allSettled(archivos.map((ruta) => almacen.borrar(ruta)));
  }

  async function imagenReferencia(idTexto) {
    const id = idValido(idTexto);
    const [[a]] = await db.query(
      "SELECT ruta, tipo_mime AS tipo FROM archivos_referencia WHERE id_archivo = ?",
      [id]
    );
    if (!a) throw noExiste();
    const archivo = await almacen.leer(a.ruta).catch(() => null);
    if (!archivo) throw noExiste();
    return { bytes: archivo, tipo: a.tipo };
  }

  async function estatus() {
    const [filas] = await db.query(
      "SELECT clave, nombre, es_final AS esFinal FROM estatus_cotizacion ORDER BY id_estatus"
    );
    return filas.map((e) => ({
      ...e,
      esFinal: Boolean(e.esFinal),
      siguientes: TRANSICIONES[e.clave] ?? []
    }));
  }

  return { listar, detalle, cambiarEstatus, cambiarEntrega, eliminar, imagenReferencia, estatus };
}

const envolver = (fn) => (req, res, next) => fn(req, res).catch(next);

export function rutasGestionCotizaciones(deps) {
  const s = crearGestionCotizaciones(deps);
  const cotizaciones = express.Router();
  cotizaciones.get(
    "/",
    envolver(async (req, res) => res.json(await s.listar(req.query)))
  );
  cotizaciones.get(
    "/:id",
    envolver(async (req, res) => res.json(await s.detalle(req.params.id)))
  );
  cotizaciones.post(
    "/:id/estatus",
    envolver(async (req, res) =>
      res.json(await s.cambiarEstatus(req.usuario, req.params.id, req.body))
    )
  );
  cotizaciones.put(
    "/:id/entrega",
    envolver(async (req, res) => res.json(await s.cambiarEntrega(req.params.id, req.body)))
  );
  cotizaciones.delete(
    "/:id",
    envolver(async (req, res) => {
      await s.eliminar(req.params.id);
      res.status(204).end();
    })
  );

  const estatus = express.Router();
  estatus.get(
    "/",
    envolver(async (_req, res) => res.json({ datos: await s.estatus() }))
  );

  const referencias = express.Router();
  referencias.get(
    "/:id",
    envolver(async (req, res) => {
      const { bytes, tipo } = await s.imagenReferencia(req.params.id);
      res.set({
        "Content-Type": tipo,
        "Content-Disposition": "inline",
        "X-Content-Type-Options": "nosniff"
      });
      res.send(bytes);
    })
  );
  return { cotizaciones, estatus, referencias };
}
