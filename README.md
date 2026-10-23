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

## Datos y privacidad

La configuración, el estado de lectura y los favoritos se guardan en el almacenamiento local de la extensión. La exportación no incluye el historial de entradas descargadas ni las credenciales o cookies administradas por el navegador. Los favoritos sí incluyen una copia del contenido guardado.

Las fuentes pueden requerir acceso a sitios HTTP o HTTPS. Ese acceso se utiliza para descargar sus feeds y los medios asociados.

## Compatibilidad

El proyecto utiliza las API de WebExtensions y el formato Manifest V3. Para Firefox, ejecuta `npm run build` y carga `dist/firefox` como complemento temporal; ese directorio contiene el manifiesto y los archivos compilados. Para Chrome 148 o posterior, ejecuta `pwsh -NoProfile -ExecutionPolicy Bypass -File docs/scripts/preparar-chrome.ps1` y carga `dist/chrome` como extensión desempaquetada. Firefox usa scripts de fondo no persistentes desde la versión 140 (142 en Android); la compatibilidad final depende de validar las API en ambos navegadores.

En Firefox para Android, el lector se abre con una web cargada desde el menú **⋮ → Extensiones → Lector RSS** y ocupa toda la pantalla. Como allí no se ve el contador del icono, cuando una actualización trae entradas nuevas en categorías con la opción **Notificar activamente**, se muestra una única notificación del sistema con esas categorías; al tocarla se abre la lista de entradas. El menú contextual para añadir enlaces como fuente no está disponible en Android.

## Desarrollo

El código propio de ejecución está en `src/` y se escribe en TypeScript. `npm run build` comprueba los tipos, copia los recursos estáticos y genera los scripts `.js` y el bundle local de Feedsmith en `dist/firefox`; no deja JavaScript generado en las fuentes. Instala las dependencias con `npm ci` antes de ejecutar el build. Los benchmarks están en `tests/benchmarks/`; `docs/scripts/prueba-parser.html` permite comprobar la lectura de categorías RSS, Atom y Dublin Core. El identificador de la extensión y los permisos requeridos se declaran en `manifest.json`.

