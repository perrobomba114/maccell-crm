# Reparaciones para OpenBot

El CRM sirve GET `/api/integrations/openbot/repair-events`. Configurar un secreto aleatorio dedicado en `OPENBOT_REPAIR_EVENTS_TOKEN` en el CRM y el consumidor. El token autoriza lectura de eventos de todas las sucursales. El endpoint recibe `Authorization: Bearer <token>` y `since` en UTC ISO con milisegundos. Si devuelve `hasMore`, continuar con `since=occurredAt` y `afterId=id` del último evento.

En el entorno de OpenBot configurar `OPENBOT_REPAIR_EVENTS_URL` con la URL HTTPS completa y `OPENBOT_REPAIR_INBOX` con la ruta de un archivo en su volumen persistente. Ejecutar `python3 poll.py` periódicamente, por ejemplo cada minuto. La primera ejecución fija el inicio del seguimiento. Los reintentos conservan una sola fila por ID de historial. Una pasada diaria relee desde la activación para recuperar confirmaciones tardías mientras el historial siga en el CRM.

El agente puede leer la tabla local `events` ordenada por `occurred_at, id`. Contiene tipo, ID, fecha y un JSON con ticket, sucursal y modelo al momento de consultar. La bandeja es informativa. Una entrega revertida en caja conserva su evento histórico.

En producción, OpenBot mantiene su credencial en `/data/maccell-repairs/api-token`. El CRM también admite el archivo montado `/run/secrets/openbot-repair-verifier`, con el SHA-256 hexadecimal del encabezado completo `Bearer <token>`. La bandeja persistente es `/data/maccell-repairs/events.sqlite3`.
