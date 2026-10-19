# Lector RSS mínimo

Extensión Firefox sin dependencias. Carga temporal: `about:debugging` → «Este Firefox» → «Cargar complemento temporal» → seleccionar `manifest.json`.

## Uso

- Botón de la barra de extensiones: entradas organizadas por fuente; las no leídas aparecen en negrita.
- ⚙: añadir, editar y borrar fuentes; activar aviso por fuente; elegir pestañas o nube y el criterio de tamaño.
- Importación y exportación de fuentes en JSON o CSV. Los estados de lectura y las entradas quedan en el almacenamiento local del perfil.
- Actualización automática cada 15 minutos y actualización manual con ↻.
- Al añadir o importar fuentes, Firefox solicita acceso solo a los orígenes indicados.

## AMAP y credenciales

La página `https://amap.cantabria.es/amap/bin/view/Blog/` redirige a `/amap/bin/login/XWiki/XWikiLogin` y entrega una cookie `JSESSIONID`. El formulario publica `j_username`, `j_password`, `form_token` y `xredirect` a `/amap/bin/loginsubmit/XWiki/XWikiLogin`. Es autenticación de formulario XWiki con sesión HTTP por cookie, no HTTP Basic.

En «Configurar login», se abre la URL del feed en una pestaña normal. Firefox sigue la redirección a la pantalla de XWiki; el usuario inicia sesión ahí y Firefox puede guardar la contraseña en su gestor integrado. La extensión solo hace peticiones con las cookies de Firefox (`credentials: include`), no lee ni almacena la contraseña. La cookie queda administrada por Firefox y puede caducar; en ese caso basta iniciar sesión de nuevo. El endpoint RSS concreto debe añadirse como URL de fuente; la extensión no intenta descubrirlo.

`browser.storage.local` no cifra secretos con una clave separada, por eso no se guardan contraseñas allí. La exportación contiene metadatos de fuentes y preferencias; no incluye cookies ni contraseñas.

## Permisos

Permisos: almacenamiento local, alarmas, notificaciones y acceso a sitios HTTP(S), solicitado por Firefox durante la instalación. No hay detección automática de RSS.
