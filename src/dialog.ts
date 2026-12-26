/* Marco genérico: monta una vista registrada y arranca su controlador. */
import { initializeImportView } from "./ui/importer/import-view";
import { i18n, localizeDocument } from "./services/localization";
import { requireDataNotice } from "./ui/data-notice";

type DialogView = {
  templateId: string;
  titleKey: string;
  title: string;
  initialize: () => void;
};

const views: Record<string, DialogView> = {
  import: {
    templateId: "dialog-view-import",
    titleKey: "importConfiguration",
    title: "Importar configuración",
    initialize: initializeImportView
  }
};

function showError(error: unknown): void {
  const message = document.createElement("p");
  message.className = "form-error";
  message.setAttribute("role", "alert");
  message.textContent = error instanceof Error ? error.message : String(error);
  document.getElementById("dialog-content")?.replaceChildren(message);
  document.body.classList.replace("app-loading", "app-ready");
}

// En Firefox Android el diálogo sustituye al lector en la misma vista, a pantalla completa y con un botón para volver.
browser.runtime.getPlatformInfo().then(({ os }) => {
  if (os !== "android") return;
  document.body.classList.add("dialog-fullscreen");
  const backButton = document.getElementById("dialog-back")!;
  backButton.hidden = false;
  backButton.addEventListener("click", () => {
    if (history.length > 1) history.back();
    else location.replace(browser.runtime.getURL("src/main.html"));
  });
});

try {
  const view = views[new URLSearchParams(location.search).get("view") || ""];
  if (!view) throw new Error(i18n("dialogViewNotFound", "No se encontró la vista solicitada."));

  const template = document.querySelector<HTMLTemplateElement>(`#${view.templateId}`);
  if (!template) throw new Error(i18n("dialogTemplateNotFound", "No se encontró la plantilla de la vista."));
  document.getElementById("dialog-content")?.replaceChildren(template.content.cloneNode(true));
  document.getElementById("dialog-title")!.textContent = i18n(view.titleKey, view.title);
  document.title = `${i18n(view.titleKey, view.title)} · ${i18n("extensionName", "Lector RSS")}`;
  localizeDocument();
  document.querySelectorAll<HTMLElement>("[data-icon]").forEach((icon) => {
    icon.style.setProperty("--icon-url", `url("assets/icons/lucide/${icon.dataset.icon}.svg")`);
  });
  void requireDataNotice().then(() => {
    view.initialize();
    document.body.classList.replace("app-loading", "app-ready");
  }).catch(showError);
} catch (error) {
  showError(error);
}
