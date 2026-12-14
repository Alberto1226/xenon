var mongoose = require('mongoose');
var Schema = mongoose.Schema;

var schema = new Schema({
    serie: { type: String, required: true, unique: true, trim: true, uppercase: true },
    tipo: { type: String, default: "Factura" },
    folio_siguiente: { type: Number, default: 1, min: 1 }
}, { timestamps: true });

export var FolioFiscalConfig = mongoose.model('FolioFiscalConfig', schema);
