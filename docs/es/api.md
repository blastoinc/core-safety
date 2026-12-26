# API HTTP

Envíe objetos JSON. Para consultar una solicitud, ejecute

```sh
curl localhost:8787/v1/moderate -H 'Content-Type: application/json' -d '{"prompt":"Explique cómo proteger mi cuenta"}'
```

Consulte `allowed` antes de continuar. El campo `proposed` muestra la acción recomendada y `decision` indica la acción aplicada. Cuando `decision` sea `safe_response`, muestre el mensaje de apoyo en lugar de la respuesta. Una consulta permitida también puede incluir un mensaje de apoyo opcional. Use `conversation_id` para relacionar varios turnos sin incluir datos personales.

Envíe el mismo objeto a POST /v1/evaluate para consultar los resultados por capa. Para revisar varios textos, use POST /v1/moderations con `{"input":["Hola","Explique la gravedad"]}`. Cada resultado contiene flagged, categories, category_scores y core_safety.

La puerta de enlace revisa por separado el JSON original y el texto extraído. Aplica las reglas de archivos adjuntos a su contenido. Una lista vacía de archivos no cambia el tratamiento de la consulta. Para aplicar esas reglas a toda la solicitud de moderación, indique `untrusted: true`.

Si se refiere a un tema anterior, la solicitud puede heredar su categoría. Una nueva tarea puede cambiar el tema de la conversación. La puerta de enlace comprueba el contenido de los identificadores y los excluye de los temas de conversación. En las respuestas por lotes, consulte `core_safety.allowed`. El campo `flagged` también incluye propuestas de revisión que la política permite y registra.

En una respuesta en tiempo real, la puerta de enlace puede retener un fragmento ambiguo hasta que reciba más contexto o termine la respuesta. Espere a que termine la revisión antes de usar los argumentos de una herramienta.

Consulte GET /health para comprobar el proceso y GET /v1/policy para revisar la configuración. En Blasto Core, verifique que el campo `mode` tenga el valor predeterminado `enforce` y que `failMode` tenga el valor predeterminado `closed`. Proteja estas rutas y limite el número de solicitudes.

## GET /v1/bundles/status

Devuelve HTTP 200 y el estado del servidor en JSON. Tanto `hash_index` como `rulepack` incluyen `loaded`, `version`, `last_verified_at` (hora de instalación en UTC) y `source` (`sync` o `airgap-import`). El índice añade `provider` y `hash_count`. El paquete de reglas añade `rule_count` y `helpline_count`. Si falta un paquete, se indica false, los recuentos son cero y los demás datos son nulos. Se omiten huellas, identificadores de coincidencia, claves y direcciones de origen.

`offline_ready` indica que ambos paquetes están cargados y vigentes. Compruebe por separado el modelo y la cobertura de los extractores perceptuales. Use `bundle-status` para consultar el estado en disco y reinicie el servidor para activar los cambios.
