# Especificación: organización de fuentes RSS

## Objetivo

Ayudar a una persona a localizar rápidamente sus fuentes favoritas y las noticias nuevas que pueden interesarle.

## Requisitos funcionales

### Fuentes y etiquetas

- Al crear o editar una fuente, exigir al menos una categoría.
- El campo de categorías sugiere etiquetas existentes y permite crear nuevas; se pueden asignar varias.
- Una fuente puede pertenecer a varias etiquetas.
- Las etiquetas no generan copias de una fuente.
- Eliminar una etiqueta de una fuente no elimina la fuente ni sus entradas.

### Lista global y categorías

- Mostrar siempre la nube de categorías y la lista global de entradas; no ofrecer pestañas por fuente ni una preferencia para alternar vistas.
- Mostrar una pastilla por etiqueta/categoría; su tamaño representa el total de entradas sin leer de las fuentes que la tienen.
- Hacer que pulsar una categoría filtre la lista global; se pueden combinar varias con semántica OR y pulsar otra vez para quitarla.
- Ocultar el conteo cuando sea cero; mostrarlo en categorías si es mayor que cero.
- Configurar desde el menú contextual de cada categoría si sus entradas cuentan para el icono de Firefox.
- El contador del icono suma las entradas sin leer de las categorías activadas; actualizarlo al marcar entradas como leídas.
- El menú contextual permite marcar como leídas todas las entradas de esa categoría.
- Mostrar el nombre de la fuente en texto secundario debajo de cada entrada.
- Al abrir una entrada, marcarla como leída y mostrar su descripción; ofrecer el enlace web.

### Persistencia y compatibilidad

- Guardar etiquetas y categorías incluidas en el contador en el almacenamiento local existente.
- Migrar fuentes antiguas sin categorías a «General» y convertir avisos por fuente anteriores en categorías incluidas en el contador.
- La importación/exportación JSON debe conservar los nuevos campos cuando estén presentes.
- Exportar CSV con columnas title, url y tags; importar también archivos anteriores con notify y sin tags.

## Criterios de aceptación

1. Se puede asignar más de una etiqueta a una fuente y editar sus etiquetas.
2. Cada categoría filtra la lista global y se pueden combinar varias sin duplicar entradas.
3. Quitar los filtros vuelve a mostrar todas las entradas.
4. La portada muestra todas las entradas con el nombre de su fuente.
5. Abrir una entrada la marca como leída y permite acceder a su descripción y enlace.
6. El menú contextual activa/desactiva una categoría para el contador y permite marcar sus entradas como leídas.
7. Fuentes antiguas reciben «General» y convierten sus avisos previos en categorías del contador.
8. JSON y CSV preservan las categorías y permiten importar archivos anteriores.

## Proyecto y convenciones

- Extensión WebExtension Manifest V3, sin dependencias.
- Código de extensión bajo `src/`: popup principal en la raíz, lector e importador en `src/views/`, fragmentos de configuración en `src/views/settings/`, servicios en `src/services/`, integración con las API del navegador y parser offscreen en `src/background/`.
- Preferir cambios pequeños y reutilizar el almacenamiento y patrones actuales.
- No añadir dependencias ni cambiar la arquitectura para esta función.

## Comandos y verificación

- Comprobar sintaxis: `node --check dist/firefox/src/main.js` y `node --check dist/firefox/src/background/background.js`.
- Preparar Chrome desde PowerShell: `pwsh -NoProfile -ExecutionPolicy Bypass -File docs/scripts/preparar-chrome.ps1`.
- Verificación manual en Firefox: cargar la extensión desde about:debugging y revisar autocompletado, filtros combinados, menú contextual, contador, portada e importación/exportación.
- No crear pruebas automatizadas salvo petición explícita.

## Límites

- Sin etiquetado ni priorización automáticos.
- Sin cambios al mecanismo de autenticación de fuentes.
- Sin categorías jerárquicas: las categorías son etiquetas planas.
