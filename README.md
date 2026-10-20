# Lector RSS

Extensión Firefox sin dependencias. Carga temporal: `about:debugging` → «Este Firefox» → «Cargar complemento temporal» → seleccionar `manifest.json`.

## Uso

- La portada muestra las categorías y la lista global de entradas, con la fuente debajo de cada título; las no leídas aparecen en negrita.
- Al abrir una entrada se marca como leída; «Ir al enlace» abre la página web.
- La estrella de la barra superior abre la vista separada de favoritos. Se guardan en el almacenamiento local de la extensión junto con el contenido de cada entrada y se incluyen en el JSON.
- Las pastillas de categoría filtran la lista; se pueden combinar varias y volver a la lista completa desmarcándolas.
- El menú contextual de una categoría permite incluir sus entradas sin leer en el contador del icono o marcarlas como leídas.
- ⚙: añadir, editar y borrar fuentes; cada fuente debe tener al menos una categoría. El campo sugiere categorías existentes y permite crear otras.
- El contador del icono suma las entradas sin leer de las categorías activadas. Las pastillas muestran su conteo cuando es mayor que cero.
- Importación y exportación en JSON de ajustes, filtros, fuentes y favoritos. Se conserva el contenido de los favoritos, no el de las entradas de las fuentes.
- Actualización automática cada 15 minutos y actualización manual con ↻.

## AMAP y credenciales

La página `https://amap.cantabria.es/amap/bin/view/Blog/` redirige a `/amap/bin/login/XWiki/XWikiLogin` y entrega una cookie `JSESSIONID`. El formulario publica `j_username`, `j_password`, `form_token` y `xredirect` a `/amap/bin/loginsubmit/XWiki/XWikiLogin`. Es autenticación de formulario XWiki con sesión HTTP por cookie, no HTTP Basic.

En «Configurar login», se abre la URL del feed en una pestaña normal. Firefox sigue la redirección a la pantalla de XWiki; el usuario inicia sesión ahí y Firefox puede guardar la contraseña en su gestor integrado. La extensión solo hace peticiones con las cookies de Firefox (`credentials: include`), no lee ni almacena la contraseña. La cookie queda administrada por Firefox y puede caducar; en ese caso basta iniciar sesión de nuevo. El endpoint RSS concreto debe añadirse como URL de fuente; la extensión no intenta descubrirlo.

`browser.storage.local` no cifra secretos con una clave separada, por eso no se guardan contraseñas allí. La exportación incluye la configuración de fuentes y preferencias, y el contenido de favoritos; no incluye cookies ni contraseñas.

## Permisos

Permisos: almacenamiento local, alarmas y acceso a sitios HTTP(S), solicitado por Firefox durante la instalación. El acceso global evita solicitudes por fuente y permite gestionar todo desde el popup. No hay detección automática de RSS.
