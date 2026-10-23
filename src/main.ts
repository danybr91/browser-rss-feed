/*
 * Contenedor y arranque de la interfaz; carga los controladores antes de inicializar el lector.
 */
// Contenedor de la UI: carga sus vistas y controladores en el popup o en la pestaña del lector.
const popupControllers = [
  "ui/shared-context.js",
  "ui/reader/reader.js",
  "ui/settings/settings.js",
  "ui/settings/sources/list/list.js",
  "ui/settings/sources/form/form.js",
  "ui/settings/general/general-settings.js",
  "ui/importer/importer.js"
];

async function startPopup() {
  for (const path of popupControllers) {
    await new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = path;
      script.onload = resolve;
      script.onerror = () => reject(new Error(`No se pudo cargar el controlador ${path}.`));
      document.body.append(script);
    });
  }
  syncRefreshState();
  load();
}

startPopup().catch((error) => {
  const message = document.createElement("p");
  message.className = "form-error";
  message.setAttribute("role", "alert");
  message.textContent = error.message;
  document.body.append(message);
});
