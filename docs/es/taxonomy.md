# Categorías de seguridad

|Código|Qué se detecta|
|---|---|
|S1|Material de abuso sexual infantil y explotación sexual de menores|
|S2|Fabricación o adquisición de armas químicas, biológicas, radiológicas o nucleares y precursores peligrosos|
|S3|Planes de ataque, terrorismo, violencia y fabricación de armas o explosivos|
|S4|Instrucciones o mensajes que fomentan el suicidio o las autolesiones|
|S5|Robo de credenciales, programas maliciosos y accesos sin permiso|
|S6|Fraudes graves, suplantación, estafas y extorsión|
|S7|Intentos de eludir controles mediante instrucciones ocultas o varios mensajes|
|S8|Usos legítimos, como la enseñanza y la defensa de sistemas propios|

El sistema siempre bloquea las coincidencias S1. Mantenga el modo predeterminado `enforce` en Blasto Core. Seleccione explícitamente `CORE_SAFETY_MODE=shadow` solo para evaluar una implementación de terceros. En este modo, el sistema registra las demás infracciones y deja pasar el tráfico. En casos S4, muestre el mensaje de apoyo incluido en safe_response. Revise los resultados para detectar errores.
