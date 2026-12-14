# Facturación a Público en General con Asignación de Pedimentos (CFDI 4.0)

## 1. Objetivo
Permitir la emisión de facturas globales a **Público en General** (`XAXX010101000`) consolidando múltiples pedidos en un solo comprobante CFDI 4.0, relacionando los **pedimentos de importación** correspondientes a los productos vendidos (soportando $N$ pedimentos por producto) y dejando preparada la estructura de **descargos y saldos** en `Pedimento` para su control de inventario.

---

## 2. Flujo Operativo

```mermaid
flowchart LR
    A["1. Selección de pedidos pendientes"] --> B["2. Consolidación por producto (suma de cantidades)"]
    B --> C["3. Asignación manual de N pedimentos por producto"]
    C --> D["4. Guardado de preparación (guardar_factura_publico_general.js)"]
    D --> E["5. Timbrado CFDI Global 4.0 con InformacionAduanera"]
    E --> F["6. Registro de Factura y Descargos en Pedimento"]
```

1. En el modal de Público en General, el usuario selecciona los pedidos pendientes a consolidar.
2. El sistema consolida los productos repetidos entre pedidos **sumando sus cantidades totales**.
3. Para cada producto importado, se consultan los pedimentos disponibles (incluyendo su saldo disponible `cantidad - cantidad_facturada`) y se asignan uno o varios pedimentos con sus cantidades, validando que la suma coincida con el total consolidado del producto.
4. Al timbrar, el XML CFDI 4.0 incluye los nodos `<cfdi:InformacionAduanera NumeroPedimento="AA  AA  PPPP  NNNNNNN"/>` y al finalizar se registra el descargo en cada pedimento involucrado.

---

## 3. Cambios en Modelos de Base de Datos

### 3.1. `Factura` (`src/models/factura.js`)
- `pedimentos_globales`: Arreglo consolidado con `{ numero_pedimento, cantidad_total }`.
- `desglose_pedimentos`: `Map` indexado por `pedido_id` con `{ folio, total, productos[], pedimentos[] }` para auditoría y trazabilidad por pedido.
- `version_captura_pedimentos`: Control de versión (`"v1.0"`).

### 3.2. `Pedido` (`src/models/pedido.js`)
- `factura_publica_general`: Subdocumento para almacenar la preparación consolidada (`estado`, `serie`, `receptor`, `tipo`, `metodo_pago`, `forma_pago`, `dias_credito`, `condiciones_pago`, `conceptos_consolidados[]`, `factura_uuid`, `error_emision`, `fecha_actualizacion`, `usuario_actualizacion`).

### 3.3. `Pedimento` (`src/models/pedimento.js`)
- En `productos[]`: campos `cantidad_facturada` y `descargos: [{ factura_id, pedido_id, cantidad, fecha, tipo }]`, actualizados automáticamente al timbrar facturas individuales o a Público en General.

---

## 4. Endpoints y Servicios Actualizados

| Archivo | Responsabilidad |
| :--- | :--- |
| [obtener_pedimentos_disponibles.js](file:///c:/laragon/www/xenon/src/routes/app/facturacion/obtener_pedimentos_disponibles.js) | Consulta los pedimentos que contienen los productos de los pedidos seleccionados, devolviendo `cantidad`, `cantidad_facturada` y `disponible`. |
| [guardar_factura_publico_general.js](file:///c:/laragon/www/xenon/src/routes/app/facturacion/guardar_factura_publico_general.js) | Valida datos fiscales del receptor y productos, suma las cantidades reales por producto de los pedidos seleccionados, valida que la suma de piezas en `pedimentos[]` coincida con el total consolidado y guarda `factura_publica_general`. |
| [emitir_publico_general.js](file:///c:/laragon/www/xenon/src/routes/app/facturacion/emitir_publico_general.js) | Consolida una sola vez los pedimentos desde `conceptos_consolidados` (sin multiplicar por cantidad de pedidos), arma el `desglose_pedimentos` por pedido, timbra con CUCC PAC, guarda la `Factura`, actualiza los pedidos y registra los descargos en `Pedimento`. |
| [detalles-factura-publico-general.js](file:///c:/laragon/www/xenon/src/routes/app/facturacion/detalles-factura-publico-general.js) | Devuelve los pedidos relacionados (`total_pedido` y piezas reales de `lista`) y los conceptos consolidados con sus pedimentos para su consulta en Facturas Emitidas. |
| [cfdiXmlService.js](file:///c:/laragon/www/xenon/src/services/cfdiXmlService.js) | `construirCFDIGlobal40` valida los 15 dígitos de cada pedimento, aplica el formato SAT (`AA  AA  PPPP  NNNNNNN`) mediante `formatearNumeroPedimento` y respeta el orden XSD oficial (`<cfdi:Impuestos>` antes de `<cfdi:InformacionAduanera>`). |
| [pedidos_pendientes.js](file:///c:/laragon/www/xenon/src/routes/app/facturacion/pedidos_pendientes.js) | Devuelve `preparacion_factura.conceptos` y `lista` con `.populate` de `lista.pedimento_origen`. |
| [facturas-emitidas.js](file:///c:/laragon/www/xenon/src/routes/app/facturacion/facturas-emitidas.js) | Incluye el indicador `es_publico_general` en la consulta de facturas emitidas. |

---

## 5. Interfaz de Usuario (UI)
- **[_ModalPublicoGeneral.svelte](file:///c:/laragon/www/xenon/src/routes/app/facturacion/emitir/_ModalPublicoGeneral.svelte):**
  - Permite consolidar pedidos, clasificar origen (`Importado` / `Nacional`), desglosar $N$ pedimentos por producto consolidado mostrando la disponibilidad (`Disp: X pzas`), guardar la preparación y timbrar el CFDI Global.
- **[facturas-emitidas/index.svelte](file:///c:/laragon/www/xenon/src/routes/app/facturacion/facturas-emitidas/index.svelte):**
  - Muestra el detalle de pedidos vinculados y pedimentos asignados para facturas emitidas a Público en General.
