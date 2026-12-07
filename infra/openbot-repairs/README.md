# Avisos inmediatos de reparaciones para OpenBot

El receptor persistente `listen.py` abre una conexión HTTPS a `/api/integrations/openbot/repair-events?live=1`. MACCELL escucha PostgreSQL con LISTEN y envía cada aviso por SSE después del commit. Los comentarios SSE mantienen abierta la conexión. No consultan la base del CRM.

- `repair.created`: alta en pendiente.
- `repair.assigned`: el técnico confirma la asignación a su nombre. Incluye `data.technician.id` y `name`. Retirar, replanificar con el mismo técnico y transferir no emiten este aviso.
- `repair.delivered`: transición a entregada (10).

La migración suma una marca al historial existente y un trigger que notifica el ID del movimiento. Al conectar o reconectar, el receptor primero abre el canal y después recupera el historial desde la activación con la API paginada. La clave primaria del historial en la bandeja SQLite deduplica tanto una retransmisión como el cruce entre recuperación y avisos en vivo.

En Dokploy, el receptor de OpenBot usa el directorio persistente de la bandeja (`OPENBOT_REPAIR_DIR`, por defecto `/data/maccell-repairs`). Reutiliza `events.sqlite3` y `api-token`. Configurar `OPENBOT_REPAIR_EVENTS_URL` con la URL HTTPS del endpoint, sin parámetros. El CRM admite el verificador SHA-256 del encabezado Bearer en `/run/secrets/openbot-repair-verifier` o el token dedicado en `OPENBOT_REPAIR_EVENTS_TOKEN`. El consumidor arranca con `python3 listen.py` y política de reinicio. La tarea anterior por minuto debe quedar deshabilitada.

La tabla local `events` conserva ID, fecha UTC, tipo y JSON de datos. `progress.last_poll` conserva su nombre por compatibilidad y ahora indica la última señal recibida; `reconciled` marca la última recuperación al conectar.

El servicio Compose independiente usa `compose.yaml` y monta `listen.py` como archivo administrado de Dokploy (`../files/listen.py`). Solo comparte el subdirectorio de reparaciones del volumen de OpenBot, con el UID y GID de la bandeja.

### Detector de tomas y WhatsApp

El detector de Reparaciones MACCELL usa `incremental.process` al recibir cambios en la bandeja local. El cursor es el rowid de inserción en `events` (bandeja append-only). Se confirma en la misma transacción SQLite que la clasificación. En un reemplazo de bandeja revisar el cursor antes de continuar. El publicador usa su propia clave HMAC del webhook de la rutina de GERENTE; la credencial de lectura del CRM cumple otra función.

La rutina utiliza `/data/OpenBot/Shared/Data/maccell-avisos-tecnicos/avisos.py`. `preparar` y `guardar` comparten el texto final por ticket. `reservar` y `confirmar` registran cada envío por ID de historial y destinatario. Una reserva interrumpida devuelve `conciliar`. El operador o la rutina debe verificar el historial del chat antes de decidir si corresponde confirmar o reintentar. Los comprobantes pertenecen a WhatsApp; el HTTP 200 del webhook solo acredita recepción en OpenBot.

Dokploy ejecuta `supervisar_avisos.py` cada dos minutos dentro de OpenBot. Si el detector perdió su bloqueo, lo inicia de nuevo. El supervisor concilia los movimientos remitidos con los dos comprobantes individuales. Una entrega incompleta puede volver a activar la rutina después de doce minutos si la búsqueda ya no tiene una reserva vigente. El ID técnico del reintento cambia y el ID del movimiento utilizado para deduplicar cada WhatsApp se conserva. La demora entre recuperaciones aumenta hasta seis horas. Antes de reactivar se verifica que la toma siga vigente. La tarea no consulta periódicamente el catálogo de repuestos.

### Restauración del detector y la rutina

En el directorio persistente del agente Reparaciones MACCELL instalar `seguimiento_pantallas.py`, `eventos_taller.py`, `incremental.py`, `crm_read.py` y `supervisar_avisos.py`. Instalar `avisos.py` junto a su base compartida. Conservar las bases SQLite, el cursor, las reservas de búsqueda y los comprobantes al actualizar. El lector requiere el driver pg8000 y la credencial de solo lectura de la bóveda del agente. El detector necesita la URL privada de la rutina en `OPENBOT_REPAIR_WEBHOOK_URL` o en `.firma-repuestos/url`, y la clave actual en `.firma-repuestos/firma` o en el archivo indicado por `OPENBOT_REPAIR_WEBHOOK_SECRET_FILE`.

En una instalación nueva, tomar el máximo rowid actual de la bandeja como punto de activación, crear `detecciones(id TEXT PRIMARY KEY, estado TEXT, datos TEXT)` en `seguimiento_pantallas.sqlite3` e invocar `incremental.initialize` con esa conexión y ese rowid. Una restauración utiliza el cursor que ya está persistido. Configurar en el servicio OpenBot la tarea `*/2 * * * *` que ejecuta el supervisor desde el directorio del agente.

### Instrucción para la rutina de GERENTE

Al recibir un webhook firmado de toma nueva de pantalla, usar el ticket y el ID de historial. Ejecutar `preparar` con el ticket. Reutilizar el resumen si está listo y respetar la reserva si otra ejecución lo prepara. Cuando corresponda buscar, consultar el stock propio de Repuestos MACCELL en vivo y obtener los módulos de prueba y las opciones externas en una sola consulta por ticket a `catalogo_proveedores.ofertas`. Buscar por modelo o código completo y distinguir variantes. Usar Mobile Rep y VG; considerar Imponik como respaldo si las cuatro primeras fuentes carecen de un módulo útil. Leer la batería cuando esté solicitada. El catálogo se actualiza desde MACCELL.

Para Imponik, usar el primer precio de `precios_ars`, las unidades de `original->>'cantidad'` y las especificaciones de `original->'ficha'`. Omitir agotados, indicar «consultar stock» cuando corresponda y pedir confirmación para listas con más de 36 horas. Guardar un texto breve por ticket con el modelo, dónde se consigue y el precio, incluyendo la variante si cambia la decisión. Si hay ofertas compatibles INCELL y OLED con precio publicado, incluir ambas tecnologías y su precio por proveedor. Agruparlas en una línea por proveedor y conservar las indicaciones de marco y disponibilidad. Si el ticket pide una tecnología, mostrarla primero y señalar la otra como alternativa. Usar la tecnología declarada en la ficha o descripción del proveedor.

Para cada contacto configurado de Brayan y Brian, ejecutar `reservar` con historial, destinatario y ticket. Enviar únicamente si se obtuvo la reserva para ese envío y ejecutar `confirmar` con el comprobante real de WhatsApp. Una entrega ambigua requiere conciliar el chat antes de reintentar. Esta rutina solo procesa tomas nuevas; el ingreso, la asignación y la entrega conservan sus avisos correspondientes.

Para «Módulo de prueba», buscar en la descripción aunque falte la marca. Indicar primero la caja y las ubicaciones de la pieza, con sus observaciones si las tiene (campos de `original`: `caja`, `ubicacion`, `observaciones`). La ausencia de observaciones deja el funcionamiento sin confirmar. Las ubicaciones son para prueba y se distinguen del stock de venta. La planilla se lee durante la importación diaria.

### Proveedor pendiente al intentar cerrar

El CRM registra un único evento `repair.module_supplier_missing` por reparación en la transacción que mantiene abierto el ticket. El detector lee ese evento de la bandeja SSE y pide el WhatsApp individual a GERENTE por la CLI local con el ID estable del evento. El archivo privado `proveedor-contactos.json`, junto al detector, relaciona los IDs de técnico del CRM con contactos verificados. Si falta una correspondencia, el pedido queda pendiente. La columna `avisos_proveedor.delivery` es el identificador de la tarea de GERENTE para consultar su respuesta y el comprobante de WhatsApp.
