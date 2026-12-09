# Conciliación del QR fijo de Nave

En la caja abierta, elegí **Conciliar pago Nave**, buscá el número completo de la venta y seleccioná el renglón MP/QR. Ingresá el `payment_id` del pago (también llega en la notificación de Nave). La caja consulta el pago en el backend, muestra el importe aprobado y el POS, y vuelve a verificarlos al confirmar. Podés reabrir la venta en ese mismo diálogo para consultar el ID asociado. La asociación queda registrada con fecha y usuario. Conservá ese vínculo al revisar cambios de medio de pago o anulaciones.

Configuración del servidor:

- `NAVE_ENVIRONMENT`: `sandbox` en desarrollo/pruebas o `produccion`.
- Para sandbox, `NAVE_SANDBOX_CLIENT_ID` y `NAVE_SANDBOX_CLIENT_SECRET` son las credenciales de integración del comercio. `NAVE_SANDBOX_BRANCH_POS` es un objeto JSON que mapea el ID interno de la sucursal de prueba al UUID del POS de sandbox.
- Para producción, las variables equivalentes son `NAVE_PRODUCTION_CLIENT_ID`, `NAVE_PRODUCTION_CLIENT_SECRET` y `NAVE_PRODUCTION_BRANCH_POS`. Cada una de las cuatro sucursales requiere una entrada con su propio POS. Un POS repetido invalida la configuración.
- La tabla de asociaciones se crea con la migración `20261209000000_nave_payment_links`.

El flujo invoca la autenticación M2M y la consulta de pago de la [documentación de Nave](https://navenegocios.ar/home/developers). Acepta una compra por QR fijo en ARS por el importe completo del renglón elegido. La notificación por sí sola no confirma el pago.

## Cobrar desde la caja

Con un turno abierto, cargá la venta y elegí **Confirmar Cobro → Cobrar con QR Nave**. Para dividir el cobro, cargá primero los renglones de efectivo o tarjeta. MACCELL asigna el saldo al cartel de la sucursal y conserva el carrito en un ticket pendiente. Cada POS admite una intención activa y cada sucursal opera de manera independiente.

El webhook despierta la consulta autenticada del pago. MACCELL valida ambiente, estado, importe, moneda, POS y referencias de ticket e intención. El cierre registra venta, medios de pago, stock y asociación en una transacción. Los reintentos y las consultas simultáneas reutilizan ese cierre. Con la caja abierta, también se consulta la intención periódicamente para recuperar una notificación perdida. El historial del vendedor permite reimprimir el comprobante.

La intención dura diez minutos. El POS se libera cuando Nave confirma el vencimiento o el pago. Si Nave pudo crear la intención pero se perdió la respuesta, el ticket queda en revisión y un webhook válido puede completarlo. Verificá en Nave cualquier resultado incierto antes de cobrar de nuevo. El turno no se puede cerrar con un ticket activo.

Si se pidió factura, el cierre de la venta precede a la emisión. En sandbox la factura queda pendiente y no se contacta ARCA. En producción un resultado fiscal incierto requiere verificar el comprobante en ARCA antes de reemitir.

Para reproducir la regresión en una base PostgreSQL local descartable llamada `nave_test`, con el esquema y ambas migraciones Nave aplicadas y `DATABASE_URL` apuntando a esa base, ejecutá `node --import tsx scripts/tests/nave-automatic-checkout.ts`. El script usa cuatro POS ficticios y un proveedor local simulado.

Si la respuesta de creación se interrumpe y se conoce el ID de la intención en Nave, usá **Recuperar intención** en el mismo ticket. MACCELL comprueba en Nave que coincidan el POS y la referencia antes de retomar la consulta.
