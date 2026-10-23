/* Estado mutable de la interfaz. Se comparte mediante imports entre controladores. */
import type { RSSAppState } from "../models/app-state";

const pageParameters = new URLSearchParams(location.search);
const notificationToast = document.createElement("div");
notificationToast.className = "notification-toast";
notificationToast.setAttribute("role", "status");
notificationToast.setAttribute("aria-live", "polite");

const notificationMessage = document.createElement("span");
const notificationProgress = document.createElement("span");
notificationProgress.className = "notification-progress";
notificationProgress.setAttribute("aria-hidden", "true");
notificationToast.append(notificationMessage, notificationProgress);
notificationToast.hidden = true;

export const appState: RSSAppState = {
  pageParameters,
  standaloneImport: pageParameters.get("import") === "1",
  standaloneReader: pageParameters.get("reader") === "1",
  feeds: [],
  favorites: [],
  showingFavorites: pageParameters.get("favorites") === "1",
  preferences: {},
  currentManagerPage: "source-list",
  selectedEntryId: "",
  selectedEntryFeedId: "",
  detailNavigationStack: [],
  pendingDetailRestore: null,
  selectedTags: [],
  categoryClickTimer: null,
  pendingCategoryTag: "",
  dismissedFeedErrors: new Set(),
  notificationToast,
  notificationMessage,
  notificationProgress,
  notificationTimer: 0,
  contextCategoryTag: "",
  contextFeedAdd: false,
  contextEntry: null
};
