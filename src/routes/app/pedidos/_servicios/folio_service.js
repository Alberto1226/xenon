import { Folio } from "../../../../models/folio";
import { FolioConfig } from "../../../../models/folio_config";
import { Carrito } from "../../../../models/carrito";
import { Pedido } from "../../../../models/pedido";

/**
 * Obtiene el folio numérico máximo existente en Folio, Carrito y Pedido.
 */
async function obtener_max_folio_historico() {
    const [max_folio, max_carrito, max_pedido] = await Promise.all([
        Folio.findOne({}).sort({ folio: -1 }).select("folio").lean(),
        Carrito.findOne({}).sort({ folio: -1 }).select("folio").lean(),
        Pedido.findOne({}).sort({ folio: -1 }).select("folio").lean()
    ]);

    return Math.max(
        max_folio ? parseInt(max_folio.folio, 10) || 0 : 0,
        max_carrito ? parseInt(max_carrito.folio, 10) || 0 : 0,
        max_pedido ? parseInt(max_pedido.folio, 10) || 0 : 0
    );
}

/**
 * Obtiene el siguiente folio único de forma atómica usando Mongoose findOneAndUpdate + $inc.
 * Previene condiciones de carrera cuando múltiples usuarios crean pedidos simultáneamente
 * y resincroniza el contador si FolioConfig quedó por debajo de folios ya registrados.
 */
export async function generar_siguiente_folio({ serie = "A", carrito_id = null } = {}) {
    try {
        // Asegurar que FolioConfig tenga una semilla basada en el folio máximo histórico si es primera vez
        let config = await FolioConfig.findOne({ serie });
        if (!config) {
            const folio_inicial = (await obtener_max_folio_historico()) + 1;

            config = await FolioConfig.findOneAndUpdate(
                { serie },
                { $setOnInsert: { folio_siguiente: folio_inicial } },
                { upsert: true, new: true }
            );
        }

        const max_intentos = 3;
        for (let intento = 0; intento < max_intentos; intento++) {
            // Incremento atómico
            const config_actualizada = await FolioConfig.findOneAndUpdate(
                { serie },
                { $inc: { folio_siguiente: 1 } },
                { new: false } // Retorna el valor previo a incrementar (que será el folio asignado)
            );

            const folio_asignado = config_actualizada.folio_siguiente;

            try {
                // Registrar en historial de folios
                let registro_folio = new Folio({
                    folio: folio_asignado,
                    serie: serie,
                    tipo: 'carrito',
                    carrito_id: carrito_id,
                    fecha: new Date()
                });
                await registro_folio.save();

                return { ok: true, folio: folio_asignado, serie };
            } catch (saveErr) {
                if (saveErr && saveErr.code === 11000 && intento < max_intentos - 1) {
                    // FolioConfig quedó desfasado respecto a folios existentes; resincronizar al máximo real + 1
                    const max_actual = await obtener_max_folio_historico();
                    await FolioConfig.findOneAndUpdate(
                        { serie },
                        { $max: { folio_siguiente: max_actual + 1 } }
                    );
                    continue;
                }
                throw saveErr;
            }
        }
    } catch (err) {
        console.error("Error en generar_siguiente_folio:", err);
        return { ok: false, err, mensaje: "No se pudo generar el folio único" };
    }
}

/**
 * Vincula un folio a su nueva entidad cuando pasa a Pedido (entregado) o a Carrito_cancelado.
 */
export async function vincular_folio_a_estado(folio, { tipo, id_destino, serie = "A" }) {
    try {
        let update = { tipo };
        if (tipo === 'pedido') update.pedido_id = id_destino;
        if (tipo === 'cancelado') update.carrito_cancelado_id = id_destino;

        await Folio.findOneAndUpdate({ folio, serie }, { $set: update }, { upsert: true });
        return { ok: true };
    } catch (err) {
        console.error("Error en vincular_folio_a_estado:", err);
        return { ok: false, err };
    }
}

/**
 * Permite establecer manualmente el folio inicial (ej. en migración a producción).
 */
export async function establecer_folio_comienzo(folio_inicial, serie = "A") {
    try {
        await FolioConfig.findOneAndUpdate(
            { serie },
            { $set: { folio_siguiente: parseInt(folio_inicial) } },
            { upsert: true, new: true }
        );
        return { ok: true };
    } catch (err) {
        console.error("Error en establecer_folio_comienzo:", err);
        return { ok: false, err };
    }
}
