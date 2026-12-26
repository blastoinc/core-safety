# Integración con Blasto Core

Core Safety permanece activo como punto de entrada obligatorio en todas las implementaciones de Blasto Core. Mantenga el modo predeterminado `enforce`. Configure UPSTREAM_CORE_URL o vincule CORE_SERVICE. Dirija las solicitudes al servicio de seguridad y limite el acceso directo a Core. Verifique la firma, el método, la ruta, el resumen del cuerpo, la vigencia y el identificador de un solo uso. Mantenga los controles de acceso existentes.

Las rutas de estado, inicio de sesión y eventos pasan sin análisis de contenido. Lo mismo ocurre con las solicitudes de control a `/api/trust`, `/api/config` y sus subrutas. La puerta de enlace firma estas solicitudes con `screened=false` y Core sigue verificando los permisos. No envíe instrucciones de usuario por estas rutas.

La puerta de enlace revisa los mensajes, las tareas, las respuestas, los archivos y las instrucciones de herramientas antes de enviarlos. Incluye en el análisis los valores de los parámetros de consulta. Si el texto está vacío o solo contiene espacios en blanco, signos de puntuación o delimitadores JSON, se omite el clasificador. Se mantienen los filtros previos, las reglas y las comprobaciones de huellas configuradas. La firma conserva `screened=true`. Revise también las herramientas antes de ejecutarlas.

Las solicitudes autenticadas de los nodos de trabajo a `/api/nodes/{id}/heartbeat`, `/api/nodes/{id}/complete`, `/api/nodes/{id}/checkpoint` y `/api/nodes/secrets` omiten el clasificador del modelo. Siguen vigentes las reglas, las huellas y S1, también con cargas grandes de heartbeat y complete. Las solicitudes sin encabezado Authorization conservan la revisión completa y el cierre ante fallos. Las cargas que superan el límite de bytes devuelven 413.

Se revisa cada modelo, incluidos Claude, Grok, OpenAI, Gemini y los modelos de pesos abiertos. El nombre del proveedor o del modelo en los encabezados o en el JSON no omite las reglas S1 a S7, el seguimiento de la conversación, el clasificador ni el juez. Las rutas con contenido se firman con `screened=true`.

## Errores

Si recibe un error 403 con safety_blocked, muestre safe_response si está disponible. En caso contrario, muestre el motivo. Si recibe un error 503, vuelva a intentarlo más tarde sin omitir la revisión.
