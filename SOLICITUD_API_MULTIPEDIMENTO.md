# Solicitud de Cambio en API: Soporte de Múltiples Pedimentos por Partida (CFDI 4.0)

## Objetivo
Permitir que una misma partida/concepto de producto pueda asociarse a **más de un número de pedimento** con sus respectivas cantidades, soportando las dos modalidades válidas del Anexo 20 del SAT (CFDI 4.0) mediante una bandera de configuración.

---

## 1. Contexto de Negocio
Actualmente la API solo permite asignar un pedimento por partida. Sin embargo, en la operación real, la cantidad vendida de un producto en un pedido (ej. 250 piezas) puede provenir de distintos lotes de importación (ej. 150 piezas del Pedimento A y 100 piezas del Pedimento B).

---

## 2. Requerimiento Funcional y Bandera de Modo
Se solicita actualizar el endpoint de generación/timbrado para recibir un arreglo de pedimentos por partida y distinguir mediante una bandera cómo deben reflejarse en el XML/PDF del CFDI 4.0:

* **Bandera sugerida en el request** (a nivel comprobante o por concepto):
  `modo_multipedimento`: `"subpartidas"` | `"nodo_unico"` *(por defecto `"subpartidas"`)*

### Opción 2 — `"subpartidas"` (Subpartidas Espejo / Desglose)
La API divide automáticamente el concepto en $N$ nodos `<cfdi:Concepto>` separados (uno por cada pedimento), asignando a cada uno su cantidad correspondiente, su importe proporcional y un único nodo `<cfdi:InformacionAduanera NumeroPedimento="..."/>`.
* **Ventaja:** Máxima claridad en PDF y XML para auditorías fiscales y aduaneras sobre cuántas piezas corresponden a cada pedimento.

### Opción 1 — `"nodo_unico"` (Nodo Único Multipedimento)
La API genera **un solo** `<cfdi:Concepto>` por el total de piezas (ej. 250) y anida dentro de él los $N$ nodos `<cfdi:InformacionAduanera NumeroPedimento="..."/>` correspondientes.
* **Ventaja:** Mantiene una sola línea visual por producto en la factura cuando el cliente o la operación así lo requieren.

---

## 3. Estructura Sugerida del Payload (JSON)

```json
{
  "modo_multipedimento": "subpartidas",
  "conceptos": [
    {
      "producto_id": "...",
      "descripcion": "Convertidor Hi-Low 4 canales",
      "cantidad": 250,
      "precio_unitario": 210.00,
      "pedimentos": [
        {
          "numero_pedimento": "26  16  3974  6008932",
          "cantidad": 150
        },
        {
          "numero_pedimento": "26  16  3387  6500374",
          "cantidad": 100
        }
      ]
    }
  ]
}
```

### Ejemplo de salida XML esperada según la bandera

**Con `modo_multipedimento: "subpartidas"` (Opción 2):**
```xml
<cfdi:Concepto Cantidad="150.000000" Descripcion="Convertidor Hi-Low 4 canales" ...>
  <cfdi:Impuestos>...</cfdi:Impuestos>
  <cfdi:InformacionAduanera NumeroPedimento="26  16  3974  6008932"/>
</cfdi:Concepto>
<cfdi:Concepto Cantidad="100.000000" Descripcion="Convertidor Hi-Low 4 canales" ...>
  <cfdi:Impuestos>...</cfdi:Impuestos>
  <cfdi:InformacionAduanera NumeroPedimento="26  16  3387  6500374"/>
</cfdi:Concepto>
```

**Con `modo_multipedimento: "nodo_unico"` (Opción 1):**
```xml
<cfdi:Concepto Cantidad="250.000000" Descripcion="Convertidor Hi-Low 4 canales" ...>
  <cfdi:Impuestos>...</cfdi:Impuestos>
  <cfdi:InformacionAduanera NumeroPedimento="26  16  3974  6008932"/>
  <cfdi:InformacionAduanera NumeroPedimento="26  16  3387  6500374"/>
</cfdi:Concepto>
```

---

## 4. Validaciones y Reglas Esperadas en la API
1. **Compatibilidad retroactiva:** Si el cliente sigue enviando el campo simple `numero_pedimento` (string) en lugar del arreglo `pedimentos`, la API debe seguir procesándolo sin cambios.
2. **Validación de suma:** Cuando se envíe `pedimentos[]` con `cantidad`, validar que $\sum \text{pedimentos[].cantidad} == \text{concepto.cantidad}$.
3. **Formato SAT:** Validar que cada `numero_pedimento` cumpla con los 15 dígitos oficiales (formato `AA  AA  PPPP  NNNNNNN` en el XML).
4. **Cuadratura de impuestos (para modo `"subpartidas"`):** Al dividir en subpartidas, recalcular base e impuestos (IVA/IEPS) por cada subconcepto asegurando que la suma total de importes e impuestos coincida exactamente a nivel de centavos con el total del comprobante.
