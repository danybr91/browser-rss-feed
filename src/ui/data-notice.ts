/* Informa del tratamiento de datos y espera la aceptación antes de usar la extensión. */
import { dataRepository } from "../services/data-repository";
import { i18n } from "../services/localization";

const NOTICE_PARAGRAPHS: [key: string, text: string][] = [
  ["dataNoticeStorage", "Las fuentes, las entradas descargadas, el estado de lectura y los favoritos se guardan en este dispositivo. Las preferencias, incluidos los nombres de categorías seleccionadas y la última búsqueda, usan el almacenamiento sincronizado del navegador."],
  ["dataNoticeRequests", "Para leer las fuentes, la extensión se conecta a las direcciones que añadas y usa las cookies de tu sesión en esos sitios. No lee ni guarda tus contraseñas."],
  ["dataNoticeMedia", "Las imágenes y vídeos se cargan desde los servidores que indique cada fuente. Puedes evitarlo en Ajustes → General."],
  ["dataNoticeSharing", "El desarrollador no recibe ningún dato. No hay publicidad ni analítica."]
];

export async function requireDataNotice(): Promise<void> {
  const { dataNoticeAccepted } = await dataRepository.read("dataNoticeAccepted");
  if (dataNoticeAccepted === true) return;

  const notice = document.createElement("section");
  notice.id = "data-notice";
  notice.setAttribute("aria-labelledby", "data-notice-title");
  const title = document.createElement("h2");
  title.id = "data-notice-title";
  title.textContent = i18n("dataNoticeTitle", "Tus datos en esta extensión");
  const paragraphs = NOTICE_PARAGRAPHS.map(([key, text]) => {
    const paragraph = document.createElement("p");
    paragraph.textContent = i18n(key, text);
    return paragraph;
  });
  const accept = document.createElement("button");
  accept.id = "accept-data-notice";
  accept.type = "button";
  accept.className = "primary-button";
  accept.textContent = i18n("dataNoticeAccept", "Aceptar y continuar");
  notice.append(title, ...paragraphs, accept);
  document.body.append(notice);

  const wasLoading = document.body.classList.contains("app-loading");
  document.body.classList.remove("app-loading");
  document.body.classList.add("data-notice-open");
  try {
    await new Promise<void>((resolve, reject) => {
      accept.addEventListener("click", () => {
        accept.disabled = true;
        dataRepository.write({ dataNoticeAccepted: true }).then(resolve, reject);
      });
      accept.focus();
    });
  } finally {
    notice.remove();
    document.body.classList.remove("data-notice-open");
    if (wasLoading) document.body.classList.add("app-loading");
  }
}
