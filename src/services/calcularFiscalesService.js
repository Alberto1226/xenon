/**
 * Servicio Centralizado de Cálculo Fiscal de Pedimentos
 * 
 * DECISIONES VALIDADAS CON CONTADOR (Nov 2026):
 * 1️⃣ IVA 100% ACREDITABLE - Se EXCLUYE del costo de inventario
 * 2️⃣ VALOR BASE = Precio Pagado en MXN (Valor Comercial). 
 *    NO usar Valor en Aduana como base porque ya incluye fletes y seguros (evita duplicidad).
 * 3️⃣ VALOR EN ADUANA = Valor Comercial MXN + Fletes + Seguros + Otros Incrementables
 * 4️⃣ HONORARIOS AGENTE - Vienen de CFDI (NO fórmula %)
 * 5️⃣ PAGOS NEGATIVOS - Válidos (devoluciones de anticipo)
 * 6️⃣ MÚLTIPLES UUIDs - Permitidos
 * 7️⃣ MÉTODO PEPS - Obligatorio (Art. 41 LISR)
 * 
 * FÓRMULA DE CÁLCULO (SIN IVA):
 * 
 * Costo Total Inventario = Valor Comercial MXN (Imp. Precio Pagado)
 *                        + Fletes Internacionales y Terrestres (Incrementables SAT)
 *                        + Seguros de Transporte (Incrementables SAT)
 *                        + Otros Incrementables SAT
 *                        + Impuestos Aduanales Deducibles (DTA + PRV + IGI + CNT)
 *                        + Honorarios y Maniobras de Agencia Aduanal (con CFDI)
 *                        + Otros Gastos Indirectos Comprobados
 *                        + Gastos Adicionales Directos por Partida
 *                        - EXCLUIDO: IVA de Importación (100% Acreditable)
 */

export function calcularCostosFiscales(pedimento, metodologia = "ad-valorem", factor_fijo = 0) {
    if (!pedimento) {
        throw new Error("Pedimento no especificado");
    }

    const tc = parseFloat(pedimento.tipo_cambio) || 1;
    if (tc <= 0) {
        throw new Error("El tipo de cambio debe ser mayor a cero");
    }

    // 1. TOTAL COMPRA COMERCIAL EN MXN (Precio Pagado en MXN según factura del proveedor)
    // Se toma 'importe_precio_pagado_mxn' o (cantidad * precio_compra_usd * tc).
    // NO se prioriza 'valor_aduana_partida_mxn' para evitar duplicar incrementables.
    let totalCompraMXN = 0;
    let totalPiezas = 0;

    for (const item of (pedimento.productos || [])) {
        const cant = parseFloat(item.cantidad) || 0;
        const precioUSD = parseFloat(item.precio_compra_usd) || 0;
        
        const vPagadoMxn = parseFloat(item.importe_precio_pagado_mxn) || 0;
        const vAduanaMxn = parseFloat(item.valor_aduana_partida_mxn) || 0;
        let valorPartidaMXN = 0;

        if (vPagadoMxn > 0) {
            valorPartidaMXN = vPagadoMxn;
        } else if (cant > 0 && precioUSD > 0) {
            valorPartidaMXN = cant * precioUSD * tc;
        } else if (vAduanaMxn > 0) {
            // Fallback de respaldo exclusivamente si no hay precio pagado ni precio USD
            valorPartidaMXN = vAduanaMxn;
        }

        if (cant <= 0 || (precioUSD <= 0 && valorPartidaMXN <= 0)) {
            throw new Error(`Producto inválido: cantidad=${cant}, precio=${precioUSD}`);
        }
        
        totalCompraMXN += valorPartidaMXN;
        totalPiezas += cant;
    }

    if (totalCompraMXN === 0 || totalPiezas === 0) {
        throw new Error("El pedimento no tiene partidas válidas para el cálculo");
    }

    // 2. INCREMENTABLES E INDIRECTOS DEDUCIBLES (SIN IVA)
    const g = pedimento.gastos_importacion || {};
    const cont = pedimento.contribuciones_sat || {};
    const inc = pedimento.incrementables_sat || {};

    // 2A. INCREMENTABLES SAT (Fletes + Seguros + Otros Incrementables)
    let fletes = parseFloat(inc.fletes) || parseFloat(g.Flete) || 0;
    let seguros = parseFloat(inc.seguros) || parseFloat(g.Seguro) || parseFloat(g.Seguridad) || 0;
    let otrosIncrementables = parseFloat(inc.otros) || 0;
    const totalIncrementables = fletes + seguros + otrosIncrementables;

    // 2B. IMPUESTOS DEDUCIBLES (DTA + PRV + IGI + CNT - SIN IVA)
    let dta = parseFloat(cont.dta) || 0;
    let prv = parseFloat(cont.prv) || 0;
    let igi = parseFloat(cont.igi) || 0;
    let cnt = parseFloat(cont.cnt) || 0;
    
    let totalImpuestosDeducibles = dta + prv + igi + cnt;

    // Si no estaban desglosados en contribuciones_sat, pero sí en g.Impuesto_Aduanal:
    if (totalImpuestosDeducibles === 0 && parseFloat(g.Impuesto_Aduanal) > 0) {
        totalImpuestosDeducibles = parseFloat(g.Impuesto_Aduanal);
    }

    // ✅ IVA EXCLUIDO (100% acreditable según Ley IVA Art. 4-5 y NIF C-4)
    const ivaSat = parseFloat(cont.iva) || parseFloat(cont.iva_acreditable) || 0;

    // 2C. HONORARIOS DEL AGENTE ADUANAL
    let totalHonorarios = 0;
    if (Array.isArray(g.honorarios_agente) && g.honorarios_agente.length > 0) {
        totalHonorarios = g.honorarios_agente.reduce((acc, h) => acc + (parseFloat(h.importe) || 0), 0);
    } else {
        totalHonorarios = parseFloat(g.Agente_Aduanal) || 0;
    }

    // 2D. OTROS GASTOS INDIRECTOS COMPROBADOS (Maniobras, demoras, facturas extras o devoluciones)
    let otrosGastosIndirectos = 0;
    let countUUIDs = 0;

    if (g.gastos_costo && Array.isArray(g.gastos_costo) && g.gastos_costo.length > 0) {
        // Gastos clasificados en gastos_costo que no sean fletes ni seguros ya contabilizados
        otrosGastosIndirectos += g.gastos_costo
            .filter(x => x.tipo !== 'FLETE' && x.tipo !== 'SEGUROS')
            .reduce((acc, x) => acc + (parseFloat(x.importe) || 0), 0);
    }

    if (g.otros && Array.isArray(g.otros) && g.otros.length > 0) {
        for (const o of g.otros) {
            otrosGastosIndirectos += (parseFloat(o.monto) || 0);
            if (o.uuid_cfdi || (o.factura && o.factura.uuid)) {
                countUUIDs++;
            }
        }
    }

    // ✅ TOTAL DE GASTOS E INCREMENTABLES A PRORRATEAR (SIN IVA)
    const totalIndirectos = totalIncrementables + totalImpuestosDeducibles + totalHonorarios + otrosGastosIndirectos;

    // 3. DISTRIBUIR POR METODOLOGÍA
    
    const productosCalculados = (pedimento.productos || []).map(itemRaw => {
        // Asegurar que obtenemos un objeto plano limpio si viene de Mongoose
        const item = (itemRaw && typeof itemRaw.toObject === 'function')
            ? itemRaw.toObject()
            : (itemRaw && itemRaw._doc ? { ...itemRaw._doc } : { ...itemRaw });

        const cant = parseFloat(item.cantidad) || 1;
        const precioUSD = parseFloat(item.precio_compra_usd) || 0;
        const vPagadoMxn = parseFloat(item.importe_precio_pagado_mxn) || 0;
        const vAduanaMxn = parseFloat(item.valor_aduana_partida_mxn) || 0;
        let valorPartidaMXN = 0;

        if (vPagadoMxn > 0) {
            valorPartidaMXN = vPagadoMxn;
        } else if (cant > 0 && precioUSD > 0) {
            valorPartidaMXN = cant * precioUSD * tc;
        } else if (vAduanaMxn > 0) {
            valorPartidaMXN = vAduanaMxn;
        }

        const precioBaseMXN = cant > 0 ? (valorPartidaMXN / cant) : 0;
        let costoFiscalUnitario = 0;

        if (metodologia === 'ad-valorem') {
            // Prorrateo Ad-Valorem (por valor comercial de compra - SAT)
            // Factor = Gastos Totales / Valor Compra Comercial (Precio Pagado)
            // Costo Unitario = Precio Base * (1 + Factor)
            
            const factor = totalCompraMXN > 0 ? (totalIndirectos / totalCompraMXN) : 0;
            costoFiscalUnitario = precioBaseMXN * (1 + factor);
            
        } else if (metodologia === 'unitario') {
            // Prorrateo Unitario (por cantidad de piezas)
            // Gasto por Pieza = Gastos Totales / Cantidad Total
            // Costo Unitario = Precio Base + Gasto por Pieza
            
            const gastoPorPieza = totalPiezas > 0 ? (totalIndirectos / totalPiezas) : 0;
            costoFiscalUnitario = precioBaseMXN + gastoPorPieza;
            
        } else if (metodologia === 'mixto') {
            // Prorrateo Mixto (impuestos + agente por valor; fletes, seguros, otros por cantidad)
            const gastosValor = totalImpuestosDeducibles + totalHonorarios;
            const factorValor = totalCompraMXN > 0 ? (gastosValor / totalCompraMXN) : 0;
            
            const gastosCantidad = totalIncrementables + otrosGastosIndirectos;
            const gastoPorPieza = totalPiezas > 0 ? (gastosCantidad / totalPiezas) : 0;

            costoFiscalUnitario = (precioBaseMXN * (1 + factorValor)) + gastoPorPieza;
            
        } else if (metodologia === 'fijo') {
            // Prorrateo Fijo (factor porcentual manual)
            // Costo Unitario = Precio Base * (1 + Factor%)
            
            const factor = parseFloat(factor_fijo) || 0;
            costoFiscalUnitario = precioBaseMXN * (1 + factor / 100);
            
        } else {
            throw new Error(`Metodología '${metodologia}' no soportada`);
        }

        // Gastos propios de la partida (si aplica)
        const gastosPartida = (item.gastos_adicionales || []).reduce((acc, g) => acc + (parseFloat(g.monto) || 0), 0);
        if (gastosPartida > 0 && cant > 0) {
            costoFiscalUnitario += gastosPartida / cant;
        }

        costoFiscalUnitario = Math.round(costoFiscalUnitario * 100) / 100;

        return {
            ...item,
            costo_fiscal_unitario_mxn: costoFiscalUnitario
        };
    });

    // 4. RETORNO CON AUDITORÍA COMPLETA
    const valorAduanaTotal = totalCompraMXN + totalIncrementables;
    const costoTotalInventario = totalCompraMXN + totalIndirectos;
    
    return {
        productos: productosCalculados,
        auditoria: {
            // Componentes del cálculo
            valor_compra_comercial_mxn: Math.round(totalCompraMXN * 100) / 100,
            valor_aduana_sat_mxn: Math.round(valorAduanaTotal * 100) / 100,
            
            gastos_desglosados: {
                incrementables_sat: {
                    fletes: fletes,
                    seguros: seguros,
                    otros: otrosIncrementables,
                    total: Math.round(totalIncrementables * 100) / 100
                },
                impuestos_deducibles: totalImpuestosDeducibles,
                impuestos_detalle: { dta, prv, igi, cnt },
                honorarios_agente: totalHonorarios,
                otros_gastos_indirectos: otrosGastosIndirectos,
                total_a_prorratear: Math.round(totalIndirectos * 100) / 100
            },
            costo_total_inventario: Math.round(costoTotalInventario * 100) / 100,
            
            // Exclusión de IVA ✅
            iva_acreditable_excluido: Math.round(ivaSat * 100) / 100,
            
            // Información de facturas
            cantidad_uuids_cfdi: countUUIDs,
            
            // Método y validación
            metodo_valuacion: pedimento.metodo_valuacion || 'PEPS',
            metodologia_prorrateo: metodologia,
            factor_prorrateo: totalCompraMXN > 0 ? Math.round((totalIndirectos / totalCompraMXN * 100) * 100) / 100 : 0,
            
            // Fórmula aplicada (documentación)
            formula: `Costo Total Inventario = Valor Comercial MXN ($${totalCompraMXN.toFixed(2)})\n` +
                     `+ Fletes ($${fletes.toFixed(2)}) + Seguros ($${seguros.toFixed(2)}) + Otros Incrementables ($${otrosIncrementables.toFixed(2)})\n` +
                     `  ↳ [Suma = Valor en Aduana SAT: $${valorAduanaTotal.toFixed(2)}]\n` +
                     `+ Impuestos DTA/PRV/IGI/CNT ($${totalImpuestosDeducibles.toFixed(2)})\n` +
                     `+ Honorarios Agente ($${totalHonorarios.toFixed(2)}) + Otros Gastos ($${otrosGastosIndirectos.toFixed(2)})\n` +
                     `✅ Excluido: IVA de Importación ($${ivaSat.toFixed(2)}) - 100% Acreditable (Ley IVA Art. 4-5, NIF C-4)`
        }
    };
}
