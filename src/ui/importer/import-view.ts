/* Controlador de la vista de importación dentro del marco de diálogo. */
import { importConfiguration } from "../../services/configuration-import";
import { i18n } from "../../services/localization";

const $ = (id: string): HTMLElement => document.getElementById(id)!;

export function initializeImportView(): void {
  $("select-import-file").addEventListener("click", () => {
    $("import-error").hidden = true;
    $("import-result").hidden = true;
    $("import-progress").hidden = true;
    $("import-status").textContent = i18n("waitingForFile", "Esperando archivo.");
    ($("import-file") as HTMLInputElement).value = "";
    $("import-file").click();
  });

  $("import-file").addEventListener("change", async (event) => {
    const input = event.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    const selectButton = $("select-import-file") as HTMLButtonElement;
    const progress = $("import-progress") as HTMLProgressElement;
    const status = $("import-status");
    const error = $("import-error");
    const result = $("import-result");
    selectButton.disabled = true;
    error.hidden = true;
    result.hidden = true;
    progress.hidden = false;
    status.textContent = i18n("readFile", "Leyendo {0}…", file.name);

    try {
      const data: unknown = JSON.parse(await file.text());
      status.textContent = i18n("validateFile", "Validando el archivo…");
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
      status.textContent = i18n("saveConfiguration", "Guardando la configuración…");
      const counts = await importConfiguration(data);
      $("import-feed-count").textContent = String(counts.feeds);
      $("import-favorite-count").textContent = String(counts.favorites);
      progress.hidden = true;
      status.textContent = i18n("importSuccess", "La configuración se importó correctamente.");
      result.hidden = false;
      input.value = "";
      await browser.runtime.sendMessage({ type: "imported" }).catch(() => {});
      await browser.runtime.sendMessage({ type: "refresh" }).catch(() => {});
    } catch (cause) {
      progress.hidden = true;
      status.textContent = i18n("importFailure", "No se pudo completar la importación.");
      error.textContent = cause instanceof Error ? cause.message : i18n("invalidImportFile", "El archivo no es válido.");
      error.hidden = false;
      selectButton.disabled = false;
    }
  });
}
