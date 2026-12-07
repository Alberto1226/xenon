import mongoose from "mongoose";
import { Cliente } from "../../../../models/cliente";
import { MovimientoSaldoCliente } from "../../../../models/movimiento_saldo_cliente";
import { logActividad } from "../../../../models/log";
import { autorizar } from "../pagos/_autorizar";

function redondear(valor) {
    return Math.round(((Number(valor) || 0) + Number.EPSILON) * 100) / 100;
}

export async function post(req, res, next) {
    if (!autorizar(req, res)) return;

    try {
        const clienteId = req.body.cliente_id;
        const tipoAjuste = String(req.body.tipo_ajuste || "devolucion").trim();
        const monto = redondear(req.body.monto);
        const formaPago = String(req.body.forma_pago || "03").trim();
        const referencia = String(req.body.referencia || "").trim().slice(0, 100);
        const nota = String(req.body.nota || req.body.motivo || "").trim().slice(0, 300);
        const fecha = req.body.fecha ? new Date(req.body.fecha) : new Date();
        const cuentaDestinoId = mongoose.Types.ObjectId.isValid(req.body.cuenta_destino_id)
            ? req.body.cuenta_destino_id
            : null;

        if (!mongoose.Types.ObjectId.isValid(clienteId)) {
            return res.send({ ok: false, mensaje: "Selecciona un cliente válido." });
        }
        if (!["devolucion", "ajuste_cargo", "ajuste_abono"].includes(tipoAjuste)) {
            return res.send({ ok: false, mensaje: "Tipo de ajuste no válido." });
        }
        if (!(monto > 0)) {
            return res.send({ ok: false, mensaje: "El importe del ajuste debe ser mayor a cero." });
        }
        if (nota.length < 5) {
            return res.send({ ok: false, mensaje: "Indica el motivo o detalle del ajuste (mínimo 5 caracteres)." });
        }
        if (isNaN(fecha.getTime())) {
            return res.send({ ok: false, mensaje: "La fecha del movimiento no es válida." });
        }
        if (fecha.getTime() > Date.now() + (5 * 60 * 1000)) {
            return res.send({
                ok: false,
                mensaje: "No se permiten fechas posteriores al día en curso."
            });
        }

        const cliente = await Cliente.findById(clienteId).select("nombre rfc saldo_a_favor").exec();
        if (!cliente) {
            return res.send({ ok: false, mensaje: "No se encontró el cliente seleccionado." });
        }

        const saldoAnterior = redondear(cliente.saldo_a_favor || 0);
        const esDisminucion = tipoAjuste === "devolucion" || tipoAjuste === "ajuste_cargo";

        if (esDisminucion && monto > saldoAnterior + 0.001) {
            return res.send({
                ok: false,
                mensaje: `El monto ($${monto.toLocaleString("es-MX", { minimumFractionDigits: 2 })}) excede el saldo disponible del cliente ($${saldoAnterior.toLocaleString("es-MX", { minimumFractionDigits: 2 })}).`
            });
        }

        const importeMovimiento = esDisminucion ? -monto : monto;
        const saldoNuevo = Math.max(0, redondear(saldoAnterior + importeMovimiento));
        const tipoMovimiento = tipoAjuste === "devolucion" ? "devolucion" : "ajuste";

        const usuarioInfo = (req.user && req.user._id)
            ? { id: req.user._id, nombre: req.user.nombre || "" }
            : { id: null, nombre: "" };

        const mov = new MovimientoSaldoCliente({
            cliente_id: clienteId,
            tipo: tipoMovimiento,
            importe: importeMovimiento,
            forma_pago: formaPago,
            referencia: referencia,
            cuenta_destino_id: cuentaDestinoId,
            saldo_anterior: saldoAnterior,
            saldo_nuevo: saldoNuevo,
            nota: nota,
            fecha: fecha,
            usuario: usuarioInfo
        });

        await mov.save();

        cliente.saldo_a_favor = saldoNuevo;
        await cliente.save();

        // Registrar en log general de auditoría con código de acción específico
        try {
            const usuarioLog = {
                _id: req.user && req.user._id ? String(req.user._id) : "",
                usuario: (req.user && (req.user.usuario || req.user.nombre)) || "admin"
            };
            await logActividad(
                "facturacion/saldos/ajuste_capital",
                usuarioLog,
                {
                    movimiento_id: mov._id,
                    cliente_id: cliente._id,
                    cliente_nombre: cliente.nombre || "",
                    cliente_rfc: (cliente.datos_fiscales && cliente.datos_fiscales.rfc) || cliente.rfc || "",
                    tipo_ajuste: tipoAjuste,
                    tipo_movimiento: tipoMovimiento,
                    monto: monto,
                    importe_aplicado: importeMovimiento,
                    saldo_anterior: saldoAnterior,
                    saldo_nuevo: saldoNuevo,
                    forma_pago: formaPago,
                    referencia: referencia,
                    cuenta_destino_id: cuentaDestinoId,
                    nota: nota,
                    fecha_movimiento: fecha,
                    usuario_que_realiza: {
                        id: req.user && req.user._id ? String(req.user._id) : "",
                        nombre: (req.user && req.user.nombre) || "",
                        usuario: (req.user && req.user.usuario) || ""
                    }
                },
                req,
                String(saldoAnterior)
            );
        } catch (errLog) {
            console.error("Error al registrar logActividad en ajuste de capital:", errLog);
        }

        const etiqueta = tipoAjuste === "devolucion"
            ? "Devolución"
            : (esDisminucion ? "Ajuste a la baja" : "Ajuste al alza");

        return res.send({
            ok: true,
            mensaje: `${etiqueta} por $${monto.toLocaleString("es-MX", { minimumFractionDigits: 2 })} registrado correctamente. Nuevo saldo: $${saldoNuevo.toLocaleString("es-MX", { minimumFractionDigits: 2 })}.`,
            saldo_nuevo: saldoNuevo,
            movimiento: mov
        });
    } catch (err) {
        console.error("Error al registrar ajuste de capital:", err);
        return res.send({ ok: false, mensaje: err.message || "Error al registrar el ajuste de capital." });
    }
}
