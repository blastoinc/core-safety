# Instalación con Docker

Para realizar una prueba local, ejecute `CORE_SAFETY_LAYER2_BACKEND=heuristic-local docker compose up --build`. Consulte http://localhost:8787/health. Configure UPSTREAM_CORE_URL con una dirección accesible desde el contenedor.

Para usar Ollama, ejecute `docker compose --profile qwen up -d --build`. Instale por separado Qwen3Guard Gen 0.6B y ajuste CLASSIFIER_MODEL al nombre disponible. Compruebe la lista con `docker compose --profile qwen exec ollama ollama list`. Si el modelo no está disponible, el servicio rechaza las solicitudes que requieren su análisis. Configure la firma persistente antes de usar el servicio en producción.

En toda implementación de Blasto Core, dirija el tráfico a través de [Core Safety](front-door-core.md) y conserve el modo predeterminado `enforce` y el valor `closed` de `failMode`.
