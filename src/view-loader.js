// Vistas configuradas.
const viewFiles = [
  "views/importer.html",
  "views/reader.html",
  "context-menus.html",
  "views/settings/settings.html",
  "views/settings/source-list.html",
  "views/settings/general.html",
  "views/settings/source-form.html"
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
  appScript.src = "popup.js";
  document.body.append(appScript);
}

loadViews().catch((error) => {
  const message = document.createElement("p");
  message.className = "form-error";
  message.setAttribute("role", "alert");
  message.textContent = `No se pudieron cargar las vistas: ${error.message}`;
  document.body.append(message);
});
