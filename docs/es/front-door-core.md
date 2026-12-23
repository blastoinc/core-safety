# Integración con Blasto Core

Core Safety permanece activo como punto de entrada obligatorio en todas las implementaciones de Blasto Core. Mantenga el modo predeterminado `enforce`. Configure UPSTREAM_CORE_URL o vincule CORE_SERVICE. Dirija las solicitudes al servicio de seguridad y limite el acceso directo a Core. Verifique la firma, el método, la ruta, el resumen del cuerpo, la vigencia y el identificador de un solo uso. Mantenga los controles de acceso existentes.

Las rutas de estado, inicio de sesión y eventos pasan sin análisis de contenido. Las tareas, respuestas, cargas de archivos e instrucciones de herramientas se revisan antes de enviarse. Revise también las herramientas antes de ejecutarlas.

Si recibe un error 403 con safety_blocked, muestre safe_response si está disponible. En caso contrario, muestre el motivo. Si recibe un error 503, vuelva a intentarlo más tarde sin omitir la revisión.
