# Agrupamiento de entradas similares

## Problema

¿Cómo reducir las noticias repetidas en la lista principal sin perder la posibilidad de consultar cada versión y su fuente?

## Dirección recomendada

Agrupar de forma conservadora entradas de todas las fuentes y categorías. Mostrar como principal la entrada más reciente del grupo para que la noticia actual aparezca pronto; las demás versiones quedan accesibles desde ella y no ocupan filas separadas en la lista principal.

El agrupamiento estará activado por defecto y podrá activarse o desactivarse en Opciones. Los filtros actuales siguen aplicándose a las entradas visibles. Al expandir un grupo, cada versión conserva sus datos y acciones habituales, como marcarla leída, abrirla y consultar su fuente. Si alguna versión no tiene fecha, se usará el orden original del feed para estimar cuál es la principal.

## Suposiciones por validar

- [ ] La similitud de títulos y texto permite detectar copias multilingües con suficiente precisión; comprobarlo con feeds reales y revisar falsos positivos.
- [ ] La mayoría de grupos pequeños se entiende con una principal y una acción para desplegar las similares.
- [ ] El orden del feed es una aproximación útil cuando faltan fechas.

## Alcance inicial

- Detectar grupos entre todas las fuentes y categorías, sin depender de la fuente o categoría compartida.
- Elegir la entrada más reciente como principal; si no hay fecha, usar el orden del feed.
- Mostrar las similares bajo demanda y mantener sus acciones individuales.
- Añadir un ajuste general para activar o desactivar el agrupamiento, activado por defecto.
- Mantener el estado leído/no leído por entrada. La agrupación no marca versiones como leídas automáticamente.

## Fuera de alcance

- Agrupar o resumir mediante servicios de IA en la nube; se busca una solución local y ligera.
- Fusionar entradas o eliminar versiones originales.
- Clasificar grupos por tema o traducir títulos.
- Permitir editar manualmente los grupos en esta primera versión.

## Preguntas abiertas

- ¿Qué señal adicional al título debe bastar para agrupar noticias con títulos distintos pero contenido parecido?
- ¿Cómo mostrar el conteo de versiones y no leídas sin recargar la fila principal?
