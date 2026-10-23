# Plan de implementación: navegación por categorías RSS

## Resumen

Mostrar una lista global de noticias filtrable por categorías. Cada categoría controla, desde su menú contextual, si sus no leídas se suman al contador del icono de Firefox.

## Tareas

- [x] Convertir las pastillas en filtros de categoría combinables con semántica OR.
- [x] Añadir el menú contextual para incluir una categoría en el contador y marcar sus noticias como leídas.
- [x] Mostrar el total de no leídas en el icono, evitando contar dos veces fuentes con varias categorías activadas.
- [x] Exigir categorías en cada fuente y sugerir las existentes en el formulario.
- [x] Migrar avisos por fuente y fuentes antiguas sin categoría.
- [x] Mantener compatibles la importación y exportación JSON y CSV.
- [ ] Revisar manualmente la extensión en Firefox.

## Verificación técnica

- Comprobar sintaxis con node --check dist/firefox/src/main.js y node --check dist/firefox/src/background/background.js.
- Regenerar dist/lector-rss.xpi.

## Riesgos y decisiones

| Riesgo | Mitigación |
|---|---|
| Una fuente está en varias categorías activadas | Sumar sus entradas una sola vez al contador global. |
| Fuentes antiguas no tienen categoría | Asignarlas a «General» y trasladar sus avisos anteriores al contador de esa categoría. |
| Archivos CSV anteriores usan la columna notify | Ignorar notify, conservar tags si están y asignar «General» si faltan. |
