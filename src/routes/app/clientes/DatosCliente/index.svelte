<!--

    Este componente Svelte es parte del módulo "DatosCliente" dentro de la sección "clientes" de la aplicación.
    Se encuentra en el directorio "routes/app/clientes/DatosCliente".
    El componente es responsable de manejar y mostrar los datos del cliente.
-->

<script>
    import { onMount } from "svelte";
    import { fade, scale } from "svelte/transition";
    import { goto } from "@sapper/app";
    import SelectPaisBs5 from "../Componentes/SelectPaisBS5.svelte";
    import SelectEstadoBs5 from "../Componentes/SelectEstadoBS5.svelte";
    import SelectMunicipiosBS5 from "../Componentes/SelectMunicipiosBS5.svelte";
    import {
        postData,
        mensajes_app,
        usuario_db,
        usuarios,
        donde,
        editar_store,
    } from "../../../stores";
    // import { Cliente } from './path-to-your-model'; // Adjust the import path as necessary

    function generarAlias(name) {
        if (!name) return "";
        const words = name.trim().split(/\s+/).filter(Boolean);
        if (words.length === 0) return "";
        const firstWord = words[0];
        if (words.length === 1) return firstWord;
        const abbreviated = words.slice(1).map(w => w[0].toLowerCase() + ".").join("");
        return `${firstWord} ${abbreviated}`;
    }

    // El tipo de teléfono no existe en la DB, se codifica como prefijo dentro del mismo campo "telefono"
    const TIPOS_TELEFONO = ["Celular", "Fijo"];

    function solo_digitos(valor) {
        return (valor || "").replace(/\D/g, "").slice(0, 10);
    }

    function separar_telefono(valor) {
        const match = /^(Celular|Fijo):\s*(.*)$/i.exec(valor || "");
        if (!match) return { tipo: "Celular", numero: solo_digitos(valor) };
        const tipoEncontrado = TIPOS_TELEFONO.find(
            (t) => t.toLowerCase() === match[1].toLowerCase(),
        );
        return { tipo: tipoEncontrado || "Celular", numero: solo_digitos(match[2]) };
    }

    function componer_telefono(tipo, numero) {
        return numero ? `${tipo}: ${numero}` : "";
    }

    // Formato solo visual (simulado); lo que se guarda en telefono_numero siempre son puros dígitos
    function formatear_telefono(numero, tipo) {
        const digitos = solo_digitos(numero);
        const p1 = digitos.slice(0, 3);
        const p2 = digitos.slice(3, 6);
        const p3 = digitos.slice(6, 10);

        if (tipo === "Fijo") {
            let resultado = p1 ? `(${p1}` : "";
            if (p1.length === 3) resultado += ")";
            if (p2) resultado += ` ${p2}`;
            if (p3) resultado += `-${p3}`;
            return resultado;
        }

        let resultado = p1;
        if (p2) resultado += `-${p2}`;
        if (p3) resultado += `-${p3}`;
        return resultado;
    }

    let IdClientSelect = "";

    let cliente = {
        newData: true,
        activo: true,
        agente: {
            nombre: "",
            id: null,
            correo: "",
        },
        alias: "",
        correo: "",
        direcciones_asociadas: [],
        fecha_nacimiento: new Date(),
        fecha_creacion: new Date(),
        fecha_update: new Date(),
        fecha_desactivacion: new Date(),
        datos_fiscales: {
            razon_social: "",
            rfc: "",
            nombre: "",
            rfiscal: "",
            tipo_persona: "",
            cfdi: "",
        },
        localidad: "",
        localidad_nombre: "",
        location: {
            lat: 0,
            lng: 0,
        },
        nombre: "",
        perfil: {
            perfil: "Mayoreo",
            porcentaje: 0,
            mostrar: "0%",
        },
        plataforma: "web",
        push_token: "",
        region: "",
        telefono: "",
        uid: "",
        password: "",
        observaciones: "",
        dias_credito: 0,
    };

    function sanitizar_dias_credito(valor) {
        const num = Math.floor(Number(valor) || 0);
        return Math.max(0, Math.min(365, num));
    }

    // Detecta campos obligatorios sin llenar para resaltarlos en rojo
    function vacio_campo(valor) {
        return valor === undefined || valor === null || String(valor).trim() === "";
    }

    $: campos_incompletos = (() => {
        if ($donde !== "editar") return new Set();
        const set = new Set();
        const camposDireccion = ["calle", "numero_exterior", "colonia", "localidad_nombre", "cp", "estado", "municipio"];
        camposDireccion.forEach(c => { if (vacio_campo(direccion[c])) set.add(c); });
        if (vacio_campo(telefono_numero)) set.add("telefono");
        if (vacio_campo(cliente.datos_fiscales.rfc)) set.add("rfc");
        if (vacio_campo(cliente.datos_fiscales.tipo_persona)) set.add("tipo_persona");
        if (vacio_campo(cliente.datos_fiscales.cfdi)) set.add("cfdi");
        if (vacio_campo(cliente.datos_fiscales.rfiscal)) set.add("rfiscal");
        return set;
    })();

    $: hay_campos_incompletos = campos_incompletos.size > 0;

    let direccion = {
        calle: "",
        colonia: "",
        cp: "",
        entre_calle: "",
        estado: "",
        idEstado: "",
        localidad: "",
        localidad_nombre: "",
        municipio: "",
        idMunicipio: "",
        nombre: "",
        notas: "",
        numero_exterior: "",
        numero_interior: "",
        pais: "México",
        idPais: "",
        y_calle: "",
        tipo: "",
        rfc: "",
        cfdi: "",
        rfiscal: "",
        tipo_persona: "",
        telefono: "",
        correo: "",
    };

    let cfdiOptions = [],
        rfOptions = [],
        rfOptions2 = [],
        listaAgente = [];

    let tipo_telefono = "Celular";
    let telefono_numero = "";
    let permisos_edicion_cargando = false;
    let puede_editar_cliente = false;
    $: puede_reasignar_agente = $usuario_db.rol === "administrador";



    var tp = ["FISICA", "MORAL"];

    const perfiles_lista = [];
    for (let i = 0; i <= 50; i += 5) {
        perfiles_lista.push({ mostrar: `${i}%`, perfil: "Mayoreo", porcentaje: i });
    }
    for (let i = 51; i <= 60; i++) {
        perfiles_lista.push({ mostrar: `${i}%`, perfil: "Mayoreo", porcentaje: i });
    }
    var cfdi_pf = [
        {
            CFDI: "G01",
            DES: "Adquisición de mercancías.",
            RF_PF: [601, 603, 606, 6012, 620, 621, 622, 623, 624, 625, 626],
        },
        {
            CFDI: "G02",
            DES: "Devoluciones, descuentos o bonificaciones.",
            RF_PF: [601, 603, 606, 612, 616, 620, 621, 622, 623, 624, 625, 626],
        },
        {
            CFDI: "G03",
            DES: "Gastos en general.",
            RF_PF: [601, 603, 606, 612, 620, 621, 622, 623, 624, 625, 626],
        },
        {
            CFDI: "I01",
            DES: "Construcciones.",
            RF_PF: [601, 603, 606, 612, 620, 621, 622, 623, 624, 625, 626],
        },
        {
            CFDI: "I02",
            DES: "Mobiliario y equipo de oficina por inversiones.",
            RF_PF: [601, 603, 606, 612, 620, 621, 622, 623, 624, 625, 626],
        },
        {
            CFDI: "I03",
            DES: "Equipo de transporte.",
            RF_PF: [601, 603, 606, 612, 620, 621, 622, 623, 624, 625, 626],
        },
        {
            CFDI: "I04",
            DES: "Equipo de computo y accesorios.",
            RF_PF: [601, 603, 606, 612, 620, 621, 622, 623, 624, 625, 626],
        },
        {
            CFDI: "I05",
            DES: "Dados, troqueles, moldes, matrices y herramental.",
            RF_PF: [601, 603, 606, 612, 620, 621, 622, 623, 624, 625, 626],
        },
        {
            CFDI: "I06",
            DES: "Comunicaciones telefónicas.",
            RF_PF: [601, 603, 606, 612, 620, 621, 622, 623, 624, 625, 626],
        },
        {
            CFDI: "I07",
            DES: "Comunicaciones satelitales.",
            RF_PF: [601, 603, 606, 612, 620, 621, 622, 623, 624, 625, 626],
        },
        {
            CFDI: "I08",
            DES: "Otra maquinaria y equipo.",
            RF_PF: [601, 603, 606, 612, 620, 621, 622, 623, 624, 625, 626],
        },
        {
            CFDI: "D01",
            DES: "Honorarios médicos, dentales y gastos hospitalarios.",
            RF_PF: [605, 606, 608, 611, 612, 614, 607, 615, 625],
        },
        {
            CFDI: "D01",
            DES: "Honorarios médicos, dentales y gastos hospitalarios.",
            RF_PF: [605, 606, 608, 611, 612, 614, 607, 615, 625],
        },
        {
            CFDI: "D02",
            DES: "Gastos médicos por incapacidad o discapacidad.",
            RF_PF: [605, 606, 608, 611, 612, 614, 607, 615, 625],
        },
        {
            CFDI: "D03",
            DES: "Gastos funerales.",
            RF_PF: [605, 606, 608, 611, 612, 614, 607, 615, 625],
        },
        {
            CFDI: "D04",
            DES: "Donativos.",
            RF_PF: [605, 606, 608, 611, 612, 614, 607, 615, 625],
        },
        {
            CFDI: "D05",
            DES: "Intereses reales efectivamente pagados por créditos hipotecarios (casa habitación).",
            RF_PF: [605, 606, 608, 611, 612, 614, 607, 615, 625],
        },
        {
            CFDI: "D06",
            DES: "Aportaciones voluntarias al SAR.",
            RF_PF: [605, 606, 608, 611, 612, 614, 607, 615, 625],
        },
        {
            CFDI: "D07",
            DES: "Primas por seguros de gastos médicos.",
            RF_PF: [605, 606, 608, 611, 612, 614, 607, 615, 625],
        },
        {
            CFDI: "D08",
            DES: "Gastos de transportación escolar obligatoria.",
            RF_PF: [605, 606, 608, 611, 612, 614, 607, 615, 625],
        },
        {
            CFDI: "D09",
            DES: "Depósitos en cuentas para el ahorro, primas que tengan como base planes de pensiones.",
            RF_PF: [605, 606, 608, 611, 612, 614, 607, 615, 625],
        },
        {
            CFDI: "D10",
            DES: "Pagos por servicios educativos (colegiaturas).",
            RF_PF: [605, 606, 608, 611, 612, 614, 607, 615, 625],
        },
        {
            CFDI: "S01",
            DES: "Sin efectos fiscales.",
            RF_PF: [
                601, 603, 605, 606, 608, 610, 611, 612, 614, 616, 620, 621, 622,
                623, 624, 607, 615, 625, 626,
            ],
        },
        {
            CFDI: "CP01",
            DES: "Pagos",
            RF_PF: [
                601, 603, 605, 606, 608, 610, 611, 612, 614, 616, 620, 621, 622,
                623, 624, 607, 615, 625, 626,
            ],
        },
        { CFDI: "CN01", DES: "Nómina", RF_PF: [605] },
    ];

    var cfdi_pm = [
        {
            CFDI: "G01",
            DES: "Adquisición de mercancías.",
            RF_PM: [601, 603, 606, 612, 620, 621, 622, 623, 624, 625, 626],
        },
        {
            CFDI: "G02",
            DES: "Devoluciones, descuentos o bonificaciones.",
            RF_PM: [601, 603, 606, 612, 616, 620, 621, 622, 623, 624, 625, 626],
        },
        {
            CFDI: "G03",
            DES: "Gastos en general.",
            RF_PM: [601, 603, 606, 612, 620, 621, 622, 623, 624, 625, 626],
        },
        {
            CFDI: "I01",
            DES: "Construcciones.",
            RF_PM: [601, 603, 606, 612, 620, 621, 622, 623, 624, 625, 626],
        },
        {
            CFDI: "I02",
            DES: "Mobiliario y equipo de oficina por inversiones.",
            RF_PM: [601, 603, 606, 612, 620, 621, 622, 623, 624, 625, 626],
        },
        {
            CFDI: "I03",
            DES: "Equipo de transporte.",
            RF_PM: [601, 603, 606, 612, 620, 621, 622, 623, 624, 625, 626],
        },
        {
            CFDI: "I04",
            DES: "Equipo de computo y accesorios.",
            RF_PM: [601, 603, 606, 612, 620, 621, 622, 623, 624, 625, 626],
        },
        {
            CFDI: "I05",
            DES: "Dados, troqueles, moldes, matrices y herramental.",
            RF_PM: [601, 603, 606, 612, 620, 621, 622, 623, 624, 625, 626],
        },
        {
            CFDI: "I06",
            DES: "Comunicaciones telefónicas.",
            RF_PM: [601, 603, 606, 612, 620, 621, 622, 623, 624, 625, 626],
        },
        {
            CFDI: "I07",
            DES: "Comunicaciones satelitales.",
            RF_PM: [601, 603, 606, 612, 620, 621, 622, 623, 624, 625, 626],
        },
        {
            CFDI: "I08",
            DES: "Otra maquinaria y equipo.",
            RF_PM: [601, 603, 606, 612, 620, 621, 622, 623, 624, 625, 626],
        },
        {
            CFDI: "S01",
            DES: "Sin efectos fiscales.",
            RF_PM: [
                601, 603, 605, 606, 608, 610, 611, 612, 614, 616, 620, 621, 622,
                623, 624, 607, 615, 625, 626,
            ],
        },
        {
            CFDI: "CP01",
            DES: "Pagos",
            RF_PM: [
                601, 603, 605, 606, 608, 610, 611, 612, 614, 616, 620, 621, 622,
                623, 624, 607, 615, 625, 626,
            ],
        },
    ];

    var rf = [
        { CLAVE: "601", DES: "General de Ley Personas Morales" },
        { CLAVE: "603", DES: "Personas Morales con Fines no Lucrativos" },
        {
            CLAVE: "605",
            DES: "Sueldos y Salarios e Ingresos Asimilados a Salarios",
        },
        { CLAVE: "606", DES: "Arrendamiento" },
        { CLAVE: "607", DES: "Régimen de Enajenación o Adquisición de Bienes" },
        { CLAVE: "608", DES: "Demás ingresos" },
        { CLAVE: "609", DES: "Consolidación" },
        {
            CLAVE: "610",
            DES: "Residentes en el Extranjero sin Establecimiento Permanente en México",
        },
        { CLAVE: "611", DES: "Ingresos por Dividendos (socios y accionistas)" },
        {
            CLAVE: "612",
            DES: "Personas Físicas con Actividades Empresariales y Profesionales",
        },
        { CLAVE: "614", DES: "Ingresos por intereses" },
        {
            CLAVE: "615",
            DES: "Régimen de los ingresos por obtención de premios",
        },
        { CLAVE: "616", DES: "Sin obligaciones fiscales" },
        {
            CLAVE: "620",
            DES: "Sociedades Cooperativas de Producción que optan por diferir sus ingresos",
        },
        { CLAVE: "621", DES: "Incorporación Fiscal" },
        {
            CLAVE: "622",
            DES: "Actividades Agrícolas, Ganaderas, Silvícolas y Pesqueras",
        },
        { CLAVE: "623", DES: "Opcional para Grupos de Sociedades" },
        { CLAVE: "624", DES: "Coordinados" },
        {
            CLAVE: "625",
            DES: "Régimen de las Actividades Empresariales con ingresos a través de Plataformas Tecnológicas",
        },
        { CLAVE: "626", DES: "Régimen Simplificado de Confianza" },
        { CLAVE: "628", DES: "Hidrocarburos" },
        {
            CLAVE: "629",
            DES: "De los Regímenes Fiscales Preferentes y de las Empresas Multinacionales",
        },
        { CLAVE: "630", DES: "Enajenación de acciones en bolsa de valores" },
    ];

    onMount(() => {
        if ($usuario_db.rol === "administrador") {
            DatosAgenteSelect();
        }

        const forms = document.querySelectorAll(".needs-validation");

        Array.prototype.slice.call(forms).forEach((form) => {
            form.addEventListener(
                "submit",
                (event) => {
                    if (!form.checkValidity()) {
                        event.preventDefault();
                        event.stopPropagation();
                    }

                    form.classList.add("was-validated");
                },
                false,
            );
        });

        // console.log("asdawdawe", $editar_store.cliente);
        // console.log("-------", $donde);
        if ($donde === "editar") {
            asignarDatosClienteSelecto();
            IdClientSelect = $editar_store.cliente._id;
            // Mantener el formulario bloqueado hasta confirmar autorización con el servidor.
            consultarPermisosEdicion();
        } else if (["vendedor", "marketing", "ComercioExterior", "gerente"].includes($usuario_db.rol)) {
            cliente.agente = {
                id: $usuario_db._id,
                nombre: $usuario_db.nombre,
                correo: $usuario_db.correo
            };
        }
    });

    async function consultarPermisosEdicion() {
        permisos_edicion_cargando = true;
        try {
            const respuesta = await postData("app/clientes/permisos_edicion", {
                cliente_id: IdClientSelect
            });
            puede_editar_cliente = respuesta.ok && respuesta.puede_editar;
            if (!puede_editar_cliente) {
                $mensajes_app.push({
                    tipo: "error",
                    mensaje: respuesta.mensaje || "No tienes permiso para editar este cliente."
                });
                $mensajes_app = $mensajes_app;
            }
        } catch (err) {
            console.error("No se pudieron validar permisos de edición:", err);
            puede_editar_cliente = false;
        } finally {
            permisos_edicion_cargando = false;
        }
    }

    $: cliente.alias = generarAlias(cliente.nombre);

    $: cliente.telefono = componer_telefono(tipo_telefono, telefono_numero);

    $: if (listaAgente.length > 0) {
        // console.log("Lista de agentes no está vacía", listaAgente);
        if ($donde === "editar") {
            // console.log("555555555");
            let clientSelect = cliente;
            // cliente.agente.id = clientSelect.agente.id;
            // cliente.agente.nombre = clientSelect.agente.nombre;
            // cliente.agente.correo = clientSelect.agente.correo;
            const idSeleccionado = clientSelect.agente.id;
            const agenteSeleccionado = listaAgente.find(
                (item) => item._id === idSeleccionado,
            );

            if (agenteSeleccionado) {
                cliente.agente.id = agenteSeleccionado._id;
                cliente.agente.nombre = agenteSeleccionado.nombre;
            }
        } else if (cliente.agente.id === "") {
            // Registro nuevo: preseleccionar al usuario logueado como agente
            const agenteLogueado = listaAgente.find(
                (item) => item._id === $usuario_db._id,
            );

            if (agenteLogueado) {
                cliente.agente.id = agenteLogueado._id;
                cliente.agente.nombre = agenteLogueado.nombre;
                cliente.agente.correo = agenteLogueado.correo;
            }
        }
    }

    $: if (cliente.datos_fiscales.tipo_persona != "") {
        if ($donde === "editar") {
            updateCfdiOptions();
            updateRfisOptions();
        }
    }

    // $: if (direccion.idPais != "") {
    //     console.log("pais", direccion.pais);
    // }

    let visibleModalSat = false;
    let datosSatExtraidos = null;
    let comparativaSat = [];

    function generarComparativaSat(info) {
        const lista = [
            { label: "RFC", actual: cliente.datos_fiscales.rfc || "", nuevo: info.rfc || "", key: "rfc", grupo: "fiscal" },
            { label: "Tipo de Persona", actual: cliente.datos_fiscales.tipo_persona || "", nuevo: info.tipoPersona || "", key: "tipoPersona", grupo: "fiscal" },
            { label: "Código Postal (C.P.)", actual: direccion.cp || "", nuevo: info.cp || "", key: "cp", grupo: "direccion" },
            { label: "Calle", actual: direccion.calle || "", nuevo: info.calle || "", key: "calle", grupo: "direccion" },
            { label: "N° Exterior", actual: direccion.numero_exterior || "", nuevo: info.numeroExterior || "", key: "numeroExterior", grupo: "direccion" },
            { label: "N° Interior", actual: direccion.numero_interior || "", nuevo: info.numeroInterior || "", key: "numeroInterior", grupo: "direccion" },
            { label: "Colonia", actual: direccion.colonia || "", nuevo: info.colonia || "", key: "colonia", grupo: "direccion" },
            { label: "Localidad", actual: direccion.localidad_nombre || "", nuevo: info.localidad || "", key: "localidad", grupo: "direccion" },
            { label: "Estado", actual: direccion.estado || "", nuevo: info.estado || "", key: "estado", grupo: "direccion" },
            { label: "Municipio", actual: direccion.municipio || "", nuevo: info.municipio || "", key: "municipio", grupo: "direccion" },
            { label: "Entre Calle", actual: direccion.entre_calle || "", nuevo: info.entreCalle || "", key: "entreCalle", grupo: "direccion" },
            { label: "Y Calle", actual: direccion.y_calle || "", nuevo: info.yCalle || "", key: "yCalle", grupo: "direccion" }
        ];

        comparativaSat = lista.map(item => {
            const actClean = (item.actual || "").toString().trim();
            const nueClean = (item.nuevo || "").toString().trim();
            let estadoCambio = "igual";

            if (!actClean && nueClean) {
                estadoCambio = "nuevo";
            } else if (actClean && nueClean && actClean.toUpperCase() !== nueClean.toUpperCase()) {
                estadoCambio = "diferente";
            }
            return {
                ...item,
                estadoCambio
            };
        });
    }

    function aplicarSatReemplazarTodo() {
        if (!datosSatExtraidos) return;
        const info = datosSatExtraidos;

        if (info.rfc) cliente.datos_fiscales.rfc = info.rfc;
        if (info.tipoPersona) cliente.datos_fiscales.tipo_persona = info.tipoPersona;

        if (info.cp) direccion.cp = info.cp;
        if (info.calle) direccion.calle = info.calle;
        if (info.numeroExterior) direccion.numero_exterior = info.numeroExterior;
        if (info.numeroInterior) direccion.numero_interior = info.numeroInterior;
        if (info.colonia) direccion.colonia = info.colonia;
        if (info.localidad) direccion.localidad_nombre = info.localidad;
        if (info.entreCalle) direccion.entre_calle = info.entreCalle;
        if (info.yCalle) direccion.y_calle = info.yCalle;

        if (info.idPais) {
            direccion.idPais = info.idPais;
            direccion.pais = info.pais;
        }
        if (info.idEstado) {
            direccion.idEstado = info.idEstado;
            direccion.estado = info.estado;
        }
        if (info.idMunicipio) {
            direccion.idMunicipio = info.idMunicipio;
            direccion.municipio = info.municipio;
        }

        updateCfdiOptions();
        visibleModalSat = false;

        $mensajes_app.push({
            tipo: "exito",
            mensaje: "Se reemplazaron todos los datos con la Constancia SAT",
        });
        $mensajes_app = $mensajes_app;
    }

    function aplicarSatSoloCompletarFaltantes() {
        if (!datosSatExtraidos) return;
        const info = datosSatExtraidos;

        if (!cliente.datos_fiscales.rfc && info.rfc) cliente.datos_fiscales.rfc = info.rfc;
        if (!cliente.datos_fiscales.tipo_persona && info.tipoPersona) cliente.datos_fiscales.tipo_persona = info.tipoPersona;

        if (!direccion.cp && info.cp) direccion.cp = info.cp;
        if (!direccion.calle && info.calle) direccion.calle = info.calle;
        if (!direccion.numero_exterior && info.numeroExterior) direccion.numero_exterior = info.numeroExterior;
        if (!direccion.numero_interior && info.numeroInterior) direccion.numero_interior = info.numeroInterior;
        if (!direccion.colonia && info.colonia) direccion.colonia = info.colonia;
        if (!direccion.localidad_nombre && info.localidad) direccion.localidad_nombre = info.localidad;
        if (!direccion.entre_calle && info.entreCalle) direccion.entre_calle = info.entreCalle;
        if (!direccion.y_calle && info.yCalle) direccion.y_calle = info.yCalle;

        if (!direccion.estado && info.idEstado) {
            direccion.idEstado = info.idEstado;
            direccion.estado = info.estado;
        }
        if (!direccion.municipio && info.idMunicipio) {
            direccion.idMunicipio = info.idMunicipio;
            direccion.municipio = info.municipio;
        }
        if (!direccion.pais && info.idPais) {
            direccion.idPais = info.idPais;
            direccion.pais = info.pais;
        }

        updateCfdiOptions();
        visibleModalSat = false;

        $mensajes_app.push({
            tipo: "exito",
            mensaje: "Se conservaron los datos registrados y se agregaron únicamente los datos faltantes",
        });
        $mensajes_app = $mensajes_app;
    }

    function aplicarSatSoloDatosFiscales() {
        if (!datosSatExtraidos) return;
        const info = datosSatExtraidos;

        if (info.rfc) cliente.datos_fiscales.rfc = info.rfc;
        if (info.tipoPersona) cliente.datos_fiscales.tipo_persona = info.tipoPersona;

        updateCfdiOptions();
        visibleModalSat = false;

        $mensajes_app.push({
            tipo: "exito",
            mensaje: "Se actualizaron únicamente los datos fiscales (RFC y Tipo de Persona)",
        });
        $mensajes_app = $mensajes_app;
    }

    async function handleSatPdfUpload(event) {
        const file = event.target.files[0];
        if (!file) return;

        // Validar tipo de archivo
        if (file.type !== "application/pdf") {
            $mensajes_app.push({
                tipo: "error",
                mensaje: "El archivo seleccionado debe ser un PDF",
            });
            $mensajes_app = $mensajes_app;
            return;
        }

        const reader = new FileReader();
        reader.onload = async () => {
            const pdfBase64 = reader.result;
            $mensajes_app.push({
                tipo: "info",
                mensaje: "Procesando Constancia SAT...",
            });
            $mensajes_app = $mensajes_app;

            postData("app/clientes/DatosCliente/parse_sat_pdf", { pdfBase64 })
                .then(async (res) => {
                    if (res.ok && res.data) {
                        datosSatExtraidos = res.data;
                        generarComparativaSat(datosSatExtraidos);
                        visibleModalSat = true;
                        event.target.value = "";
                    } else {
                        $mensajes_app.push({
                            tipo: "error",
                            mensaje: res.mensaje || "No se pudieron extraer datos del PDF",
                        });
                        $mensajes_app = $mensajes_app;
                    }
                })
                .catch((err) => {
                    console.error("Error al procesar PDF:", err);
                    $mensajes_app.push({
                        tipo: "error",
                        mensaje: "Error de conexión al procesar el archivo PDF",
                    });
                    $mensajes_app = $mensajes_app;
                });
        };
        reader.readAsDataURL(file);
    }

    function DatosAgenteSelect() {
        postData("app/usuarios/lista_de_usuarios", { todos: true })
            .then((res) => {
                if (res.ok) {
                    $usuarios.lista = res.lista;
                    $usuarios.lista_actualizada = new Date(); //  cuando se actualizo la lista completa por ultima vez
                    $usuarios = $usuarios;
                    listaAgente = res.lista || [];
                }
            })
            .catch((err) => {
                console.log(err);
            });
    }

    function updateCfdiOptions() {
        if ($donde != "editar") {
            cliente.datos_fiscales.cfdi = "";
            cliente.datos_fiscales.rfiscal = "";
        }

        if (cliente.datos_fiscales.tipo_persona === "FISICA") {
            cfdiOptions = cfdi_pf.map((item) => ({
                value: item.CFDI,
                label: `${item.CFDI} - ${item.DES}`,
            }));
        } else {
            cfdiOptions = cfdi_pm.map((item) => ({
                value: item.CFDI,
                label: `${item.CFDI} - ${item.DES}`,
            }));
        }
    }

    function updateRfisOptions() {
        if (
            !cliente.datos_fiscales.cfdi == "" &&
            cliente.datos_fiscales.tipo_persona == "MORAL"
        ) {
            const currentCfdi = cfdi_pm.find(
                (item) => item.CFDI === cliente.datos_fiscales.cfdi,
            );
            if (currentCfdi) {
                rfOptions2 = rf.filter((item) =>
                    currentCfdi.RF_PM.includes(Number(item.CLAVE)),
                );
                rfOptions = rfOptions2.map((item) => ({
                    value: item.CLAVE,
                    label: `${item.CLAVE} - ${item.DES}`,
                }));
            }
        }
        if (
            !cliente.datos_fiscales.cfdi == "" &&
            cliente.datos_fiscales.tipo_persona == "FISICA"
        ) {
            const currentCfdi = cfdi_pf.find(
                (item) => item.CFDI === cliente.datos_fiscales.cfdi,
            );
            if (currentCfdi) {
                rfOptions2 = rf.filter((item) =>
                    currentCfdi.RF_PF.includes(Number(item.CLAVE)),
                );
                rfOptions = rfOptions2.map((item) => ({
                    value: item.CLAVE,
                    label: `${item.CLAVE} - ${item.DES}`,
                }));
            }
        }
    }

    function AsignarIdPais(id, nombre) {
        direccion.idPais = id;
        direccion.pais = nombre;
        direccion.estado = "";
        direccion.idEstado = "";
        direccion.municipio = "";
        // console.log(id, "ddddddd", nombre);
    }

    function actualizarAgente(event) {
        // console.log("agenteEntro");
        const idSeleccionado = event.target.value;
        const agenteSeleccionado = listaAgente.find(
            (item) => item._id === idSeleccionado,
        );

        // console.log("][][][][", agenteSeleccionado);

        if (agenteSeleccionado) {
            // console.log("agenteAsignar");
            cliente.agente.id = agenteSeleccionado._id;
            cliente.agente.nombre = agenteSeleccionado.nombre;
            cliente.agente.correo = agenteSeleccionado.correo;
        } else {
            cliente.agente.id = null;
            cliente.agente.nombre = "";
            cliente.agente.correo = "";
        }

        // console.log(cliente.agente);
    }

    function AsignarIdEstado(id, nombre) {
        direccion.idEstado = id;
        direccion.estado = nombre;
        direccion.municipio = "";
        // console.log(nombre, "esId", id);
    }

    function AsignarMunicipio(id, nombre) {
        direccion.idMunicipio = id;
        direccion.municipio = nombre;
        // console.log(id, "eadqw", nombre);
    }

    async function handleSubmit(event) {
        // Handle form submission

        if ($donde === "editar") {
            if (!puede_editar_cliente) {
                $mensajes_app.push({ tipo: "error", mensaje: "No tienes permiso para editar este cliente." });
                $mensajes_app = $mensajes_app;
                return;
            }
            await EditarClienteSelecto();
        }

        // console.log("dddonde", $donde);
        // console.log(cliente);
        // console.log(direccion);
        if (event.target.checkValidity()) {
            cliente.dias_credito = sanitizar_dias_credito(cliente.dias_credito);
            if ($editar_store && $editar_store.cliente) {
                $editar_store.cliente.dias_credito = cliente.dias_credito;
            }
            // console.log("envio");
            return new Promise((resolve, reject) => {
                // console.log("Enviar data");
                postData("app/clientes/DatosCliente/Guardado_Edicion_Cliente", {
                    cliente: cliente,
                    direccion: direccion,
                    accion: $donde,
                    IdClientSelect: IdClientSelect,
                    cliMod: $editar_store.cliente,
                }).then((res) => {
                    // console.log($donde, "*********");
                    if (res.ok) {
                        $mensajes_app.push({
                            tipo: "exito",
                            mensaje: res.mensaje,
                        });
                        $mensajes_app = $mensajes_app;
                        resolve(res.ok);
                        goto("app/clientes");
                    } else {
                        $mensajes_app.push({
                            tipo: "error",
                            mensaje: res.mensaje,
                        });
                        $mensajes_app = $mensajes_app;
                        resolve(res.ok);
                    }
                });
            });
            // envio();
        } else {
            // reportValidity resalta en rojo el campo visible inválido y hace scroll hacia él
            event.target.reportValidity();
            $mensajes_app.push({
                tipo: "error",
                mensaje: "Revisa los campos marcados en rojo, faltan datos obligatorios para guardar",
            });
            $mensajes_app = $mensajes_app;
        }
    }

    function asignarDatosClienteSelecto() {
        let clientSelect = $editar_store.cliente || {};
        let direcciones = clientSelect.direcciones_asociadas || [];
        let direccionCliSelect = direcciones[0] || {};

        direccion.calle = direccionCliSelect.calle || "";
        direccion.colonia = direccionCliSelect.colonia || "";
        direccion.cp = direccionCliSelect.cp || "";
        direccion.entre_calle = direccionCliSelect.entre_calle || "";
        direccion.estado = direccionCliSelect.estado || "";
        direccion.idEstado = direccionCliSelect.idEstado || "";
        direccion.localidad = direccionCliSelect.localidad || "";
        direccion.localidad_nombre = direccionCliSelect.localidad_nombre || "";
        direccion.municipio = direccionCliSelect.municipio || "";
        direccion.idMunicipio = direccionCliSelect.idMunicipio || "";
        direccion.nombre = direccionCliSelect.nombre || "";
        direccion.notas = direccionCliSelect.notas || "";
        direccion.numero_exterior = direccionCliSelect.numero_exterior || "";
        direccion.numero_interior = direccionCliSelect.numero_interior || "";
        direccion.pais = direccionCliSelect.pais || "México";
        direccion.idPais = direccionCliSelect.idPais || "";
        direccion.y_calle = direccionCliSelect.y_calle || "";
        direccion.tipo = direccionCliSelect.tipo || "";
        direccion.rfc = direccionCliSelect.rfc || "";
        direccion.cfdi = direccionCliSelect.cfdi || "";
        direccion.rfiscal = direccionCliSelect.rfiscal || "";
        direccion.tipo_persona = direccionCliSelect.tipo_persona || "";
        direccion.telefono = direccionCliSelect.telefono || "";
        direccion.correo = direccionCliSelect.correo || "";
        direccion.predeterminada = direccionCliSelect.predeterminada || false;

        cliente.nombre = clientSelect.nombre || "";
        cliente.alias = clientSelect.alias || "";
        cliente.correo = clientSelect.correo || "";
        cliente.direcciones_asociadas = direcciones;

        if (clientSelect.fecha_nacimiento) {
            try {
                cliente.fecha_nacimiento = new Date(clientSelect.fecha_nacimiento)
                    .toISOString()
                    .split("T")[0];
            } catch (e) {
                cliente.fecha_nacimiento = "";
            }
        } else {
            cliente.fecha_nacimiento = "";
        }

        cliente.fecha_creacion = clientSelect.fecha_creacion ? new Date(clientSelect.fecha_creacion) : new Date();
        cliente.fecha_update = clientSelect.fecha_update ? new Date(clientSelect.fecha_update) : new Date();
        
        if (clientSelect.fecha_desactivacion) {
            try {
                cliente.fecha_desactivacion = new Date(clientSelect.fecha_desactivacion);
            } catch (e) {
                cliente.fecha_desactivacion = new Date();
            }
        } else {
            cliente.fecha_desactivacion = new Date();
        }

        let df = clientSelect.datos_fiscales || {};
        cliente.datos_fiscales.razon_social = df.razon_social || "";
        cliente.datos_fiscales.rfc = df.rfc || "";
        cliente.datos_fiscales.nombre = df.nombre || "";
        cliente.datos_fiscales.rfiscal = df.rfiscal || "";
        cliente.datos_fiscales.tipo_persona = df.tipo_persona || "";
        cliente.datos_fiscales.cfdi = df.cfdi || "";

        cliente.localidad = clientSelect.localidad || "";
        cliente.localidad_nombre = clientSelect.localidad_nombre || "";

        let loc = clientSelect.location || {};
        cliente.location.lat = loc.lat || 0;
        cliente.location.lng = loc.lng || 0;

        let perf = clientSelect.perfil || {};
        cliente.perfil.perfil = perf.perfil || "Mayoreo";
        cliente.perfil.porcentaje = perf.porcentaje !== undefined ? perf.porcentaje : 0;
        cliente.perfil.mostrar = perf.mostrar || `${cliente.perfil.porcentaje}%`;

        cliente.plataforma = clientSelect.plataforma || "web";
        cliente.push_token = clientSelect.push_token || "";
        cliente.region = clientSelect.region || "";
        cliente.telefono = clientSelect.telefono || direccionCliSelect.telefono || "";
        ({ tipo: tipo_telefono, numero: telefono_numero } = separar_telefono(cliente.telefono));
        cliente.uid = clientSelect.uid || "";
        cliente.password = clientSelect.password || "";
        cliente.observaciones = clientSelect.observaciones || "";
        cliente.dias_credito = sanitizar_dias_credito(clientSelect.dias_credito);

        let ag = clientSelect.agente || {};
        cliente.agente.id = ag.id || null;
        cliente.agente.nombre = ag.nombre || "";
        cliente.agente.correo = ag.correo || "";
    }

    async function EditarClienteSelecto() {
        $editar_store.cliente.newData = true;
        $editar_store.cliente.nombre = cliente.nombre;
        $editar_store.cliente.alias = cliente.alias;
        $editar_store.cliente.telefono = cliente.telefono;
        $editar_store.cliente.correo = cliente.correo;
        $editar_store.cliente.fecha_nacimiento = cliente.fecha_nacimiento;
        $editar_store.cliente.region = cliente.region;
        $editar_store.cliente.perfil.perfil = cliente.perfil.perfil || "Mayoreo";
        $editar_store.cliente.perfil.porcentaje = cliente.perfil.porcentaje !== undefined ? cliente.perfil.porcentaje : 0;
        $editar_store.cliente.perfil.mostrar = cliente.perfil.mostrar || `${cliente.perfil.porcentaje}%`;
        $editar_store.cliente.observaciones = cliente.observaciones;
        $editar_store.cliente.dias_credito = sanitizar_dias_credito(cliente.dias_credito);
        $editar_store.cliente.datos_fiscales.rfc = cliente.datos_fiscales.rfc;
        $editar_store.cliente.datos_fiscales.tipo_persona =
            cliente.datos_fiscales.tipo_persona;
        $editar_store.cliente.datos_fiscales.cfdi = cliente.datos_fiscales.cfdi;
        $editar_store.cliente.datos_fiscales.rfiscal =
            cliente.datos_fiscales.rfiscal;
        $editar_store.cliente.direcciones_asociadas[0] = {
            calle: direccion.calle,
            colonia: direccion.colonia,
            cp: direccion.cp,
            entre_calle: direccion.entre_calle,
            estado: direccion.estado,
            idEstado: direccion.idEstado,
            localidad: direccion.localidad,
            localidad_nombre: direccion.localidad_nombre,
            municipio: direccion.municipio,
            idMunicipio: direccion.idMunicipio,
            nombre: direccion.nombre,
            notas: direccion.notas,
            numero_exterior: direccion.numero_exterior,
            numero_interior: direccion.numero_interior,
            pais: direccion.pais,
            idPais: direccion.idPais,
            y_calle: direccion.y_calle,
            tipo: direccion.tipo,
            rfc: cliente.datos_fiscales.rfc,
            cfdi: cliente.datos_fiscales.cfdi,
            rfiscal: cliente.datos_fiscales.rfiscal,
            tipo_persona: cliente.datos_fiscales.tipo_persona,
            telefono: cliente.telefono,
            correo: direccion.correo,
            predeterminada: direccion.predeterminada,
        };

        if (puede_reasignar_agente) {
            $editar_store.cliente.agente.id = cliente.agente.id;
            $editar_store.cliente.agente.nombre = cliente.agente.nombre;
        }
    }

    // Example starter JavaScript for disabling form submissions if there are invalid fields
</script>

<link
    href="https://cdn.jsdelivr.net/npm/bootstrap@5.0.2/dist/css/bootstrap.min.css"
    rel="stylesheet"
    integrity="sha384-EVSTQN3/azprG1Anm3QDgpJLIm9Nao0Yz1ztcQTwFspd3yD65VohhpuuCOmLASjC"
    crossorigin="anonymous"
/>

<div class="form-container">
    {#if $donde === "editar"}
        <h2>Editar Cliente</h2>
    {:else}
        <h2>Registro de Cliente</h2>
    {/if}
    {#if $donde === "editar" && permisos_edicion_cargando}
        <p>Verificando permisos para editar este cliente...</p>
    {:else if $donde === "editar" && !puede_editar_cliente}
        <div class="alert alert-danger" role="alert">
            No tienes permiso para editar este cliente.
            <button type="button" class="btn btn-link" on:click={() => goto("app/clientes")}>Volver a clientes</button>
        </div>
    {:else}
    <form
        on:submit|preventDefault={handleSubmit}
        class="row g-3 needs-validation"
        novalidate
    >
        <div class="col-md-4">
            <div class="form-floating mb-3">
                <input
                    type="text"
                    class="form-control"
                    bind:value={cliente.nombre}
                    id="inputNombre"
                    required
                />
                <label for="inputNombre" class="form-label">Nombre</label>
                <div class="valid-feedback">¡Se ve bien!</div>
            </div>
        </div>
        <div class="col-md-4">
            <div class="form-floating mb-3">
                <input
                    type="text"
                    class="form-control"
                    bind:value={cliente.alias}
                    id="inputAlias"
                    required
                    readonly
                />
                <label for="inputAlias">Alias</label>
                <div class="valid-feedback">¡Se ve bien!</div>
            </div>
        </div>
        <div class="col-md-2">
            <div class="form-floating">
                <select
                    class="form-select"
                    id="inputTipoTelefono"
                    aria-label="Tipo de telefono"
                    bind:value={tipo_telefono}
                >
                    {#each TIPOS_TELEFONO as item}
                        <option value={item}>{item}</option>
                    {/each}
                </select>
                <label for="inputTipoTelefono" class="form-label">Tipo</label>
            </div>
        </div>
        <div class="col-md-2">
            <div class="form-floating mb-3">
                <input
                    type="text"
                    class="form-control {campos_incompletos.has('telefono') ? 'campo_incompleto' : ''}"
                    value={formatear_telefono(telefono_numero, tipo_telefono)}
                    on:input={(event) => {
                        telefono_numero = solo_digitos(event.target.value);
                    }}
                    id="inputTelefono"
                />
                <label for="inputTelefono" class="form-label">Telefono</label>
                <div class="valid-feedback">¡Se ve bien!</div>
            </div>
        </div>
        <!-- Correo y Contraseña ya no se usan -->
        <!--
        <div class="col-md-6">
            <div class="form-floating mb-3">
                <input
                    type="email"
                    class="form-control"
                    bind:value={cliente.correo}
                    id="inputCorreo"
                />
                <label for="inputCorreo" class="form-label">Correo</label>
                <div class="valid-feedback">¡Se ve bien!</div>
            </div>
        </div>
        <div class="col-md-6">
            {#if $donde != "editar"}
                <div class="form-floating mb-3">
                    <input
                        type="password"
                        class="form-control"
                        bind:value={cliente.password}
                        id="inputContra"
                        aria-describedby="passwordHelpBlock"
                    />
                    <label for="inputContra" class="form-label"
                        >Contraseña</label
                    >
                    <div class="valid-feedback">¡Se ve bien!</div>
                </div>
            {/if}
        </div>
        -->
        <!-- Cumpleaños y Región ocultos (formulario simplificado), se mantienen en el modelo -->
        <div class="col-md-3 d-none">
            <div class="form-floating mb-3">
                <input
                    type="date"
                    class="form-control"
                    bind:value={cliente.fecha_nacimiento}
                    id="inputCumple"
                />
                <label for="inputCumple" class="form-label">Cumpleaños</label>
                <div class="valid-feedback">¡Se ve bien!</div>
            </div>
        </div>
        <div class="col-md-3 d-none">
            <div class="form-floating">
                <select
                    class="form-select"
                    id="floatingSelectRegion"
                    aria-label="Floating label select example"
                    bind:value={cliente.region}
                >
                    <option value="" selected>Seleccione una Region</option>
                    <option value="Noroeste">Noroeste</option>
                    <option value="Noreste">Noreste</option>
                    <option value="Occidente Bajío">Occidente Bajío</option>
                    <option value="Centro">Centro</option>
                    <option value="Sureste">Sureste</option>
                </select>
                <label for="floatingSelect">Region</label>
            </div>
        </div>
        <div class="col-md-3">
            <div class="form-floating">
                <select
                    class="form-select"
                    id="floatingPerfil"
                    aria-label="Floating label select example"
                    required
                    bind:value={cliente.perfil.porcentaje}
                    on:change={(event) => {
                        const pct = Number(event.target.value);
                        cliente.perfil.porcentaje = pct;
                        cliente.perfil.perfil = "Mayoreo";
                        cliente.perfil.mostrar = `${pct}%`;
                    }}
                >
                    <option value="" selected>Seleccione un Descuento</option>
                    {#each perfiles_lista as item}
                        <option value={item.porcentaje}>{item.mostrar}</option>
                    {/each}
                </select>
                <label for="floatingPerfil">Descuento</label>
            </div>
        </div>
        {#if puede_reasignar_agente}
            <div class="col-md-3">
                <div class="form-floating">
                    <select
                        class="form-select"
                        id="floatingAgente"
                        aria-label="Floating label select example"
                        bind:value={cliente.agente.id}
                        on:change={actualizarAgente}
                    >
                        <option value="" selected>Seleccione un Agente</option>
                        {#each listaAgente as item}
                            <option value={item._id}>{item.nombre || item.usuario}</option>
                        {/each}
                    </select>
                    <label for="floatingSelect">Agente</label>
                </div>
            </div>
        {:else}
            <div class="col-md-3">
                <label class="form-label">Agente asignado</label>
                <div class="form-control-plaintext">
                    {cliente.agente.nombre || "Se asignará al usuario actual"}
                </div>
            </div>
        {/if}
        <div class="col-md-9">
            <div class="form-floating">
                <input
                    type="text"
                    class="form-control"
                    id="floatingInputObservaciones"
                    bind:value={cliente.observaciones}
                />
                <label for="floatingInputGrid">Observaciones</label>
            </div>
        </div>
        <div class="col-md-3">
            <div class="form-floating">
                <input
                    type="number"
                    min="0"
                    max="365"
                    step="1"
                    class="form-control"
                    id="floatingInputDiasCredito"
                    bind:value={cliente.dias_credito}
                />
                <label for="floatingInputDiasCredito">Días de crédito (PPD)</label>
            </div>
        </div>
        <hr />
        <!-- Ya no se gestiona la dirección por tipo; los datos fiscales se piden siempre y son opcionales -->
        <div class="col-md-3 d-none">
            <div class="form-floating">
                <select
                    class="form-select"
                    id="floatingSelectRegion"
                    aria-label="Floating label select example"
                    bind:value={direccion.tipo}
                >
                    <option value="" selected>Tipo de direccion</option>
                    <option value="Envio">Envio</option>
                    <option value="Envio/Facturacion">Envio/Facturacion</option>
                    <option value="Facturacion">Facturacion</option>
                </select>
                <label for="floatingSelect">Tipo de direccion</label>
            </div>
        </div>
            <div class="col-md-3">
                <div class="d-flex align-items-center mb-3">
                    <input
                        type="file"
                        id="satPdfInput"
                        accept=".pdf"
                        on:change={handleSatPdfUpload}
                        style="display: none;"
                    />
                    <button
                        type="button"
                        class="btn btn-primary w-100"
                        style="height: 58px;"
                        on:click={() => document.getElementById('satPdfInput').click()}
                    >
                        Cargar Constancia SAT
                    </button>
                </div>
            </div>
            <div class="col-md-3">
                <div class="form-floating mb-3">
                    <input
                        type="text"
                        class="form-control {campos_incompletos.has('rfc') ? 'campo_incompleto' : ''}"
                        id="floatingInput"
                        bind:value={cliente.datos_fiscales.rfc}
                    />
                    <label for="floatingInput">RFC</label>
                </div>
            </div>
            <div class="col-md-2">
                <div class="form-floating">
                    <select
                        class="form-select {campos_incompletos.has('tipo_persona') ? 'campo_incompleto' : ''}"
                        id="floatingSelectRegion"
                        aria-label="Floating label select example"
                        bind:value={cliente.datos_fiscales.tipo_persona}
                        on:change={updateCfdiOptions}
                    >
                        <option value="" selected>Tipo de Persona</option>
                        {#each tp as item}
                            <option value={item}>{item}</option>
                        {/each}
                    </select>
                    <label for="floatingSelect">Tipo de Persona</label>
                </div>
            </div>
            <div class="col-md-2">
                <div class="form-floating">
                    <select
                        class="form-select {campos_incompletos.has('cfdi') ? 'campo_incompleto' : ''}"
                        id="floatingSelectRegion"
                        aria-label="Floating label select example"
                        disabled={cfdiOptions.length === 0 ||
                            cliente.tipo_persona === ""}
                        bind:value={cliente.datos_fiscales.cfdi}
                        on:change={updateRfisOptions}
                    >
                        <option value="" selected>Uso del CFDI</option>
                        {#if cfdiOptions.length != 0}
                            {#each cfdiOptions as item}
                                <option value={item.value}>{item.label}</option>
                            {/each}
                        {/if}
                    </select>
                    <label for="floatingSelect">Uso del CFDI</label>
                </div>
            </div>
            <div class="col-md-2">
                <div class="form-floating">
                    <select
                        class="form-select {campos_incompletos.has('rfiscal') ? 'campo_incompleto' : ''}"
                        id="floatingSelectRegion"
                        aria-label="Floating label select example"
                        disabled={rfOptions.length === 0 || cliente.cfdi === ""}
                        bind:value={cliente.datos_fiscales.rfiscal}
                    >
                        <option value="" selected>Regimen Fiscal</option>
                        {#each rfOptions as item}
                            <option value={item.value}>{item.label}</option>
                        {/each}
                    </select>
                    <label for="floatingSelect">Regimen Fiscal</label>
                </div>
            </div>
        <hr />
        <!-- País oculto y fijo en México; Estado/Municipio funcionan por nombre de país sin necesitar el id -->
        <div class="d-none">
            <SelectPaisBs5
                bind:donde={$donde}
                bind:pais={direccion.pais}
                bind:idPais={direccion.idPais}
                on:pais_cambio={(event) =>
                    AsignarIdPais(event.detail.id, event.detail.nombre)}
                size="col-md-4"
            />
        </div>
        <SelectEstadoBs5
            bind:donde={$donde}
            bind:Pais={direccion.pais}
            bind:estado={direccion.estado}
            bind:IdPais={direccion.idPais}
            on:estado_cambio={(event) =>
                AsignarIdEstado(event.detail.id, event.detail.nombre)}
            size="col-md-4"
        />
        <SelectMunicipiosBS5
            bind:donde={$donde}
            bind:IdPais={direccion.idPais}
            bind:Pais={direccion.pais}
            bind:Estado={direccion.estado}
            bind:municipio={direccion.municipio}
            bind:IdEstado={direccion.idEstado}
            on:municipio_cambio={(event) =>
                AsignarMunicipio(event.detail.id, event.detail.nombre)}
            size="col-md-4"
        />
        <div class="col-md-3">
            <form class="form-floating">
                <input
                    type="number"
                    class="form-control {campos_incompletos.has('cp') ? 'campo_incompleto' : ''}"
                    id="floatingInputValueZip"
                    bind:value={direccion.cp}
                />
                <label for="floatingInputValueZip">C.P.</label>
            </form>
        </div>
        <div class="col-md-3">
            <form class="form-floating">
                <input
                    type="text"
                    class="form-control {campos_incompletos.has('localidad_nombre') ? 'campo_incompleto' : ''}"
                    id="floatingInputValueLocalidad"
                    bind:value={direccion.localidad_nombre}
                />
                <label for="floatingInputValueLocalidad">Localidad</label>
            </form>
        </div>
        <div class="col-md-3">
            <form class="form-floating">
                <input
                    type="text"
                    class="form-control {campos_incompletos.has('colonia') ? 'campo_incompleto' : ''}"
                    id="floatingInputValueColonia"
                    bind:value={direccion.colonia}
                />
                <label for="floatingInputValueColonia">Colonia</label>
            </form>
        </div>
        <div class="col-md-3">
            <form class="form-floating">
                <input
                    type="text"
                    class="form-control {campos_incompletos.has('calle') ? 'campo_incompleto' : ''}"
                    id="floatingInputValueCalle"
                    bind:value={direccion.calle}
                />
                <label for="floatingInputValueCalle">Calle</label>
            </form>
        </div>
        <div class="col-md-2">
            <form class="form-floating">
                <input
                    type="text"
                    class="form-control"
                    id="floatingInputValueInterior"
                    bind:value={direccion.numero_interior}
                />
                <label for="floatingInputValueInterior">N° Interior</label>
            </form>
        </div>
        <div class="col-md-2">
            <form class="form-floating">
                <input
                    type="text"
                    class="form-control {campos_incompletos.has('numero_exterior') ? 'campo_incompleto' : ''}"
                    id="floatingInputValueExterior"
                    bind:value={direccion.numero_exterior}
                />
                <label for="floatingInputValueExterior">N° Exterior</label>
            </form>
        </div>
        <div class="col-md-4">
            <form class="form-floating">
                <input
                    type="text"
                    class="form-control"
                    id="floatingInputValueEntreC"
                    bind:value={direccion.entre_calle}
                />
                <label for="floatingInputValueEntreC">Entre Calle</label>
            </form>
        </div>
        <div class="col-md-4">
            <form class="form-floating">
                <input
                    type="text"
                    class="form-control"
                    id="floatingInputValueYCalle"
                    bind:value={direccion.y_calle}
                />
                <label for="floatingInputValueYCalle">Y Calle</label>
            </form>
        </div>
        <div class="col-md-2">
            <div class="form-check">
                <input
                    class="form-check-input"
                    type="checkbox"
                    id="gridCheck"
                    bind:checked={direccion.predeterminada}
                />
                <label class="form-check-label" for="gridCheck">
                    Usar como Predeterminada
                </label>
            </div>
        </div>
        <div class="col-md-10">
            <form class="form-floating">
                <input
                    type="text"
                    class="form-control"
                    id="floatingInputValueIndicaciones"
                    bind:value={direccion.notas}
                />
                <label for="floatingInputValueIndicaciones">Indicaciones</label>
            </form>
        </div>
        <div class="d-grid gap-2 d-md-flex justify-content-md-end w-100">
            <button type="submit" class="btn btn-dark me-md-2 w-100">
            <svg
                xmlns="http://www.w3.org/2000/svg"
                width="16"
                height="16"
                fill="currentColor"
                class="bi bi-floppy-fill"
                viewBox="0 0 16 16"
            >
                <path
                d="M0 1.5A1.5 1.5 0 0 1 1.5 0H3v5.5A1.5 1.5 0 0 0 4.5 7h7A1.5 1.5 0 0 0 13 5.5V0h.086a1.5 1.5 0 0 1 1.06.44l1.415 1.414A1.5 1.5 0 0 1 16 2.914V14.5a1.5 1.5 0 0 1-1.5 1.5H14v-5.5A1.5 1.5 0 0 0 12.5 9h-9A1.5 1.5 0 0 0 2 10.5V16h-.5A1.5 1.5 0 0 1 0 14.5z"
                />
                <path
                d="M3 16h10v-5.5a.5.5 0 0 0-.5-.5h-9a.5.5 0 0 0-.5.5zm9-16H4v5.5a.5.5 0 0 0 .5.5h7a.5.5 0 0 0 .5-.5zM9 1h2v4H9z"
                />
            </svg>
            Guardar
            </button>
            <button
            type="button"
            class="btn btn-danger w-100"
            on:click={() => goto("app/clientes")}
            >
            Cancelar
            </button>
        </div>
    </form>
    {/if}
</div>

{#if visibleModalSat}
    <div class="modal-backdrop-custom" transition:fade={{ duration: 150 }}>
        <div class="modal-card-custom modal-sat-card" transition:scale={{ duration: 150, start: 0.95 }}>
            <div class="modal-header-custom">
                <div class="modal-icon-container sat-icon">
                    <svg xmlns="http://www.w3.org/2000/svg" width="22" height="22" fill="currentColor" class="bi bi-file-earmark-text-fill" viewBox="0 0 16 16">
                        <path d="M9.293 0H4a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2V4.707A1 1 0 0 0 13.707 4L10 .293A1 1 0 0 0 9.293 0M9.5 3.5v-2l3 3h-2a1 1 0 0 1-1-1M4.5 9a.5.5 0 0 1 0-1h7a.5.5 0 0 1 0 1zM4.5 11a.5.5 0 0 1 0-1h7a.5.5 0 0 1 0 1zM4.5 13a.5.5 0 0 1 0-1h4a.5.5 0 0 1 0 1z"/>
                    </svg>
                </div>
                <div>
                    <h3 style="margin: 0; font-size: 1.15rem;">Comparación de Datos - Constancia SAT</h3>
                    <span style="font-size: 0.82rem; color: #64748b;">Revisa las diferencias encontradas con tus datos actualmente registrados</span>
                </div>
            </div>

            <div class="modal-body-custom sat-body">
                <p style="margin-bottom: 0.85rem; font-size: 0.88rem; color: #475569;">
                    Elige si deseas <strong>Reemplazar Todo</strong> con la constancia o <strong>Conservar tus datos actuales y solo agregar los faltantes</strong>.
                </p>

                <div class="sat-table-wrapper">
                    <table class="table table-sm table-hover align-middle sat-comparative-table">
                        <thead>
                            <tr>
                                <th>Campo / Concepto</th>
                                <th>Valor Registrado Actual</th>
                                <th>Valor Constancia SAT</th>
                                <th class="text-center">Estado</th>
                            </tr>
                        </thead>
                        <tbody>
                            {#each comparativaSat as item}
                                <tr class:table-warning={item.estadoCambio === 'diferente'} class:table-info={item.estadoCambio === 'nuevo'}>
                                    <td class="fw-semibold" style="white-space: nowrap; font-size: 0.85rem;">{item.label}</td>
                                    <td class="text-muted" style="font-size: 0.85rem;">
                                        {#if item.actual && item.actual.toString().trim() !== ""}
                                            {item.actual}
                                        {:else}
                                            <span class="text-secondary opacity-50"><i>(Vacío)</i></span>
                                        {/if}
                                    </td>
                                    <td class="fw-bold text-dark" style="font-size: 0.85rem;">
                                        {#if item.nuevo && item.nuevo.toString().trim() !== ""}
                                            {item.nuevo}
                                        {:else}
                                            <span class="text-secondary opacity-50"><i>(No especificado)</i></span>
                                        {/if}
                                    </td>
                                    <td class="text-center">
                                        {#if item.estadoCambio === 'diferente'}
                                            <span class="badge bg-warning text-dark">Diferente</span>
                                        {:else if item.estadoCambio === 'nuevo'}
                                            <span class="badge bg-info text-dark">Nuevo Dato</span>
                                        {:else}
                                            <span class="badge bg-light text-secondary border">Coincide</span>
                                        {/if}
                                    </td>
                                </tr>
                            {/each}
                        </tbody>
                    </table>
                </div>
            </div>

            <div class="modal-footer-custom sat-footer d-flex flex-wrap justify-content-end gap-2">
                <button type="button" class="btn btn-secondary-custom btn-sm" on:click={() => (visibleModalSat = false)}>
                    Cancelar
                </button>
                <button type="button" class="btn btn-warning-custom btn-sm" on:click={aplicarSatSoloDatosFiscales}>
                    📋 Solo Datos Fiscales (RFC/Tipo)
                </button>
                <button type="button" class="btn btn-success-custom btn-sm" on:click={aplicarSatSoloCompletarFaltantes}>
                    ➕ Conservar Actuales y Agregar Faltantes
                </button>
                <button type="button" class="btn btn-primary-custom btn-sm" on:click={aplicarSatReemplazarTodo}>
                    🔄 Reemplazar Todo
                </button>
            </div>
        </div>
    </div>
{/if}

<style>
    .form-container {
        max-width: inherit;
        margin: 1rem;
        padding: 1rem;
        border: 1px solid #222d32;
        border-radius: 8px;
        background-color: #f0f1ff;
    }

    /* Campo con dato obligatorio faltante */
    :global(.campo_incompleto) {
        border-color: #ef4444 !important;
        border-width: 2px !important;
        box-shadow: 0 0 0 3px rgba(239, 68, 68, 0.18) !important;
        background-color: #fff5f5 !important;
    }

    :global(.campo_incompleto:focus) {
        border-color: #dc2626 !important;
        box-shadow: 0 0 0 3px rgba(220, 38, 38, 0.25) !important;
    }

    :global(.campo_incompleto + label) {
        color: #dc2626 !important;
    }
    .form-group {
        margin-bottom: 1rem;
    }
    .form-group label {
        display: block;
        margin-bottom: 0.5rem;
    }
    .form-group input,
    .form-group textarea {
        width: 100%;
        padding: 0.5rem;
        border: 1px solid #f0f1ff;
        border-radius: 4px;
    }

    /* Estilos del Modal Personalizado */
    .modal-backdrop-custom {
        position: fixed;
        top: 0;
        left: 0;
        width: 100vw;
        height: 100vh;
        background-color: rgba(15, 23, 42, 0.4);
        backdrop-filter: blur(8px);
        -webkit-backdrop-filter: blur(8px);
        display: flex;
        justify-content: center;
        align-items: center;
        z-index: 9999;
    }

    .modal-card-custom {
        background: #ffffff;
        border-radius: 16px;
        box-shadow: 0 20px 25px -5px rgba(0, 0, 0, 0.15), 0 10px 10px -5px rgba(0, 0, 0, 0.1);
        width: 100%;
        max-width: 550px;
        border: 1px solid rgba(226, 232, 240, 0.8);
        overflow: hidden;
    }

    .modal-header-custom {
        padding: 1.5rem 1.5rem 1rem;
        display: flex;
        align-items: center;
        gap: 1rem;
        border-bottom: 1px solid #f1f5f9;
    }

    .modal-icon-container {
        width: 42px;
        height: 42px;
        border-radius: 50%;
        background-color: #eff6ff;
        color: #3b82f6;
        display: flex;
        justify-content: center;
        align-items: center;
        flex-shrink: 0;
    }

    .modal-header-custom h3 {
        margin: 0;
        font-size: 1.25rem;
        font-weight: 600;
        color: #0f172a;
    }

    .modal-body-custom {
        padding: 1.5rem;
        color: #475569;
        font-size: 0.95rem;
        line-height: 1.5;
    }

    .modal-body-custom p {
        margin-top: 0;
        margin-bottom: 1.25rem;
    }

    .names-container {
        display: flex;
        flex-direction: column;
        gap: 0.75rem;
        margin-bottom: 1.25rem;
    }

    .name-box {
        padding: 0.85rem 1rem;
        border-radius: 8px;
        border: 1px solid #e2e8f0;
        display: flex;
        flex-direction: column;
        gap: 0.25rem;
    }

    .current-name {
        background-color: #f8fafc;
        border-left: 4px solid #94a3b8;
    }

    .new-name {
        background-color: #f0fdf4;
        border-color: #bbf7d0;
        border-left: 4px solid #22c55e;
    }

    .name-box .label {
        font-size: 0.75rem;
        text-transform: uppercase;
        letter-spacing: 0.05em;
        font-weight: 600;
        color: #64748b;
    }

    .current-name .label {
        color: #64748b;
    }

    .new-name .label {
        color: #166534;
    }

    .name-box .value {
        font-weight: 600;
        color: #0f172a;
        word-break: break-word;
    }

    .new-name .value {
        color: #14532d;
    }

    .modal-alert-box {
        display: flex;
        align-items: flex-start;
        background-color: #fffbeb;
        border: 1px solid #fef3c7;
        color: #92400e;
        padding: 0.75rem 1rem;
        border-radius: 8px;
        font-size: 0.85rem;
    }

    .modal-footer-custom {
        padding: 1rem 1.5rem 1.5rem;
        background-color: #f8fafc;
        border-top: 1px solid #f1f5f9;
        display: flex;
        justify-content: flex-end;
        gap: 0.75rem;
    }

    .btn-custom {
        padding: 0.625rem 1.25rem;
        border-radius: 8px;
        font-size: 0.9rem;
        font-weight: 550;
        cursor: pointer;
        border: none;
        transition: all 0.2s ease;
    }

    .btn-secondary-custom {
        background-color: #ffffff;
        border: 1px solid #cbd5e1;
        color: #334155;
    }

    .btn-secondary-custom:hover {
        background-color: #f1f5f9;
        color: #0f172a;
        border-color: #94a3b8;
    }

    .btn-primary-custom {
        background: linear-gradient(135deg, #3b82f6 0%, #1d4ed8 100%);
        color: #ffffff;
        box-shadow: 0 4px 6px -1px rgba(59, 130, 246, 0.2);
    }

    .btn-primary-custom:hover {
        background: linear-gradient(135deg, #2563eb 0%, #1e40af 100%);
        box-shadow: 0 4px 12px -1px rgba(59, 130, 246, 0.3);
        transform: translateY(-1px);
    }

    .btn-primary-custom:active {
        transform: translateY(0);
    }

    .modal-sat-card {
        max-width: 820px !important;
        width: 95% !important;
    }

    .sat-body {
        padding: 1.25rem 1.5rem !important;
    }

    .sat-icon {
        background-color: #e0f2fe !important;
        color: #0284c7 !important;
    }

    .sat-table-wrapper {
        max-height: 380px;
        overflow-y: auto;
        border: 1px solid #e2e8f0;
        border-radius: 8px;
        background: #ffffff;
    }

    .sat-comparative-table {
        margin-bottom: 0;
        font-size: 0.88rem;
    }

    .sat-comparative-table th {
        background-color: #f8fafc;
        position: sticky;
        top: 0;
        z-index: 10;
        font-weight: 600;
        color: #475569;
        border-bottom: 2px solid #e2e8f0;
    }

    .btn-success-custom {
        background: linear-gradient(135deg, #10b981 0%, #059669 100%);
        color: #ffffff;
        box-shadow: 0 4px 6px -1px rgba(16, 185, 129, 0.2);
        padding: 0.625rem 1.25rem;
        border-radius: 8px;
        font-size: 0.9rem;
        font-weight: 550;
        cursor: pointer;
        border: none;
        transition: all 0.2s ease;
    }

    .btn-success-custom:hover {
        background: linear-gradient(135deg, #059669 0%, #047857 100%);
        box-shadow: 0 4px 12px -1px rgba(16, 185, 129, 0.3);
        transform: translateY(-1px);
    }

    .btn-warning-custom {
        background: linear-gradient(135deg, #f59e0b 0%, #d97706 100%);
        color: #ffffff;
        box-shadow: 0 4px 6px -1px rgba(245, 158, 11, 0.2);
        padding: 0.625rem 1.25rem;
        border-radius: 8px;
        font-size: 0.9rem;
        font-weight: 550;
        cursor: pointer;
        border: none;
        transition: all 0.2s ease;
    }

    .btn-warning-custom:hover {
        background: linear-gradient(135deg, #d97706 0%, #b45309 100%);
        box-shadow: 0 4px 12px -1px rgba(245, 158, 11, 0.3);
        transform: translateY(-1px);
    }
</style>
