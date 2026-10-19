# Plan de implementación: organización de fuentes RSS

## Resumen

Añadir etiquetas editables, orden manual por arrastre y filtros combinables en pestañas. En la nube, sustituir el criterio de visitas por fecha de noticia más reciente, manteniendo el conteo de no leídas como alternativa.

## Decisiones técnicas

- Guardar etiquetas como `feed.tags: string[]` y conservar el orden manual en el orden de `feeds` ya guardado.
- Al filtrar, derivar la lista visible sin reordenar ni modificar `feeds`.
- Dimensionar las pastillas de la nube por rango relativo, no por el valor absoluto de fecha.
- Compatibilidad: tratar fuentes sin `tags` como si tuvieran `[]`; migrar la preferencia antigua `visits` a `updates`.
- Propuestas pendientes de confirmación: filtros combinados con semántica OR; desempate por el orden manual; columna CSV `tags` con una matriz JSON codificada dentro de una celda CSV.

## Tareas

### Fase 1: Etiquetas

- [ ] **Tarea 1: Editar y persistir etiquetas por fuente.** Añadir etiquetas múltiples al formulario de alta/edición, normalizarlas y conservarlas al editar. Asegurar lectura compatible de fuentes existentes.
  - Criterios: se asignan varias etiquetas; se pueden quitar al editar; fuentes antiguas cargan sin error.
  - Verificación: `node --check popup.js`; revisar alta/edición y reapertura en Firefox.
  - Dependencias: ninguna.
  - Archivos: `popup.html`, `popup.css`, `popup.js`.
  - Alcance: medio.
- [ ] **Tarea 2: Preservar etiquetas en importación y exportación.** Extender JSON y CSV; importar CSV anterior sin columna `tags`.
  - Criterios: JSON y CSV nuevos restauran etiquetas; CSV legado sigue importándose.
  - Verificación: exportar e importar una fuente con varias etiquetas en Firefox.
  - Dependencias: tarea 1 y confirmación del formato CSV.
  - Archivos: `popup.js`.
  - Alcance: pequeño.

### Fase 2: Orden y filtros de pestañas

- [ ] **Tarea 3: Reordenar pestañas arrastrando.** Guardar el nuevo orden al soltar y usarlo en siguientes renders.
  - Criterios: el orden cambia al arrastrar; persiste al cerrar y abrir el popup.
  - Verificación: reordenar varias fuentes en Firefox y comprobar persistencia.
  - Dependencias: tarea 1.
  - Archivos: `popup.js`, `popup.css`.
  - Alcance: pequeño.
- [ ] **Tarea 4: Filtrar pestañas con etiquetas combinables.** Añadir controles de filtro; mostrar cada fuente una vez y mantener el orden guardado.
  - Criterios: filtros múltiples producen el conjunto esperado; limpiar filtros restaura la lista completa.
  - Verificación: fuentes con etiquetas compartidas y solapadas, sin duplicados.
  - Dependencias: tareas 1 y 3; confirmar semántica OR/AND.
  - Archivos: `popup.html`, `popup.css`, `popup.js`.
  - Alcance: medio.

### Punto de control: etiquetas y pestañas

- [ ] Alta/edición, importación/exportación, orden y filtros funcionan juntos.
- [ ] El orden global permanece intacto al activar y quitar filtros.

### Fase 3: Criterios de la nube

- [ ] **Tarea 5: Dimensionar la nube por fecha de noticia reciente.** Añadir el criterio, calcular la fecha más reciente de cada fuente y dimensionar por rango; conservar no leídas como criterio alternativo.
  - Criterios: ambos criterios se pueden seleccionar; fechas ausentes no rompen la nube; la selección persiste.
  - Verificación: comparar fuentes con fechas distintas, sin fechas y con empates en Firefox.
  - Dependencias: decisión del desempate.
  - Archivos: `popup.html`, `popup.js`, `popup.css`.
  - Alcance: pequeño.

### Punto de control final

- [ ] Los criterios de aceptación de `docs/specs/organizacion-fuentes.md` están cubiertos.
- [ ] `node --check popup.js` pasa y el XPI se regenera.
- [ ] Revisión manual en Firefox y confirmación del usuario.

## Riesgos

| Riesgo | Impacto | Mitigación |
|---|---|---|
| Cambio de orden compartido con filtros y nube | Fuentes que parecen perder su orden | Mantener un único orden persistido y no mutarlo al filtrar. |
| Fechas RSS en formatos distintos o ausentes | Tamaños incorrectos en nube | Parsear fechas tolerando valores inválidos y mantener estabilidad por orden manual. |
| CSV legado sin etiquetas | Pérdida de compatibilidad | Aceptar la columna ausente como etiquetas vacías. |

## Preguntas pendientes

- ¿Los filtros combinados muestran fuentes que coincidan con **cualquiera** de las etiquetas (OR) o con **todas** (AND)? Propuesta: OR.
- ¿Se desempata la fecha más reciente usando el orden manual? Propuesta: sí.
- ¿Aprobamos el formato CSV como columna `tags` que contiene una matriz JSON? Propuesta: sí; conserva nombres con comas sin inventar otro delimitador.
