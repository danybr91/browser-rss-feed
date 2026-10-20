# Lector RSS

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

El proyecto utiliza las API de WebExtensions y el formato Manifest V2. La compatibilidad depende de que el navegador implemente las API utilizadas; el manifiesto actual declara Firefox como plataforma de destino.

## Desarrollo

Los archivos de la extensión se encuentran en la raíz del proyecto. Para cargarla durante el desarrollo, utiliza el mecanismo de instalación temporal de complementos de tu navegador. El identificador de la extensión y los permisos requeridos se declaran en `manifest.json`.

