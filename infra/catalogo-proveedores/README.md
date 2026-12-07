# Catálogo privado de proveedores

El proceso diario de Dokploy se ejecuta a las 06:00 de San Luis en el servicio dedicado importador de MACCELL. Lee las listas de módulos y baterías y reemplaza las ofertas de cada proveedor en una transacción de PostgreSQL. Una descarga fallida conserva la carga anterior. La rutina de repuestos consulta el catálogo con el lector del CRM y lee por separado el stock propio.

`catalogo.sql` prepara el esquema en la base MACCELL. Requiere los roles existentes de lectura de la IA y de escritura del importador. La conexión del importador se provisiona en su volumen privado, en `/catalogo/conexion.json`. Las dependencias Python están fijadas por URL y SHA-256 en `wheels.json`.

Mobile Rep cruza la lista con su registro de agotados. El campo `original` conserva la fila publicada y la descripción de la calidad. VG conserva las celdas originales y los dos precios cuando los publica. El rojo significa agotado. Una celda sin esa marca significa consultar. La fecha `actualizado` indica cuándo se leyó la fuente.

Imponik usa un Chromium privado en la red interna del importador. A las 06:15 de San Luis el trabajo diario inicia sesión con las credenciales provisionadas en `/catalogo/imponik.json` y recorre el catálogo mayorista publicado de módulos y baterías. Cada oferta conserva el precio que muestra la ficha, el precio de lista, la cantidad publicada, el texto descriptivo y las especificaciones. La tienda puede ocultar artículos sin stock. La ausencia de una fila indica que no se publicó en esa captura.

El comando `PYTHONPATH=/catalogo/lib python3 /catalogo/imponik.py` toma un bloqueo exclusivo y publica la captura completa en la misma tabla que los demás proveedores. Una sesión vencida, una página incompleta o una ficha ilegible cancela la publicación y mantiene la última captura.

Para restaurar en un volumen nuevo, copiar `catalogo.py`, `imponik.py` y `wheels.json` a `/catalogo`. Instalar en `/catalogo/lib` las ruedas del manifiesto verificando su SHA-256. Provisionar los archivos privados con permisos 0600. En Dokploy, las dos tareas del servicio `importador` utilizan la zona `America/Argentina/San_Luis`, los cron `0 6 * * *` y `15 6 * * *` y el comando `PYTHONPATH=/catalogo/lib python3 /catalogo/<script>` para `catalogo.py` e `imponik.py`, respectivamente. El volumen persistente conserva scripts, dependencias y configuración al recrear el servicio.

La tarea independiente de módulos de prueba ejecuta `modulos_prueba.py` a las 06:00 en el mismo servicio, zona horaria y entorno Python. Lee la URL de exportación CSV de la hoja configurada en `/catalogo/modulos-prueba.url`. Publica una fila por caja y ubicación bajo el proveedor «Módulo de prueba». Conserva las observaciones, omite placas y baterías y deja los precios vacíos. El estado físico se interpreta según las observaciones del taller.
