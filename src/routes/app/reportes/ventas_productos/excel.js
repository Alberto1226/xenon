import XLSX from 'xlsx';
import * as accesos from '../../accesos.js';
import { obtenerDatosReporteVentasProductos } from '../../../../services/reporteVentasProductosService.js';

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
            producto_id = "todos",
            buscar = ""
        } = req.body || {};

        const resultado = await obtenerDatosReporteVentasProductos({
            fecha_inicio,
            fecha_fin,
            tipo_reporte,
            producto_id,
            buscar
        });

        const { kpis, resumen_general, detalle_partidas, detalle_producto } = resultado;
        const wb = XLSX.utils.book_new();

        const generarHojaGeneral = () => {
            const filas = [];
            filas.push(["XENON Y MAS - REPORTE GENERAL DE VENTAS POR PRODUCTO"]);
            filas.push([`Período: del ${kpis.fecha_inicio} al ${kpis.fecha_fin} | Estatus Pedidos: Enviado`]);
            filas.push([`Generado: ${new Date().toLocaleString('es-MX')} | Usuario: ${req.user ? (req.user.nombre || req.user.usuario) : 'Sistema'}`]);
            filas.push([]);
            filas.push([
                "#",
                "Código / SKU",
                "Producto",
                "Categoría",
                "Marca",
                "Unidades Vendidas",
                "Pedidos",
                "Clientes Únicos",
                "Precio Prom. (MXN)",
                "Precio Mín. (MXN)",
                "Precio Máx. (MXN)",
                "Total Ventas (MXN)",
                "% Participación"
            ]);

            for (const g of resumen_general) {
                filas.push([
                    g.indice,
                    g.codigo,
                    g.nombre,
                    g.categoria,
                    g.marca,
                    g.unidades_vendidas,
                    g.total_pedidos,
                    g.clientes_unicos,
                    g.precio_promedio_mxn,
                    g.precio_min_mxn,
                    g.precio_max_mxn,
                    g.total_ventas_mxn,
                    `${g.porcentaje_participacion}%`
                ]);
            }

            filas.push([]);
            filas.push([
                "", "", "TOTALES", "", "",
                kpis.total_unidades,
                kpis.total_pedidos,
                "",
                kpis.precio_promedio_global,
                "", "",
                kpis.total_ventas_mxn,
                "100%"
            ]);

            const ws = XLSX.utils.aoa_to_sheet(filas);
            ws['!cols'] = [
                { wch: 5 }, { wch: 16 }, { wch: 32 }, { wch: 16 }, { wch: 14 },
                { wch: 16 }, { wch: 10 }, { wch: 14 }, { wch: 16 }, { wch: 16 },
                { wch: 16 }, { wch: 18 }, { wch: 14 }
            ];
            return ws;
        };

        const generarHojaDetallada = () => {
            const filas = [];
            filas.push(["XENON Y MAS - REPORTE DETALLADO DE VENTAS POR PRODUCTO (POR PEDIDO)"]);
            filas.push([`Período: del ${kpis.fecha_inicio} al ${kpis.fecha_fin} | Estatus Pedidos: Enviado`]);
            filas.push([`Generado: ${new Date().toLocaleString('es-MX')} | Usuario: ${req.user ? (req.user.nombre || req.user.usuario) : 'Sistema'}`]);
            filas.push([]);
            filas.push([
                "#",
                "Folio Pedido",
                "Fecha",
                "Código / SKU",
                "Producto",
                "Cliente",
                "Agente Asignado",
                "Facturado",
                "Unidades",
                "Precio Unit. (MXN)",
                "Importe Total (MXN)"
            ]);

            for (const d of detalle_partidas) {
                filas.push([
                    d.indice,
                    d.folio,
                    d.fecha ? new Date(d.fecha).toLocaleDateString('es-MX') : '',
                    d.codigo,
                    d.nombre,
                    d.cliente_nombre,
                    d.agente_nombre,
                    d.facturado ? "SÍ" : "NO",
                    d.cantidad,
                    d.precio_unitario_mxn,
                    d.importe_mxn
                ]);
            }

            filas.push([]);
            filas.push([
                "", "", "", "", "TOTALES", "", "", "",
                kpis.total_unidades,
                "",
                kpis.total_ventas_mxn
            ]);

            const ws = XLSX.utils.aoa_to_sheet(filas);
            ws['!cols'] = [
                { wch: 5 }, { wch: 12 }, { wch: 12 }, { wch: 16 }, { wch: 30 },
                { wch: 28 }, { wch: 22 }, { wch: 10 }, { wch: 12 }, { wch: 16 }, { wch: 18 }
            ];
            return ws;
        };

        if (tipo_reporte === "detallado") {
            XLSX.utils.book_append_sheet(wb, generarHojaDetallada(), "Detalle por Pedido");
            XLSX.utils.book_append_sheet(wb, generarHojaGeneral(), "Resumen por Producto");
        } else {
            XLSX.utils.book_append_sheet(wb, generarHojaGeneral(), "Resumen por Producto");
            XLSX.utils.book_append_sheet(wb, generarHojaDetallada(), "Detalle por Pedido");
        }

        if (detalle_producto) {
            const filasProd = [];
            const pInfo = detalle_producto.producto;
            filasProd.push([`ANÁLISIS ESPECÍFICO DE PRODUCTO: ${pInfo ? `${pInfo.codigo} - ${pInfo.nombre}` : 'Producto'}`]);
            filasProd.push([`Período: del ${kpis.fecha_inicio} al ${kpis.fecha_fin}`]);
            filasProd.push([]);
            filasProd.push(["MÉTRICAS DEL PRODUCTO", "VALOR"]);
            filasProd.push(["Unidades Vendidas", kpis.total_unidades]);
            filasProd.push(["Total Ventas (MXN)", kpis.total_ventas_mxn]);
            filasProd.push(["Precio de Lista Actual (MXN)", detalle_producto.precio_lista_mxn]);
            filasProd.push(["Existencia Actual en Inventario", detalle_producto.existencia_actual]);
            filasProd.push(["Unidades con Descuento", detalle_producto.unidades_con_descuento]);
            filasProd.push(["Unidades con Promoción", detalle_producto.unidades_con_promo]);
            filasProd.push(["Unidades Promedio por Pedido", detalle_producto.unidades_promedio_pedido]);
            filasProd.push(["Pedidos Facturados", `${detalle_producto.pedidos_facturados} (${detalle_producto.porcentaje_facturado}%)`]);
            filasProd.push(["Pedidos Sin Facturar", detalle_producto.pedidos_sin_facturar]);
            filasProd.push(["Precio Promedio (MXN)", detalle_producto.precio_promedio_mxn]);
            filasProd.push(["Precio Mínimo (MXN)", detalle_producto.precio_min_mxn]);
            filasProd.push(["Precio Máximo (MXN)", detalle_producto.precio_max_mxn]);
            filasProd.push(["Clientes Únicos", detalle_producto.clientes_unicos]);
            filasProd.push(["Agentes que lo Vendieron", detalle_producto.agentes_unicos]);
            filasProd.push([]);

            filasProd.push(["PRINCIPALES PEDIDOS (TOP 10 POR CANTIDAD)"]);
            filasProd.push(["#", "Folio", "Fecha", "Cliente", "Agente", "Desc. %", "Tipo Venta", "Unidades", "% Unidades", "P. Unit (MXN)", "Importe (MXN)", "Facturado"]);
            for (const p of (detalle_producto.top_pedidos || [])) {
                const tipoVenta = p.con_promo ? "Promo" : (p.preventa ? "Preventa" : "Normal");
                filasProd.push([
                    p.indice,
                    p.folio,
                    p.fecha ? new Date(p.fecha).toLocaleDateString('es-MX') : '',
                    p.cliente_nombre,
                    p.agente_nombre,
                    `${p.descuento || 0}%`,
                    tipoVenta,
                    p.cantidad,
                    `${p.porcentaje_unidades}%`,
                    p.precio_unitario_mxn,
                    p.importe_mxn,
                    p.facturado ? "SÍ" : "NO"
                ]);
            }
            filasProd.push([]);

            filasProd.push(["TOP 10 CLIENTES DEL PRODUCTO"]);
            filasProd.push(["#", "Cliente", "Pedidos", "Unidades", "% Unidades", "Total Comprado (MXN)"]);
            for (const c of detalle_producto.top_clientes) {
                filasProd.push([c.indice, c.nombre, c.pedidos, c.unidades, `${c.porcentaje_unidades || 0}%`, c.total_mxn]);
            }

            filasProd.push([]);
            filasProd.push(["TOP AGENTES QUE VENDIERON EL PRODUCTO"]);
            filasProd.push(["#", "Agente", "Pedidos", "Unidades", "% Unidades", "Total Vendido (MXN)"]);
            for (const a of detalle_producto.top_agentes) {
                filasProd.push([a.indice, a.nombre, a.pedidos, a.unidades, `${a.porcentaje_unidades || 0}%`, a.total_mxn]);
            }

            if (Array.isArray(detalle_producto.resumen_mensual) && detalle_producto.resumen_mensual.length > 0) {
                filasProd.push([]);
                filasProd.push(["COMPORTAMIENTO MENSUAL"]);
                filasProd.push(["#", "Mes", "Pedidos", "Unidades", "Total Ventas (MXN)"]);
                for (const m of detalle_producto.resumen_mensual) {
                    filasProd.push([m.indice, m.etiqueta, m.pedidos, m.unidades, m.total_mxn]);
                }
            }

            const wsProd = XLSX.utils.aoa_to_sheet(filasProd);
            wsProd['!cols'] = [{ wch: 6 }, { wch: 28 }, { wch: 14 }, { wch: 28 }, { wch: 22 }, { wch: 12 }, { wch: 12 }, { wch: 16 }, { wch: 18 }, { wch: 10 }];
            XLSX.utils.book_append_sheet(wb, wsProd, "Análisis de Producto");
        }

        const buffer = XLSX.write(wb, { type: "buffer", bookType: "xlsx" });
        const nombreArchivo = `Reporte_Ventas_Productos_${tipo_reporte}_${kpis.fecha_inicio}_al_${kpis.fecha_fin}.xlsx`;

        res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
        res.setHeader("Content-Disposition", `attachment; filename="${nombreArchivo}"`);
        res.setHeader("Content-Length", buffer.length);
        res.end(buffer);
    } catch (err) {
        console.error("Error al generar Excel de ventas por producto:", err);
        if (!res.headersSent) res.status(500).send("Error al generar Excel: " + err.message);
    }
}
