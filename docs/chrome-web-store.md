# Publicación en Chrome Web Store

Textos para el panel de desarrollador. Deben coincidir con [PRIVACY.md](../PRIVACY.md) y con el comportamiento de la extensión: actualízalos si cambian los permisos o los datos.

## Propósito único

> Leer fuentes RSS y Atom elegidas por el usuario en una lista unificada, con contador de entradas sin leer.

## Justificación de permisos

| Permiso | Justificación |
|---|---|
| `storage` | Guarda las fuentes, las entradas, el estado de lectura, los favoritos y las preferencias. |
| `alarms` | Programa la actualización periódica de las fuentes con el intervalo elegido por el usuario. |
| `contextMenus` | Añade la opción «Añadir enlace como fuente RSS» al menú contextual de los enlaces. |
| `offscreen` | Analiza el contenido de las fuentes con `DOMParser`, que no está disponible en el service worker. |
| Acceso a `http://*/*` y `https://*/*` | El usuario puede añadir una fuente de cualquier dominio, que no se conoce de antemano. El acceso se usa solo para descargar las fuentes configuradas, también en segundo plano, y seguir sus redirecciones. No se inyectan scripts ni se leen las páginas que visita el usuario. |

No se usa código remoto: todo el JavaScript está incluido en el paquete.

### Por qué no se pide el acceso por dominio

`optional_host_permissions` obligaría a aceptar un aviso por cada fuente, también al importar una lista, y dejaría sin funcionar las fuentes que redirigen a otro dominio. Si la revisión rechaza el acceso global, esa es la alternativa.

## Prácticas de privacidad

- **Datos que conviene declarar:** contenido de sitios web (las entradas de las fuentes). Revisa las definiciones del formulario al rellenarlo.
- **Certificaciones:** los datos no se venden, no se usan para fines ajenos al propósito único ni para determinar solvencia crediticia.
- **Política de privacidad:** el panel exige una URL pública con el contenido de `PRIVACY.md`.

## Antes de enviar

- [ ] Publicar `PRIVACY.md` en una URL accesible y enlazarla en el panel.
- [ ] Subir el ZIP de Chrome generado con `npm run package`.
- [ ] Descripción, capturas e icono actuales. No anunciar notificaciones: en Chrome solo hay contador en el icono.
- [ ] Verificación en dos pasos y correo de contacto confirmados.
