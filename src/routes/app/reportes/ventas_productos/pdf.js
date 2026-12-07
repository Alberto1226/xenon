import PDFDocument from 'pdfkit';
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

        const doc = new PDFDocument({
            size: 'letter',
            layout: 'landscape',
            margins: { top: 35, bottom: 40, left: 35, right: 35 },
            bufferPages: true
        });

        const chunks = [];
        doc.on('data', chunk => chunks.push(chunk));
        doc.on('error', errPdf => {
            console.error("Error en generación de PDFKit ventas_productos:", errPdf);
            if (!res.headersSent) res.status(500).send("Error generando PDF: " + errPdf.message);
        });
        doc.on('end', () => {
            const pdfBuffer = Buffer.concat(chunks);
            const nombreArchivo = `Reporte_Ventas_Productos_${tipo_reporte}_${kpis.fecha_inicio}_al_${kpis.fecha_fin}.pdf`;
            res.setHeader('Content-Type', 'application/pdf');
            res.setHeader('Content-Disposition', `attachment; filename="${nombreArchivo}"`);
            res.setHeader('Content-Length', pdfBuffer.length);
            res.end(pdfBuffer);
        });

        const formatMoney = num => "$" + Number(num || 0).toLocaleString("es-MX", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
        const formatNum = num => Number(num || 0).toLocaleString("es-MX");

        // Encabezado
        doc.rect(35, 30, 722, 60).fill('#0f172a');
        doc.fillColor('#ffffff').fontSize(15).font('Helvetica-Bold')
            .text(
                tipo_reporte === "detallado"
                    ? 'XENON Y MÁS - REPORTE DETALLADO DE VENTAS POR PRODUCTO'
                    : 'XENON Y MÁS - REPORTE GENERAL DE VENTAS POR PRODUCTO',
                48, 40
            );
        doc.fillColor('#94a3b8').fontSize(8.5).font('Helvetica')
            .text(
                `Período: ${kpis.fecha_inicio} al ${kpis.fecha_fin}  |  Pedidos con estatus: Enviado  |  Emisión: ${new Date().toLocaleDateString('es-MX')}`,
                48, 63
            );

        // Tarjetas KPI
        const kpiY = 100;
        const cardW = 138;
        const cardH = 44;
        const gap = 8;
        const kpiCards = [
            { label: 'PRODUCTOS VENDIDOS', val: formatNum(kpis.total_productos), color: '#1e293b' },
            { label: 'UNIDADES VENDIDAS', val: formatNum(kpis.total_unidades), color: '#2563eb' },
            { label: 'PEDIDOS CON VENTA', val: formatNum(kpis.total_pedidos), color: '#0284c7' },
            { label: 'VENTAS TOTALES (MXN)', val: formatMoney(kpis.total_ventas_mxn), color: '#059669' },
            { label: 'PRECIO PROM. UNIT.', val: formatMoney(kpis.precio_promedio_global), color: '#d97706' }
        ];

        kpiCards.forEach((c, i) => {
            const x = 35 + i * (cardW + gap);
            doc.rect(x, kpiY, cardW, cardH).fillAndStroke('#f8fafc', '#e2e8f0');
            doc.fillColor('#64748b').fontSize(7).font('Helvetica-Bold').text(c.label, x + 8, kpiY + 8, { width: cardW - 16 });
            doc.fillColor(c.color).fontSize(11).font('Helvetica-Bold').text(c.val, x + 8, kpiY + 21, { width: cardW - 16 });
        });

        let y = 158;
        const pageBottom = 555;

        if (tipo_reporte === "detallado") {
            const cols = [
                { title: "#", x: 35, w: 24, align: "left" },
                { title: "Folio", x: 59, w: 42, align: "left" },
                { title: "Fecha", x: 101, w: 54, align: "left" },
                { title: "SKU", x: 155, w: 68, align: "left" },
                { title: "Producto", x: 223, w: 145, align: "left" },
                { title: "Cliente", x: 368, w: 130, align: "left" },
                { title: "Agente", x: 498, w: 85, align: "left" },
                { title: "Unid.", x: 583, w: 42, align: "right" },
                { title: "P. Unit.", x: 625, w: 60, align: "right" },
                { title: "Importe MXN", x: 685, w: 72, align: "right" }
            ];

            const dibujarCabeceraDetalle = (posY) => {
                doc.rect(35, posY, 722, 20).fill('#1e293b');
                doc.fillColor('#ffffff').fontSize(7.5).font('Helvetica-Bold');
                for (const col of cols) {
                    doc.text(col.title, col.x + 3, posY + 6, { width: col.w - 6, align: col.align });
                }
                return posY + 22;
            };

            y = dibujarCabeceraDetalle(y);

            const maxFilasPdf = 2500;
            const filasPdf = detalle_partidas.slice(0, maxFilasPdf);

            for (const d of filasPdf) {
                if (y > pageBottom) {
                    doc.addPage();
                    y = dibujarCabeceraDetalle(35);
                }
                const bg = d.indice % 2 === 0 ? '#f8fafc' : '#ffffff';
                doc.rect(35, y - 2, 722, 18).fill(bg);
                doc.fillColor('#1e293b').fontSize(7.2).font('Helvetica');

                const fechaTxt = d.fecha ? new Date(d.fecha).toLocaleDateString('es-MX') : '-';
                doc.text(String(d.indice), cols[0].x + 3, y + 2, { width: cols[0].w - 6 });
                doc.text(`#${d.folio}`, cols[1].x + 3, y + 2, { width: cols[1].w - 6 });
                doc.text(fechaTxt, cols[2].x + 3, y + 2, { width: cols[2].w - 6 });
                doc.text(String(d.codigo || '').slice(0, 14), cols[3].x + 3, y + 2, { width: cols[3].w - 6 });
                doc.font('Helvetica-Bold').text(String(d.nombre || '').slice(0, 28), cols[4].x + 3, y + 2, { width: cols[4].w - 6 });
                doc.font('Helvetica').text(String(d.cliente_nombre || '').slice(0, 26), cols[5].x + 3, y + 2, { width: cols[5].w - 6 });
                doc.text(String(d.agente_nombre || '').slice(0, 16), cols[6].x + 3, y + 2, { width: cols[6].w - 6 });
                doc.text(formatNum(d.cantidad), cols[7].x + 3, y + 2, { width: cols[7].w - 6, align: 'right' });
                doc.text(formatMoney(d.precio_unitario_mxn), cols[8].x + 3, y + 2, { width: cols[8].w - 6, align: 'right' });
                doc.font('Helvetica-Bold').fillColor('#059669')
                    .text(formatMoney(d.importe_mxn), cols[9].x + 3, y + 2, { width: cols[9].w - 6, align: 'right' });
                y += 18;
            }
            if (detalle_partidas.length > maxFilasPdf) {
                if (y > pageBottom) {
                    doc.addPage();
                    y = 35;
                }
                doc.fillColor('#b45309').fontSize(8).font('Helvetica-Bold')
                    .text(`Nota: Se muestran las primeras ${formatNum(maxFilasPdf)} de ${formatNum(detalle_partidas.length)} partidas en PDF. Descarga Excel (.xlsx) para el listado completo.`, 35, y + 6);
            }
        } else {
            const cols = [
                { title: "#", x: 35, w: 26, align: "left" },
                { title: "SKU", x: 61, w: 78, align: "left" },
                { title: "Producto", x: 139, w: 195, align: "left" },
                { title: "Unidades", x: 334, w: 62, align: "right" },
                { title: "Pedidos", x: 396, w: 54, align: "right" },
                { title: "Clientes", x: 450, w: 54, align: "right" },
                { title: "Precio Prom.", x: 504, w: 78, align: "right" },
                { title: "Ventas (MXN)", x: 582, w: 110, align: "right" },
                { title: "% Part.", x: 692, w: 65, align: "right" }
            ];

            const dibujarCabeceraGeneral = (posY) => {
                doc.rect(35, posY, 722, 22).fill('#1e293b');
                doc.fillColor('#ffffff').fontSize(8).font('Helvetica-Bold');
                for (const col of cols) {
                    doc.text(col.title, col.x + 3, posY + 7, { width: col.w - 6, align: col.align });
                }
                return posY + 24;
            };

            y = dibujarCabeceraGeneral(y);

            for (const g of resumen_general) {
                if (y > pageBottom) {
                    doc.addPage();
                    y = dibujarCabeceraGeneral(35);
                }
                const bg = g.indice % 2 === 0 ? '#f8fafc' : '#ffffff';
                doc.rect(35, y - 2, 722, 20).fill(bg);
                doc.fillColor('#1e293b').fontSize(7.8).font('Helvetica');

                doc.text(String(g.indice), cols[0].x + 3, y + 3, { width: cols[0].w - 6 });
                doc.text(String(g.codigo || '').slice(0, 15), cols[1].x + 3, y + 3, { width: cols[1].w - 6 });
                doc.font('Helvetica-Bold').text(String(g.nombre || '').slice(0, 38), cols[2].x + 3, y + 3, { width: cols[2].w - 6 });
                doc.font('Helvetica').text(formatNum(g.unidades_vendidas), cols[3].x + 3, y + 3, { width: cols[3].w - 6, align: 'right' });
                doc.text(formatNum(g.total_pedidos), cols[4].x + 3, y + 3, { width: cols[4].w - 6, align: 'right' });
                doc.text(formatNum(g.clientes_unicos), cols[5].x + 3, y + 3, { width: cols[5].w - 6, align: 'right' });
                doc.text(formatMoney(g.precio_promedio_mxn), cols[6].x + 3, y + 3, { width: cols[6].w - 6, align: 'right' });
                doc.font('Helvetica-Bold').fillColor('#059669')
                    .text(formatMoney(g.total_ventas_mxn), cols[7].x + 3, y + 3, { width: cols[7].w - 6, align: 'right' });
                doc.font('Helvetica').fillColor('#334155')
                    .text(`${g.porcentaje_participacion}%`, cols[8].x + 3, y + 3, { width: cols[8].w - 6, align: 'right' });
                y += 20;
            }

            if (detalle_producto) {
                y += 14;
                if (y > pageBottom - 80) {
                    doc.addPage();
                    y = 35;
                }

                doc.rect(35, y, 722, 48).fillAndStroke('#f1f5f9', '#cbd5e1');
                doc.fillColor('#0f172a').fontSize(8.5).font('Helvetica-Bold')
                    .text('ANÁLISIS ESPECÍFICO DEL PRODUCTO:', 45, y + 6);
                doc.font('Helvetica').fontSize(8).fillColor('#334155')
                    .text(
                        `Existencia: ${formatNum(detalle_producto.existencia_actual)} pzas  |  Precio Lista: ${formatMoney(detalle_producto.precio_lista_mxn)}  |  Prom./Pedido: ${formatNum(detalle_producto.unidades_promedio_pedido)} pzas  |  Facturados: ${formatNum(detalle_producto.pedidos_facturados)} (${detalle_producto.porcentaje_facturado}%)`,
                        45, y + 19
                    );
                doc.text(
                    `Precio Mín/Prom/Máx: ${formatMoney(detalle_producto.precio_min_mxn)} / ${formatMoney(detalle_producto.precio_promedio_mxn)} / ${formatMoney(detalle_producto.precio_max_mxn)}  |  Unid. c/Desc.: ${formatNum(detalle_producto.unidades_con_descuento)}  |  Unid. Promo: ${formatNum(detalle_producto.unidades_con_promo)}`,
                    45, y + 32
                );
                y += 60;

                // Tabla 1: Principales Pedidos (Top 10 por cantidad) con anchos amplios
                if (Array.isArray(detalle_producto.top_pedidos) && detalle_producto.top_pedidos.length > 0) {
                    if (y > pageBottom - 70) {
                        doc.addPage();
                        y = 35;
                    }
                    doc.fillColor('#0f172a').fontSize(9.5).font('Helvetica-Bold')
                        .text('PRINCIPALES PEDIDOS DEL PRODUCTO (ORDENADOS POR CANTIDAD)', 35, y);
                    y += 15;

                    doc.rect(35, y, 722, 20).fill('#0f172a');
                    doc.fillColor('#ffffff').fontSize(7.2).font('Helvetica-Bold');
                    doc.text('#', 37, y + 6, { width: 18 });
                    doc.text('Folio', 55, y + 6, { width: 46 });
                    doc.text('Fecha', 101, y + 6, { width: 54 });
                    doc.text('Cliente', 155, y + 6, { width: 170 });
                    doc.text('Agente', 325, y + 6, { width: 95 });
                    doc.text('Desc.', 420, y + 6, { width: 38, align: 'right' });
                    doc.text('Tipo', 458, y + 6, { width: 44, align: 'center' });
                    doc.text('Unidades', 502, y + 6, { width: 55, align: 'right' });
                    doc.text('% Unid.', 557, y + 6, { width: 45, align: 'right' });
                    doc.text('P. Unit.', 602, y + 6, { width: 65, align: 'right' });
                    doc.text('Importe MXN', 667, y + 6, { width: 88, align: 'right' });
                    y += 22;

                    for (const p of detalle_producto.top_pedidos) {
                        if (y > pageBottom) {
                            doc.addPage();
                            y = 35;
                        }
                        const bg = p.indice % 2 === 0 ? '#f8fafc' : '#ffffff';
                        doc.rect(35, y - 2, 722, 18).fill(bg);
                        doc.fillColor('#1e293b').fontSize(7.2).font('Helvetica');
                        const fTxt = p.fecha ? new Date(p.fecha).toLocaleDateString('es-MX') : '-';
                        const tipoVenta = p.con_promo ? 'Promo' : (p.preventa ? 'Prev.' : 'Normal');
                        doc.text(String(p.indice), 37, y + 2, { width: 18 });
                        doc.font('Helvetica-Bold').text(`#${p.folio}`, 55, y + 2, { width: 46 });
                        doc.font('Helvetica').text(fTxt, 101, y + 2, { width: 54 });
                        doc.text(String(p.cliente_nombre || '').slice(0, 30), 155, y + 2, { width: 170 });
                        doc.text(String(p.agente_nombre || '').slice(0, 16), 325, y + 2, { width: 95 });
                        doc.fillColor(p.descuento > 0 ? '#c2410c' : '#475569').text(`${p.descuento || 0}%`, 420, y + 2, { width: 38, align: 'right' });
                        doc.fillColor(p.con_promo ? '#7c3aed' : '#475569').text(tipoVenta, 458, y + 2, { width: 44, align: 'center' });
                        doc.font('Helvetica-Bold').fillColor('#2563eb').text(formatNum(p.cantidad), 502, y + 2, { width: 55, align: 'right' });
                        doc.font('Helvetica').fillColor('#475569').text(`${p.porcentaje_unidades}%`, 557, y + 2, { width: 45, align: 'right' });
                        doc.fillColor('#1e293b').text(formatMoney(p.precio_unitario_mxn), 602, y + 2, { width: 65, align: 'right' });
                        doc.font('Helvetica-Bold').fillColor('#059669').text(formatMoney(p.importe_mxn), 667, y + 2, { width: 88, align: 'right' });
                        y += 18;
                    }
                    y += 12;
                }

                if (detalle_producto.top_clientes.length > 0) {
                    if (y > pageBottom - 70) {
                        doc.addPage();
                        y = 35;
                    }
                    doc.fillColor('#0f172a').fontSize(9.5).font('Helvetica-Bold')
                        .text('TOP 10 CLIENTES QUE COMPRAN ESTE PRODUCTO', 35, y);
                    y += 15;

                    doc.rect(35, y, 722, 20).fill('#1e293b');
                    doc.fillColor('#ffffff').fontSize(7.5).font('Helvetica-Bold');
                    doc.text('#', 39, y + 6, { width: 25 });
                    doc.text('Cliente', 65, y + 6, { width: 340 });
                    doc.text('Pedidos', 410, y + 6, { width: 80, align: 'right' });
                    doc.text('Unidades', 500, y + 6, { width: 90, align: 'right' });
                    doc.text('Total Comprado (MXN)', 600, y + 6, { width: 150, align: 'right' });
                    y += 22;

                    for (const c of detalle_producto.top_clientes) {
                        if (y > pageBottom) {
                            doc.addPage();
                            y = 35;
                        }
                        const bg = c.indice % 2 === 0 ? '#f8fafc' : '#ffffff';
                        doc.rect(35, y - 2, 722, 18).fill(bg);
                        doc.fillColor('#1e293b').fontSize(8).font('Helvetica');
                        doc.text(String(c.indice), 39, y + 2, { width: 25 });
                        doc.font('Helvetica-Bold').text(String(c.nombre || '').slice(0, 58), 65, y + 2, { width: 340 });
                        doc.font('Helvetica').text(formatNum(c.pedidos), 410, y + 2, { width: 80, align: 'right' });
                        doc.text(formatNum(c.unidades), 500, y + 2, { width: 90, align: 'right' });
                        doc.font('Helvetica-Bold').fillColor('#059669').text(formatMoney(c.total_mxn), 600, y + 2, { width: 150, align: 'right' });
                        y += 18;
                    }
                    y += 10;
                }

                if (detalle_producto.top_agentes.length > 0) {
                    if (y > pageBottom - 70) {
                        doc.addPage();
                        y = 35;
                    }
                    doc.fillColor('#0f172a').fontSize(9.5).font('Helvetica-Bold')
                        .text('AGENTES QUE VENDIERON ESTE PRODUCTO', 35, y);
                    y += 15;

                    doc.rect(35, y, 722, 20).fill('#0284c7');
                    doc.fillColor('#ffffff').fontSize(7.5).font('Helvetica-Bold');
                    doc.text('#', 39, y + 6, { width: 25 });
                    doc.text('Agente', 65, y + 6, { width: 340 });
                    doc.text('Pedidos', 410, y + 6, { width: 80, align: 'right' });
                    doc.text('Unidades', 500, y + 6, { width: 90, align: 'right' });
                    doc.text('Total Vendido (MXN)', 600, y + 6, { width: 150, align: 'right' });
                    y += 22;

                    for (const a of detalle_producto.top_agentes) {
                        if (y > pageBottom) {
                            doc.addPage();
                            y = 35;
                        }
                        const bg = a.indice % 2 === 0 ? '#f0f9ff' : '#ffffff';
                        doc.rect(35, y - 2, 722, 18).fill(bg);
                        doc.fillColor('#1e293b').fontSize(8).font('Helvetica');
                        doc.text(String(a.indice), 39, y + 2, { width: 25 });
                        doc.font('Helvetica-Bold').text(String(a.nombre || '').slice(0, 58), 65, y + 2, { width: 340 });
                        doc.font('Helvetica').text(formatNum(a.pedidos), 410, y + 2, { width: 80, align: 'right' });
                        doc.text(formatNum(a.unidades), 500, y + 2, { width: 90, align: 'right' });
                        doc.font('Helvetica-Bold').fillColor('#059669').text(formatMoney(a.total_mxn), 600, y + 2, { width: 150, align: 'right' });
                        y += 18;
                    }
                }
            }
        }

        doc.end();
    } catch (err) {
        console.error("Error al generar PDF de ventas por producto:", err);
        if (!res.headersSent) res.status(500).send("Error generando PDF: " + err.message);
    }
}
