# Plan de Corrección: Separación de Folios de Pedidos y Folios Fiscales

## 1. Diagnóstico (Análisis en Git)

Al revisar el historial de commits y las referencias a `FolioConfig` (`src/models/folio_config.js`):

1. **Origen (`4d86e0f`):** Se creó el modelo `FolioConfig` (colección `folioconfigs`) para llevar el consecutivo atómico de los **Pedidos y Carritos** desde `src/routes/app/pedidos/_servicios/folio_service.js`, usando por defecto `{ serie: "A" }`.
2. **Colisión posterior (`4f1f328`, `62b850c`, `5d9f9b6`):** El módulo de **Facturación** reutilizó exactamente el mismo modelo `FolioConfig` (`folioconfigs`) en:
   - `src/services/folioFiscalService.js` (`reservarFolioFiscal`)
   - `src/routes/app/facturacion/perfil-fiscal/obtener.js`
   - `src/routes/app/facturacion/perfil-fiscal/guardar.js`
   - `src/routes/app/pedidos/preparar_factura.js` y listados de series disponibles.

**Consecuencia:**
Tanto **Pedidos** como **Facturas Serie A** leen y modifican el **mismo documento `{ serie: "A" }` en `folioconfigs`**:
- Al editar la **Serie A** en `/app/facturacion/perfil-fiscal` (ej. a `55558`), el siguiente **Pedido** creado en `/app/pedidos/editor_wrap` toma `55558`.
- Cada vez que se crea un pedido, incrementa en `+1` el folio fiscal de la Serie A de Facturación, y viceversa.

---

## 2. Solución Propuesta

Separar por completo ambas secuencias en colecciones independientes de MongoDB:

1. **Pedidos** conserva `FolioConfig` (`folioconfigs`) en `src/routes/app/pedidos/_servicios/folio_service.js`, sin alterar el flujo histórico de carritos/pedidos.
2. **Facturación** pasa a usar un modelo y colección exclusivos: **`FolioFiscalConfig`** (`src/models/folio_fiscal_config.js`, colección `foliofiscalconfigs`), con `{ serie, tipo_comprobante, folio_siguiente }`.

```mermaid
flowchart LR
    P["Pedidos / Carritos<br>(folio_service.js)"] --> FC["Colección: folioconfigs<br>(Solo Pedidos - Serie A)"]
    F["Facturación CFDI / REP<br>(folioFiscalService.js & Perfil Fiscal)"] --> FFC["Colección: foliofiscalconfigs<br>(Solo Series Fiscales: A, F, P, PAGO...)"]
```

---

## 3. Archivos a Crear y Modificar

### Fase 1: Nuevo Modelo Exclusivo de Folios Fiscales ✅
- **Creado `src/models/folio_fiscal_config.js`**:
  - Campos: `serie` (`String`, `unique: true`, mayúsculas), `tipo` (`String`, ej. `"Factura Individual"`, `"REP"`, `"Serie A"`), `folio_siguiente` (`Number`, `default: 1`, `min: 1`).

### Fase 2: Migrar Todos los Consumidores de Facturación a `FolioFiscalConfig` ✅
- **`src/services/folioFiscalService.js`**:
  - `reservarFolioFiscal(serie)` ahora consulta y actualiza exclusivamente `FolioFiscalConfig`.
  - Se agregó `asegurarMigracionFoliosFiscales()` para copiar de forma automática (una sola vez, cuando `foliofiscalconfigs` está vacía) las series existentes en `FolioConfig` (`A`, `F`, `P`, `PAGO`, etc.), preservando la configuración previa de producción.
- **`src/routes/app/facturacion/perfil-fiscal/obtener.js`**: Ejecuta `asegurarMigracionFoliosFiscales()` y consulta `FolioFiscalConfig`.
- **`src/routes/app/facturacion/perfil-fiscal/guardar.js`**: Guarda y actualiza únicamente en `FolioFiscalConfig` (sin modificar `FolioConfig`).
- **`src/routes/app/pedidos/preparar_factura.js`**: Ejecuta `asegurarMigracionFoliosFiscales()` y devuelve `series_disponibles` desde `FolioFiscalConfig`.
- **Resto de consumidores verificados en auditoría**:
  - `src/routes/app/facturacion/emitir_factura.js`, `src/routes/app/facturacion/emitir_publico_general.js`, `src/routes/app/facturacion/pagos/timbrar_rep.js` y `src/services/pagosService.js` reservan folios vía `reservarFolioFiscal` (`FolioFiscalConfig`).
  - `src/routes/app/pedidos/_listas/PrepararFacturaModal.svelte`, `src/routes/app/facturacion/emitir/_ModalPublicoGeneral.svelte` y `src/routes/app/facturacion/pagos/index.svelte` consumen las series fiscales desde `preparar_factura.js` y `perfil-fiscal/obtener`.

### Fase 3: Saneamiento y Resincronización de Folios de Pedidos (`FolioConfig`) ✅
- Se mantuvo `FolioConfig` exclusivo para Pedidos/Carritos (`src/routes/app/pedidos/_servicios/folio_service.js` y `src/routes/scripts_a/backfill_transicion_pedidos.js`).
- **Corrección ante desfase / `E11000` en colección `folios`:**
  - Si `FolioConfig` quedó con un `folio_siguiente` menor al máximo ya registrado en `folios` (por ejemplo, tras ajustes previos cuando compartían colección), `generar_siguiente_folio()` antes chocaba con `E11000 duplicate key error` en el índice único `folio_1` de `folios`.
  - Se agregó `obtener_max_folio_historico()` en `src/routes/app/pedidos/_servicios/folio_service.js` consultando el máximo numérico entre `Folio`, `Carrito` y `Pedido`.
  - En `generar_siguiente_folio()`, si `Folio.save()` lanza `err.code === 11000`, el servicio resincroniza `FolioConfig` automáticamente con `$max: { folio_siguiente: max_actual + 1 }` y reintenta (hasta 3 intentos).

### Fase 4: Pruebas y Verificación
- **Verificación técnica completada:**
  - Auditoría completa en `src/` (`*.js`, `*.svelte`): ninguna ruta o vista de facturación referencia `FolioConfig` (salvo la migración inicial de solo lectura en `folioFiscalService.js`).
  - Validación de sintaxis (`node --check`) en los archivos modificados: sin errores.
  - Suite `npm run test:corecfdi`: 212 pruebas pasaron, 0 fallaron.
- **Validación funcional en interfaz:**
  1. Cambiar el folio siguiente de **Serie A** en `/app/facturacion/perfil-fiscal` y verificar que al abrir `/app/pedidos/editor_wrap` **no** cambie el folio del pedido.
  2. Crear un pedido nuevo y verificar que auto-sincronice `FolioConfig` si estaba desfasado y que el folio de la **Serie A** en Perfil Fiscal **no** se incremente.
  3. Timbrar una factura con Serie A en Sandbox y verificar que incremente únicamente `FolioFiscalConfig` y no el folio de pedidos.
