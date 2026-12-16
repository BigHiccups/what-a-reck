export const STORAGE_FOLDER_KEY = "audio-recorder.folder";

export function saveFolder(folder) {
  try {
    localStorage.setItem(STORAGE_FOLDER_KEY, folder);
  } catch {
    // localStorage indisponível (modo privado restrito, cota, etc.)
  }
}

export function loadFolder() {
  try {
    return localStorage.getItem(STORAGE_FOLDER_KEY);
  } catch {
    return null;
  }
}

export function clearFolder() {
  try {
    localStorage.removeItem(STORAGE_FOLDER_KEY);
  } catch {
    // silencioso
  }
}