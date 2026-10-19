# Tareas: organización de fuentes RSS

## Fase 1: Etiquetas

### Tarea 1: Editar y persistir etiquetas por fuente
- [ ] Criterios de aceptación satisfechos según `tasks/plan.md`.
- [ ] Verificación manual en Firefox.
- Dependencias: ninguna.
- Archivos: `popup.html`, `popup.css`, `popup.js`.

### Tarea 2: Preservar etiquetas en importación y exportación
- [ ] JSON y CSV restauran varias etiquetas.
- [ ] Se importa CSV legado sin columna `tags`.
- [ ] Verificación manual de exportación e importación.
- Dependencias: tarea 1; formato CSV pendiente de confirmar.
- Archivos: `popup.js`.

## Fase 2: Orden y filtros de pestañas

### Tarea 3: Reordenar pestañas arrastrando
- [ ] Orden persistente después de soltar.
- [ ] Verificación manual en Firefox.
- Dependencias: tarea 1.
- Archivos: `popup.js`, `popup.css`.

### Tarea 4: Filtrar pestañas con etiquetas combinables
- [ ] Filtros múltiples sin duplicar fuentes.
- [ ] El orden manual no cambia al filtrar.
- [ ] Verificación manual en Firefox.
- Dependencias: tareas 1 y 3; semántica OR/AND pendiente.
- Archivos: `popup.html`, `popup.css`, `popup.js`.

### Punto de control: etiquetas y pestañas
- [ ] Flujos de alta, edición, importación, exportación, orden y filtros coherentes.

## Fase 3: Criterios de la nube

### Tarea 5: Dimensionar la nube por fecha de noticia reciente
- [ ] Selección persistente entre no leídas y noticia más reciente.
- [ ] Fechas inválidas o ausentes controladas; empate estable.
- [ ] Verificación manual en Firefox.
- Dependencias: desempate pendiente.
- Archivos: `popup.html`, `popup.js`, `popup.css`.

### Punto de control final
- [ ] Criterios de aceptación de la especificación satisfechos.
- [ ] Sintaxis y paquete XPI comprobados.
- [ ] Revisión manual en Firefox.
