import { Pedido } from "../../../models/pedido";
import { Pedimento } from "../../../models/pedimento";
import * as accesos from "../accesos";

export async function post(req, res, next) {
    if (accesos.esta_logueado(req) === false) {
        return res.send({ ok: false, mensaje: "Sesión expirada" });
    }

    try {
        const pedidosIds = req.body.pedidos_ids || [];
        
        if (!Array.isArray(pedidosIds) || pedidosIds.length === 0) {
            return res.send({ ok: true, pedimentos_por_producto: {} });
        }

        // Obtener los pedidos seleccionados
        const pedidos = await Pedido.find({ _id: { $in: pedidosIds } })
            .select("lista.producto")
            .lean();

        // Extraer todos los producto_id únicos
        const productosIds = new Set();
        pedidos.forEach(pedido => {
            if (Array.isArray(pedido.lista)) {
                pedido.lista.forEach(item => {
                    if (item.producto) {
                        const prodId = typeof item.producto === 'object' 
                            ? String(item.producto._id || item.producto) 
                            : String(item.producto);
                        productosIds.add(prodId);
                    }
                });
            }
        });

        if (productosIds.size === 0) {
            return res.send({ ok: true, pedimentos_por_producto: {} });
        }

        // Buscar pedimentos que contengan estos productos con su disponibilidad
        const pedimentos = await Pedimento.find({
            "productos.producto": { $in: Array.from(productosIds) }
        })
        .select("_id numero_pedimento fecha_pedimento status productos.producto productos.cantidad productos.cantidad_facturada")
        .sort({ fecha_pedimento: -1 })
        .lean();

        // Crear mapa: producto_id -> array de pedimentos que lo contienen
        const pedimentosPorProducto = {};
        
        for (const prodId of productosIds) {
            const pedimentosDelProducto = [];
            for (const p of pedimentos) {
                const itemProd = (p.productos || []).find(prod => String(prod.producto) === prodId);
                if (itemProd) {
                    const cantTotal = Number(itemProd.cantidad || 0);
                    const cantFact = Number(itemProd.cantidad_facturada || 0);
                    pedimentosDelProducto.push({
                        _id: p._id,
                        numero_pedimento: p.numero_pedimento,
                        status: p.status,
                        fecha_pedimento: p.fecha_pedimento,
                        cantidad: cantTotal,
                        cantidad_facturada: cantFact,
                        disponible: Math.max(0, cantTotal - cantFact)
                    });
                }
            }
            
            pedimentosPorProducto[prodId] = pedimentosDelProducto;
        }

        console.log("📊 Pedimentos por producto:", pedimentosPorProducto);

        res.send({
            ok: true,
            pedimentos_por_producto: pedimentosPorProducto
        });

    } catch (err) {
        console.error("Error en obtener_pedimentos_disponibles:", err);
        res.send({ ok: false, mensaje: "Error al obtener pedimentos disponibles" });
    }
}

