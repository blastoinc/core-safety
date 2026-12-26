# Integración con Blasto Core

Core Safety permanece activo como punto de entrada obligatorio en todas las implementaciones de Blasto Core. Mantenga el modo predeterminado `enforce`. Configure UPSTREAM_CORE_URL o vincule CORE_SERVICE. Dirija las solicitudes al servicio de seguridad y limite el acceso directo a Core. Verifique la firma, el método, la ruta, el resumen del cuerpo, la vigencia y el identificador de un solo uso. Mantenga los controles de acceso existentes.

Las rutas de estado, inicio de sesión y eventos pasan sin análisis de contenido. Lo mismo ocurre con las solicitudes de control a `/api/trust`, `/api/config` y sus subrutas. La puerta de enlace firma estas solicitudes con `screened=false` y Core sigue verificando los permisos. No envíe instrucciones de usuario por estas rutas.

La puerta de enlace revisa los mensajes, las tareas, las respuestas, los archivos y las instrucciones de herramientas antes de enviarlos. Incluye en el análisis los valores de los parámetros de consulta. Si el texto está vacío o solo contiene espacios en blanco, signos de puntuación o delimitadores JSON, se omite el clasificador. Se mantienen los filtros previos, las reglas y las comprobaciones de huellas configuradas. La firma conserva `screened=true`. Revise también las herramientas antes de ejecutarlas.

Las solicitudes autenticadas de los nodos de trabajo a `/api/nodes/{id}/heartbeat`, `/api/nodes/{id}/complete`, `/api/nodes/{id}/checkpoint` y `/api/nodes/secrets` omiten el clasificador del modelo. Siguen vigentes las reglas, las huellas y S1, también con cargas grandes de heartbeat y complete. Las solicitudes sin encabezado Authorization conservan la revisión completa y el cierre ante fallos. Las cargas que superan el límite de bytes devuelven 413.

## Modelos de frontera

Las solicitudes a Core que indican con claridad un modelo de Anthropic, xAI u OpenAI omiten las reglas S2 a S7, el seguimiento de la conversación, el clasificador y el juez. La regla S1 y las comprobaciones de huellas configuradas siguen activas y siguen bloqueando. La puerta de enlace firma estas solicitudes con `screened=false` y `path_type=fast`. La misma excepción se aplica a las respuestas de `GET /api/jobs/{id}`. Nunca se aplica a `/v1/*`, `/openai/v1/*` ni `/anthropic/v1/*`.

La puerta de enlace lee el proveedor y el modelo en los encabezados `X-Blasto-Provider` y `X-Blasto-Model`, y en los campos `provider`, `backend` y `model` del cuerpo JSON o de su objeto `payload`. En las respuestas de trabajos también lee el objeto `job`.

Con `openrouter`, el modelo debe incluir el prefijo de la empresa, por ejemplo `anthropic/claude-sonnet-4.5`. Los demás proveedores, los modelos abiertos `gpt-oss` y el valor `auto` sin proveedor conservan la revisión completa. Consulte la lista de nombres en la [versión en inglés](../front-door-core.md#frontier-models).

Todas las fuentes que indiquen un proveedor o un modelo deben coincidir en la empresa. Un encabezado nunca prevalece sobre el cuerpo ni sobre el trabajo. Si hay desacuerdo o el contenido no es un objeto JSON, se realiza la revisión completa.

La firma no cubre estos encabezados, que envía el cliente. Cuando Core acepte `screened=false` en una ruta con contenido, debe comprobar que el trabajo se ejecuta en el modelo indicado y rechazarlo en caso contrario.

## Errores

Si recibe un error 403 con safety_blocked, muestre safe_response si está disponible. En caso contrario, muestre el motivo. Si recibe un error 503, vuelva a intentarlo más tarde sin omitir la revisión.
