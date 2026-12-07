import PDFDocument from 'pdfkit';
import * as accesos from '../../accesos.js';
import { obtenerDatosReporteComisiones } from '../../../../services/reporteComisionesService.js';

const ETIQUETAS_CRITERIO = {
    agente_pedido: "Agente asignado al pedido",
    usuario_registro: "Usuario que registró la venta",
    hibrido: "Híbrido (Agente si existe, si no Quien registró)"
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

        const doc = new PDFDocument({
            size: 'letter',
            layout: 'landscape',
            margins: { top: 35, bottom: 40, left: 35, right: 35 },
            bufferPages: true
        });

        const chunks = [];
        doc.on('data', chunk => chunks.push(chunk));
        doc.on('error', errPdf => {
            console.error("Error en generación de PDFKit comisiones:", errPdf);
            if (!res.headersSent) res.status(500).send("Error generando PDF: " + errPdf.message);
        });
        doc.on('end', () => {
            const pdfBuffer = Buffer.concat(chunks);
            const nombreArchivo = `Reporte_Ventas_Comisiones_${tipo_reporte}_${kpis.fecha_inicio}_al_${kpis.fecha_fin}.pdf`;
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
                    ? 'XENON Y MÁS - REPORTE DETALLADO DE VENTAS Y COMISIONES'
                    : 'XENON Y MÁS - REPORTE GENERAL DE VENTAS Y COMISIONES POR AGENTE',
                48, 40
            );
        doc.fillColor('#94a3b8').fontSize(8.5).font('Helvetica')
            .text(
                `Período: ${kpis.fecha_inicio} al ${kpis.fecha_fin}  |  Atribución: ${ETIQUETAS_CRITERIO[criterio_atribucion] || criterio_atribucion}  |  Emisión: ${new Date().toLocaleDateString('es-MX')}`,
                48, 63
            );

        // Tarjetas KPI
        const kpiY = 100;
        const cardW = 138;
        const cardH = 44;
        const gap = 8;
        const kpiCards = [
            { label: 'AGENTES / USUARIOS', val: formatNum(kpis.total_agentes), color: '#1e293b' },
            { label: 'TOTAL PEDIDOS', val: formatNum(kpis.total_pedidos), color: '#2563eb' },
            { label: 'VENTAS TOTALES (MXN)', val: formatMoney(kpis.total_ventas_mxn), color: '#059669' },
            { label: 'COMISIONES (MXN)', val: formatMoney(kpis.total_comisiones_mxn), color: '#d97706' },
            { label: 'CAPTURA POR TERCEROS', val: formatNum(kpis.total_pedidos_terceros), color: '#dc2626' }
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
                { title: "Fecha", x: 101, w: 56, align: "left" },
                { title: "Cliente", x: 157, w: 135, align: "left" },
                { title: "Responsable", x: 292, w: 105, align: "left" },
                { title: "Registrado Por", x: 397, w: 105, align: "left" },
                { title: "Estatus", x: 502, w: 60, align: "left" },
                { title: "Venta MXN", x: 562, w: 78, align: "right" },
                { title: "Com. %", x: 640, w: 42, align: "right" },
                { title: "Comisión", x: 682, w: 75, align: "right" }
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

            for (const d of detalle_pedidos) {
                if (y > pageBottom) {
                    doc.addPage();
                    y = dibujarCabeceraDetalle(35);
                }
                const bg = d.captura_por_tercero ? '#fff7ed' : (d.indice % 2 === 0 ? '#f8fafc' : '#ffffff');
                doc.rect(35, y - 2, 722, 18).fill(bg);
                doc.fillColor('#1e293b').fontSize(7.5).font('Helvetica');

                const fechaTxt = d.fecha ? new Date(d.fecha).toLocaleDateString('es-MX') : '-';
                doc.text(String(d.indice), cols[0].x + 3, y + 2, { width: cols[0].w - 6 });
                doc.text(`#${d.folio}`, cols[1].x + 3, y + 2, { width: cols[1].w - 6 });
                doc.text(fechaTxt, cols[2].x + 3, y + 2, { width: cols[2].w - 6 });
                doc.text(String(d.cliente_nombre || '').slice(0, 28), cols[3].x + 3, y + 2, { width: cols[3].w - 6 });
                doc.text(String(d.responsable_nombre || '').slice(0, 22), cols[4].x + 3, y + 2, { width: cols[4].w - 6 });
                doc.fillColor(d.captura_por_tercero ? '#c2410c' : '#475569')
                    .text(String(d.registrado_por || '').slice(0, 22) + (d.captura_por_tercero ? ' *' : ''), cols[5].x + 3, y + 2, { width: cols[5].w - 6 });
                doc.fillColor('#1e293b').text(String(d.status || '').slice(0, 12), cols[6].x + 3, y + 2, { width: cols[6].w - 6 });
                doc.text(formatMoney(d.total_mxn), cols[7].x + 3, y + 2, { width: cols[7].w - 6, align: 'right' });
                doc.text(`${d.porcentaje_comision}%`, cols[8].x + 3, y + 2, { width: cols[8].w - 6, align: 'right' });
                doc.font('Helvetica-Bold').text(formatMoney(d.comision_mxn), cols[9].x + 3, y + 2, { width: cols[9].w - 6, align: 'right' });
                y += 18;
            }
        } else {
            const cols = [
                { title: "#", x: 35, w: 30, align: "left" },
                { title: "Agente / Usuario", x: 65, w: 190, align: "left" },
                { title: "Rol", x: 255, w: 80, align: "left" },
                { title: "Pedidos", x: 335, w: 60, align: "right" },
                { title: "Propios", x: 395, w: 60, align: "right" },
                { title: "Por Terceros", x: 455, w: 72, align: "right" },
                { title: "Com. %", x: 527, w: 55, align: "right" },
                { title: "Ventas Totales (MXN)", x: 582, w: 90, align: "right" },
                { title: "Comisión (MXN)", x: 672, w: 85, align: "right" }
            ];

            const dibujarCabeceraGeneral = (posY) => {
                doc.rect(35, posY, 722, 22).fill('#1e293b');
                doc.fillColor('#ffffff').fontSize(8).font('Helvetica-Bold');
                for (const col of cols) {
                    doc.text(col.title, col.x + 4, posY + 7, { width: col.w - 8, align: col.align });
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
                doc.fillColor('#1e293b').fontSize(8).font('Helvetica');

                doc.text(String(g.indice), cols[0].x + 4, y + 3, { width: cols[0].w - 8 });
                doc.font('Helvetica-Bold').text(String(g.nombre || '').slice(0, 36), cols[1].x + 4, y + 3, { width: cols[1].w - 8 });
                doc.font('Helvetica').text(String(g.rol || ''), cols[2].x + 4, y + 3, { width: cols[2].w - 8 });
                doc.text(formatNum(g.total_pedidos), cols[3].x + 4, y + 3, { width: cols[3].w - 8, align: 'right' });
                doc.text(formatNum(g.pedidos_propios), cols[4].x + 4, y + 3, { width: cols[4].w - 8, align: 'right' });
                doc.fillColor(g.pedidos_por_terceros > 0 ? '#c2410c' : '#475569')
                    .text(formatNum(g.pedidos_por_terceros), cols[5].x + 4, y + 3, { width: cols[5].w - 8, align: 'right' });
                doc.fillColor('#1e293b').text(`${g.porcentaje_comision_config}%`, cols[6].x + 4, y + 3, { width: cols[6].w - 8, align: 'right' });
                doc.text(formatMoney(g.total_ventas_mxn), cols[7].x + 4, y + 3, { width: cols[7].w - 8, align: 'right' });
                doc.font('Helvetica-Bold').fillColor('#059669')
                    .text(formatMoney(g.total_comision_mxn), cols[8].x + 4, y + 3, { width: cols[8].w - 8, align: 'right' });
                y += 20;
            }

            // Si se filtró un usuario específico, agregar su análisis operativo, terceros y top clientes
            if (detalle_usuario) {
                y += 14;
                if (y > pageBottom - 80) {
                    doc.addPage();
                    y = 35;
                }

                // Barra de métricas operativas del usuario
                doc.rect(35, y, 722, 34).fillAndStroke('#f1f5f9', '#cbd5e1');
                doc.fillColor('#0f172a').fontSize(8.5).font('Helvetica-Bold')
                    .text('MÉTRICAS ADICIONALES DEL USUARIO:', 45, y + 6);
                doc.font('Helvetica').fontSize(8.5).fillColor('#334155')
                    .text(
                        `Ticket Promedio: ${formatMoney(detalle_usuario.ticket_promedio)}   |   Clientes Únicos: ${formatNum(detalle_usuario.clientes_unicos)}   |   Facturados: ${formatNum(detalle_usuario.pedidos_facturados)} (${detalle_usuario.porcentaje_facturado}%)   |   Sin Facturar: ${formatNum(detalle_usuario.pedidos_sin_facturar)}`,
                        45, y + 19
                    );
                y += 46;

                // Tabla 1: Desglose de terceros (usuarios que registraron sus ventas o agentes)
                if (y > pageBottom - 70) {
                    doc.addPage();
                    y = 35;
                }
                doc.fillColor('#0f172a').fontSize(9.5).font('Helvetica-Bold')
                    .text(detalle_usuario.titulo_terceros.toUpperCase(), 35, y);
                y += 15;

                doc.rect(35, y, 722, 20).fill('#c2410c');
                doc.fillColor('#ffffff').fontSize(7.5).font('Helvetica-Bold');
                doc.text('#', 39, y + 6, { width: 25 });
                doc.text('Usuario / Agente', 65, y + 6, { width: 250 });
                doc.text('Rol', 320, y + 6, { width: 100 });
                doc.text('Pedidos', 425, y + 6, { width: 80, align: 'right' });
                doc.text('% del Total', 515, y + 6, { width: 90, align: 'right' });
                doc.text('Monto Ventas (MXN)', 615, y + 6, { width: 135, align: 'right' });
                y += 22;

                if (detalle_usuario.desglose_terceros.length === 0) {
                    doc.rect(35, y - 2, 722, 18).fill('#ffffff');
                    doc.fillColor('#64748b').fontSize(8).font('Helvetica')
                        .text('Todas las ventas fueron registradas por el mismo usuario.', 45, y + 2);
                    y += 22;
                } else {
                    for (const t of detalle_usuario.desglose_terceros) {
                        if (y > pageBottom) {
                            doc.addPage();
                            y = 35;
                        }
                        const bg = t.indice % 2 === 0 ? '#fff7ed' : '#ffffff';
                        doc.rect(35, y - 2, 722, 18).fill(bg);
                        doc.fillColor('#1e293b').fontSize(8).font('Helvetica');
                        doc.text(String(t.indice), 39, y + 2, { width: 25 });
                        doc.font('Helvetica-Bold').text(String(t.nombre || '').slice(0, 45), 65, y + 2, { width: 250 });
                        doc.font('Helvetica').text(String(t.rol || ''), 320, y + 2, { width: 100 });
                        doc.text(formatNum(t.pedidos), 425, y + 2, { width: 80, align: 'right' });
                        doc.text(`${t.porcentaje_pedidos}%`, 515, y + 2, { width: 90, align: 'right' });
                        doc.font('Helvetica-Bold').text(formatMoney(t.total_mxn), 615, y + 2, { width: 135, align: 'right' });
                        y += 18;
                    }
                    y += 10;
                }

                // Tabla 2: Top 10 Clientes
                if (detalle_usuario.top_clientes.length > 0) {
                    if (y > pageBottom - 70) {
                        doc.addPage();
                        y = 35;
                    }
                    doc.fillColor('#0f172a').fontSize(9.5).font('Helvetica-Bold')
                        .text('TOP 10 CLIENTES DEL USUARIO / AGENTE', 35, y);
                    y += 15;

                    doc.rect(35, y, 722, 20).fill('#1e293b');
                    doc.fillColor('#ffffff').fontSize(7.5).font('Helvetica-Bold');
                    doc.text('#', 39, y + 6, { width: 25 });
                    doc.text('Cliente', 65, y + 6, { width: 420 });
                    doc.text('Pedidos', 495, y + 6, { width: 90, align: 'right' });
                    doc.text('Total Comprado (MXN)', 595, y + 6, { width: 155, align: 'right' });
                    y += 22;

                    for (const c of detalle_usuario.top_clientes) {
                        if (y > pageBottom) {
                            doc.addPage();
                            y = 35;
                        }
                        const bg = c.indice % 2 === 0 ? '#f8fafc' : '#ffffff';
                        doc.rect(35, y - 2, 722, 18).fill(bg);
                        doc.fillColor('#1e293b').fontSize(8).font('Helvetica');
                        doc.text(String(c.indice), 39, y + 2, { width: 25 });
                        doc.font('Helvetica-Bold').text(String(c.nombre || '').slice(0, 65), 65, y + 2, { width: 420 });
                        doc.font('Helvetica').text(formatNum(c.pedidos), 495, y + 2, { width: 90, align: 'right' });
                        doc.font('Helvetica-Bold').fillColor('#059669').text(formatMoney(c.total_mxn), 595, y + 2, { width: 155, align: 'right' });
                        y += 18;
                    }
                }
            }
        }

        doc.end();
    } catch (err) {
        console.error("Error al generar PDF de comisiones:", err);
        if (!res.headersSent) res.status(500).send("Error generando PDF: " + err.message);
    }
}
