import { Pedido } from "../models/pedido.js";
import { Producto } from "../models/producto.js";

function redondear(valor) {
    return Math.round(((Number(valor) || 0) + Number.EPSILON) * 100) / 100;
}

/**
 * Reporte de Ventas por Producto basado en la colección Pedido (status: 'Enviado').
 * Soporta vista General (agrupado por producto) y Detallada (por pedido),
 * además de análisis específico cuando se selecciona un producto concreto.
 */
export async function obtenerDatosReporteVentasProductos({
    fecha_inicio,
    fecha_fin,
    tipo_reporte = "general", // 'general' | 'detallado'
    producto_id = "todos",
    buscar = "",
    solo_preview = false
} = {}) {
    const ahora = new Date();
    const inicio = fecha_inicio
        ? new Date(`${fecha_inicio}T00:00:00.000`)
        : new Date(ahora.getFullYear(), ahora.getMonth(), 1, 0, 0, 0, 0);
    const fin = fecha_fin
        ? new Date(`${fecha_fin}T23:59:59.999`)
        : new Date(ahora.getFullYear(), ahora.getMonth(), ahora.getDate(), 23, 59, 59, 999);

    const catalogoProductos = await Producto.find({})
        .select("_id codigo nombre marca category precio existencia.actual activo")
        .sort({ nombre: 1 })
        .lean()
        .exec();

    const mapaCatalogo = new Map();
    for (const prod of catalogoProductos) {
        mapaCatalogo.set(String(prod._id), prod);
    }

    const textoBuscar = String(buscar || "").trim().toLowerCase();
    const tieneProductoFijo = Boolean(producto_id && producto_id !== "todos");
    // En preview masivo sin producto específico, no retenemos miles de filas detalladas en memoria
    const maxDetalleEnMemoria = (solo_preview && !tieneProductoFijo) ? 50 : 50000;

    const mapaProductos = new Map();
    const detallePartidas = [];
    const pedidosConVentaGlobal = new Set();
    let totalPartidasCount = 0;

    const cursor = Pedido.find({
        fecha: { $gte: inicio, $lte: fin },
        status: "Enviado"
    })
        .select({
            folio: 1,
            fecha: 1,
            moneda: 1,
            tipo_de_cambio: 1,
            descuento: 1,
            "cliente.id": 1,
            "cliente.nombre": 1,
            "agente.nombre": 1,
            "facturacion.uuid": 1,
            "lista.cantidad": 1,
            "lista.preventa": 1,
            "lista.promo.con_promo": 1,
            "lista.producto._id": 1,
            "lista.producto.codigo": 1,
            "lista.producto.nombre": 1,
            "lista.producto.marca": 1,
            "lista.producto.category.nombre": 1,
            "lista.producto.precio": 1
        })
        .sort({ _id: -1 })
        .lean()
        .cursor({ batchSize: 400 });

    for await (const p of cursor) {
        const esUsd = String(p.moneda || "").toLowerCase().includes("dolar");
        const tc = esUsd ? (Number(p.tipo_de_cambio) || 1) : 1;
        const clienteNombre = (p.cliente && p.cliente.nombre) || "Público en general";
        const clienteId = (p.cliente && p.cliente.id) ? String(p.cliente.id) : clienteNombre;
        const agenteNombre = (p.agente && p.agente.nombre) || "Sin agente";
        const facturado = Array.isArray(p.facturacion) && p.facturacion.length > 0;

        for (const item of (p.lista || [])) {
            const prod = item && item.producto;
            if (!prod) continue;

            const prodId = prod._id ? String(prod._id) : `${prod.codigo || ""}_${prod.nombre || ""}`;
            const prodCat = prod._id ? mapaCatalogo.get(String(prod._id)) : null;

            const codigo = String(prod.codigo || (prodCat && prodCat.codigo) || "SIN-SKU");
            const nombre = String(prod.nombre || (prodCat && prodCat.nombre) || "Producto");
            const marca = String(prod.marca || (prodCat && prodCat.marca) || "General");
            const categoria = String(
                (prod.category && prod.category.nombre) ||
                (prodCat && prodCat.category && prodCat.category.nombre) ||
                "General"
            );

            // Filtro por producto específico
            if (producto_id && producto_id !== "todos" && prodId !== String(producto_id)) {
                continue;
            }

            // Filtro por texto (SKU o nombre)
            if (textoBuscar) {
                const coincide =
                    codigo.toLowerCase().includes(textoBuscar) ||
                    nombre.toLowerCase().includes(textoBuscar) ||
                    marca.toLowerCase().includes(textoBuscar) ||
                    categoria.toLowerCase().includes(textoBuscar);
                if (!coincide) continue;
            }

            const cantidad = Number(item.cantidad || 0);
            if (!(cantidad > 0)) continue;

            const precioUnitarioMxn = redondear(Number(prod.precio || 0) * tc);
            const importeMxn = redondear(precioUnitarioMxn * cantidad);
            const descuentoPedido = Number(p.descuento || 0);
            const conPromo = Boolean(item.promo && item.promo.con_promo);
            const esPreventa = Boolean(item.preventa);

            pedidosConVentaGlobal.add(String(p._id));
            totalPartidasCount += 1;

            if (detallePartidas.length < maxDetalleEnMemoria) {
                detallePartidas.push({
                    pedido_id: String(p._id),
                    folio: p.folio || 0,
                    fecha: p.fecha,
                    producto_id: prodId,
                    codigo,
                    nombre,
                    marca,
                    categoria,
                    cliente_id: clienteId,
                    cliente_nombre: clienteNombre,
                    agente_nombre: agenteNombre,
                    cantidad,
                    precio_unitario_mxn: precioUnitarioMxn,
                    importe_mxn: importeMxn,
                    descuento: descuentoPedido,
                    con_promo: conPromo,
                    preventa: esPreventa,
                    facturado
                });
            }

            if (!mapaProductos.has(prodId)) {
                mapaProductos.set(prodId, {
                    producto_id: prodId,
                    codigo,
                    nombre,
                    marca,
                    categoria,
                    unidades_vendidas: 0,
                    total_ventas_mxn: 0,
                    pedidos_set: new Set(),
                    clientes_set: new Set(),
                    precio_min: precioUnitarioMxn,
                    precio_max: precioUnitarioMxn
                });
            }

            const g = mapaProductos.get(prodId);
            g.unidades_vendidas = redondear(g.unidades_vendidas + cantidad);
            g.total_ventas_mxn = redondear(g.total_ventas_mxn + importeMxn);
            g.pedidos_set.add(String(p._id));
            g.clientes_set.add(clienteId);
            if (precioUnitarioMxn < g.precio_min) g.precio_min = precioUnitarioMxn;
            if (precioUnitarioMxn > g.precio_max) g.precio_max = precioUnitarioMxn;
        }
    }

    const totalVentasGlobal = redondear(
        Array.from(mapaProductos.values()).reduce((s, x) => s + x.total_ventas_mxn, 0)
    );
    const totalUnidadesGlobal = redondear(
        Array.from(mapaProductos.values()).reduce((s, x) => s + x.unidades_vendidas, 0)
    );

    const resumenGeneral = Array.from(mapaProductos.values())
        .sort((a, b) => b.total_ventas_mxn - a.total_ventas_mxn)
        .map((g, idx) => ({
            indice: idx + 1,
            producto_id: g.producto_id,
            codigo: g.codigo,
            nombre: g.nombre,
            marca: g.marca,
            categoria: g.categoria,
            unidades_vendidas: g.unidades_vendidas,
            total_pedidos: g.pedidos_set.size,
            clientes_unicos: g.clientes_set.size,
            precio_promedio_mxn: g.unidades_vendidas > 0 ? redondear(g.total_ventas_mxn / g.unidades_vendidas) : 0,
            precio_min_mxn: g.precio_min,
            precio_max_mxn: g.precio_max,
            total_ventas_mxn: g.total_ventas_mxn,
            porcentaje_participacion: totalVentasGlobal > 0 ? redondear((g.total_ventas_mxn / totalVentasGlobal) * 100) : 0
        }));

    const detalleConIndice = detallePartidas.map((d, idx) => ({
        indice: idx + 1,
        ...d
    }));

    // Análisis específico cuando se selecciona un producto concreto o solo hay 1 producto filtrado
    let detalleProducto = null;
    if ((producto_id && producto_id !== "todos") || resumenGeneral.length === 1) {
        const mapaClientes = new Map();
        const mapaAgentes = new Map();
        const mapaMeses = new Map();
        const pedidosFacturadosSet = new Set();
        const infoProd = resumenGeneral[0] || null;
        const prodCatalogo = infoProd && mapaCatalogo.get(String(infoProd.producto_id));
        const existenciaActual = prodCatalogo && prodCatalogo.existencia ? Number(prodCatalogo.existencia.actual || 0) : 0;
        const precioListaMxn = prodCatalogo ? redondear(Number(prodCatalogo.precio || 0)) : 0;
        let unidadesConDescuento = 0;
        let unidadesConPromo = 0;

        for (const d of detalleConIndice) {
            if (d.facturado) pedidosFacturadosSet.add(d.pedido_id);
            if (d.descuento > 0) unidadesConDescuento = redondear(unidadesConDescuento + d.cantidad);
            if (d.con_promo) unidadesConPromo = redondear(unidadesConPromo + d.cantidad);

            if (!mapaClientes.has(d.cliente_nombre)) {
                mapaClientes.set(d.cliente_nombre, { nombre: d.cliente_nombre, pedidos: new Set(), unidades: 0, total_mxn: 0 });
            }
            const c = mapaClientes.get(d.cliente_nombre);
            c.pedidos.add(d.pedido_id);
            c.unidades = redondear(c.unidades + d.cantidad);
            c.total_mxn = redondear(c.total_mxn + d.importe_mxn);

            if (!mapaAgentes.has(d.agente_nombre)) {
                mapaAgentes.set(d.agente_nombre, { nombre: d.agente_nombre, pedidos: new Set(), unidades: 0, total_mxn: 0 });
            }
            const a = mapaAgentes.get(d.agente_nombre);
            a.pedidos.add(d.pedido_id);
            a.unidades = redondear(a.unidades + d.cantidad);
            a.total_mxn = redondear(a.total_mxn + d.importe_mxn);

            if (d.fecha) {
                const f = new Date(d.fecha);
                const ym = `${f.getFullYear()}-${String(f.getMonth() + 1).padStart(2, "0")}`;
                if (!mapaMeses.has(ym)) {
                    const etiqueta = f.toLocaleDateString("es-MX", { month: "short", year: "numeric" });
                    mapaMeses.set(ym, { ym, etiqueta, pedidos: new Set(), unidades: 0, total_mxn: 0 });
                }
                const m = mapaMeses.get(ym);
                m.pedidos.add(d.pedido_id);
                m.unidades = redondear(m.unidades + d.cantidad);
                m.total_mxn = redondear(m.total_mxn + d.importe_mxn);
            }
        }

        const topClientes = Array.from(mapaClientes.values())
            .sort((a, b) => b.total_mxn - a.total_mxn)
            .slice(0, 10)
            .map((c, idx) => ({
                indice: idx + 1,
                nombre: c.nombre,
                pedidos: c.pedidos.size,
                unidades: c.unidades,
                porcentaje_unidades: totalUnidadesGlobal > 0 ? redondear((c.unidades / totalUnidadesGlobal) * 100) : 0,
                total_mxn: c.total_mxn
            }));

        const topAgentes = Array.from(mapaAgentes.values())
            .sort((a, b) => b.total_mxn - a.total_mxn)
            .slice(0, 10)
            .map((a, idx) => ({
                indice: idx + 1,
                nombre: a.nombre,
                pedidos: a.pedidos.size,
                unidades: a.unidades,
                porcentaje_unidades: totalUnidadesGlobal > 0 ? redondear((a.unidades / totalUnidadesGlobal) * 100) : 0,
                total_mxn: a.total_mxn
            }));

        const topPedidos = [...detalleConIndice]
            .sort((a, b) => b.cantidad - a.cantidad || b.importe_mxn - a.importe_mxn)
            .slice(0, 10)
            .map((p, idx) => ({
                indice: idx + 1,
                folio: p.folio,
                fecha: p.fecha,
                cliente_nombre: p.cliente_nombre,
                agente_nombre: p.agente_nombre,
                cantidad: p.cantidad,
                porcentaje_unidades: totalUnidadesGlobal > 0 ? redondear((p.cantidad / totalUnidadesGlobal) * 100) : 0,
                precio_unitario_mxn: p.precio_unitario_mxn,
                importe_mxn: p.importe_mxn,
                descuento: p.descuento,
                con_promo: p.con_promo,
                preventa: p.preventa,
                facturado: p.facturado
            }));

        const resumenMensual = Array.from(mapaMeses.values())
            .sort((a, b) => a.ym.localeCompare(b.ym))
            .map((m, idx) => ({
                indice: idx + 1,
                ym: m.ym,
                etiqueta: m.etiqueta,
                pedidos: m.pedidos.size,
                unidades: m.unidades,
                total_mxn: m.total_mxn
            }));

        const totalPedidosUnicos = pedidosConVentaGlobal.size;
        const pedidosFacturados = pedidosFacturadosSet.size;

        detalleProducto = {
            producto: infoProd,
            existencia_actual: existenciaActual,
            precio_lista_mxn: precioListaMxn,
            unidades_con_descuento: unidadesConDescuento,
            unidades_con_promo: unidadesConPromo,
            unidades_promedio_pedido: totalPedidosUnicos > 0 ? redondear(totalUnidadesGlobal / totalPedidosUnicos) : 0,
            pedidos_facturados: pedidosFacturados,
            pedidos_sin_facturar: totalPedidosUnicos - pedidosFacturados,
            porcentaje_facturado: totalPedidosUnicos > 0 ? redondear((pedidosFacturados / totalPedidosUnicos) * 100) : 0,
            precio_min_mxn: infoProd ? infoProd.precio_min_mxn : 0,
            precio_max_mxn: infoProd ? infoProd.precio_max_mxn : 0,
            precio_promedio_mxn: infoProd ? infoProd.precio_promedio_mxn : 0,
            clientes_unicos: mapaClientes.size,
            agentes_unicos: mapaAgentes.size,
            top_pedidos: topPedidos,
            top_clientes: topClientes,
            top_agentes: topAgentes,
            resumen_mensual: resumenMensual
        };
    }

    const kpis = {
        fecha_inicio: inicio.toISOString().slice(0, 10),
        fecha_fin: fin.toISOString().slice(0, 10),
        tipo_reporte,
        producto_id,
        total_productos: resumenGeneral.length,
        total_unidades: totalUnidadesGlobal,
        total_pedidos: pedidosConVentaGlobal.size,
        total_ventas_mxn: totalVentasGlobal,
        precio_promedio_global: totalUnidadesGlobal > 0 ? redondear(totalVentasGlobal / totalUnidadesGlobal) : 0
    };

    const productosDisponibles = catalogoProductos.map(p => ({
        _id: String(p._id),
        codigo: p.codigo || "",
        nombre: p.nombre || "Producto",
        activo: p.activo !== false
    }));

    const listaPrincipal = tipo_reporte === "detallado" ? detalleConIndice : resumenGeneral;

    return {
        kpis,
        resumen_general: resumenGeneral,
        detalle_partidas: detalleConIndice,
        detalle_producto: detalleProducto,
        muestra: listaPrincipal.slice(0, 15),
        total_registros: tipo_reporte === "detallado" ? totalPartidasCount : resumenGeneral.length,
        productos_disponibles: productosDisponibles
    };
}
