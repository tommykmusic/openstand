// What practice sessions keep on this device, in one place: the recent sessions without
// sheet music (Library > Recordings, at most RECENT_LIMIT), the last one (opened again on start), the
// recording attached to each score, and the recording files themselves (src/practice/recording-store.js,
// at most 60 MB a file and 200 MB in all). Keeping is a convenience: nothing here throws, and a file
// that is not kept is asked for again ("Choose <name> again").
//
//   const sessions = new SessionStore();                 // tests pass { storage, files, now }
//   const entry = sessions.remember({ kind: "recording", name, size, duration, type, fp });
//   await sessions.keep(entry, file);                     // { stored, evicted } or { stored: false, reason }
//   const again = await sessions.file(entry);             // a File, or null: ask for it (relinkLabel)

import {
  RECENT_KEY,
  addRecentSession,
  parseRecentSessions,
  parseRecordingRef,
  recentEntry,
  recordingKey,
  recordingFileKey,
  recordingMeta,
  removeRecentSession,
  serializeRecentSessions,
  serializeRecordingRef,
} from "./sessions.js";
import { RecordingStore } from "./recording-store.js";
import { LAST_SESSION_KEY } from "./scoreless.js";

export class SessionStore {
  // storage: localStorage or a stand-in (getItem, setItem, removeItem). files: a RecordingStore.
  // now: the clock that orders the recent sessions.
  constructor({ storage = globalThis.localStorage, files = new RecordingStore(), now = Date.now } = {}) {
    this.storage = storage;
    this.files = files;
    this.now = now;
  }

  read(key) {
    try {
      return this.storage?.getItem(key) ?? null;
    } catch {
      return null;
    }
  }

  // Writes value under key, or removes key when value is null. Whether it was written.
  write(key, value) {
    try {
      if (value === null || value === undefined) this.storage?.removeItem(key);
      else this.storage?.setItem(key, value);
      return Boolean(this.storage);
    } catch {
      return false;
    }
  }

  // ── Recent sessions without sheet music ──
  recents() {
    return parseRecentSessions(this.read(RECENT_KEY));
  }

  // Puts a session first among the recent ones, opened now (an older entry for the same video or
  // file goes). Returns its entry as kept, or null when it is not a session that can be listed.
  remember(session) {
    const now = this.now();
    if (!recentEntry({ ...session, opened: now })) return null;
    const list = addRecentSession(this.recents(), session, now);
    this.write(RECENT_KEY, serializeRecentSessions(list));
    return list[0];
  }

  // A recent session told more about (a video's own title once YouTube says it), in its place in the
  // list. Returns the entry, or null when it is not listed. The last session follows.
  update(session) {
    const list = this.recents();
    const index = list.findIndex((item) => item.key === session?.key);
    if (index < 0) return null;
    const entry = recentEntry({ ...list[index], ...session, kind: list[index].kind, opened: list[index].opened });
    if (!entry || entry.key !== list[index].key) return null;
    list[index] = entry;
    this.write(RECENT_KEY, serializeRecentSessions(list));
    if (this.last()?.key === entry.key) this.setLast(entry);
    return entry;
  }

  forget(key) {
    this.write(RECENT_KEY, serializeRecentSessions(removeRecentSession(this.recents(), key)));
    if (this.last()?.key === key) this.setLast(null);
  }

  // ── The session opened again on start ──
  last() {
    const raw = this.read(LAST_SESSION_KEY);
    if (typeof raw !== "string") return null;
    try {
      return recentEntry(JSON.parse(raw));
    } catch {
      return null;
    }
  }

  setLast(session) {
    const entry = session ? recentEntry(session) : null;
    this.write(LAST_SESSION_KEY, entry ? JSON.stringify(entry) : null);
    return entry;
  }

  // ── The recording attached to a score (sessions.js recordingKey), kept even when its file is not ──
  attached(scoreKey) {
    return scoreKey === null || scoreKey === undefined ? null : parseRecordingRef(this.read(recordingKey(scoreKey)));
  }

  // The stored text, to put it back as it was (restoreAttachment).
  attachedRaw(scoreKey) {
    return scoreKey === null || scoreKey === undefined ? null : this.read(recordingKey(scoreKey));
  }

  attach(scoreKey, meta) {
    const ref = recordingMeta(meta);
    if (scoreKey === null || scoreKey === undefined || !ref) return false;
    return this.write(recordingKey(scoreKey), serializeRecordingRef(ref));
  }

  // Puts back what attachedRaw read (null: no recording attached).
  restoreAttachment(scoreKey, raw) {
    if (scoreKey === null || scoreKey === undefined) return false;
    return this.write(recordingKey(scoreKey), typeof raw === "string" ? raw : null);
  }

  // ── The files ──
  // Keeps a recording's file (a Blob) under its own key (sessions.js recordingFileKey: its size, length
  // and fingerprint, so a file of the same size and length never takes its place). Resolves the
  // store's answer: { stored: true, evicted } or { stored: false, reason } ("too-large", "quota",
  // "unavailable", "invalid" (no fingerprint either), "error").
  async keep(meta, blob) {
    const ref = recordingMeta(meta);
    if (!ref?.fp) return { stored: false, reason: "invalid" };
    try {
      return await this.files.save(recordingFileKey(ref), blob, { name: ref.name, type: ref.type });
    } catch {
      return { stored: false, reason: "error" };
    }
  }

  // The kept file of a recording as a File named as it was opened, now the most recently used; null
  // when it is not kept (a recording known without its fingerprint finds no file: it is asked for).
  async file(meta) {
    const ref = recordingMeta(meta);
    if (!ref?.fp) return null;
    try {
      const kept = await this.files.load(recordingFileKey(ref));
      if (!kept?.blob) return null;
      return new File([kept.blob], ref.name, { type: ref.type || kept.type || kept.blob.type || "" });
    } catch {
      return null;
    }
  }

  // The keys of the files kept, for the library's "Not kept on this device".
  async keptKeys() {
    try {
      return new Set((await this.files.list()).map((record) => record.key));
    } catch {
      return new Set();
    }
  }
}
