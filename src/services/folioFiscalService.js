import { FolioFiscalConfig } from "../models/folio_fiscal_config";
import { FolioConfig } from "../models/folio_config";
import { Factura } from "../models/factura";

/**
 * Si foliofiscalconfigs aún está vacía, migra una sola vez las series fiscales
 * que estaban en folioconfigs (usado por pedidos) sin modificar folioconfigs.
 */
export async function asegurarMigracionFoliosFiscales() {
    const count = await FolioFiscalConfig.countDocuments().exec();
    if (count > 0) return;

    const existentes = await FolioConfig.find().lean().exec();
    for (const item of existentes) {
        const serie = String(item.serie || "").trim().toUpperCase();
        if (!serie) continue;

        let folioSiguiente = Math.max(1, parseInt(item.folio_siguiente || 1, 10) || 1);
        if (serie === "A") {
            const ultFactura = await Factura.findOne({ serie: "A" })
                .sort({ folio: -1 })
                .select("folio")
                .lean()
                .exec();
            const ultFolioNum = ultFactura ? (parseInt(ultFactura.folio, 10) || 0) : 0;
            if (ultFolioNum > 0 && folioSiguiente <= ultFolioNum) {
                folioSiguiente = ultFolioNum + 1;
            }
        }

        await FolioFiscalConfig.findOneAndUpdate(
            { serie },
            { $setOnInsert: { serie, folio_siguiente: folioSiguiente } },
            { upsert: true, new: true }
        ).exec();
    }
}

export async function reservarFolioFiscal(serie) {
    const serieNorm = String(serie || "F").trim().toUpperCase() || "F";
    await asegurarMigracionFoliosFiscales();

    await FolioFiscalConfig.findOneAndUpdate(
        { serie: serieNorm },
        { $setOnInsert: { serie: serieNorm, folio_siguiente: 1 } },
        { upsert: true, new: true }
    ).exec();
    const config = await FolioFiscalConfig.findOneAndUpdate(
        { serie: serieNorm },
        { $inc: { folio_siguiente: 1 } },
        { new: false }
    ).exec();
    if (!config) {
        throw new Error("No se pudo reservar un folio fiscal.");
    }
    return String(config.folio_siguiente);
}
