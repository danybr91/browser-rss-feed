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

La lista puede agrupar las entradas que cuentan la misma noticia o tratan el mismo tema, aunque vengan de fuentes distintas. La más reciente aparece como principal y las demás quedan disponibles desde ella. Todo se calcula en el navegador, con los títulos, URLs, fechas y categorías RSS de las entradas.

El algoritmo, en [`src/services/duplicate-detector.js`](src/services/duplicate-detector.js), sigue estos pasos:

1. **Coincidencias de enlace:** las entradas con el mismo dominio y ruta siempre van juntas. Se ignoran el protocolo, los parámetros de la URL y el fragmento. El nivel «Idénticas» termina aquí, sin comparar titulares.
2. **Comparación de títulos:** cada título se divide en trigramas de caracteres (grupos de tres caracteres seguidos). La similitud se calcula con el coeficiente de Sørensen-Dice ponderado por la frecuencia de esos fragmentos. No requiere diccionarios ni listas de palabras por idioma.
3. **Pares candidatos:** para no comparar todas las entradas entre sí, solo se comparan las que comparten algún trigrama presente en 20 entradas o menos.
4. **Peso por rareza:** los fragmentos que aparecen en muchas entradas, como «Show HN» o «released», cuentan menos, porque no indican que dos títulos traten de lo mismo.
5. **Ventana temporal:** «Similares» y «Equivalentes» limitan a 48 horas la diferencia entre las fechas del grupo, incluso si los titulares son idénticos. Si falta una fecha, esa entrada se compara sin límite temporal. La identidad del enlace tiene prioridad sobre la fecha.
6. **Formación de grupos:** los pares se unen de más a menos parecidos ([union-find](https://es.wikipedia.org/wiki/Estructura_de_datos_para_conjuntos_disjuntos)). Dos grupos solo se unen si al menos la mitad de sus pares son similares, para evitar cadenas en las que A se parece a B y B a C, pero A no tiene nada que ver con C.

En los ajustes se elige el nivel de agrupación:

| Nivel | Límite temporal | Uso |
|---|---|---|
| Relacionadas | Sin límite | Comparte categorías de los propios ítems RSS o Atom, con mayúsculas y tildes normalizadas |
| Parecidas | Sin límite | Criterio amplio para versiones de la misma noticia, con posibles falsos positivos |
| Similares (predeterminado) | 48 horas | Criterio intermedio entre fuentes; no agrupa dos enlaces de una misma fuente salvo que sean idénticos |
| Equivalentes | 48 horas | Exige titulares muy parecidos entre fuentes; no agrupa dos enlaces de una misma fuente salvo que sean idénticos |
| Idénticas | Sin límite | Coinciden el dominio y la ruta del enlace, ignorando todos los parámetros |

«Relacionadas» usa `category` de RSS y Atom y `dc:subject`; las etiquetas de la aplicación no intervienen. Cada grupo mantiene una categoría común para evitar unir temas distintos mediante entradas con varias categorías. Si un ítem no tiene categorías, solo puede agruparse por enlace idéntico en ese nivel. Las categorías con nombres diferentes, como «Juegos» y «Gaming», no se traducen ni se consideran sinónimos. Se incorporan a las entradas guardadas al actualizar sus fuentes.

### Rendimiento

Sea *n* el número de entradas y *L* la longitud media de un título. Normalizar los títulos y extraer sus trigramas cuesta O(*n*·*L*). Como solo generan pares los trigramas presentes en 20 entradas o menos, cada trigrama aporta como mucho 190 pares, y la generación de candidatos cuesta O(*n*·*L*) con una constante acotada. Evaluar cada candidato cuesta O(*L*). En la práctica el tiempo crece de forma casi lineal con *n*. En el peor caso teórico, con muchos títulos casi iguales, sigue siendo O(*n*²·*L*).

Para llegar ahí se aplicaron estas optimizaciones, sin cambiar los grupos de ningún nivel en los conjuntos de prueba:

- **Límite fijo de candidatos:** antes generaban pares los trigramas presentes en hasta el 8 % de las entradas, un límite que crece con *n* y hacía cuadrática la generación: con 774 entradas, el 68 % de todos los pares posibles eran candidatos. Ahora el límite es fijo, de 20 entradas.
- **Peso compartido acumulado:** al generar los pares se suma el peso de los trigramas poco frecuentes que comparten. Con ese valor se calcula una cota superior de la similitud y se descartan sin más cálculo los pares que no pueden llegar al umbral.
- **Claves numéricas y totales precalculados:** los pares se identifican con un número en lugar de una cadena, el peso total de cada título se calcula una sola vez y la intersección recorre siempre el conjunto más pequeño.

Tiempos medidos con Node.js en un portátil, con titulares reales de 19 feeds en español e inglés (prensa española y británica, Hacker News y Debian):

| Entradas | Versión anterior (umbral 35 %) | Algoritmo optimizado («Similares») |
|---:|---:|---:|
| 250 | 188 ms | 144 ms |
| 500 | 645 ms | 262 ms |
| 1000 | 2.872 ms | 468 ms |

Los scripts de [`docs/scripts`](docs/scripts) comprueban el comportamiento con casos fijos (`node docs/scripts/prueba-niveles-similitud.js`) y con feeds reales en español e inglés (`node docs/scripts/prueba-agrupamiento-en-vivo.js`). Este último compara los cinco niveles; admite su identificador como argumento para mostrar los grupos de otro nivel, por ejemplo `node docs/scripts/prueba-agrupamiento-en-vivo.js related`. La página `docs/scripts/prueba-parser.html` comprueba en el navegador la lectura de categorías RSS, Atom y Dublin Core.

## Datos y privacidad

La configuración, el estado de lectura y los favoritos se guardan en el almacenamiento local de la extensión. La exportación no incluye el historial de entradas descargadas ni las credenciales o cookies administradas por el navegador. Los favoritos sí incluyen una copia del contenido guardado.

Las fuentes pueden requerir acceso a sitios HTTP o HTTPS. Ese acceso se utiliza para descargar sus feeds y los medios asociados.

## Compatibilidad

El proyecto utiliza las API de WebExtensions y el formato Manifest V3. `manifest.json` es el manifiesto de Firefox; para Chrome 148 o posterior, ejecuta `pwsh -NoProfile -ExecutionPolicy Bypass -File docs/scripts/preparar-chrome.ps1` y carga `dist/chrome` como extensión desempaquetada. Firefox usa scripts de fondo no persistentes desde la versión 140 (142 en Android); la compatibilidad final depende de validar las API en ambos navegadores.

En Firefox para Android, el lector se abre con una web cargada desde el menú **⋮ → Extensiones → Lector RSS** y ocupa toda la pantalla. Como allí no se ve el contador del icono, cuando una actualización trae entradas nuevas en categorías con la opción **Notificar activamente**, se muestra una única notificación del sistema con esas categorías; al tocarla se abre la lista de entradas. El menú contextual para añadir enlaces como fuente no está disponible en Android.

## Desarrollo

El código de la extensión está en `src/`: el popup y el cargador están en la raíz; `views/` contiene las vistas y `views/settings/` los fragmentos de configuración; `assets/` los iconos; `services/` el parser, la agrupación y la actualización de feeds; y `background/` el proceso que conecta esos servicios con las API del navegador. Los menús contextuales están junto al popup. Inicio, favoritos e importador usan una sola vista cada uno. Los benchmarks están en `tests/benchmarks/`. Instala las dependencias y genera el bundle local de Feedsmith con `npm ci` y `npm run build` antes de cargarla. Para cargarla durante el desarrollo, utiliza el mecanismo de instalación temporal de complementos de tu navegador. El identificador de la extensión y los permisos requeridos se declaran en `manifest.json`.

