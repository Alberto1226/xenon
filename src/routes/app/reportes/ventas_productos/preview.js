import * as accesos from '../../accesos.js';
import { obtenerDatosReporteVentasProductos } from '../../../../services/reporteVentasProductosService.js';

export async function post(req, res) {
    if (!accesos.esta_logueado(req)) {
        return res.send({ ok: false, mensaje: "Sesión expirada" });
    }
    if (!accesos.tiene_permisos_administrativos(req)) {
        return res.send({ ok: false, mensaje: "Acceso no autorizado" });
    }

    try {
        const {
            fecha_inicio,
            fecha_fin,
            tipo_reporte,
            producto_id,
            buscar
        } = req.body || {};

        const resultado = await obtenerDatosReporteVentasProductos({
            fecha_inicio,
            fecha_fin,
            tipo_reporte,
            producto_id,
            buscar,
            solo_preview: true
        });

        res.send({
            ok: true,
            kpis: resultado.kpis,
            muestra: resultado.muestra,
            total_registros: resultado.total_registros,
            detalle_producto: resultado.detalle_producto,
            productos_disponibles: resultado.productos_disponibles
        });
    } catch (err) {
        console.error("Error en preview de reporte de ventas por producto:", err);
        res.send({
            ok: false,
            mensaje: "Error al generar la vista previa: " + err.message
        });
    }
}
