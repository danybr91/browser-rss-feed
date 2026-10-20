# Lector RSS

> [!NOTE]
> **Desarrollo asistido por IA:** en el desarrollo de esta aplicación se han utilizado herramientas de inteligencia artificial como apoyo. Peso estimado de cada autor por área:

| Área | Daniel Belén Del Río | Codex GPT 6 Luna | Claude Opus 5.5 |
|------|-----:|-----:|-----:|
| Requisitos e ideas de producto | 80 % | 15 % | 5 % |
| Diagnóstico de problemas | 35 % | 55 % | 10 % |
| Decisiones de diseño | 50 % | 42 % | 8 % |
| Código escrito | 10 % | 82 % | 8 % |
| Pruebas y detección de fallos | 45 % | 40 % | 15 % |
| Control del proceso (plan, commits, alcance) | 75 % | 20 % | 5 % |

Extensión de navegador para consultar fuentes RSS desde una lista unificada. Permite organizar fuentes mediante etiquetas, filtrar entradas y guardar favoritos localmente.

## Funciones

- Añadir, editar, eliminar e importar fuentes RSS.
- Agrupar fuentes con etiquetas y filtrar la lista por una o varias etiquetas.
- Buscar por título, contenido y nombre de la fuente; filtrar por antigüedad, estado de lectura y similitud.
- Marcar entradas como leídas o no leídas, individualmente o por grupos.
- Guardar favoritos con el contenido de la entrada.
- Mostrar medios incluidos en el feed o sustituirlos por enlaces de texto.
- Actualizar fuentes manualmente o mediante un intervalo configurable.
- Usar la sesión de autenticación administrada por el navegador para fuentes que la requieran.
- Importar y exportar en JSON preferencias, filtros, configuración de fuentes y favoritos.

## Agrupación de entradas similares

La lista puede agrupar las entradas que cuentan la misma noticia o tratan el mismo tema, aunque vengan de fuentes distintas. La más reciente aparece como principal y las demás quedan disponibles desde ella. Todo se calcula en el navegador, solo con los títulos, URLs y fechas de las entradas.

El algoritmo, en [`duplicate-detector.js`](duplicate-detector.js), sigue estos pasos:

1. **Coincidencias exactas:** las entradas con la misma URL, sin parámetros de seguimiento como `utm_*`, o con el mismo título normalizado (sin acentos, mayúsculas ni signos) siempre van juntas.
2. **Comparación de títulos:** cada título se divide en trigramas de caracteres (grupos de tres letras seguidas) y en palabras significativas, descartando palabras vacías en español e inglés. La similitud de dos títulos es el [coeficiente de Sørensen-Dice](https://es.wikipedia.org/wiki/Coeficiente_de_Sorensen-Dice) más alto de los dos conjuntos, es decir, la proporción de fragmentos que comparten.
3. **Pares candidatos:** para no comparar todas las entradas entre sí, solo se comparan las que comparten algún trigrama presente en 20 entradas o menos.
4. **Peso por rareza:** los fragmentos que aparecen en muchas entradas, como «Show HN» o «released», cuentan menos, porque no indican que dos títulos traten de lo mismo.
5. **Ventana temporal:** en los niveles más estrictos solo se agrupan por parecido entradas publicadas con menos de 48 horas de diferencia. Así no se mezclan entregas distintas de una serie.
6. **Formación de grupos:** los pares se unen de más a menos parecidos ([union-find](https://es.wikipedia.org/wiki/Estructura_de_datos_para_conjuntos_disjuntos)). Dos grupos solo se unen si al menos la mitad de sus pares son similares, para evitar cadenas en las que A se parece a B y B a C, pero A no tiene nada que ver con C.

En los ajustes se elige el nivel de agrupación:

| Nivel | Similitud mínima | Ventana de 48 h | Uso |
|---|---:|:---:|---|
| Muy similares | 50 % | Sí | Misma noticia con un titular casi igual |
| Bastante similares | 42 % | Sí | Misma noticia con un titular parecido |
| Algo similares (predeterminado) | 35 % | Sí | Misma noticia contada con otras palabras |
| Poco similares | 30 % | Sí | Misma noticia o noticias muy cercanas publicadas en 48 horas |
| Relacionadas | 30 % | No | Noticias del mismo tema, aunque estén separadas en el tiempo |

### Rendimiento

Sea *n* el número de entradas y *L* la longitud media de un título. Normalizar los títulos y extraer sus trigramas cuesta O(*n*·*L*). Como solo generan pares los trigramas presentes en 20 entradas o menos, cada trigrama aporta como mucho 190 pares, y la generación de candidatos cuesta O(*n*·*L*) con una constante acotada. Evaluar cada candidato cuesta O(*L*). En la práctica el tiempo crece de forma casi lineal con *n*. En el peor caso teórico, con muchos títulos casi iguales, sigue siendo O(*n*²·*L*).

Para llegar ahí se aplicaron estas optimizaciones, sin cambiar los grupos de ningún nivel en los conjuntos de prueba:

- **Límite fijo de candidatos:** antes generaban pares los trigramas presentes en hasta el 8 % de las entradas, un límite que crece con *n* y hacía cuadrática la generación: con 774 entradas, el 68 % de todos los pares posibles eran candidatos. Ahora el límite es fijo, de 20 entradas.
- **Peso compartido acumulado:** al generar los pares se suma el peso de los trigramas poco frecuentes que comparten. Con ese valor se calcula una cota superior de la similitud y se descartan sin más cálculo los pares que no pueden llegar al umbral.
- **Claves numéricas y totales precalculados:** los pares se identifican con un número en lugar de una cadena, el peso total de cada título se calcula una sola vez y la intersección recorre siempre el conjunto más pequeño.

Tiempos medidos con Node.js en un portátil, con titulares reales de 19 feeds en español e inglés (prensa española y británica, Hacker News y Debian):

| Entradas | Versión anterior (umbral 35 %) | Ahora («Algo similares») |
|---:|---:|---:|
| 250 | 188 ms | 144 ms |
| 500 | 645 ms | 262 ms |
| 1000 | 2.872 ms | 468 ms |

Los scripts de [`docs/scripts`](docs/scripts) comprueban el comportamiento con casos fijos (`node docs/scripts/prueba-niveles-similitud.js`) y con feeds reales (`node docs/scripts/prueba-agrupamiento-en-vivo.js`).

## Datos y privacidad

La configuración, el estado de lectura y los favoritos se guardan en el almacenamiento local de la extensión. La exportación no incluye el historial de entradas descargadas ni las credenciales o cookies administradas por el navegador. Los favoritos sí incluyen una copia del contenido guardado.

Las fuentes pueden requerir acceso a sitios HTTP o HTTPS. Ese acceso se utiliza para descargar sus feeds y los medios asociados.

## Compatibilidad

El proyecto utiliza las API de WebExtensions y el formato Manifest V2. La compatibilidad depende de que el navegador implemente las API utilizadas; el manifiesto actual declara Firefox como plataforma de destino.

En Firefox para Android, el lector se abre con una web cargada desde el menú **⋮ → Extensiones → Lector RSS** y ocupa toda la pantalla. Como allí no se ve el contador del icono, cuando una actualización trae entradas nuevas en categorías con la opción **Notificar activamente**, se muestra una única notificación del sistema con esas categorías; al tocarla se abre la lista de entradas. El menú contextual para añadir enlaces como fuente no está disponible en Android.

## Desarrollo

Los archivos de la extensión se encuentran en la raíz del proyecto. Para cargarla durante el desarrollo, utiliza el mecanismo de instalación temporal de complementos de tu navegador. El identificador de la extensión y los permisos requeridos se declaran en `manifest.json`.

