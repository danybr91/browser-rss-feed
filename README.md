# Lector RSS

> [!NOTE]
> **Desarrollo asistido por IA:** en el desarrollo de esta aplicación se han utilizado herramientas de inteligencia artificial como apoyo. Peso estimado de cada autor por área:

| Área | Daniel Belén Del Río | Codex GPT 6 Luna | Claude Opus 5.5 | Claude Fable 5.1 | Claude Opus 5.6 |
|------|-----:|-----:|-----:|-----:|-----:|
| Requisitos e ideas de producto | 77 % | 15 % | 5 % | 3 % | 0 % |
| Diagnóstico de problemas | 35 % | 49 % | 10 % | 5 % | 1 % |
| Decisiones de diseño | 50 % | 36 % | 8 % | 5 % | 1 % |
| Código escrito | 10 % | 80 % | 8 % | 0 % | 2 % |
| Pruebas y detección de fallos | 45 % | 39 % | 15 % | 0 % | 1 % |
| Control del proceso (plan, commits, alcance) | 75 % | 19 % | 5 % | 0 % | 1 % |

Extensión de navegador basada en Manifest V3 para leer fuentes RSS y Atom desde una lista unificada. Permite organizar las fuentes con categorías, filtrar entradas y guardar favoritos en el dispositivo.

## Funciones

- Añadir, editar, eliminar e importar fuentes RSS y Atom.
- Organizar fuentes con categorías y filtrar la lista por una o varias.
- Definir exclusiones por fuente mediante texto o expresiones regulares. Cada regla permite seleccionar título, cuerpo, URL y categorías. Las coincidencias ignoran mayúsculas y minúsculas. Las expresiones se escriben sin delimitadores, por ejemplo `deportes|fútbol`. Las entradas excluidas se conservan y vuelven a mostrarse al quitar la regla.
- Buscar por título, contenido y nombre de la fuente.
- Filtrar por fecha, estado de lectura y similitud; ajustar el nivel de agrupamiento.
- Agrupar entradas en cuatro niveles: «Relacionadas» (comparten protagonistas, lugares, cifras o categorías RSS específicas), «Parecidas» (la misma noticia con otro titular, con un criterio permisivo), «Similares» (un criterio más estricto dentro de una ventana de horas configurable) e «Idénticas» (el mismo dominio y ruta). Es una función experimental: se configura en la pestaña «Experimental» de los ajustes, que muestra cuántos grupos se forman, y puede cometer errores.
- Marcar entradas como leídas o no leídas, individualmente o junto con sus similares.
- Guardar favoritos con una copia del contenido de la entrada.
- Mostrar imágenes y vídeos del feed o usar enlaces de texto.
- Actualizar las fuentes manualmente o con un intervalo configurable.
- Usar la sesión del navegador para acceder a fuentes que requieren autenticación.
- Exportar e importar en JSON las preferencias, filtros, fuentes y favoritos.
- Mostrar el número de entradas sin leer en el icono; en Firefox para Android, avisar con una notificación.

## Datos y privacidad

Las preferencias de la extensión se guardan en el almacenamiento sincronizado del navegador. En Firefox de escritorio, Firefox Sync debe tener activada la sincronización de complementos; Firefox para Android no sincroniza estos datos. Para recuperar preferencias guardadas en un archivo, impórtalo desde la extensión. Las fuentes, el estado de lectura y los favoritos se guardan en el almacenamiento local y se pueden trasladar con la exportación JSON. La exportación no incluye el historial de entradas descargadas ni las credenciales o cookies administradas por el navegador. Los favoritos sí incluyen una copia del contenido guardado.

La extensión solicita acceso a sitios HTTP y HTTPS para descargar las fuentes configuradas, que pueden estar en cualquier dominio. Las imágenes y vídeos se cargan desde los servidores que indique cada fuente, salvo que se elija mostrar solo texto.

Antes del primer uso, la extensión muestra un aviso sobre estos datos y pide aceptarlo. El detalle está en la [política de privacidad](PRIVACY.md). Los textos para publicar en Chrome Web Store están en [docs/chrome-web-store.md](docs/chrome-web-store.md).

Los paquetes incluyen `THIRD_PARTY_LICENSES.txt`, generado en el build con las licencias de las dependencias.

## Build

Requisitos: Node.js y npm. Instala las dependencias fijadas en el lockfile y compila:

```sh
npm ci
npm run build
```

`npm run build` limpia las salidas anteriores, comprueba los tipos y genera Firefox en `dist/firefox` y Chrome en `dist/chrome`.

Para borrar las salidas generadas sin compilar:

```sh
npm run clean
```

Para compilar ambas versiones y crear sus archivos ZIP:

```sh
npm run package
```

Los paquetes aparecen en `dist/packages` como `lector-rss-firefox-v<versión>.zip` y `lector-rss-chrome-v<versión>.zip`.

## Versionado

Consulta la versión actual o actualiza a la vez `manifest.json` y `manifest.chrome.json` con una única tarea:

```sh
npm run set-version
npm run set-version -- 1.0.5
```

Sin argumento muestra la versión actual y el formato de cambio. Con argumento, espera una nueva versión en formato `X.Y.Z`.

## Pruebas

`npm test` comprueba los tipos, genera el módulo de diagnóstico de Firefox y ejecuta las pruebas del parser y de agrupamiento. Entre ellas, `scripts/test/prueba-metricas-agrupacion.js` mide la precisión y el recall de cada nivel con titulares reales etiquetados (`scripts/test/fixtures/`); añade `--verbose` para ver qué pares sobran o faltan:

```sh
npm test
```

La comparación de parsers con feeds actuales y datos sintéticos se ejecuta aparte; requiere conexión a Internet:

```sh
npm run benchmark
```

Para ejecutarlo por primera vez, instala antes sus dependencias fijadas:

```sh
npm ci --prefix tests/benchmarks/parser-compare
```

El diagnóstico opcional del agrupamiento con noticias actuales también requiere conexión a Internet: `node scripts/test/prueba-agrupamiento-en-vivo.js`.

## Instalación local

Genera ambos directorios con `npm run build`.

**Firefox:** abre `about:debugging#/runtime/this-firefox`, selecciona **Cargar complemento temporal…** y elige `dist/firefox/manifest.json`.

**Chrome:** abre `chrome://extensions`, activa **Modo de desarrollador**, selecciona **Cargar extensión sin empaquetar** y elige `dist/chrome`.
