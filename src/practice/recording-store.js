// Recording files kept on this device, so a recording opens again without asking for its file.
// IndexedDB keeps the blobs: at most RECORDING_FILE_LIMIT a file and RECORDING_TOTAL_LIMIT in all,
// dropping the least recently used files to make room. A recording whose file is not kept (too
// large, dropped, or refused by the browser) asks for its file again ("Choose <name> again").
//
// Nothing here rejects: keeping a file is a convenience, so a failure comes back as a result (a
// reason, null or false) for the caller to show or ignore.

export const RECORDING_FILE_LIMIT = 60 * 1024 * 1024;
export const RECORDING_TOTAL_LIMIT = 200 * 1024 * 1024;

const DB_NAME = "openstand-recordings";
const DB_VERSION = 1;
// The blobs and what is known of them are kept apart, so listing, usage and eviction never read a
// blob.
const FILES = "files"; // { key, blob }
const META = "meta"; // { key, name, type, size, added, used }

// Opening the database failed: no IndexedDB here (some WebViews and private windows) or it refused.
class Unavailable extends Error {
  constructor(cause) {
    super("Recording storage is unavailable", { cause });
    this.name = "Unavailable";
  }
}

function reasonFor(error) {
  if (error instanceof Unavailable) return "unavailable";
  return error?.name === "QuotaExceededError" ? "quota" : "error";
}

const validKey = (key) => typeof key === "string" && key.length > 0;

// How many times room is made for a file the browser refused before the file is given up.
const ROOM_ROUNDS = 2;

const byUse = (records) => [...records].sort((x, y) => x.used - y.used);

// The files to drop, least recently used first, to keep a file of `size` bytes within `limit` in
// all.
function overBudget(records, size, limit) {
  const order = byUse(records);
  let total = order.reduce((sum, record) => sum + record.size, size);
  let count = 0;
  while (count < order.length && total > limit) total -= order[count++].size;
  return order.slice(0, count).map((record) => record.key);
}

// The least recently used files that free at least `bytes` between them: at least one, and all of
// them when they free less.
function freeing(records, bytes) {
  const order = byUse(records);
  let freed = 0;
  let count = 0;
  while (count < order.length && (count === 0 || freed < bytes)) freed += order[count++].size;
  return order.slice(0, count).map((record) => record.key);
}

// A "used" stamp after every one kept, so the order of use holds even when the clock stands still
// or goes back.
const stampAfter = (records, now) =>
  records.reduce((latest, record) => Math.max(latest, record.used + 1), now);

function openDatabase(factory, name, onLost) {
  return new Promise((resolve, reject) => {
    let request;
    try {
      request = factory.open(name, DB_VERSION);
    } catch (error) {
      reject(new Unavailable(error));
      return;
    }
    // Version 1 is the first, so an upgrade always starts from an empty database.
    request.onupgradeneeded = () => {
      request.result.createObjectStore(FILES, { keyPath: "key" });
      request.result.createObjectStore(META, { keyPath: "key" });
    };
    request.onsuccess = () => {
      const db = request.result;
      // A newer version of the app needs the database: let it have it.
      db.onversionchange = () => {
        db.close();
        onLost();
      };
      // The browser closed it, for example when site data was cleared.
      db.onclose = onLost;
      resolve(db);
    };
    request.onerror = () => reject(new Unavailable(request.error));
  });
}

export class RecordingStore {
  // indexedDB: the factory (tests pass a fake). storage: the StorageManager that tells how much
  // room the browser has left, where there is one. now: the clock that orders files by use.
  constructor({
    indexedDB = globalThis.indexedDB,
    storage = globalThis.navigator?.storage,
    name = DB_NAME,
    fileLimit = RECORDING_FILE_LIMIT,
    totalLimit = RECORDING_TOTAL_LIMIT,
    now = Date.now,
  } = {}) {
    this.factory = indexedDB;
    this.storage = storage;
    this.name = name;
    this.totalLimit = totalLimit;
    // A file larger than the whole store could never be kept.
    this.fileLimit = Math.min(fileLimit, totalLimit);
    this.now = now;
    this.connection = null; // the open database, as a promise
  }

  // The database, opened once; after a failure or a close the next call opens it again.
  open() {
    if (!this.connection) {
      const connection = openDatabase(this.factory, this.name, () => {
        if (this.connection === connection) this.connection = null;
      });
      connection.catch(() => {
        if (this.connection === connection) this.connection = null;
      });
      this.connection = connection;
    }
    return this.connection;
  }

  // Lets go of the database; the next call opens it again.
  close() {
    const connection = this.connection;
    this.connection = null;
    connection?.then(
      (db) => db.close(),
      () => {},
    );
  }

  // A transaction over both stores. A connection the browser dropped without a close event (some
  // do when the app sleeps) can start none: the database is opened again, once.
  async transaction(mode) {
    for (let attempt = 0; ; attempt++) {
      const connection = this.open();
      const db = await connection;
      try {
        return db.transaction([FILES, META], mode);
      } catch (error) {
        if (this.connection === connection) this.connection = null;
        if (attempt > 0 || error?.name !== "InvalidStateError") throw error;
      }
    }
  }

  // Runs body(files, meta, finish) in one transaction over both stores and resolves with what body
  // passed to finish once the transaction has committed. A transaction commits as soon as it has
  // nothing left to do, so body makes its requests straight away or from their callbacks, never
  // after an await.
  async run(mode, body) {
    const tx = await this.transaction(mode);
    return new Promise((resolve, reject) => {
      let result;
      tx.oncomplete = () => resolve(result);
      tx.onabort = () => reject(tx.error ?? new DOMException("Transaction aborted", "AbortError"));
      try {
        body(tx.objectStore(FILES), tx.objectStore(META), (value) => {
          result = value;
        });
      } catch (error) {
        tx.abort();
        throw error;
      }
    });
  }

  // Keeps blob under key (a recordingFileKey), in place of what was kept there, dropping the
  // least recently used files that no longer fit. Resolves { stored: true, evicted: [keys] } or
  // { stored: false, reason }, reason being "too-large", "quota" (the browser refused the space),
  // "unavailable" (no storage here), "invalid" (no key or no blob) or "error". A refused file
  // leaves what was kept under its key as it was; other files dropped trying to make room for it
  // are listed in evicted then too.
  async save(key, blob, { name = "", type = "" } = {}) {
    if (!validKey(key) || !(blob instanceof Blob)) return { stored: false, reason: "invalid" };
    if (blob.size > this.fileLimit) return { stored: false, reason: "too-large" };
    const details = { name: String(name), type: String(type || blob.type) };
    const dropped = [];
    for (let round = 0; ; round++) {
      const result = await this.put(key, blob, details);
      if (result.stored) return { stored: true, evicted: [...dropped, ...result.evicted] };
      const more =
        result.reason === "quota" && round < ROOM_ROUNDS ? await this.makeRoom(key, blob.size) : [];
      if (!more.length) return dropped.length ? { ...result, evicted: dropped } : result;
      dropped.push(...more);
    }
  }

  // One try at keeping blob under key, with the files the store's own budget no longer has room
  // for dropped in the same transaction: all of it or none.
  async put(key, blob, { name, type }) {
    try {
      return await this.run("readwrite", (files, meta, finish) => {
        meta.getAll().onsuccess = ({ target }) => {
          const kept = target.result;
          const previous = kept.find((record) => record.key === key);
          const others = kept.filter((record) => record !== previous);
          const evicted = overBudget(others, blob.size, this.totalLimit);
          for (const dropped of evicted) {
            files.delete(dropped);
            meta.delete(dropped);
          }
          const used = stampAfter(kept, this.now());
          files.put({ key, blob });
          meta.put({ key, name, type, size: blob.size, added: previous?.added ?? used, used });
          finish({ stored: true, evicted });
        };
      });
    } catch (error) {
      return { stored: false, reason: reasonFor(error) };
    }
  }

  // After the browser refused the space for a file of `size` bytes (its quota can be below the
  // store's budget, as on a nearly full phone): drops the least recently used other files, as many
  // bytes of them as the file is missing (its whole size when the browser does not tell how much
  // room it has left), in a transaction of their own. Browsers weigh what a transaction writes
  // against the room left before it, whatever it deletes, so dropping them alongside the file
  // would be refused as well; a transaction that only deletes always goes through. Resolves the
  // keys dropped: none when there is nothing to drop, when dropping everything would still leave
  // too little room, or when storage fails.
  async makeRoom(key, size) {
    const room = await this.room();
    const missing = size - (room ?? 0);
    try {
      return await this.run("readwrite", (files, meta, finish) => {
        meta.getAll().onsuccess = ({ target }) => {
          const others = target.result.filter((record) => record.key !== key);
          const droppable = others.reduce((sum, record) => sum + record.size, 0);
          const evicted = room !== null && droppable < missing ? [] : freeing(others, missing);
          for (const dropped of evicted) {
            files.delete(dropped);
            meta.delete(dropped);
          }
          finish(evicted);
        };
      });
    } catch {
      return [];
    }
  }

  // The bytes the browser has left for this site, or null when it does not tell.
  async room() {
    if (typeof this.storage?.estimate !== "function") return null;
    try {
      const { quota, usage } = await this.storage.estimate();
      return Number.isFinite(quota) && Number.isFinite(usage) ? Math.max(0, quota - usage) : null;
    } catch {
      return null;
    }
  }

  // The file kept under key as { blob, name, type, size }, now marked as the most recently used;
  // null when it is not kept or storage fails.
  async load(key) {
    if (!validKey(key)) return null;
    try {
      return await this.run("readwrite", (files, meta, finish) => {
        let file;
        files.get(key).onsuccess = ({ target }) => {
          file = target.result;
        };
        // Requests complete in order: the file is in by now.
        meta.getAll().onsuccess = ({ target }) => {
          const kept = target.result;
          const record = kept.find((item) => item.key === key);
          if (!file || !record) {
            finish(null);
            return;
          }
          meta.put({ ...record, used: stampAfter(kept, this.now()) });
          const { name, type, size } = record;
          finish({ blob: file.blob, name, type, size });
        };
      });
    } catch {
      return null;
    }
  }

  // Forgets the file kept under key. Resolves true once done (also when nothing was kept), false
  // when storage fails.
  async remove(key) {
    if (!validKey(key)) return false;
    try {
      await this.run("readwrite", (files, meta) => {
        files.delete(key);
        meta.delete(key);
      });
      return true;
    } catch {
      return false;
    }
  }

  // Forgets every file. Resolves true once done, false when storage fails.
  async clear() {
    try {
      await this.run("readwrite", (files, meta) => {
        files.clear();
        meta.clear();
      });
      return true;
    } catch {
      return false;
    }
  }

  // What is kept, most recently used first: [{ key, name, type, size, added, used }]. [] when
  // storage fails.
  async list() {
    const records = await this.records();
    return records ? records.sort((x, y) => y.used - x.used) : [];
  }

  // { bytes, count, limit, fileLimit }: the room the kept files take and the limits; null when
  // storage fails.
  async usage() {
    const records = await this.records();
    if (!records) return null;
    const bytes = records.reduce((sum, record) => sum + record.size, 0);
    return { bytes, count: records.length, limit: this.totalLimit, fileLimit: this.fileLimit };
  }

  async records() {
    try {
      return await this.run("readonly", (files, meta, finish) => {
        meta.getAll().onsuccess = ({ target }) => finish(target.result);
      });
    } catch {
      return null;
    }
  }
}
