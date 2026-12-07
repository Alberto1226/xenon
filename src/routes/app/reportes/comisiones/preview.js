import * as accesos from '../../accesos.js';
import { obtenerDatosReporteComisiones } from '../../../../services/reporteComisionesService.js';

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
            criterio_atribucion,
            usuario_id
        } = req.body || {};

        const resultado = await obtenerDatosReporteComisiones({
            fecha_inicio,
            fecha_fin,
            tipo_reporte,
            criterio_atribucion,
            usuario_id
        });

        res.send({
            ok: true,
            kpis: resultado.kpis,
            muestra: resultado.muestra,
            total_registros: resultado.total_registros,
            detalle_usuario: resultado.detalle_usuario,
            usuarios_disponibles: resultado.usuarios_disponibles
        });
    } catch (err) {
        console.error("Error en preview de reporte de comisiones:", err);
        res.send({
            ok: false,
            mensaje: "Error al generar la vista previa: " + err.message
        });
    }
}
