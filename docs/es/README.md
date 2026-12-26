# Core Safety

Core Safety permanece activo como punto de entrada obligatorio en todas las implementaciones de Blasto Core. Las aplicaciones de inteligencia artificial de terceros pueden optar por usarlo. El proyecto no entrena modelos ni incluye sus pesos.

El modo predeterminado es `enforce`. El sistema siempre bloquea las detecciones S1. De forma predeterminada, si falla el clasificador, el sistema rechaza las solicitudes con contenido. En casos dudosos, permite la solicitud y registra la decisión. Estos valores permanecen fijos. Los SDK y la línea de comandos no incluyen un interruptor de modo.

Use Node 20.19 o posterior. Ejecute `npm ci` y `npm run build`. Para una prueba sin conexión, ejecute `CORE_SAFETY_LAYER2_BACKEND=heuristic-local npm start`. Esta opción tiene cobertura limitada.

Consulte la [API](api.md), las [categorías](taxonomy.md) y la [integración con Core](front-door-core.md). Para instalar el servicio, elija [Cloudflare](deployment-cloudflare.md) o [Docker](deployment-docker.md). Revise qué datos recibirá el proveedor antes de enviar información real.

Consulte la [instalación local sin conexión](deployment-local.md) y la [gestión de S1](csam-handling.md).

## Ejecute el Worker de Blasto

El repositorio incluye el módulo compilado `generated/blasto/program.wasm`. Después de instalar las dependencias, ejecute `npm test`. Para probar el Worker localmente, ejecute `npx wrangler dev --local --var CORE_SAFETY_LAYER2_BACKEND:heuristic-local`. En otra terminal, ejecute `curl localhost:8787/health`.

Las reglas y las decisiones se encuentran en `blasto/`. TypeScript se encarga de la red, el almacenamiento y las firmas.

Si modifica los archivos de `blasto/`, instale el compilador de Blasto y Rust. Indique la ruta del compilador con `BLASTO_BIN` si es necesario. Ejecute `rustup target add wasm32-wasip1`, `npm run test:blasto`, `npm run build:blasto` y `npm test`. Incluya el módulo actualizado en el mismo cambio.
