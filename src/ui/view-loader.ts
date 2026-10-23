/*
 * Carga las vistas HTML y arranca el contenedor cuando están listas.
 */
// Vistas configuradas.
const viewFiles = [
  "ui/importer/importer.html",
  "ui/reader/reader.html",
  "ui/reader/context-menus.html",
  "ui/settings/settings.html",
  "ui/settings/sources/list/list.html",
  "ui/settings/general/general.html",
  "ui/settings/sources/form/form.html"
];

// Carga y arranque de la interfaz.
async function loadViewFile(path) {
  const response = await fetch(path);
  if (!response.ok) throw new Error(`No se pudo cargar ${path}.`);
  return response.text();
}

async function loadViews() {
  const [importer, reader, contextMenus, settingsShell, sourceList, generalSettings, sourceForm] =
    await Promise.all(viewFiles.map(loadViewFile));
  const settings = settingsShell.replace("<!-- SETTINGS_PAGES -->", `${sourceList}${generalSettings}${sourceForm}`);
  document.body.insertAdjacentHTML("beforeend", `${importer}${reader}${contextMenus}${settings}`);
  const appScript = document.createElement("script");
  appScript.src = "main.js";
  document.body.append(appScript);
}

loadViews().catch((error) => {
  const message = document.createElement("p");
  message.className = "form-error";
  message.setAttribute("role", "alert");
  message.textContent = `No se pudieron cargar las vistas: ${error.message}`;
  document.body.append(message);
});
