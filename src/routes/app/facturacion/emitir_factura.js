import { ConfiguracionFacturacion } from "../../../models/configuracion_facturacion";
import { ConfiguracionFiscal } from "../../../models/configuracion_fiscal";
import { Factura } from "../../../models/factura";
import { Pedido } from "../../../models/pedido";
import { Pedimento } from "../../../models/pedimento";
import { construirCFDI40 } from "../../../services/cfdiXmlService";
import { decryptText } from "../../../services/cryptoService";
import { timbrarConCUCC } from "../../../services/cuccPacService";
import { reservarFolioFiscal } from "../../../services/folioFiscalService";
import * as accesos from "../accesos";

function responder(res, datos) {
    return res.send(datos);
}

async function agregarNumerosPedimento(pedido, preparacion, requerirPedimentos) {
    if (!Array.isArray(preparacion.conceptos) || preparacion.conceptos.length !== pedido.lista.length) {
        throw new Error("La preparación fiscal no coincide con los conceptos del pedido.");
    }

    const conceptos = [];
    for (let indice = 0; indice < pedido.lista.length; indice++) {
        const conceptoGuardado = preparacion.conceptos[indice];
        const item = pedido.lista[indice];
        const producto = item && item.producto;
        if (
            !producto ||
            String(conceptoGuardado.producto_id) !== String(producto._id) ||
            conceptoGuardado.indice !== indice
        ) {
            throw new Error("La preparación fiscal no coincide con los productos del pedido.");
        }

        let numeroPedimento = "";
        let pedimentosDetalle = [];
        if (!requerirPedimentos) {
            // Pedimentos desactivados en la configuración de facturación.
        } else if (conceptoGuardado.origen === "importado") {
            const rawPeds = Array.isArray(conceptoGuardado.pedimentos) && conceptoGuardado.pedimentos.length > 0
                ? conceptoGuardado.pedimentos
                : (conceptoGuardado.pedimento_id ? [{ pedimento_id: conceptoGuardado.pedimento_id, cantidad: Number(item.cantidad || 0) }] : []);

            if (rawPeds.length === 0) {
                throw new Error(`Selecciona al menos un pedimento para el producto ${producto.nombre || indice + 1}.`);
            }

            for (const p of rawPeds) {
                let num = p.numero_pedimento;
                if (!num) {
                    const pedDb = await Pedimento.findOne({
                        _id: p.pedimento_id,
                        "productos.producto": producto._id
                    }).select("numero_pedimento").lean().exec();
                    if (!pedDb) {
                        throw new Error(`No se encontró el pedimento del producto ${producto.nombre || indice + 1}.`);
                    }
                    num = pedDb.numero_pedimento;
                }
                pedimentosDetalle.push({
                    pedimento_id: p.pedimento_id,
                    numero_pedimento: num,
                    cantidad: Number(p.cantidad || 0)
                });
            }
            numeroPedimento = pedimentosDetalle[0] ? pedimentosDetalle[0].numero_pedimento : "";
        } else if (conceptoGuardado.origen !== "nacional") {
            throw new Error(`Indica el origen del producto ${producto.nombre || indice + 1}.`);
        }

        const datosGuardados = typeof conceptoGuardado.toObject === "function"
            ? conceptoGuardado.toObject()
            : conceptoGuardado;
        conceptos.push({
            ...datosGuardados,
            numero_pedimento: numeroPedimento,
            pedimentos: pedimentosDetalle
        });
    }
    const datosPreparacion = typeof preparacion.toObject === "function"
        ? preparacion.toObject()
        : preparacion;
    return { ...datosPreparacion, conceptos };
}

function actualizarEstadoPedido(pedidoId, estado, mensaje) {
    return Pedido.updateOne(
        { _id: pedidoId, "preparacion_factura.estado": "emitiendo" },
        {
            $set: {
                "preparacion_factura.estado": estado,
                "preparacion_factura.error_emision": mensaje || "",
                "preparacion_factura.fecha_actualizacion": new Date()
            }
        }
    ).exec();
}

export async function post(req, res, next) {
    if (accesos.esta_logueado(req) === false) {
        return responder(res, { ok: false, mensaje: "Sesión expirada" });
    }
    if (accesos.tiene_permisos_administrativos(req) === false) {
        return responder(res, { ok: false, mensaje: "Acceso no autorizado" });
    }
    if (req.body.confirmar_emision !== true) {
        return responder(res, { ok: false, mensaje: "Confirma explícitamente el timbrado con el PAC." });
    }

    let pedidoId = req.body.pedido_id;
    let bloqueado = false;
    try {
        const config = await ConfiguracionFiscal.findOne().exec();
        const configFacturacion = await ConfiguracionFacturacion.findOne().select("requerir_pedimentos").lean().exec();
        const requerirPedimentos = true; // Origen y pedimento siempre se solicitan; InformacionAduanera solo aplica a productos importados.
        if (!config || !["sandbox", "produccion"].includes(config.ambiente)) {
            return responder(res, { ok: false, mensaje: "Configura un ambiente CUCC válido antes de emitir." });
        }
        if (config.ambiente === "produccion" && req.body.confirmar_produccion !== true) {
            return responder(res, { ok: false, mensaje: "La configuración apunta a producción. Confirma que autorizas un timbrado real." });
        }
        // En sandbox el PAC usa el CSD ya configurado en su perfil; solo en producción se exige la carga hecha desde el sistema.
        if (config.ambiente === "produccion" && !config.csd_cargado) {
            return responder(res, { ok: false, mensaje: "Carga y valida el CSD en el perfil de CUCC antes de emitir." });
        }
        const soapPassword = decryptText(config.soap_pass_encrypted);
        if (!config.soap_user || !soapPassword) {
            return responder(res, { ok: false, mensaje: "Faltan las credenciales SOAP de CUCC." });
        }

        const pedido = await Pedido.findById(pedidoId).exec();
        if (!pedido) {
            return responder(res, { ok: false, mensaje: "No se encontró el pedido." });
        }
        if (pedido.facturacion && pedido.facturacion.length > 0) {
            return responder(res, { ok: false, mensaje: "Este pedido ya tiene una factura; no se emitirá otra desde esta acción." });
        }
        const facturaExistente = await Factura.findOne({ pedido_id: pedido._id }).select("_id").lean().exec();
        if (facturaExistente) {
            return responder(res, { ok: false, mensaje: "Ya existe una factura registrada para este pedido." });
        }
        if (!pedido.preparacion_factura || !["pendiente", "fallida"].includes(pedido.preparacion_factura.estado)) {
            return responder(res, { ok: false, mensaje: "Guarda y revisa la preparación fiscal antes de emitir." });
        }

        const preparacion = await agregarNumerosPedimento(pedido, pedido.preparacion_factura, requerirPedimentos);
        
        // 🔍 DEBUG: Registrar estructura COMPLETA de preparacion.conceptos para auditoria
        console.log("🔍 [DEBUG emitir_factura.js] ============ ESTRUCTURA DE PREPARACION ============");
        console.log(`Total de conceptos: ${(preparacion.conceptos || []).length}`);
        (preparacion.conceptos || []).forEach((concepto, idx) => {
            console.log(`\n   📦 CONCEPTO ${idx}:`);
            console.log(`      - producto_id: ${concepto.producto_id}`);
            console.log(`      - origen: ${concepto.origen}`);
            console.log(`      - numero_pedimento (simplificado): "${concepto.numero_pedimento || ""}"`);
            console.log(`      - Array.isArray(pedimentos): ${Array.isArray(concepto.pedimentos)}`);
            console.log(`      - Longitud de pedimentos: ${(concepto.pedimentos || []).length}`);
            if (concepto.pedimentos && concepto.pedimentos.length > 0) {
                concepto.pedimentos.forEach((p, pIdx) => {
                    console.log(`         Pedimento ${pIdx}: numero="${p.numero_pedimento}" cantidad=${p.cantidad} id=${p.pedimento_id}`);
                });
            }
        });
        console.log("\n🔍 ================================================\n");
        
        const serieSolicitada = String(req.body.serie || (pedido.preparacion_factura && pedido.preparacion_factura.serie) || "").trim().toUpperCase();
        const serie = serieSolicitada || "F";
        const folio = await reservarFolioFiscal(serie);
        const comprobante = construirCFDI40({
            pedido,
            preparacion,
            emisor: {
                rfc: config.emisor_rfc,
                nombre: config.emisor_nombre,
                regimen: config.emisor_regimen,
                cp: config.emisor_cp
            },
            serie,
            folio,
            fecha: new Date()
        });

        // 🔍 DEBUG: Verificar que el XML contiene los pedimentos
        const coincidenciasAduanera = comprobante.xml.match(/<cfdi:InformacionAduanera[^>]*NumeroPedimento="[^"]*"/g) || [];
        console.log(`\n🔍 [DEBUG] XML CONSTRUIDO - Encontradas ${coincidenciasAduanera.length} etiquetas <InformacionAduanera>:`);
        coincidenciasAduanera.forEach((tag, idx) => {
            console.log(`   ${idx + 1}. ${tag}`);
        });
        console.log();

        const estadoActual = pedido.preparacion_factura.estado;
        const pedidoBloqueado = await Pedido.findOneAndUpdate(
            {
                _id: pedido._id,
                "preparacion_factura.estado": estadoActual,
                "facturacion.0": { $exists: false }
            },
            {
                $set: {
                    "preparacion_factura.estado": "emitiendo",
                    "preparacion_factura.error_emision": "",
                    "preparacion_factura.fecha_actualizacion": new Date()
                }
            },
            { new: true }
        ).exec();
        if (!pedidoBloqueado) {
            return responder(res, { ok: false, mensaje: "El pedido cambió o ya está siendo facturado. Actualiza e inténtalo de nuevo." });
        }
        bloqueado = true;

        let resultadoPAC;
        try {
            resultadoPAC = await timbrarConCUCC({
                xml: comprobante.xml,
                config,
                soapPassword
            });
            
            // 🔍 DEBUG: Verificar que el XML timbrado contiene los pedimentos
            const pedimentosEnTimbrado = resultadoPAC.xmlTimbrado.match(/<cfdi:InformacionAduanera[^>]*NumeroPedimento="[^"]*"/g) || [];
            console.log(`\n🔍 [DEBUG] XML TIMBRADO DEL PAC - Encontradas ${pedimentosEnTimbrado.length} etiquetas <InformacionAduanera>:`);
            pedimentosEnTimbrado.forEach((tag, idx) => {
                console.log(`   ${idx + 1}. ${tag}`);
            });
            console.log();
        } catch (err) {
            const estadoError = err.definitivo ? "fallida" : "requiere_revision";
            await actualizarEstadoPedido(pedido._id, estadoError, err.message);
            bloqueado = false;
            return responder(res, {
                ok: false,
                estado: estadoError,
                mensaje: estadoError === "requiere_revision"
                    ? `No se confirmó la respuesta del PAC. No reintentes aún para evitar duplicar un timbre. Revisa CUCC. Detalle: ${err.message}`
                    : `CUCC rechazó la factura: ${err.message}`
            });
        }

        const esPPD = preparacion.metodo_pago === "PPD";
        const fechaEmision = new Date();
        const datosCredito = esPPD ? {
            condiciones_pago: preparacion.condiciones_pago || "",
            dias_credito: preparacion.dias_credito || 0,
            fecha_limite: new Date(fechaEmision.getTime() + (preparacion.dias_credito || 0) * 86400000),
            saldo_pendiente: comprobante.total,
            total_pagado: 0,
            status_pago: "pendiente"
        } : {};

        const facturaDatos = {
            uuid: resultadoPAC.uuid,
            serie,
            folio,
            pedido_id: pedido._id,
            folio_pedido: pedido.folio,
            cliente_id: pedido.cliente && pedido.cliente.id ? pedido.cliente.id : null,
            traslados: comprobante.traslados,
            receptor: {
                rfc: preparacion.receptor.rfc,
                nombre: preparacion.receptor.nombre,
                domicilio_fiscal: preparacion.receptor.codigo_postal,
                regimen_fiscal: preparacion.receptor.regimen_fiscal,
                uso_cfdi: preparacion.receptor.uso_cfdi
            },
            subtotal: comprobante.subtotal,
            impuestos: comprobante.impuestos,
            total: comprobante.total,
            moneda: comprobante.moneda,
            metodo_pago: preparacion.metodo_pago,
            forma_pago: preparacion.metodo_pago === "PPD" ? "99" : preparacion.forma_pago,
            status: "Vigente",
            fecha_emision: new Date(),
            ...datosCredito,
            usuario: {
                id: req.user._id,
                nombre: req.user.nombre || ""
            }
        };

        const factura = new Factura(facturaDatos);
        await factura.save();

        // Registrar descargos de pedimentos para control de inventario y saldos
        try {
            for (const concepto of preparacion.conceptos) {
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
                                            pedido_id: pedido._id,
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
            console.error("Error al registrar descargo en pedimentos:", errDescargo);
        }

        pedidoBloqueado.facturacion.push({
            uuid: resultadoPAC.uuid,
            serie,
            folio,
            fecha_emision: factura.fecha_emision,
            total: comprobante.total,
            rfc_receptor: preparacion.receptor.rfc,
            razon_social_receptor: preparacion.receptor.nombre,
            regimen_fiscal_receptor: preparacion.receptor.regimen_fiscal,
            uso_cfdi: preparacion.receptor.uso_cfdi,
            metodo_pago: preparacion.metodo_pago,
            forma_pago: facturaDatos.forma_pago,
            status: "Vigente"
        });
        pedidoBloqueado.preparacion_factura.estado = "emitida";
        pedidoBloqueado.preparacion_factura.factura_uuid = resultadoPAC.uuid;
        pedidoBloqueado.preparacion_factura.error_emision = "";
        await pedidoBloqueado.save();
        bloqueado = false;

        // Construir respuesta con pedimentos
        const respuestaFinal = {
            ok: true,
            mensaje: `Factura timbrada correctamente (${config.ambiente}).`,
            uuid: resultadoPAC.uuid,
            serie,
            folio,
            total: comprobante.total,
            moneda: comprobante.moneda,
            // Retornar información de conceptos y pedimentos para auditoria
            conceptos: (preparacion.conceptos || []).map(concepto => {
                // Garantizar POJO (Mongoose puede serializar mal)
                const conceptoPojo = typeof concepto.toObject === "function" ? concepto.toObject() : concepto;
                
                return {
                    producto_id: String(conceptoPojo.producto_id || ""),
                    descripcion: String(conceptoPojo.descripcion || ""),
                    cantidad: Number(conceptoPojo.cantidad || 0),
                    origen: String(conceptoPojo.origen || "nacional"),
                    numero_pedimento: String(conceptoPojo.numero_pedimento || ""),
                    pedimentos: conceptoPojo.origen === "importado" && Array.isArray(conceptoPojo.pedimentos) 
                        ? conceptoPojo.pedimentos
                            .map(p => {
                                // Garantizar POJO para cada pedimento
                                const pPojo = typeof p.toObject === "function" ? p.toObject() : p;
                                return {
                                    numero_pedimento: String(pPojo.numero_pedimento || ""),
                                    cantidad: Number(pPojo.cantidad || 0),
                                    pedimento_id: String(pPojo.pedimento_id || "")
                                };
                            })
                            .filter(p => p.numero_pedimento)  // Solo incluir si tienen numero_pedimento válido
                        : []
                };
            })
        };
        
        // 🔍 DEBUG: Registrar respuesta final COMPLETA
        console.log("🔍 [DEBUG emitir_factura.js] ============ RESPUESTA FINAL AL CLIENTE ============");
        console.log(`UUID: ${respuestaFinal.uuid}, Serie: ${respuestaFinal.serie}, Folio: ${respuestaFinal.folio}`);
        console.log(`Total conceptos: ${(respuestaFinal.conceptos || []).length}`);
        (respuestaFinal.conceptos || []).forEach((c, idx) => {
            console.log(`\n   Concepto ${idx}:`);
            console.log(`      - origen: ${c.origen}`);
            console.log(`      - numero_pedimento: "${c.numero_pedimento || "(vacío)"}"`);
            console.log(`      - Num. pedimentos: ${c.pedimentos.length}`);
            if (c.pedimentos.length > 0) {
                console.log(`      - Pedimentos: ${c.pedimentos.map(p => `"${p.numero_pedimento}" (${p.cantidad}pz)`).join(", ")}`);
            }
        });
        console.log("\n🔍 ================================================\n");

        return responder(res, respuestaFinal);
    } catch (err) {
        console.error("Error al emitir CFDI:", err);
        if (bloqueado) {
            await actualizarEstadoPedido(pedidoId, "requiere_revision", "La operación terminó con resultado incierto. Revisa CUCC antes de volver a emitir.");
        }
        return responder(res, { ok: false, mensaje: err.message || "No se pudo emitir la factura." });
    }
}
