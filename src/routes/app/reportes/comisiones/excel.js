import XLSX from 'xlsx';
import * as accesos from '../../accesos.js';
import { obtenerDatosReporteComisiones } from '../../../../services/reporteComisionesService.js';

const ETIQUETAS_CRITERIO = {
    agente_pedido: "Agente asignado al pedido",
    usuario_registro: "Usuario que registró la venta",
    hibrido: "Híbrido (Agente si existe, si no Quien registró)"
};

const ETIQUETAS_ROL = {
    todos: "Todos los usuarios",
    solo_agentes: "Solo agentes / vendedores",
    solo_terceros: "Solo ventas registradas por terceros"
};

export async function post(req, res) {
    if (!accesos.esta_logueado(req)) {
        return res.status(401).send("Sesión expirada");
    }
    if (!accesos.tiene_permisos_administrativos(req)) {
        return res.status(403).send("Acceso no autorizado");
    }

    try {
        const {
            fecha_inicio,
            fecha_fin,
            tipo_reporte = "general",
            criterio_atribucion = "agente_pedido",
            usuario_id = "todos"
        } = req.body || {};

        const resultado = await obtenerDatosReporteComisiones({
            fecha_inicio,
            fecha_fin,
            tipo_reporte,
            criterio_atribucion,
            usuario_id
        });

        const { kpis, resumen_general, detalle_pedidos, detalle_usuario } = resultado;
        const wb = XLSX.utils.book_new();

        const generarHojaGeneral = () => {
            const filas = [];
            filas.push(["XENON Y MAS - REPORTE GENERAL DE VENTAS Y COMISIONES POR AGENTE"]);
            filas.push([`Período: del ${kpis.fecha_inicio} al ${kpis.fecha_fin}`]);
            filas.push([`Atribución: ${ETIQUETAS_CRITERIO[criterio_atribucion] || criterio_atribucion} | Estatus: Enviado`]);
            filas.push([`Generado: ${new Date().toLocaleString('es-MX')} | Usuario: ${req.user ? (req.user.nombre || req.user.usuario) : 'Sistema'}`]);
            filas.push([]);
            filas.push([
                "#",
                "Agente / Usuario",
                "Rol",
                "Total Pedidos",
                "Pedidos Propios",
                "Registrados por Terceros",
                "Comisión Config. (%)",
                "Total Ventas (MXN)",
                "Comisión Total (MXN)"
            ]);

            for (const item of resumen_general) {
                filas.push([
                    item.indice,
                    item.nombre,
                    item.rol,
                    item.total_pedidos,
                    item.pedidos_propios,
                    item.pedidos_por_terceros,
                    item.porcentaje_comision_config,
                    item.total_ventas_mxn,
                    item.total_comision_mxn
                ]);
            }

            filas.push([]);
            filas.push([
                "",
                "TOTALES",
                "",
                kpis.total_pedidos,
                "",
                kpis.total_pedidos_terceros,
                "",
                kpis.total_ventas_mxn,
                kpis.total_comisiones_mxn
            ]);

            const ws = XLSX.utils.aoa_to_sheet(filas);
            ws['!cols'] = [
                { wch: 5 }, { wch: 28 }, { wch: 14 }, { wch: 14 },
                { wch: 15 }, { wch: 22 }, { wch: 18 }, { wch: 20 }, { wch: 20 }
            ];
            return ws;
        };

        const generarHojaDetallada = () => {
            const filas = [];
            filas.push(["XENON Y MAS - REPORTE DETALLADO DE VENTAS Y COMISIONES POR PEDIDO"]);
            filas.push([`Período: del ${kpis.fecha_inicio} al ${kpis.fecha_fin}`]);
            filas.push([`Atribución: ${ETIQUETAS_CRITERIO[criterio_atribucion] || criterio_atribucion} | Estatus: Enviado`]);
            filas.push([`Generado: ${new Date().toLocaleString('es-MX')} | Usuario: ${req.user ? (req.user.nombre || req.user.usuario) : 'Sistema'}`]);
            filas.push([]);
            filas.push([
                "#",
                "Folio",
                "Fecha",
                "Cliente",
                "Estatus",
                "Responsable Atribuido",
                "Agente Asignado",
                "Registrado Por",
                "Captura por Tercero",
                "Facturado",
                "Total Venta (MXN)",
                "% Comisión",
                "Comisión (MXN)"
            ]);

            for (const d of detalle_pedidos) {
                filas.push([
                    d.indice,
                    d.folio,
                    d.fecha ? new Date(d.fecha).toLocaleDateString('es-MX') : '',
                    d.cliente_nombre,
                    d.status,
                    d.responsable_nombre,
                    d.agente_asignado,
                    d.registrado_por,
                    d.captura_por_tercero ? "SÍ" : "NO",
                    d.facturado ? "SÍ" : "NO",
                    d.total_mxn,
                    d.porcentaje_comision,
                    d.comision_mxn
                ]);
            }

            filas.push([]);
            filas.push([
                "", "", "", "TOTALES", "", "", "", "",
                kpis.total_pedidos_terceros,
                "",
                kpis.total_ventas_mxn,
                "",
                kpis.total_comisiones_mxn
            ]);

            const ws = XLSX.utils.aoa_to_sheet(filas);
            ws['!cols'] = [
                { wch: 5 }, { wch: 10 }, { wch: 12 }, { wch: 28 }, { wch: 13 },
                { wch: 24 }, { wch: 24 }, { wch: 24 }, { wch: 18 }, { wch: 10 },
                { wch: 18 }, { wch: 12 }, { wch: 16 }
            ];
            return ws;
        };

        if (tipo_reporte === "detallado") {
            XLSX.utils.book_append_sheet(wb, generarHojaDetallada(), "Detalle por Pedido");
            XLSX.utils.book_append_sheet(wb, generarHojaGeneral(), "Resumen General");
        } else {
            XLSX.utils.book_append_sheet(wb, generarHojaGeneral(), "Resumen General");
            XLSX.utils.book_append_sheet(wb, generarHojaDetallada(), "Detalle por Pedido");
        }

        if (detalle_usuario) {
            const filasUsr = [];
            const nombreUsr = (resumen_general[0] && resumen_general[0].nombre) || "Usuario seleccionado";
            filasUsr.push([`ANÁLISIS ESPECÍFICO DE USUARIO: ${nombreUsr}`]);
            filasUsr.push([`Período: del ${kpis.fecha_inicio} al ${kpis.fecha_fin}`]);
            filasUsr.push([]);
            filasUsr.push(["MÉTRICAS OPERATIVAS", "VALOR"]);
            filasUsr.push(["Ticket Promedio (MXN)", detalle_usuario.ticket_promedio]);
            filasUsr.push(["Clientes Únicos Atendidos", detalle_usuario.clientes_unicos]);
            filasUsr.push(["Pedidos Facturados", `${detalle_usuario.pedidos_facturados} (${detalle_usuario.porcentaje_facturado}%)`]);
            filasUsr.push(["Pedidos Sin Facturar", detalle_usuario.pedidos_sin_facturar]);
            filasUsr.push([]);

            filasUsr.push([detalle_usuario.titulo_terceros.toUpperCase()]);
            filasUsr.push(["#", "Usuario / Agente", "Rol", "Pedidos", "% del Total", "Monto Ventas (MXN)"]);
            if (detalle_usuario.desglose_terceros.length === 0) {
                filasUsr.push(["", "Sin registros de terceros en este período", "", 0, 0, 0]);
            } else {
                for (const t of detalle_usuario.desglose_terceros) {
                    filasUsr.push([t.indice, t.nombre, t.rol, t.pedidos, `${t.porcentaje_pedidos}%`, t.total_mxn]);
                }
            }

            filasUsr.push([]);
            filasUsr.push(["TOP 10 CLIENTES DEL USUARIO"]);
            filasUsr.push(["#", "Cliente", "Pedidos", "Total Comprado (MXN)"]);
            for (const c of detalle_usuario.top_clientes) {
                filasUsr.push([c.indice, c.nombre, c.pedidos, c.total_mxn]);
            }

            const wsUsr = XLSX.utils.aoa_to_sheet(filasUsr);
            wsUsr['!cols'] = [{ wch: 6 }, { wch: 36 }, { wch: 16 }, { wch: 14 }, { wch: 14 }, { wch: 22 }];
            XLSX.utils.book_append_sheet(wb, wsUsr, "Análisis de Usuario");
        }

        const buffer = XLSX.write(wb, { type: "buffer", bookType: "xlsx" });
        const nombreArchivo = `Reporte_Ventas_Comisiones_${tipo_reporte}_${kpis.fecha_inicio}_al_${kpis.fecha_fin}.xlsx`;

        res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
        res.setHeader("Content-Disposition", `attachment; filename="${nombreArchivo}"`);
        res.setHeader("Content-Length", buffer.length);
        res.end(buffer);
    } catch (err) {
        console.error("Error al generar Excel de comisiones:", err);
        if (!res.headersSent) res.status(500).send("Error al generar Excel: " + err.message);
    }
}
