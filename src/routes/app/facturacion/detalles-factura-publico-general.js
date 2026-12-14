import mongoose from "mongoose";
import { Factura } from "../../../models/factura";
import { Pedido } from "../../../models/pedido";
import * as accesos from "../accesos";

export async function post(req, res, next) {
  try {
    if (accesos.esta_logueado(req) === false) {
      return res.send({ ok: false, mensaje: "Sesión expirada" });
    }

    const { factura_id, uuid } = req.body;

    if (!factura_id || !uuid) {
      return res.send({
        ok: false,
        mensaje: "Parámetros requeridos: factura_id, uuid"
      });
    }

    if (!mongoose.Types.ObjectId.isValid(factura_id)) {
      return res.send({
        ok: false,
        mensaje: "ID de factura inválido"
      });
    }

    const factura = await Factura.findOne({
      _id: factura_id,
      uuid: uuid,
      es_publico_general: true
    }).lean();

    if (!factura) {
      return res.send({
        ok: false,
        mensaje: "Factura no encontrada o no es pública en general"
      });
    }

    let pedidos_relacionados = [];
    let conceptos_guardados = [];

    const mapearConceptos = (lista) => (lista || []).map(concepto => {
      const cantidad = Number(concepto.cantidad) || 0;
      const precioUnitario = Number(concepto.precio_unitario || concepto.precio) || 0;
      const subtotal = Number(concepto.subtotal) || (cantidad * precioUnitario);
      return {
        descripcion: concepto.descripcion || concepto.nombre || "-",
        cantidad,
        precio_unitario: precioUnitario,
        subtotal,
        pedimentos: (concepto.pedimentos && Array.isArray(concepto.pedimentos))
          ? concepto.pedimentos.map(p => ({
              numero_pedimento: p.numero_pedimento || p,
              cantidad: Number(p.cantidad) || 0
            }))
          : [],
        producto: concepto.producto
          ? {
              descripcion: concepto.producto.descripcion || concepto.descripcion || concepto.nombre || "-"
            }
          : null
      };
    });

    // Obtener los pedidos relacionados
    if (factura.pedidos_ids && factura.pedidos_ids.length > 0) {
      const pedidos = await Pedido.find({
        _id: { $in: factura.pedidos_ids }
      }).lean();

      for (const ped of pedidos) {
        // Calcular cantidad real de piezas de este pedido desde su lista
        let cantidad_total = 0;
        if (Array.isArray(ped.lista) && ped.lista.length > 0) {
          cantidad_total = ped.lista.reduce(
            (sum, item) => sum + (Number(item && item.cantidad) || 0),
            0
          );
        } else if (ped.factura_publica_general && ped.factura_publica_general.conceptos_consolidados) {
          cantidad_total = ped.factura_publica_general.conceptos_consolidados.reduce(
            (sum, c) => sum + (Number(c.cantidad) || 0),
            0
          );
        }

        pedidos_relacionados.push({
          _id: ped._id,
          folio: ped.folio || "-",
          cliente: {
            nombre: (ped.cliente && ped.cliente.nombre) || ped.cliente_nombre || "-",
            rfc: (ped.cliente && ped.cliente.rfc) || ped.cliente_rfc || "-"
          },
          cantidad_total: cantidad_total,
          total: Number(ped.total_pedido || ped.total || 0)
        });

        // Tomar los conceptos consolidados una sola vez para no duplicarlos por cada pedido
        if (
          conceptos_guardados.length === 0 &&
          ped.factura_publica_general &&
          Array.isArray(ped.factura_publica_general.conceptos_consolidados) &&
          ped.factura_publica_general.conceptos_consolidados.length > 0
        ) {
          conceptos_guardados = mapearConceptos(ped.factura_publica_general.conceptos_consolidados);
        }
      }
    }

    // Fallback si no se encontraron en los pedidos
    if (
      conceptos_guardados.length === 0 &&
      factura.factura_publica_general &&
      factura.factura_publica_general.conceptos_consolidados
    ) {
      conceptos_guardados = mapearConceptos(factura.factura_publica_general.conceptos_consolidados);
    }

    return res.send({
      ok: true,
      pedidos_relacionados,
      conceptos_guardados
    });
  } catch (err) {
    console.error("Error en detalles-factura-publico-general:", err);
    return res.send({
      ok: false,
      mensaje: "Error al cargar detalles: " + (err.message || err)
    });
  }
}
