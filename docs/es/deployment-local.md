# Instalación local sin conexión

Instale Node 20.19 o posterior. Ejecute `npm ci` y `npm run build` y prepare los pesos autorizados de la capa 2 antes de desconectar la red. Use Ollama, vLLM o llama.cpp. Configure `CLASSIFIER_MODEL` y `CLASSIFIER_URL` para el servicio local de chat y `UPSTREAM_CORE_URL` para Core. Mantenga los jueces opcionales, los analizadores multimedia y las rutas de proveedores en la red local o restrinja su acceso. Bloquee el tráfico externo y pruebe el servicio sin conexión.

La firma de solicitudes y su verificación con Ed25519 funcionan sin conexión. Conserve localmente la clave pública de verificación y configure de forma segura una clave de firma estable para los reinicios. Transfiera las [exportaciones firmadas](csam-handling.md) por un canal autorizado. Verifique la clave pública de los paquetes por separado. Use un directorio fuera del repositorio y limite los permisos de escritura al instalador.

```sh
export CORE_SAFETY_BUNDLE_DIR="$HOME/core-safety-store"
export CORE_SAFETY_BUNDLE_PUBLIC_KEY="$HOME/bundle-public.json"
export CORE_SAFETY_LOCALE=es-ES
node dist/src/cli.js import-bundle --kind hash-index --file index.json
node dist/src/cli.js import-bundle --kind rulepack --file rules.json
node dist/src/cli.js bundle-status
node dist/src/cli.js serve
```

Salvo `serve`, estos comandos también aceptan `--bundle-dir` y `--public-key`. Indique una clave pública Ed25519 en formato JWK o en base64url sin relleno, o la ruta de un archivo con cualquiera de esos formatos. Configure juntas las dos variables del almacén. El servidor verifica los paquetes al arrancar. Puede instalar una sola clase de paquete. Si falta el almacén, falla la lectura o la validación de la firma o del formato, o caduca un paquete, el servidor no arranca. Si caduca durante el uso, se detienen las comprobaciones afectadas. Mantenga el reloj en hora.

Compruebe en `GET /v1/policy` que el modo sea `enforce` y que `failMode` sea `closed`. Use siempre Core Safety como punto de entrada de Blasto Core. El sistema bloquea S1 en todos los modos.

## Actualizaciones con conexión

Programe `node dist/src/cli.js sync` con una o ambas variables `CORE_SAFETY_HASH_FEED_URL` y `CORE_SAFETY_RULEPACK_FEED_URL`. También puede usar `--hash-url` y `--rulepack-url`. Use HTTPS sin redirecciones. Si define `CORE_SAFETY_FEED_TOKEN`, se envía autorización de tipo Bearer a cada origen configurado. Ejecute comandos separados para distintos dominios de confianza. La opción `--auth-header` sustituye el valor de Authorization. Evite introducir datos sensibles en la línea de comandos.

Sirva el paquete firmado directamente. Con `--provider hma` puede entregar también un objeto cuya propiedad `hma` contenga el paquete. Se comprueba el proveedor firmado. Sustituya `hma` por `ncmec`, `thorn`, `photodna` o `custom` según corresponda. Convierta los formatos propios antes de firmar. Ejecute un solo instalador a la vez. El comando verifica todas las actualizaciones antes de reemplazar `bundles.json` de forma atómica. Si falla la descarga o verificación, devuelve un código distinto de cero y conserva la versión anterior. Reinicie el servidor y consulte el [estado](api.md). Durante el servicio no se necesita conexión al origen.

Actualice periódicamente las huellas, los pesos de la capa 2, las reglas y los mensajes de ayuda de la capa 1 y los analizadores opcionales de imágenes o archivos multimedia. Pruebe cada cambio. Coordine la rotación de claves Ed25519 de las solicitudes con los verificadores. Para cambiar la clave de paquetes, verifique las nuevas exportaciones en otro directorio y cambie el directorio y la clave a la vez. Use también otro directorio si el almacén está dañado o han caducado varios paquetes de importación.
