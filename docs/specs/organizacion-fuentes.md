# Especificación: organización de fuentes RSS

## Objetivo

Ayudar a una persona a localizar rápidamente sus fuentes favoritas y las noticias nuevas que pueden interesarle.

## Requisitos funcionales

### Fuentes y etiquetas

- Al crear o editar una fuente, permitir asignarle cero o más etiquetas.
- Las etiquetas se introducen manualmente y se reutilizan cuando ya existen.
- Una fuente puede pertenecer a varias etiquetas.
- Las etiquetas no generan copias de una fuente.
- Eliminar una etiqueta de una fuente no elimina la fuente ni sus entradas.

### Vista de pestañas

- Sustituir el orden automático actual por el orden manual de fuentes.
- Permitir reordenar fuentes arrastrando sus pestañas.
- Persistir el orden entre aperturas del popup.
- Permitir seleccionar varias etiquetas como filtros simultáneos.
- Mostrar cada fuente una sola vez, conservando el orden manual entre las fuentes visibles.
- Sin filtros seleccionados, mostrar todas las fuentes.
- Al quitar filtros, recuperar todas las fuentes sin alterar el orden guardado.

### Vista de nube

- No mostrar filtros ni agrupaciones por etiquetas.
- Ofrecer dos criterios configurables:
  1. Cantidad de entradas sin leer.
  2. Fecha de la entrada más reciente.
- Reflejar el criterio seleccionado mediante el tamaño de las pastillas; las fuentes con mayor valor se muestran más grandes.
- Mantener el clic de una pastilla para abrir las entradas de esa fuente.

### Persistencia y compatibilidad

- Guardar etiquetas, orden y preferencias en el almacenamiento local existente.
- Las fuentes existentes sin etiquetas deben seguir funcionando y mostrarse sin etiqueta.
- La importación/exportación JSON debe conservar los nuevos campos cuando estén presentes.
- La exportación CSV debe conservarse compatible o ampliarse de forma que las etiquetas no se pierdan al exportar e importar. El formato definitivo queda como pregunta abierta.

## Criterios de aceptación

1. Se puede asignar más de una etiqueta a una fuente y editar sus etiquetas.
2. Reordenar pestañas cambia el orden visible y este se conserva al cerrar y abrir el popup.
3. Seleccionar varias etiquetas filtra las fuentes y ninguna aparece duplicada.
4. Limpiar los filtros vuelve a mostrar todas las fuentes en el orden manual guardado.
5. En la nube, cambiar de criterio actualiza el tamaño relativo según entradas sin leer o fecha más reciente.
6. Las etiquetas no afectan el contenido ni el orden de la nube.
7. Fuentes y preferencias anteriores cargan sin errores.
8. JSON preserva etiquetas y orden; el comportamiento CSV queda definido antes de implementar.

## Proyecto y convenciones

- Extensión Firefox Manifest V2, sin dependencias.
- Interfaz en `popup.html`, estilos en `popup.css`, lógica en `popup.js`, actualizaciones de feeds en `background.js`.
- Preferir cambios pequeños y reutilizar el almacenamiento y patrones actuales.
- No añadir dependencias ni cambiar la arquitectura para esta función.

## Comandos y verificación

- Comprobar sintaxis: `node --check popup.js`.
- Empaquetar desde PowerShell: `Compress-Archive -Path manifest.json,popup.html,popup.css,popup.js,background.js,README.md,icons -DestinationPath dist\lector-rss.xpi -Force`.
- Verificación manual en Firefox: cargar la extensión desde `about:debugging` y revisar asignación de etiquetas, reordenación, filtros combinados, persistencia, ambos criterios de nube e importación/exportación.
- No crear pruebas automatizadas salvo petición explícita.

## Límites

- Sin etiquetado ni priorización automáticos.
- Sin cambios al mecanismo de lectura, notificaciones o autenticación de fuentes.
- Sin categorías jerárquicas: las categorías son etiquetas planas.

## Preguntas abiertas

- Al combinar etiquetas, ¿mostrar fuentes que coincidan con cualquiera de ellas (OR) o que tengan todas las seleccionadas (AND)?
- Para la nube, si varias fuentes empatan en fecha de última noticia, ¿cómo se resuelve el empate? El orden manual existente puede servir como desempate.
- ¿CSV incluirá etiquetas en una columna separada por un delimitador fijo? JSON no tiene esta limitación.
