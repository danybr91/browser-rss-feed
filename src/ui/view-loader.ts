/*
 * Carga las vistas HTML y arranca el contenedor cuando están listas.
 */
import { i18n } from "../services/localization";

// Vistas configuradas.
const viewFiles = [
  "ui/reader/reader.html",
  "ui/reader/context-menus.html",
  "ui/settings/settings.html",
  "ui/settings/sources/list/list.html",
  "ui/settings/general/general.html",
  "ui/settings/experimental/experimental.html",
  "ui/settings/backup/backup.html",
  "ui/settings/sources/form/form.html"
];

// Carga y arranque de la interfaz.
async function loadViewFile(path: string): Promise<string> {
  const response = await fetch(path);
  if (!response.ok) throw new Error(i18n("viewLoadError", "No se pudo cargar {0}.", path));
  return response.text();
}

export async function loadViews(): Promise<void> {
  const [reader, contextMenus, settingsShell, sourceList, generalSettings, experimentalSettings, backupSettings, sourceForm] =
    await Promise.all(viewFiles.map(loadViewFile));
  const settings = settingsShell.replace("<!-- SETTINGS_PAGES -->", `${sourceList}${generalSettings}${experimentalSettings}${backupSettings}${sourceForm}`);
  document.body.insertAdjacentHTML("beforeend", `${reader}${contextMenus}${settings}`);
}
