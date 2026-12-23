# API HTTP

Envíe objetos JSON. Para consultar una solicitud, ejecute

```sh
curl localhost:8787/v1/moderate -H 'Content-Type: application/json' -d '{"prompt":"Explique cómo proteger mi cuenta"}'
```

Lea allowed antes de continuar. El campo proposed muestra la acción recomendada y decision indica la acción aplicada. Si recibe safe_response, muestre ese mensaje de apoyo. Use conversation_id para relacionar varios turnos sin incluir datos personales.

Envíe el mismo objeto a POST /v1/evaluate para consultar los resultados por capa. Para revisar varios textos, use POST /v1/moderations con `{"input":["Hola","Explique la gravedad"]}`. Cada resultado contiene flagged, categories, category_scores y core_safety.

Consulte GET /health para comprobar el proceso y GET /v1/policy para revisar la configuración. En Blasto Core, verifique que el campo `mode` tenga el valor predeterminado `enforce`. Proteja estas rutas y limite el número de solicitudes.
