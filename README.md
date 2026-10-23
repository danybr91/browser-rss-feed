# Lector RSS

Extensión de navegador basada en Manifest V3 para leer fuentes RSS y Atom desde una lista unificada. Permite organizar las fuentes con categorías, filtrar entradas y guardar favoritos en el dispositivo.

## Funciones

- Añadir, editar, eliminar e importar fuentes RSS y Atom.
- Organizar fuentes con categorías y filtrar la lista por una o varias.
- Buscar por título, contenido y nombre de la fuente.
- Filtrar por fecha, estado de lectura y similitud; ajustar el nivel de agrupamiento.
- Marcar entradas como leídas o no leídas, individualmente o junto con sus similares.
- Guardar favoritos con una copia del contenido de la entrada.
- Mostrar imágenes y vídeos del feed o usar enlaces de texto.
- Actualizar las fuentes manualmente o con un intervalo configurable.
- Usar la sesión del navegador para acceder a fuentes que requieren autenticación.
- Exportar e importar en JSON las preferencias, filtros, fuentes y favoritos.
- Mostrar notificaciones e indicadores de entradas sin leer.

## Datos y privacidad

La configuración, el estado de lectura y los favoritos se guardan en el almacenamiento local de la extensión. La exportación no incluye el historial de entradas descargadas ni las credenciales o cookies administradas por el navegador. Los favoritos sí incluyen una copia del contenido guardado.

La extensión solicita acceso a sitios HTTP y HTTPS para descargar las fuentes configuradas y, si se activa la visualización multimedia, sus imágenes y vídeos.

## Build

Requisitos: Node.js y npm. Instala las dependencias fijadas en el lockfile y compila:

```sh
npm ci
npm run build
```

`npm run build` comprueba los tipos y genera ambas versiones: Firefox en `dist/firefox` y Chrome en `dist/chrome`. Para compilar solo un navegador:

```sh
npm run build:firefox
npm run build:chrome
```

## Versionado

Consulta la versión actual o actualiza a la vez `manifest.json` y `manifest.chrome.json`:

```sh
npm run version:get
npm run version:change -- 1.0.5
```

El comando de cambio muestra la versión actual como referencia y espera una nueva versión en formato `X.Y.Z`.

## Pruebas

Tras compilar, ejecuta las comprobaciones de tipos y agrupamiento:

```sh
npm run check:types
node docs/scripts/prueba-niveles-similitud.js
node docs/scripts/prueba-umbrales-es.js
```

Para comprobar el parser RSS, Atom y Dublin Core, inicia un servidor HTTP en la raíz del repositorio:

```sh
python -m http.server 8000
```

Abre `http://localhost:8000/docs/scripts/prueba-parser.html`. La página muestra el resultado de cada caso.

`docs/scripts/prueba-agrupamiento-en-vivo.js` permite observar la agrupación con feeds actuales y requiere conexión a Internet.

## Instalación local

Genera ambos directorios con `npm run build`, o el correspondiente con `npm run build:firefox` o `npm run build:chrome`.

**Firefox:** abre `about:debugging#/runtime/this-firefox`, selecciona **Cargar complemento temporal…** y elige `dist/firefox/manifest.json`.

**Chrome:** abre `chrome://extensions`, activa **Modo de desarrollador**, selecciona **Cargar extensión sin empaquetar** y elige `dist/chrome`.
