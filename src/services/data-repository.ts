/*
 * Repositorio central para los datos persistidos de la extensión.
 * Mantiene el esquema de almacenamiento tipado y oculta la API del navegador a las vistas y servicios.
 */
import type { ExtensionData, ExtensionDataKey, ExtensionDataRead, ExtensionDataUpdate } from "../models/extension-data";

class ExtensionDataRepository {
  private readonly storage = browser.storage.local;
  private readonly syncStorage = browser.storage.sync;

  read<K extends ExtensionDataKey>(keys: K | readonly K[]): Promise<ExtensionDataRead<K>> {
    return this.readData(keys);
  }

  async write(data: ExtensionDataUpdate): Promise<void> {
    const localData = { ...data };
    delete localData.preferences;
    if (Object.keys(localData).length) await this.storage.set(localData);
    if (data.preferences) await this.syncStorage.set({ preferences: data.preferences });
  }

  async delete(keys: ExtensionDataKey | readonly ExtensionDataKey[]): Promise<void> {
    const keyList = typeof keys === "string" ? [keys] : [...keys];
    const localKeys = keyList.filter((key) => key !== "preferences");
    if (localKeys.length) await this.storage.remove(localKeys);
    if (keyList.includes("preferences")) await this.syncStorage.remove("preferences");
  }

  private async readData<K extends ExtensionDataKey>(keys: K | readonly K[]): Promise<ExtensionDataRead<K>> {
    const keyList: ExtensionDataKey[] = typeof keys === "string" ? [keys] : [...keys];
    const includesPreferences = keyList.includes("preferences");
    const localKeys = keyList.filter((key) => key !== "preferences");
    const data: Record<string, unknown> = localKeys.length ? await this.storage.get(localKeys) : {};
    if (includesPreferences) {
      const { preferences } = await this.syncStorage.get("preferences");
      if (preferences) data.preferences = preferences;
    }
    return data as ExtensionDataRead<K>;
  }
}

export const dataRepository = new ExtensionDataRepository();
