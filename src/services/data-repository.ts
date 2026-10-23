/*
 * Repositorio central para los datos persistidos de la extensión.
 * Mantiene el esquema de almacenamiento tipado y oculta la API del navegador a las vistas y servicios.
 */
import type { ExtensionData, ExtensionDataKey, ExtensionDataRead, ExtensionDataUpdate } from "../models/extension-data";

class ExtensionDataRepository {
  private readonly storage = browser.storage.local;

  read<K extends ExtensionDataKey>(keys: K | readonly K[]): Promise<ExtensionDataRead<K>> {
    return this.storage.get(keys);
  }

  write(data: ExtensionDataUpdate): Promise<void> {
    return this.storage.set(data);
  }

  delete(keys: ExtensionDataKey | readonly ExtensionDataKey[]): Promise<void> {
    return this.storage.remove(keys);
  }
}

export const dataRepository = new ExtensionDataRepository();
