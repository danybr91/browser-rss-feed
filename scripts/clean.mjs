/* Elimina únicamente las salidas generadas por los builds y el empaquetado. */
import { rm } from "node:fs/promises";

// #region Limpieza de salidas
for (const directory of ["dist/firefox", "dist/chrome", "dist/packages"]) {
  await rm(directory, { recursive: true, force: true });
}
// #endregion
