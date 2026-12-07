# Plan de Implementación: Asignación de Múltiples Pedimentos por Producto y Base para Automatización (PEPS)

## 1. Diagnóstico y Necesidad
En el proceso actual de facturación (`/app/pedidos` y `/app/facturacion/emitir`), cada partida de un pedido solo permite asignar **un único pedimento** (`pedimento_id`). 

Sin embargo, en la operación comercial real:
- Un pedido puede solicitar, por ejemplo, **250 piezas** de un producto.
- En el inventario de importaciones, el lote disponible puede estar repartido en diferentes pedimentos (ej. **150 piezas** del Pedimento `26 16 3974 6008932` y **100 piezas** del Pedimento `26 16 3387 6500374`).
- **Requisito inmediato:** Permitir al usuario desglosar y asignar manualmente múltiples pedimentos con sus respectivas cantidades para una misma partida de producto, validando que la suma coincida con el total de piezas vendidas.
- **Requisito de arquitectura:** Dejar preparadas las estructuras de datos y el Kárdex de descargas de pedimentos para que a futuro la asignación se realice de forma 100% automatizada bajo el método **PEPS (Primeras Entradas, Primeras Salidas / FIFO)**.

---

## 2. Marco Normativo Fiscal (SAT CFDI 4.0)

El Anexo 20 del SAT contempla dos estrategias válidas para amparar mercancía importada de distintos pedimentos:

```mermaid
graph TD
    A["Partida del Pedido (ej. 250 pzas)"] --> B{"Estrategia en CFDI 4.0"}
    B -->|Opción 1: Nodo Único Multipedimento| C["1 cfdi:Concepto (250 pzas)<br>+ 2 cfdi:InformacionAduanera<br>(Pedimento A y Pedimento B)"]
    B -->|Opción 2: Subpartidas Espejo (Recomendada)| D["2 cfdi:Concepto separados:<br>- Partida 1: 150 pzas (Pedimento A)<br>- Partida 2: 100 pzas (Pedimento B)"]
```

> [!TIP] **Recomendación Técnica:**
> Se implementará la **Opción 2 (Desglose en subpartidas en el XML/PDF)** como opción principal transparente, ya que permite a la autoridad aduanera y fiscal conciliar exactamente cuántas piezas corresponden a cada pedimento sin objeciones, manteniendo la compatibilidad si se prefiere emitir como un solo concepto con múltiples nodos `cfdi:InformacionAduanera`.

---

## 3. Arquitectura del Modelo de Datos

### 3.1. Esquema de Preparación de Factura (`factura_pedido_schema.js`)
Se evoluciona la estructura de `preparacionFacturaDef.conceptos`:

```javascript
conceptos: [{
    producto_id: { type: Schema.Types.ObjectId, ref: "Producto" },
    codigo: String,
    nombre: String,
    cantidad: Number, // Cantidad total del pedido (ej. 250)
    precio_unitario: Number,
    importe: Number,
    origen: { 
        type: String, 
        enum: ["importado", "nacional", "mixto"], 
        default: "nacional" 
    },
    // Compatibilidad retroactiva:
    pedimento_id: { type: Schema.Types.ObjectId, ref: "Pedimento", default: null },
    numero_pedimento: { type: String, default: null },

    // NUEVO: Soporte multipedimento
    pedimentos: [{
        pedimento_id: { type: Schema.Types.ObjectId, ref: "Pedimento", required: true },
        numero_pedimento: { type: String, required: true },
        aduana: String,
        patente: String,
        ejercicio: String,
        cantidad: { type: Number, required: true, min: 0.0001 } // ej. 150
    }]
}]
```

### 3.2. Modelo de Control de Saldos en Pedimentos (`pedimento.js`)
Para soportar el Kárdex y la automatización futura, se enriquecen las partidas del pedimento:

```javascript
// Dentro de productos[] en Pedimento
{
    producto: { type: Schema.Types.ObjectId, ref: "Producto" },
    cantidad: Number, // Cantidad importada original
    cantidad_facturada: { type: Number, default: 0 }, // Cantidad consumida acumulada
    saldo_disponible: { type: Number }, // Calculado virtualmente: cantidad - cantidad_facturada
    descargos: [{
        factura_id: { type: Schema.Types.ObjectId, ref: "Factura" },
        pedido_id: { type: Schema.Types.ObjectId, ref: "Pedido" },
        cantidad: Number,
        fecha: { type: Date, default: Date.now },
        tipo: { type: String, enum: ["facturacion", "cancelacion", "ajuste"], default: "facturacion" }
    }]
}
```

---

## 4. Experiencia de Usuario (UI/UX en Modal de Preparación)

En `src/routes/app/pedidos/_listas/PrepararFacturaModal.svelte`:

1. **Estado Inicial:**
   - Si el producto se marca como `Importado`, por defecto muestra 1 selector con la cantidad total precargada.
2. **Acción de Desglose Multipedimento:**
   - Si el pedimento seleccionado no cubre el total o proviene de más de uno, aparece el botón:
     `+ Desglosar en otro pedimento`.
3. **Control de Cantidades y Validación en Vivo:**
   - Muestra un indicador dinámico: `Asignado: 150 / 250 pzas (Faltan 100 pzas)`.
   - Se bloquea el guardado hasta que $\sum \text{cantidades} = \text{cantidad total}$.
   - Muestra la disponibilidad referencial de cada pedimento si ya cuenta con registro de piezas importadas.

---

## 5. Lógica Backend y Emisión CFDI

### 5.1. Guardado de Preparación (`guardar_preparacion_factura.js`)
- Valida que para partidas importadas:
  1. Si tiene array `pedimentos`, cada elemento debe tener `pedimento_id` válido y `cantidad > 0`.
  2. La suma de `pedimentos.cantidad` debe ser exactamente igual a la cantidad de la partida.
  3. Si solo viene `pedimento_id` (flujo clásico), se normaliza automáticamente al array `pedimentos = [{ pedimento_id, cantidad: total }]`.

### 5.2. Generación del XML CFDI 4.0 (`cfdiXmlService.js`)
- Cuando la partida contiene múltiples pedimentos:
  - Se generan los subconceptos en el XML con sus importes proporcionales y su respectivo `<cfdi:InformacionAduanera NumeroPedimento="...">` individual, o los múltiples nodos aduaneros según la parametrización elegida.
- Los impuestos (IVA/IEPS) se recalculan con precisión a nivel de centavos para cada subconcepto garantizando cuadratura perfecta con el total del CFDI.

---

## 6. Hoja de Ruta para la Automatización (PEPS / FIFO)

Una vez completada la fase manual asistida:

```mermaid
sequenceDiagram
    participant Usuario as Usuario / Pedido
    participant MotorPEPS as Motor de Asignación PEPS
    participant DB as Inventario de Pedimentos
    participant Factura as CFDI 4.0

    Usuario->>MotorPEPS: Solicita facturar 250 pzas de Producto X
    MotorPEPS->>DB: Consultar pedimentos de Producto X ordenados por fecha ASC con saldo > 0
    DB-->>MotorPEPS: Pedimento 2023 (Saldo: 150), Pedimento 2024 (Saldo: 500)
    MotorPEPS->>MotorPEPS: Asigna 150 pzas a Pedimento 2023 (Saldo queda en 0)<br>Asigna 100 pzas a Pedimento 2024 (Saldo queda en 400)
    MotorPEPS-->>Factura: Propuesta de desglose automático armada
    Factura->>DB: Al timbrar, registra descargo en el Kárdex de cada pedimento
```

- **Manejo de Cancelaciones:** Si una factura timbrada se cancela, el sistema revierte automáticamente el descargo en el pedimento, reintegrando el saldo al inventario disponible.

---

## 7. Fases de Ejecución

- [ ] **Fase 1 (Modelos y Backend):** Actualizar `factura_pedido_schema.js` y `guardar_preparacion_factura.js` para admitir `pedimentos[]` con compatibilidad retroactiva.
- [ ] **Fase 2 (UI Modal):** Implementar en `PrepararFacturaModal.svelte` la interfaz de desglose dinámico de pedimentos por producto con validación de sumas.
- [ ] **Fase 3 (Timbrado y XML):** Adaptar `cfdiXmlService.js` y `emitir_factura.js` para timbrar correctamente las partidas multipedimento ante el PAC.
- [ ] **Fase 4 (Kárdex y Saldos):** Agregar campos de saldo y descargos en `pedimento.js` y registrar las salidas al emitir factura (base para la asignación automática).
- [ ] **Fase 5 (Pruebas):** Ejecutar pruebas unitarias de CoreCFDI y pruebas end-to-end con pedidos reales en ambiente Sandbox.
