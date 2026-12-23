# Core Safety

Core Safety permanece activo como punto de entrada obligatorio en todas las implementaciones de Blasto Core. Las aplicaciones de inteligencia artificial de terceros pueden optar por usarlo. El proyecto no entrena modelos ni incluye sus pesos.

El modo predeterminado es `enforce`. El sistema siempre bloquea las detecciones S1. De forma predeterminada, si falla el clasificador, el sistema rechaza las solicitudes con contenido. En casos dudosos, permite la solicitud y registra la decisión.

Use Node 20.19 o posterior. Ejecute `npm ci` y `npm run build`. Para una prueba sin conexión, ejecute `CORE_SAFETY_LAYER2_BACKEND=heuristic-local npm start`. Esta opción tiene cobertura limitada.

Consulte la [API](api.md), las [categorías](taxonomy.md) y la [integración con Core](front-door-core.md). Para instalar el servicio, elija [Cloudflare](deployment-cloudflare.md) o [Docker](deployment-docker.md). Revise qué datos recibirá el proveedor antes de enviar información real.

Consulte la [instalación local sin conexión](deployment-local.md) y la [gestión de S1](csam-handling.md).
