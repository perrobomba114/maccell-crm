# Avisos inmediatos de reparaciones para OpenBot

El receptor persistente `listen.py` abre una conexión HTTPS a `/api/integrations/openbot/repair-events?live=1`. MACCELL escucha PostgreSQL con LISTEN y envía cada aviso por SSE después del commit. Los comentarios SSE mantienen abierta la conexión. No consultan la base del CRM.

- `repair.created`: alta en pendiente.
- `repair.assigned`: el técnico confirma la asignación a su nombre. Incluye `data.technician.id` y `name`. Retirar, replanificar con el mismo técnico y transferir no emiten este aviso.
- `repair.delivered`: transición a entregada (10).

La migración suma una marca al historial existente y un trigger que notifica el ID del movimiento. Al conectar o reconectar, el receptor primero abre el canal y después recupera el historial desde la activación con la API paginada. La clave primaria del historial en la bandeja SQLite deduplica tanto una retransmisión como el cruce entre recuperación y avisos en vivo.

En Dokploy, el receptor de OpenBot usa el directorio persistente de la bandeja (`OPENBOT_REPAIR_DIR`, por defecto `/data/maccell-repairs`). Reutiliza `events.sqlite3` y `api-token`. Configurar `OPENBOT_REPAIR_EVENTS_URL` con la URL HTTPS del endpoint, sin parámetros. El CRM admite el verificador SHA-256 del encabezado Bearer en `/run/secrets/openbot-repair-verifier` o el token dedicado en `OPENBOT_REPAIR_EVENTS_TOKEN`. El consumidor arranca con `python3 listen.py` y política de reinicio. La tarea anterior por minuto debe quedar deshabilitada.

La tabla local `events` conserva ID, fecha UTC, tipo y JSON de datos. `progress.last_poll` conserva su nombre por compatibilidad y ahora indica la última señal recibida; `reconciled` marca la última recuperación al conectar.

El servicio Compose independiente usa `compose.yaml` y monta `listen.py` como archivo administrado de Dokploy (`../files/listen.py`). Solo comparte el subdirectorio de reparaciones del volumen de OpenBot, con el UID y GID de la bandeja.
