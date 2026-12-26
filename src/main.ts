/* Arranque de la interfaz y sus controladores. */
import { localizeDocument } from "./services/localization";
import { requireDataNotice } from "./ui/data-notice";

async function startPopup(): Promise<void> {
  localizeDocument();
  const [{ load, syncRefreshState }] = await Promise.all([
    import("./ui/reader/reader"),
    import("./ui/shared-context"),
    import("./ui/settings/settings"),
    import("./ui/settings/sources/list/list"),
    import("./ui/settings/sources/form/form"),
    import("./ui/settings/general/general-settings"),
    import("./ui/settings/experimental/experimental-settings"),
    import("./ui/importer/importer")
  ]);
  await requireDataNotice();
  await syncRefreshState();
  await load();
  document.body.classList.replace("app-loading", "app-ready");
}

void startPopup().catch((error) => {
  const message = document.createElement("p");
  message.className = "form-error";
  message.setAttribute("role", "alert");
  message.textContent = error.message;
  document.body.append(message);
  document.body.classList.replace("app-loading", "app-ready");
});
