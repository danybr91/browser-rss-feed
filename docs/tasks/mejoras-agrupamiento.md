# Plan: mejorar los niveles de agrupación de entradas

Instrucciones para un agente que trabaje en este repositorio. Cada tarea termina en un commit propio que compila y pasa `npm test`.

Nota (14/12/2026): este plan documenta el diseño anterior. La interfaz actual usa cuatro niveles con umbrales fijos (48 % para «Parecidas», 50 % para «Similares»); se retiró el porcentaje editable y «Similares» mantiene su ventana temporal configurable.

## Criterio que deben cumplir los niveles

| Nivel | `SimilarityLevel` | Qué agrupa |
|---|---|---|
| Relacionadas | `related` | Entradas que tienen que ver entre sí sin ser el mismo tema (comparten protagonistas, lugar o suceso). |
| Parecidas | `slightly-similar` | El mismo tema contado con otro titular, sin límite de tiempo. |
| Similares | `somewhat-similar` | El mismo tema, publicado con 48 horas de diferencia como máximo. |
| Idénticas | `identical` | El mismo enlace. |

El usuario ajusta en todo momento el porcentaje de coincidencia con el que se decide «mismo tema». Ese porcentaje gobierna Parecidas y Similares, y solo a ellas.

Los niveles deben estar anidados: todo grupo de Idénticas está contenido en uno de Similares, este en uno de Parecidas y este en uno de Relacionadas.

## Estado actual y desviaciones

La tabla anterior es el objetivo. El comportamiento real, verificado en el código el 13/11/2026 (no en los textos de la interfaz, que no coinciden con las reglas), es:

| Nivel | Umbral de trigramas | Ventana | Otras reglas |
|---|---:|---|---|
| `related` | 0,30 | ninguna | categorías RSS compartidas, peso por rareza, sin cadenas |
| `slightly-similar` | 0,50 | ninguna | peso por rareza, sin cadenas |
| `somewhat-similar` | 0,60 | 48 h | peso por rareza, sin cadenas |
| `identical` | no aplica | ninguna | solo dominio + ruta |

Todos los niveles agrupan primero los enlaces normalizados iguales y, salvo Idénticas, los titulares normalizados exactamente iguales. `differentFeedsOnly` existe en `SimilarityRules` pero está desactivada en los cuatro niveles. Las descripciones de los niveles en `src/assets/locales/*.json` afirman que Relacionadas y Similares usan «el mismo criterio que Parecidas», lo que no es cierto con los umbrales actuales: hay que reescribirlas en la tarea 2.

Código: `src/services/entry-grouping.ts` (algoritmo), `src/models/similarity-level.ts` (reglas por nivel), `src/services/similar-groups-cache.ts` (huella y caché), `src/ui/settings/general/general-settings.ts` y `general.html` (ajustes), `src/services/configuration-import.ts` (importación de preferencias). Documentación del algoritmo en el encabezado de `entry-grouping.ts` y en `README.md`.

1. `similarityThresholdPercent` es una sola preferencia. `normalizeSimilarityThresholdPercent` devuelve el valor guardado para cualquier nivel, así que un 70 % fijado en Similares también se aplica a Parecidas y a Relacionadas.
2. Relacionadas es «Parecidas con umbral 0,3 más categorías RSS compartidas» (`groupByCategories`). Un umbral bajo de trigramas detecta titulares que se parecen poco, no entradas que comparten protagonistas.
3. El refactor eliminó la comparación por palabras significativas que existía (Dice de palabras con peso por rareza y mínimo de palabras compartidas). Solo quedan trigramas de caracteres, que penalizan el cambio de redacción.
4. Los titulares de feeds agregadores llevan coletilla de fuente (« - EFE - Agencia de noticias», « - elDiario.es», « | El País»). Solo se mitiga con el peso por rareza y con las palabras excluidas manuales.
5. `normalizeUrl` compara `hostname + pathname`. No quita `www.`, `m.`, `amp.`, `/amp`, `index.html` ni la barra final; ignora toda la query, lo que junta artículos distintos en sitios tipo `index.php?id=`. Los redirectores de `news.google.com/rss/articles/...` son únicos por fuente, por lo que Idénticas no agrupa nunca en ese caso (ver `scripts/test/fixtures/urda.json`).
6. No hay medición: los umbrales se ajustan a ojo. `scripts/test/prueba-urda.js` es el único caso con datos reales etiquetados.

## Tareas, en orden

Cada tarea indica archivos, qué hacer y cómo se comprueba. No empezar la siguiente sin que la anterior esté en su commit.

### 1. Medición de precisión y recall por nivel

Archivos: `scripts/test/fixtures/`, `scripts/test/`, `scripts/test.mjs`.

- Crear fixtures etiquetados con el formato de `urda.json` más un campo `expected`: para cada nivel, la lista de grupos esperados como listas de `item.id`. Partir de `urda.json` y añadir al menos dos conjuntos más con 15–40 entradas cada uno, en español e inglés, tomados de feeds reales (puede usarse `scripts/test/prueba-agrupamiento-en-vivo.js` para descargarlos y etiquetarlos a mano).
- Escribir `scripts/test/prueba-metricas-agrupacion.js` que, para cada fixture y nivel, compare los pares agrupados con los esperados e imprima precisión, recall y F1. Debe fallar si algún nivel baja de un mínimo declarado en el propio fixture (`minimums: { related: { precision, recall }, ... }`).
- Añadirlo a `npm test`.
- Comprobación: `npm test` pasa; la salida muestra la tabla de métricas.

Esta tarea va primero para que las siguientes demuestren su efecto con números.

### 2. Un porcentaje solo para «mismo tema»

Archivos: `src/models/similarity-level.ts`, `src/services/similar-groups-cache.ts`, `src/ui/settings/general/general-settings.ts`, `general.html`, `src/services/configuration-import.ts`, `src/assets/locales/*.json`.

- `normalizeSimilarityThresholdPercent` solo aplica el valor guardado cuando el nivel es `slightly-similar` o `somewhat-similar`. Para `related` e `identical` devuelve el umbral propio del nivel e ignora la preferencia.
- En los ajustes, el control de porcentaje se muestra en Parecidas y Similares; en Relacionadas e Idénticas queda oculto, con un texto que explique que no aplica.
- Similares pasa a usar el mismo umbral que Parecidas (el porcentaje del usuario); su única diferencia es la ventana de 48 horas. Reescribir las descripciones de los cuatro niveles en `es.json` y `en.json` para que digan exactamente lo que hace cada uno.
- La huella de `getSimilarGroupsSignature` debe seguir cambiando cuando cambie el porcentaje en los niveles que lo usan, y no cambiar en los que no.
- Comprobación: prueba unitaria que agrupe un mismo fixture en Relacionadas con porcentajes 20 y 90 y obtenga grupos idénticos; en Parecidas, grupos distintos.

### 3. Recuperar la comparación por palabras

Archivos: `src/services/entry-grouping.ts`.

- Extraer palabras significativas del titular normalizado: longitud mínima 4, fuera de una lista de palabras vacías en español e inglés y de `excludedWords`.
- Calcular Dice de palabras con el mismo peso por rareza que los trigramas (`getRarityWeight` sobre frecuencias de palabras).
- La similitud de un par pasa a ser el máximo de la similitud de caracteres y la de palabras. La de palabras solo cuenta si comparten al menos 2 palabras significativas (evita que una sola palabra rara una titulares distintos).
- Mantener la poda de candidatos: la cota superior ya calculada sirve para caracteres; para palabras basta con exigir las 2 palabras compartidas antes de calcular nada.
- Comprobación: métricas de la tarea 1 iguales o mejores en recall de Parecidas y Similares sin perder precisión; añadir al fixture un par de paráfrasis que antes no se agrupaba.

### 4. Quitar la coletilla de la fuente

Archivos: `src/services/entry-grouping.ts` (o un módulo nuevo `src/services/title-cleanup.ts` si crece).

- Antes de normalizar, dividir el titular por los separadores ` - `, ` | `, ` — ` y ` – `. Descartar el último segmento si cumple una de estas condiciones: coincide con el nombre del feed (normalizado, con o sin palabras como «noticias», «agencia»), o se repite como último segmento en al menos el 50 % de las entradas del mismo feed (con un mínimo de 3 entradas).
- No tocar el titular si al recortar queda por debajo de `MIN_TITLE_LENGTH`.
- Aplicarlo también a la clave de título exacto de `groupExactMatches`.
- Comprobación: en `urda.json`, los titulares de EFE y elDiario.es se comparan sin sus sufijos; las métricas no empeoran en ningún fixture.

### 5. Relacionadas por términos ancla

Archivos: `src/services/entry-grouping.ts`, `src/models/similarity-level.ts`.

- Añadir a `SimilarityRules` un criterio `anchorTerms: boolean`, activo solo en `related`.
- Términos ancla de un titular (sobre el texto original, antes de pasar a minúsculas): palabras con mayúscula inicial que no abren la frase ni siguen a un signo de puntuación, cifras de 3 o más dígitos, y palabras significativas cuya frecuencia en el conjunto sea ≤ 3. Excluir `excludedWords`.
- Dos entradas se relacionan si comparten ≥ 2 anclas, o 1 ancla y además una similitud de caracteres o palabras ≥ 0,3.
- Mantener las categorías RSS como señal adicional (`includeCategories`) y `avoidChains`, que en este nivel importa más porque los grupos crecen.
- Relacionadas deja de depender del porcentaje del usuario (ya hecho en la tarea 2).
- Comprobación: en `urda.json`, las tres entradas de Urda quedan en un grupo y «Explicable» fuera; añadir un fixture con un suceso cubierto desde ángulos distintos (hecho, reacciones, análisis) y comprobar que se relacionan sin agruparse en Parecidas.

### 6. Comprobar el anidamiento de niveles

Archivos: `scripts/test/`.

- Prueba que, para cada fixture, todo grupo de un nivel estricto esté contenido en un grupo del nivel inmediatamente más amplio. Orden: `identical` ⊆ `somewhat-similar` ⊆ `slightly-similar` ⊆ `related`.
- Si falla tras las tareas anteriores, la causa está en el algoritmo y hay que corregirla, no relajar la prueba.

### 7. Normalización de enlaces para Idénticas

Archivos: `src/services/entry-grouping.ts` (`normalizeUrl`).

- Host en minúsculas; quitar `www.`, `m.`, `amp.` iniciales; quitar `/amp`, `/index.html`, `/index.php` finales y la barra final; decodificar la ruta.
- Conservar la query solo si la ruta es genérica (vacía, `/`, `index.*`, `article`, `news`, `noticia`) o si la query contiene claves de identificador (`id`, `p`, `art`, `article`, `story`, `noticia`); en ese caso conservar solo esas claves, ordenadas.
- Si el enlace es de `news.google.com/rss/articles/`, usar como clave el `guid` de la entrada cuando no sea el mismo enlace; si no hay alternativa, dejar el enlace tal cual (no inventar coincidencias).
- Comprobación: prueba unitaria con tabla de enlaces equivalentes y no equivalentes.

### 8. Ventana de Similares configurable

Archivos: `src/models/preferences.ts`, `src/models/similarity-level.ts`, `src/ui/settings/general/*`, `src/services/configuration-import.ts`, `src/services/similar-groups-cache.ts`.

- Preferencia `similarityWindowHours` (entero 1–168, por defecto 48), visible solo en Similares, junto al porcentaje.
- Entra en la huella de la caché y en la importación/exportación con validación.
- Comprobación: cambiar la ventana recalcula los grupos; importar un JSON antiguo sin la clave mantiene 48.

### 9. Vista previa del efecto en ajustes

Archivos: `src/ui/settings/general/general-settings.ts`, `general.html`, `src/assets/locales/*.json`.

- Bajo los controles de nivel, porcentaje y ventana, mostrar «Con estos ajustes se forman N grupos con M entradas», calculado con `groupSimilarEntries` sobre `appState.feeds` tras cada cambio. Reutiliza la caché; no debe bloquear la interfaz con listas grandes (calcular en `requestIdleCallback` o tras un pequeño retardo).

### 10. Resumen de la entrada como señal de confirmación (opcional)

Archivos: `src/services/entry-grouping.ts`.

- Solo para pares candidatos cuya similitud quede a ±0,1 del umbral: comparar las palabras significativas de los primeros 300 caracteres de `item.description` y sumar o restar hasta 0,1 según compartan o no términos raros.
- Medir el coste con `npm run benchmark` y con 1 000 entradas; no aceptar si el tiempo de agrupación sube más de un 20 %.

## Restricciones

- No cambiar el núcleo: trigramas, union-find, poda de candidatos por frecuencia de trigramas, peso por rareza ni la caché guardada en `similarGroupsCache`. Son el rendimiento medido en el encabezado de `entry-grouping.ts`.
- Cualquier dato nuevo que influya en los grupos debe entrar en `getSimilarGroupsSignature`; si no, la caché devolverá grupos obsoletos.
- Las preferencias nuevas se validan en `configuration-import.ts` y se exportan en `src/ui/importer/importer.ts`.
- Textos nuevos en `src/assets/locales/es.json` y `en.json`, con `data-i18n` en el HTML.
- Actualizar el encabezado de `entry-grouping.ts` y la sección de agrupación del `README.md` cuando cambie el método.
- Si el repositorio tiene `quality.toml`, ejecutar `qa run` antes de cada commit y no superar los umbrales de complejidad que marca.
- Fuera de alcance: agrupar la misma noticia en idiomas distintos (requeriría embeddings).

## Verificación final

- `npm run build` y `npm test` sin errores.
- La tabla de métricas de la tarea 1 muestra, para cada fixture, precisión ≥ 0,9 en Idénticas y Similares y recall ≥ 0,8 en Parecidas y Relacionadas, o los mínimos que fije cada fixture.
- `node scripts/test/prueba-agrupamiento-en-vivo.js <nivel>` con feeds reales no muestra grupos absurdos en «related» (revisión manual).
- Tiempo de agrupación con 1 000 entradas en Similares dentro del ±20 % del valor documentado en `entry-grouping.ts`.

## Resultado de la aplicación (12/12/2026)

| Tarea | Estado | Commit |
|---|---|---|
| 1. Medición de precisión y recall | Hecha: fixtures `portadas-es.json` (40 entradas) y `world-news-en.json` (40), `urda.json` etiquetado y `prueba-metricas-agrupacion.js` en `npm test`. | `f28b709` |
| 2. Porcentaje solo para «mismo tema» | Hecha. Similares usa el mismo umbral que Parecidas (antes 0,60). | `057ef25` |
| 3. Comparación por palabras | Hecha, con 2 palabras compartidas como mínimo. | `7247ac8` |
| 4. Coletilla de la fuente | Hecha y después cambiada a lista manual en los ajustes («Coletillas que se quitan de los titulares»): la detección automática era más difícil de mantener y de entender. | `871421d` y siguiente |
| 5. Relacionadas por anclas | Hecha. Las categorías RSS solo cuentan si son específicas (≤ 10 % del conjunto) y el grupo conserva una en común; las genéricas («News», «Tecnología») unían temas distintos. | `9af6292` |
| 6. Anidamiento de niveles | Hecha; se cumple en los fixtures y en 721 entradas reales. | `281fd88` |
| 7. Normalización de enlaces | Hecha. | `4775a44` |
| 8. Ventana de Similares configurable | Hecha (1–168 h). Los ajustes de agrupación viajan en un solo objeto (`getGroupingSettings`). | `af3fb4a` |
| 9. Vista previa en ajustes | Hecha. | `f0d488d` |
| 10. Resumen como confirmación | Descartada: empeoraba todas las métricas (recall de Parecidas en español 0,13 → 0,03; precisión en inglés 0,89 → 0,80). | — |

Métricas con los valores por defecto (precisión / recall):

| Nivel | Antes en portadas-es | Después | Antes en world-news-en | Después |
|---|---|---|---|---|
| Idénticas | 1,00 / 1,00 | 1,00 / 1,00 | 1,00 / 1,00 | 1,00 / 1,00 |
| Similares | 1,00 / 0,00 | 1,00 / 0,13 | 1,00 / 0,17 | 1,00 / 0,39 |
| Parecidas | 1,00 / 0,06 | 1,00 / 0,13 | 1,00 / 0,21 | 0,89 / 0,42 |
| Relacionadas | 0,62 / 0,32 | 1,00 / 0,65 | 0,34 / 0,26 | 0,96 / 0,75 |

Pendiente: el recall de Parecidas y Similares no llega al 0,8 de la verificación final con el 50 % por defecto. Bajar el umbral lo sube (al 35 %: 0,47 en español y 0,68 en inglés) pero rompe `prueba-urda.js`, que exige no unir «Bulos sobre el accidente de Urda» con la muerte de Báñez; por eso el valor por defecto sigue en 50 % y el usuario puede bajarlo viendo el efecto en la vista previa. Mejorarlo de verdad requiere separar «mismo suceso» de «misma trama» con una señal distinta de los titulares.
