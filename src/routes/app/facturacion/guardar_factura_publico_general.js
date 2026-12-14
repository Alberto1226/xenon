import { Pedido } from "../../../models/pedido";
import { Producto } from "../../../models/producto";
import { Pedimento } from "../../../models/pedimento";
import { esCombinacionFiscalValida } from "../../../services/catalogosFiscales";
import { obtenerDatosFiscalesProducto, validarConfiguracionFiscalProducto } from "../../../services/validarConfiguracionFiscalProducto";
import * as accesos from "../accesos";

const metodosPago = new Set(["PUE", "PPD"]);
const formasPago = new Set([
    "01", "02", "03", "04", "05", "06", "08", "12", "13", "14", "15",
    "17", "23", "24", "25", "26", "27", "28", "29", "30", "31", "99"
]);
const formasPagoPue = new Set([...formasPago].filter(forma => forma !== "99"));
const MAX_DIAS_CREDITO = 365;

function textoValido(valor, longitudMaxima) {
    return typeof valor === "string" && valor.trim().length > 0 && valor.trim().length <= longitudMaxima;
}

export async function post(req, res, next) {
    if (accesos.esta_logueado(req) === false) {
        return res.send({ ok: false, mensaje: "Sesión expirada" });
    }
    if (accesos.tiene_permisos_administrativos(req) === false) {
        return res.send({ ok: false, mensaje: "Acceso no autorizado" });
    }

    try {
        const { pedidos_ids, receptor, metodo_pago, forma_pago, conceptos_consolidados } = req.body;
        const serie = String(req.body.serie || "").trim().toUpperCase().slice(0, 25);

        // Validar campos requeridos
        if (!Array.isArray(pedidos_ids) || pedidos_ids.length === 0) {
            return res.send({ ok: false, mensaje: "Selecciona al menos un pedido" });
        }
        if (!metodosPago.has(metodo_pago)) {
            return res.send({ ok: false, mensaje: "Selecciona un método de pago válido (PUE o PPD)." });
        }

        const tipo = metodo_pago;
        const diasCredito = Math.floor(Number(req.body.dias_credito));
        if (tipo === "PPD" && (!Number.isFinite(diasCredito) || diasCredito < 1 || diasCredito > MAX_DIAS_CREDITO)) {
            return res.send({ ok: false, mensaje: `Indica los días de crédito (1 a ${MAX_DIAS_CREDITO}).` });
        }

        const formaPagoValida = tipo === "PPD" ? formasPago.has(forma_pago) : formasPagoPue.has(forma_pago);
        if (!receptor || !formaPagoValida) {
            return res.send({ ok: false, mensaje: "Completa los datos fiscales y de pago requeridos" });
        }

        if (
            !textoValido(receptor.rfc, 13) ||
            !textoValido(receptor.nombre, 254) ||
            !/^\d{5}$/.test(String(receptor.codigo_postal || "")) ||
            !["FISICA", "MORAL"].includes(receptor.tipo_persona) ||
            !esCombinacionFiscalValida(receptor.tipo_persona, receptor.uso_cfdi, receptor.regimen_fiscal)
        ) {
            return res.send({ ok: false, mensaje: "Verifica RFC, razón social, código postal y claves fiscales" });
        }

        // Cargar todos los pedidos
        const pedidos = await Pedido.find({ _id: { $in: pedidos_ids } }).exec();
        if (pedidos.length !== pedidos_ids.length) {
            return res.send({ ok: false, mensaje: "No se encontraron todos los pedidos" });
        }

        // Validar que ningún pedido ya tenga factura
        for (const pedido of pedidos) {
            if (pedido.facturacion && pedido.facturacion.length > 0) {
                return res.send({ ok: false, mensaje: `El pedido #${pedido.numero_pedido || pedido._id} ya tiene factura.` });
            }
        }

        // Validar que conceptos_consolidados sea un array
        if (!Array.isArray(conceptos_consolidados) || conceptos_consolidados.length === 0) {
            return res.send({ ok: false, mensaje: "No hay conceptos consolidados para facturar" });
        }

        // Recopilar productos únicos de los conceptos
        const productoIds = conceptos_consolidados.map(c => c.producto_id).filter(Boolean);
        
        if (productoIds.length === 0) {
            return res.send({ ok: false, mensaje: "No hay productos válidos en los conceptos" });
        }

        // Calcular cantidades reales consolidadas por producto_id sumando todos los pedidos
        const cantidadPorProducto = new Map();
        const productoInfoPorId = new Map();
        for (const pedido of pedidos) {
            if (Array.isArray(pedido.lista)) {
                for (const item of pedido.lista) {
                    if (item && item.producto && item.producto._id) {
                        const pId = String(item.producto._id);
                        cantidadPorProducto.set(pId, (cantidadPorProducto.get(pId) || 0) + Number(item.cantidad || 0));
                        if (!productoInfoPorId.has(pId)) {
                            productoInfoPorId.set(pId, item.producto);
                        }
                    }
                }
            }
        }

        // Cargar configuración de productos para validación fiscal
        const productosActuales = await Producto.find({ _id: { $in: productoIds } })
            .select("sat_clave_prod_serv sat_clave_unidad sat_objeto_impuesto impuestos_venta")
            .lean()
            .exec();
        const productosPorId = new Map(productosActuales.map(producto => [String(producto._id), producto]));

        // Enriquecer y validar cada concepto consolidado una sola vez
        const conceptosEnriquecidos = [];
        for (let idx = 0; idx < conceptos_consolidados.length; idx++) {
            const concepto = conceptos_consolidados[idx];
            if (!concepto.producto_id || !concepto.origen) {
                return res.send({ ok: false, mensaje: "Cada concepto debe tener producto_id y origen definidos" });
            }

            const pIdStr = String(concepto.producto_id);
            const productoBase = productoInfoPorId.get(pIdStr);
            if (!productoBase) {
                return res.send({ ok: false, mensaje: "No se encontró el producto en los pedidos seleccionados" });
            }

            // Validar datos fiscales
            const datosFiscalesProducto = obtenerDatosFiscalesProducto(
                productoBase,
                productosPorId.get(pIdStr)
            );
            const errorFiscalProducto = validarConfiguracionFiscalProducto(datosFiscalesProducto);
            if (errorFiscalProducto) {
                return res.send({ ok: false, mensaje: `${productoBase.nombre || "Producto"}: ${errorFiscalProducto}` });
            }

            const cantidadConsolidada = Number(cantidadPorProducto.get(pIdStr) || concepto.cantidad || 0);
            const conceptoEnriquecido = {
                ...concepto,
                indice: Number.isFinite(Number(concepto.indice)) ? Number(concepto.indice) : idx,
                nombre: concepto.nombre || productoBase.nombre || "",
                codigo: concepto.codigo || productoBase.codigo || "",
                cantidad: cantidadConsolidada,
                precio: Number(concepto.precio || productoBase.precio || 0),
                ...datosFiscalesProducto,
                pedimentos: []
            };

            // Si es importado, validar pedimentos y que la suma de cantidades coincida con el total consolidado
            if (concepto.origen === "importado") {
                const listaPedimentos = Array.isArray(concepto.pedimentos) ? concepto.pedimentos : [];
                if (listaPedimentos.length === 0) {
                    return res.send({ ok: false, mensaje: `Selecciona al menos un pedimento para ${productoBase.nombre}` });
                }

                let sumaPedimentos = 0;
                const pedimentosConNumero = [];

                for (const pItem of listaPedimentos) {
                    if (!pItem.pedimento_id) {
                        return res.send({ ok: false, mensaje: `Falta seleccionar un pedimento para ${productoBase.nombre}` });
                    }
                    const cantPed = Number(pItem.cantidad);
                    if (!Number.isFinite(cantPed) || cantPed <= 0) {
                        return res.send({ ok: false, mensaje: `Cantidad de pedimento debe ser mayor a 0 en ${productoBase.nombre}` });
                    }

                    // Validar que el pedimento contenga este producto
                    const pedimento = await Pedimento.findOne({
                        _id: pItem.pedimento_id,
                        "productos.producto": concepto.producto_id
                    }).select("_id numero_pedimento").lean().exec();

                    if (!pedimento) {
                        return res.send({ ok: false, mensaje: `El pedimento no contiene ${productoBase.nombre}` });
                    }

                    sumaPedimentos += cantPed;
                    pedimentosConNumero.push({
                        pedimento_id: pedimento._id,
                        numero_pedimento: pedimento.numero_pedimento || "",
                        cantidad: cantPed
                    });
                }

                if (Math.abs(sumaPedimentos - cantidadConsolidada) > 0.0001) {
                    return res.send({
                        ok: false,
                        mensaje: `La suma de piezas en los pedimentos (${sumaPedimentos}) no coincide con el total consolidado (${cantidadConsolidada}) para ${productoBase.nombre}`
                    });
                }

                conceptoEnriquecido.pedimentos = pedimentosConNumero;
            } else if (concepto.origen !== "nacional") {
                return res.send({ ok: false, mensaje: `Indica si ${productoBase.nombre || "el producto"} es importado o nacional` });
            }

            conceptosEnriquecidos.push(conceptoEnriquecido);
        }

        // Guardar la preparación consolidada en todos los pedidos seleccionados
        for (const pedido of pedidos) {

            pedido.factura_publica_general = {
                estado: "pendiente_timbrado",
                serie,
                receptor: {
                    rfc: receptor.rfc.trim().toUpperCase(),
                    nombre: receptor.nombre.trim().toUpperCase(),
                    codigo_postal: receptor.codigo_postal.trim(),
                    tipo_persona: receptor.tipo_persona,
                    regimen_fiscal: receptor.regimen_fiscal.trim(),
                    uso_cfdi: receptor.uso_cfdi.trim()
                },
                tipo,
                metodo_pago,
                forma_pago,
                dias_credito: tipo === "PPD" ? diasCredito : 0,
                condiciones_pago: tipo === "PPD" ? String(req.body.condiciones_pago || "").trim().slice(0, 200) : "",
                conceptos_consolidados: conceptosEnriquecidos,
                factura_uuid: "",
                error_emision: "",
                fecha_actualizacion: new Date(),
                usuario_actualizacion: req.user._id
            };
            await pedido.save();
        }

        return res.send({
            ok: true,
            mensaje: "Datos guardados correctamente. Puedes proceder a timbrar la factura."
        });

    } catch (err) {
        console.error("Error al guardar factura de público en general:", err);
        return res.send({ ok: false, mensaje: "No se pudieron guardar los datos de facturación" });
    }
}
