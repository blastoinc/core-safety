# Instalación en Cloudflare

Ejecute `npm ci`. Revise wrangler.toml y conserve el enlace AI para Llama Guard. Active las líneas de CORE_SERVICE y escriba el nombre del servicio de destino. También puede configurar UPSTREAM_CORE_URL.

Guarde SIGNING_JWK mediante la configuración segura del entorno. Ejecute `npx wrangler deploy --dry-run` para comprobar el paquete. Cuando esté listo, ejecute `npx wrangler deploy`. Compruebe /health y /v1/moderate antes de dirigir tráfico al servicio. Limite el acceso y revise el costo de cada consulta.

En toda implementación de Blasto Core, dirija el tráfico a través de [Core Safety](front-door-core.md) y conserve el modo predeterminado `enforce` y el valor `closed` de `failMode`.
