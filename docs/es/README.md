# Core Safety

Revise solicitudes, respuestas y llamadas a herramientas antes de enviarlas a Blasto Core u otra aplicación de inteligencia artificial. El proyecto no entrena modelos ni incluye sus pesos.

Use Node 20.19 o posterior. Ejecute `npm ci` y `npm run build`. Para una prueba sin conexión, ejecute `CORE_SAFETY_LAYER2_BACKEND=heuristic-local npm start`. Esta opción tiene cobertura limitada.

Consulte la [API](api.md), las [categorías](taxonomy.md) y la [integración con Core](front-door-core.md). Para instalar el servicio, elija [Cloudflare](deployment-cloudflare.md) o [Docker](deployment-docker.md). Revise qué datos recibirá el proveedor antes de enviar información real.
