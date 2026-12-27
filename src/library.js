let db;
function database() {
  if (!db)
    db = new Promise((resolve, reject) => {
      const req = indexedDB.open("openstand-library", 1);
      req.onupgradeneeded = () =>
        req.result.createObjectStore("scores", { keyPath: "key" });
      req.onerror = () => reject(req.error);
      req.onsuccess = () => resolve(req.result);
    });
  return db;
}
export async function libraryRows() {
  const store = (await database()).transaction("scores").objectStore("scores");
  return new Promise((resolve, reject) => {
    const req = store.getAll();
    req.onsuccess = () => resolve(req.result.sort((a, b) => b.saved - a.saved));
    req.onerror = () => reject(req.error);
  });
}
// A saved score's key: the SHA-256 of its MusicXML, in hex. An opened file gets this key straight
// away, so reopening it from Library > Saved on device finds what was kept for it (its YouTube pick).
export async function scoreKey(xml) {
  const bytes = new TextEncoder().encode(xml);
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return Array.from(hash, (b) => b.toString(16).padStart(2, "0")).join("");
}

// The key a score opened from a file gets: scoreKey of its MusicXML. A Sibelius file's MusicXML is
// read without its <barline> elements (repeats, endings, special bar lines), which the app's Sibelius
// reader did not write before: the file keeps the key it had then, and with it its library row and
// what is kept for it (its YouTube pick, syncs, loops, tone and recording).
export function openedScoreKey(xml, { sibelius = false } = {}) {
  return scoreKey(sibelius ? String(xml).replace(/<barline\b(?:[^>]*\/>|[^>]*>[\s\S]*?<\/barline>)/g, "") : xml);
}

// Saved scores' keys, as opposed to "demo", the demo songs' "song:<id>" and score titles.
export function isSavedScoreKey(key) {
  return typeof key === "string" && /^[0-9a-f]{64}$/.test(key);
}

// Before opened files had a key, a setting kept for one went under its title (prefix + title). Moves
// it to prefix + key, the saved score's key, unless that key has its own; returns whether it moved.
export function moveTitleKeyedPref(storage, prefix, title, key) {
  if (!title || !isSavedScoreKey(key)) return false;
  const value = storage.getItem(prefix + title);
  if (value === null || storage.getItem(prefix + key) !== null) return false;
  storage.setItem(prefix + key, value);
  storage.removeItem(prefix + title);
  return true;
}

// Files an opened score in Library > Saved on device under `key` (openFile's), else scoreKey of its
// MusicXML. A row already under that key, the same score saved before, is replaced.
export async function saveScore(file, score, key = null) {
  key ??= await scoreKey(score.xml);
  const tx = (await database()).transaction("scores", "readwrite");
  tx.objectStore("scores").put({
    key,
    title: score.title,
    filename: file.name,
    xml: score.xml,
    saved: Date.now(),
    measures: score.measures.length,
  });
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve(key);
    tx.onerror = () => reject(tx.error);
  });
}
