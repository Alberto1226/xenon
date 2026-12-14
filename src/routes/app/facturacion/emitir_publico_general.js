import { ConfiguracionFiscal } from "../../../models/configuracion_fiscal";
import { Factura } from "../../../models/factura";
import { Pedido } from "../../../models/pedido";
import { Pedimento } from "../../../models/pedimento";
import { Producto } from "../../../models/producto";
import { construirCFDIGlobal40 } from "../../../services/cfdiXmlService";
import { decryptText } from "../../../services/cryptoService";
import { timbrarConCUCC } from "../../../services/cuccPacService";
import { reservarFolioFiscal } from "../../../services/folioFiscalService";
import * as accesos from "../accesos";

// Recolecta y valida pedimentos consolidados una sola vez (evitando multiplicarlos por cada pedido)
async function recolectarPedimentosGlobales(pedidos) {
    const pedimentosPorNumero = new Map();
    const pedimentosPorProductoId = new Map();
    const desglosePedimentos = {};

    const pedidoConPrep = pedidos.find(
        p => p.factura_publica_general && Array.isArray(p.factura_publica_general.conceptos_consolidados) && p.factura_publica_general.conceptos_consolidados.length > 0
    );

    if (!pedidoConPrep) {
        return {
            error: "Los pedidos seleccionados no tienen datos guardados. Guarda los datos antes de timbrar.",
            pedimentosConsolidados: null,
            desglosePedimentos: null,
            conceptosConsolidados: null
        };
    }

    const conceptosConsolidados = pedidoConPrep.factura_publica_general.conceptos_consolidados;

    // 1. Consolidar pedimentos globales UNA SOLA VEZ a partir de conceptos_consolidados
    for (const concepto of conceptosConsolidados) {
        if (concepto.origen === "importado" && Array.isArray(concepto.pedimentos)) {
            const pIdStr = String(concepto.producto_id || "");
            const listaPedsProducto = [];

            for (const ped of concepto.pedimentos) {
                const numPedimento = ped.numero_pedimento;
                if (!numPedimento) {
                    return {
                        error: `No se encontró el número de pedimento para el producto ${concepto.nombre || pIdStr}`,
                        pedimentosConsolidados: null,
                        desglosePedimentos: null,
                        conceptosConsolidados: null
                    };
                }

                if (!pedimentosPorNumero.has(numPedimento)) {
                    pedimentosPorNumero.set(numPedimento, {
                        numero_pedimento: numPedimento,
                        cantidad_total: 0
                    });
                }

                const consolidado = pedimentosPorNumero.get(numPedimento);
                consolidado.cantidad_total += Number(ped.cantidad || 0);

                listaPedsProducto.push({
                    numero_pedimento: numPedimento,
                    cantidad: Number(ped.cantidad || 0)
                });
            }

            if (pIdStr) {
                pedimentosPorProductoId.set(pIdStr, listaPedsProducto);
            }
        }
    }

    // 2. Armar desglose por pedido usando las partidas reales de cada pedido
    for (const pedido of pedidos) {
        const infoDesglose = {
            folio: String(pedido.folio || ""),
            total: Number(pedido.total_pedido || 0),
            productos: [],
            pedimentos: []
        };

        const pedimentosEnPedido = new Set();
        for (const item of (pedido.lista || [])) {
            const prod = item && item.producto;
            if (!prod || !prod._id) continue;
            const pIdStr = String(prod._id);
            const cantItem = Number(item.cantidad || 0);

            infoDesglose.productos.push({
                producto_id: prod._id,
                nombre: prod.nombre || `Producto ${pIdStr}`,
                cantidad: cantItem,
                precio: Number(prod.precio || 0)
            });

            const pedsAsociados = pedimentosPorProductoId.get(pIdStr) || [];
            for (const pa of pedsAsociados) {
                if (!pedimentosEnPedido.has(pa.numero_pedimento)) {
                    pedimentosEnPedido.add(pa.numero_pedimento);
                    infoDesglose.pedimentos.push({
                        numero_pedimento: pa.numero_pedimento,
                        cantidad: cantItem
                    });
                }
            }
        }

        desglosePedimentos[String(pedido._id)] = infoDesglose;
    }

    const pedimentosConsolidados = Array.from(pedimentosPorNumero.values());

    return {
        error: null,
        pedimentosConsolidados,
        desglosePedimentos,
        conceptosConsolidados
    };
}

export async function post(req, res) {
    if (accesos.esta_logueado(req) === false) {
        return res.send({ ok: false, mensaje: "Sesión expirada" });
    }
    if (accesos.tiene_permisos_administrativos(req) === false) {
        return res.send({ ok: false, mensaje: "Acceso no autorizado" });
    }

    const pedidosIds = req.body.pedidos_ids;
    if (!Array.isArray(pedidosIds) || pedidosIds.length === 0) {
        return res.send({ ok: false, mensaje: "Selecciona al menos una venta para facturar a Público en General." });
    }

    try {
        const config = await ConfiguracionFiscal.findOne().exec();
        if (!config || !["sandbox", "produccion"].includes(config.ambiente)) {
            return res.send({ ok: false, mensaje: "Configura un ambiente CUCC válido antes de emitir." });
        }
        if (config.ambiente === "produccion" && req.body.confirmar_produccion !== true) {
            return res.send({ ok: false, requiere_confirmacion_produccion: true, mensaje: "El ambiente configurado es PRODUCCIÓN. Confirma que autorizas un timbrado real ante el SAT." });
        }
        if (config.ambiente === "produccion" && !config.csd_cargado) {
            return res.send({ ok: false, mensaje: "Carga y valida el CSD en el perfil de CUCC antes de emitir en producción." });
        }

        const soapPassword = decryptText(config.soap_pass_encrypted);
        if (!config.soap_user || !soapPassword) {
            return res.send({ ok: false, mensaje: "Faltan las credenciales SOAP de CUCC." });
        }

        // Buscar los pedidos seleccionados que no estén facturados
        const pedidos = await Pedido.find({
            _id: { $in: pedidosIds },
            "facturacion.0": { $exists: false }
        }).exec();

        if (pedidos.length === 0) {
            return res.send({ ok: false, mensaje: "Ninguno de los pedidos seleccionados está pendiente de facturar." });
        }

        // Recolectar y validar pedimentos consolidados
        const {
            pedimentosConsolidados,
            desglosePedimentos,
            conceptosConsolidados,
            error
        } = await recolectarPedimentosGlobales(pedidos);
        
        if (error) {
            return res.send({ ok: false, mensaje: error });
        }

        console.log("📊 Pedimentos consolidados para CFDI:", JSON.stringify(pedimentosConsolidados, null, 2));

        const serieSolicitada = String(req.body.serie || "").trim().toUpperCase();
        const serie = serieSolicitada || "F";
        const folio = await reservarFolioFiscal(serie);
        // Por regla fiscal del SAT, las facturas a Público en General son siempre PUE (contado)
        const metodoPago = "PUE";
        const formaPago = req.body.forma_pago || "01";
        const periodicidad = req.body.periodicidad || "04";
        const ahora = new Date();
        const meses = req.body.meses ? String(req.body.meses).padStart(2, "0") : String(ahora.getMonth() + 1).padStart(2, "0");
        const anio = req.body.anio ? String(req.body.anio) : String(ahora.getFullYear());

        // ✨ MODIFICADO: Pasar pedimentos a construirCFDIGlobal40
        const comprobante = construirCFDIGlobal40({
            pedidos,
            pedimentos: pedimentosConsolidados,
            emisor: {
                rfc: config.emisor_rfc,
                nombre: config.emisor_nombre,
                regimen: config.emisor_regimen,
                cp: config.emisor_cp
            },
            serie,
            folio,
            fecha: new Date(),
            metodoPago,
            formaPago,
            periodicidad,
            meses,
            anio
        });

        // Timbrar con el PAC CUCC
        let resultadoPAC;
        try {
            resultadoPAC = await timbrarConCUCC({
                xml: comprobante.xml,
                config,
                soapPassword
            });
        } catch (err) {
            console.error("Error al timbrar factura público en general:", err);
            return res.send({
                ok: false,
                mensaje: `El PAC rechazó el timbrado a Público en General: ${err.message}`
            });
        }

        const fechaEmision = new Date();
        const datosPago = {
            saldo_pendiente: 0,
            total_pagado: comprobante.total,
            status_pago: "pagada"
        };

        // ✨ MODIFICADO: Guardar pedimentos y desglose
        const facturaDatos = {
            uuid: resultadoPAC.uuid,
            serie,
            folio,
            pedido_id: pedidos[0]._id,
            pedidos_ids: pedidos.map(p => p._id),
            folios_pedidos: pedidos.map(p => p.folio),
            es_publico_general: true,
            informacion_global: comprobante.informacionGlobal,
            folio_pedido: pedidos[0].folio,
            cliente_id: null,
            traslados: comprobante.traslados,
            receptor: {
                rfc: "XAXX010101000",
                nombre: "PUBLICO EN GENERAL",
                domicilio_fiscal: config.emisor_cp,
                regimen_fiscal: "616",
                uso_cfdi: "S01"
            },
            subtotal: comprobante.subtotal,
            impuestos: comprobante.impuestos,
            total: comprobante.total,
            moneda: "MXN",
            metodo_pago: metodoPago,
            forma_pago: formaPago,
            status: "Vigente",
            fecha_emision: fechaEmision,
            
            // ✨ NUEVO: Información de pedimentos
            pedimentos_globales: pedimentosConsolidados,
            desglose_pedimentos: desglosePedimentos,
            version_captura_pedimentos: "v1.0",
            
            ...datosPago,
            usuario: {
                id: req.user ? req.user._id : null,
                nombre: req.user ? (req.user.nombre || req.user.usuario) : "Administrador"
            }
        };

        const factura = new Factura(facturaDatos);
        await factura.save();

        // Registrar descargos de pedimentos para control de inventario y saldos futuros
        try {
            const pedidoRefId = pedidos[0] ? pedidos[0]._id : null;
            for (const concepto of (conceptosConsolidados || [])) {
                if (concepto.origen === "importado" && Array.isArray(concepto.pedimentos)) {
                    for (const p of concepto.pedimentos) {
                        if (p.pedimento_id && Number(p.cantidad) > 0) {
                            await Pedimento.updateOne(
                                { _id: p.pedimento_id, "productos.producto": concepto.producto_id },
                                {
                                    $inc: { "productos.$.cantidad_facturada": Number(p.cantidad) },
                                    $push: {
                                        "productos.$.descargos": {
                                            factura_id: factura._id,
                                            pedido_id: pedidoRefId,
                                            cantidad: Number(p.cantidad),
                                            fecha: new Date(),
                                            tipo: "facturacion"
                                        }
                                    }
                                }
                            ).exec();
                        }
                    }
                }
            }
        } catch (errDescargo) {
            console.error("Error al registrar descargo en pedimentos (Público en General):", errDescargo);
        }

        // 🔍 DEBUG: Logs de confirmación
        console.log("🔍 [DEBUG emitir_publico_general.js] ============ FACTURA GLOBAL EMITIDA ============");
        console.log(`UUID: ${resultadoPAC.uuid}, Serie: ${serie}, Folio: ${folio}`);
        console.log(`Pedidos consolidados: ${pedidos.length}`);
        console.log(`Pedimentos incluidos: ${pedimentosConsolidados.length}`);
        if (pedimentosConsolidados.length > 0) {
            console.log(`Pedimentos: ${pedimentosConsolidados.map(p => `"${p.numero_pedimento}" (${p.cantidad_total})`).join(", ")}`);
        }
        console.log("🔍 ================================================\n");

        // Actualizar todos los pedidos para marcarlos como facturados con el UUID
        const entradaFacturacion = {
            uuid: resultadoPAC.uuid,
            serie,
            folio,
            fecha_emision: fechaEmision,
            total: comprobante.total,
            rfc_receptor: "XAXX010101000",
            razon_social_receptor: "PUBLICO EN GENERAL",
            regimen_fiscal_receptor: "616",
            forma_pago: formaPago,
            metodo_pago: metodoPago,
            es_publico_general: true
        };

        await Pedido.updateMany(
            { _id: { $in: pedidos.map(p => p._id) } },
            {
                $push: { facturacion: entradaFacturacion },
                $set: {
                    "preparacion_factura.estado": "emitida",
                    "preparacion_factura.factura_uuid": resultadoPAC.uuid,
                    "preparacion_factura.fecha_actualizacion": new Date()
                }
            }
        ).exec();

        // ✨ NUEVO: Devolver información de pedimentos en respuesta
        return res.send({
            ok: true,
            mensaje: `Factura a Público en General timbrada exitosamente con Folio ${serie}-${folio}`,
            uuid: resultadoPAC.uuid,
            serie,
            folio,
            factura_id: factura._id,
            total: comprobante.total,
            pedidos_afectados: pedidos.length,
            pedimentos_incluidos: pedimentosConsolidados.length,
            pedimentos: pedimentosConsolidados
        });
    } catch (err) {
        console.error("Error en emitir_publico_general:", err);
        return res.send({ ok: false, mensaje: err.message || "Error al procesar la factura a Público en General." });
    }
}
