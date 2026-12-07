import { Pedido } from "../models/pedido.js";
import { Usuario } from "../models/usuario.js";

function redondear(valor) {
    return Math.round(((Number(valor) || 0) + Number.EPSILON) * 100) / 100;
}

function normalizarId(val) {
    if (!val) return "";
    if (typeof val === "object" && val._id) return String(val._id);
    return String(val);
}

/**
 * Obtiene los datos de ventas y comisiones a partir de la colección Pedido,
 * contemplando la diferencia entre usuario que registra la venta y agente asignado.
 */
export async function obtenerDatosReporteComisiones({
    fecha_inicio,
    fecha_fin,
    tipo_reporte = "general",          // 'general' | 'detallado'
    criterio_atribucion = "agente_pedido", // 'agente_pedido' | 'usuario_registro' | 'hibrido'
    usuario_id = "todos"               // 'todos' | ObjectId string
} = {}) {
    const ahora = new Date();
    const inicio = fecha_inicio
        ? new Date(`${fecha_inicio}T00:00:00.000`)
        : new Date(ahora.getFullYear(), ahora.getMonth(), 1, 0, 0, 0, 0);
    const fin = fecha_fin
        ? new Date(`${fecha_fin}T23:59:59.999`)
        : new Date(ahora.getFullYear(), ahora.getMonth(), ahora.getDate(), 23, 59, 59, 999);

    const filtroMongo = {
        fecha: { $gte: inicio, $lte: fin },
        status: "Enviado"
    };

    const [pedidos, usuarios] = await Promise.all([
        Pedido.find(filtroMongo)
            .select("folio fecha total_pedido moneda tipo_de_cambio descuento status agente usuario_que_registro cliente facturacion")
            .sort({ fecha: -1 })
            .lean()
            .exec(),
        Usuario.find({})
            .select("_id nombre usuario correo rol comision activo")
            .sort({ nombre: 1 })
            .lean()
            .exec()
    ]);

    const mapaUsuarios = new Map();
    for (const u of usuarios) {
        mapaUsuarios.set(String(u._id), u);
    }

    const usuariosDisponibles = usuarios.map(u => ({
        _id: String(u._id),
        nombre: u.nombre || u.usuario || "Sin nombre",
        usuario: u.usuario || "",
        rol: u.rol || "sin_rol",
        comision: Number(u.comision || 0),
        activo: u.activo !== false
    }));

    const esRolAgente = (rol) => ["vendedor", "gerente"].includes(String(rol || "").toLowerCase());

    const detallePedidos = [];
    const mapaAgrupado = new Map();

    for (const p of pedidos) {
        const agenteId = normalizarId(p.agente && p.agente.id);
        const registradorId = normalizarId(p.usuario_que_registro && p.usuario_que_registro.id);

        const usrAgente = agenteId ? mapaUsuarios.get(agenteId) : null;
        const usrRegistrador = registradorId ? mapaUsuarios.get(registradorId) : null;

        const nombreAgente = (p.agente && p.agente.nombre) || (usrAgente && (usrAgente.nombre || usrAgente.usuario)) || "Sin agente asignado";
        const nombreRegistrador = (p.usuario_que_registro && (p.usuario_que_registro.nombre || p.usuario_que_registro.usuario))
            || (usrRegistrador && (usrRegistrador.nombre || usrRegistrador.usuario))
            || "Sin usuario de registro";

        const capturaPorTercero = Boolean(
            registradorId && (!agenteId || registradorId !== agenteId)
        );

        // Determinar usuario responsable según el criterio seleccionado
        let responsableId = "";
        let responsableNombre = "";
        let responsableRol = "sin_asignar";
        let porcentajeComision = 0;

        if (criterio_atribucion === "usuario_registro") {
            responsableId = registradorId || "sin_usuario";
            responsableNombre = nombreRegistrador;
            responsableRol = (usrRegistrador && usrRegistrador.rol) || "desconocido";
            porcentajeComision = Number((usrRegistrador && usrRegistrador.comision) || 0);
        } else if (criterio_atribucion === "hibrido") {
            if (agenteId) {
                responsableId = agenteId;
                responsableNombre = nombreAgente;
                responsableRol = (usrAgente && usrAgente.rol) || "vendedor";
                porcentajeComision = Number((p.agente && p.agente.comision) || (usrAgente && usrAgente.comision) || 0);
            } else {
                responsableId = registradorId || "sin_asignar";
                responsableNombre = nombreRegistrador;
                responsableRol = (usrRegistrador && usrRegistrador.rol) || "desconocido";
                porcentajeComision = Number((usrRegistrador && usrRegistrador.comision) || 0);
            }
        } else {
            // agente_pedido (predeterminado)
            responsableId = agenteId || "sin_agente";
            responsableNombre = nombreAgente;
            responsableRol = agenteId ? ((usrAgente && usrAgente.rol) || "vendedor") : "sin_agente";
            porcentajeComision = Number((p.agente && p.agente.comision) || (usrAgente && usrAgente.comision) || 0);
        }

        // Filtro por usuario específico
        if (usuario_id && usuario_id !== "todos") {
            if (responsableId !== String(usuario_id)) {
                continue;
            }
        }

        const esUsd = String(p.moneda || "").toLowerCase().includes("dolar");
        const tc = esUsd ? (Number(p.tipo_de_cambio) || 1) : 1;
        const totalMxn = redondear(Number(p.total_pedido || 0) * tc);
        const comisionMxn = redondear(totalMxn * (porcentajeComision / 100));

        const registroDetalle = {
            pedido_id: String(p._id),
            folio: p.folio || 0,
            fecha: p.fecha,
            cliente_nombre: (p.cliente && p.cliente.nombre) || "Público en general",
            status: p.status || "",
            moneda: p.moneda || "Pesos Mexicanos",
            total_original: redondear(p.total_pedido || 0),
            total_mxn: totalMxn,
            descuento: Number(p.descuento || 0),
            responsable_id: responsableId,
            responsable_nombre: responsableNombre,
            responsable_rol: responsableRol,
            agente_asignado: nombreAgente,
            agente_rol: (usrAgente && usrAgente.rol) || (agenteId ? "vendedor" : "sin_agente"),
            registrado_por: nombreRegistrador,
            registrado_por_id: registradorId || "sin_usuario",
            registrado_por_rol: (usrRegistrador && usrRegistrador.rol) || "desconocido",
            captura_por_tercero: capturaPorTercero,
            porcentaje_comision: porcentajeComision,
            comision_mxn: comisionMxn,
            facturado: Array.isArray(p.facturacion) && p.facturacion.length > 0
        };

        detallePedidos.push(registroDetalle);

        if (!mapaAgrupado.has(responsableId)) {
            mapaAgrupado.set(responsableId, {
                responsable_id: responsableId,
                nombre: responsableNombre,
                rol: responsableRol,
                porcentaje_comision_config: porcentajeComision,
                total_pedidos: 0,
                pedidos_propios: 0,
                pedidos_por_terceros: 0,
                total_ventas_mxn: 0,
                total_comision_mxn: 0
            });
        }

        const grupo = mapaAgrupado.get(responsableId);
        grupo.total_pedidos += 1;
        if (capturaPorTercero) {
            grupo.pedidos_por_terceros += 1;
        } else {
            grupo.pedidos_propios += 1;
        }
        grupo.total_ventas_mxn = redondear(grupo.total_ventas_mxn + totalMxn);
        grupo.total_comision_mxn = redondear(grupo.total_comision_mxn + comisionMxn);
    }

    const resumenGeneral = Array.from(mapaAgrupado.values())
        .sort((a, b) => b.total_ventas_mxn - a.total_ventas_mxn)
        .map((item, idx) => ({
            indice: idx + 1,
            ...item
        }));

    const detalleConIndice = detallePedidos.map((item, idx) => ({
        indice: idx + 1,
        ...item
    }));

    const totalVentas = redondear(resumenGeneral.reduce((s, r) => s + r.total_ventas_mxn, 0));
    const totalComisiones = redondear(resumenGeneral.reduce((s, r) => s + r.total_comision_mxn, 0));
    const totalPedidos = detalleConIndice.length;
    const totalTerceros = detalleConIndice.filter(d => d.captura_por_tercero).length;

    const kpis = {
        fecha_inicio: inicio.toISOString().slice(0, 10),
        fecha_fin: fin.toISOString().slice(0, 10),
        tipo_reporte,
        criterio_atribucion,
        usuario_id,
        total_agentes: resumenGeneral.length,
        total_pedidos: totalPedidos,
        total_ventas_mxn: totalVentas,
        total_comisiones_mxn: totalComisiones,
        total_pedidos_terceros: totalTerceros
    };

    const listaPrincipal = tipo_reporte === "detallado" ? detalleConIndice : resumenGeneral;

    // Desglose específico cuando se selecciona un usuario/agente
    let detalleUsuario = null;
    if (usuario_id && usuario_id !== "todos") {
        const mapaTerceros = new Map();
        const mapaClientes = new Map();
        let pedidosFacturados = 0;

        for (const d of detalleConIndice) {
            if (d.facturado) pedidosFacturados += 1;

            // Clientes únicos y Top Clientes
            const cliKey = String(d.cliente_nombre || "Público en general").trim();
            if (!mapaClientes.has(cliKey)) {
                mapaClientes.set(cliKey, { nombre: cliKey, pedidos: 0, total_mxn: 0 });
            }
            const cli = mapaClientes.get(cliKey);
            cli.pedidos += 1;
            cli.total_mxn = redondear(cli.total_mxn + d.total_mxn);

            // Desglose de terceros (quien registró != agente asignado)
            if (d.captura_por_tercero) {
                const esModoRegistro = criterio_atribucion === "usuario_registro";
                const terceroNombre = esModoRegistro ? d.agente_asignado : d.registrado_por;
                const terceroRol = esModoRegistro ? d.agente_rol : d.registrado_por_rol;
                const key = `${terceroNombre}__${terceroRol}`;
                if (!mapaTerceros.has(key)) {
                    mapaTerceros.set(key, {
                        nombre: terceroNombre,
                        rol: terceroRol,
                        pedidos: 0,
                        total_mxn: 0
                    });
                }
                const t = mapaTerceros.get(key);
                t.pedidos += 1;
                t.total_mxn = redondear(t.total_mxn + d.total_mxn);
            }
        }

        const desgloseTerceros = Array.from(mapaTerceros.values())
            .sort((a, b) => b.total_mxn - a.total_mxn)
            .map((t, idx) => ({
                indice: idx + 1,
                ...t,
                porcentaje_pedidos: totalPedidos > 0 ? redondear((t.pedidos / totalPedidos) * 100) : 0
            }));

        const topClientes = Array.from(mapaClientes.values())
            .sort((a, b) => b.total_mxn - a.total_mxn)
            .slice(0, 10)
            .map((c, idx) => ({
                indice: idx + 1,
                ...c
            }));

        detalleUsuario = {
            ticket_promedio: totalPedidos > 0 ? redondear(totalVentas / totalPedidos) : 0,
            clientes_unicos: mapaClientes.size,
            pedidos_facturados: pedidosFacturados,
            pedidos_sin_facturar: totalPedidos - pedidosFacturados,
            porcentaje_facturado: totalPedidos > 0 ? redondear((pedidosFacturados / totalPedidos) * 100) : 0,
            titulo_terceros: criterio_atribucion === "usuario_registro"
                ? "Agentes dueños de las ventas capturadas por este usuario"
                : "Usuarios que registraron ventas de este agente",
            desglose_terceros: desgloseTerceros,
            top_clientes: topClientes
        };
    }

    return {
        kpis,
        resumen_general: resumenGeneral,
        detalle_pedidos: detalleConIndice,
        detalle_usuario: detalleUsuario,
        muestra: listaPrincipal.slice(0, 15),
        total_registros: listaPrincipal.length,
        usuarios_disponibles: usuariosDisponibles
    };
}
