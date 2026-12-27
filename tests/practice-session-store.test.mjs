// What practice sessions keep on the device (src/practice/session-store.js): the recent sessions
// without sheet music, the last one, the recording attached to each score and the recording files,
// against an in-memory localStorage and the strict fake IndexedDB.
import test from "node:test";
import assert from "node:assert/strict";
import { createFakeIndexedDB } from "./helpers/fake-indexeddb.mjs";
import { SessionStore } from "../src/practice/session-store.js";
import { RecordingStore } from "../src/practice/recording-store.js";
import { LAST_SESSION_KEY } from "../src/practice/scoreless.js";
import { RECENT_KEY, RECENT_LIMIT, recordingKey } from "../src/practice/sessions.js";

// localStorage as the app sees it: strings only. broken: every call throws, as in a locked-down
// WebView or a full storage.
function memoryStorage({ broken = false } = {}) {
  const items = new Map();
  const guard = () => {
    if (broken) throw new DOMException("denied", "SecurityError");
  };
  return {
    items,
    getItem: (key) => (guard(), items.has(key) ? items.get(key) : null),
    setItem: (key, value) => (guard(), items.set(key, String(value))),
    removeItem: (key) => (guard(), items.delete(key)),
  };
}

// A store with small file limits (100 bytes a file, 250 in all) and a clock the test moves.
function setup({ storage = memoryStorage(), fileLimit = 100, totalLimit = 250 } = {}) {
  const clock = { time: 1000 };
  const now = () => clock.time;
  const files = new RecordingStore({ indexedDB: createFakeIndexedDB(), storage: null, fileLimit, totalLimit, now });
  return { storage, clock, files, sessions: new SessionStore({ storage, files, now }) };
}

const video = (videoId, title = "Video " + videoId) => ({ kind: "youtube", videoId, title, channel: "Channel", duration: "3:12" });
const take = (name, size, duration = 8) => ({ kind: "recording", name, size, duration, type: "audio/wav" });
// A recording as the app knows it once its file is read: with its fingerprint (src/practice/fingerprint.js),
// here 16 hex digits made from its name.
const print = (name) => Buffer.from(name).toString("hex").padEnd(16, "0").slice(0, 16);
const takeFile = (name, size, duration = 8) => ({ ...take(name, size, duration), fp: print(name) });
const fileKey = (name, size, duration = 8) => `rec:${size}:${duration * 1000}:${print(name)}`;
const audio = (size, fill = 0) => new Blob([new Uint8Array(size).fill(fill)], { type: "audio/wav" });

test("session store: the recent sessions, newest first, one entry per video or file", () => {
  const { sessions, clock } = setup();
  assert.deepEqual(sessions.recents(), []);
  const first = sessions.remember(video("jNQXAC9IVRw", "Me at the zoo"));
  assert.equal(first.key, "yt:jNQXAC9IVRw");
  assert.equal(first.opened, 1000);
  clock.time = 2000;
  const second = sessions.remember(take("Kyriaki.mp3", 90));
  assert.equal(second.key, "rec:90:8000");
  assert.deepEqual(
    sessions.recents().map((entry) => entry.key),
    ["rec:90:8000", "yt:jNQXAC9IVRw"],
  );
  // Opened again: first again, once.
  clock.time = 3000;
  sessions.remember(video("jNQXAC9IVRw", "Me at the zoo"));
  assert.deepEqual(
    sessions.recents().map((entry) => [entry.key, entry.opened]),
    [
      ["yt:jNQXAC9IVRw", 3000],
      ["rec:90:8000", 2000],
    ],
  );
  // Not a session that can be listed: nothing changes.
  assert.equal(sessions.remember({ kind: "youtube", videoId: "bad" }), null);
  assert.equal(sessions.remember({ kind: "recording", name: "No length.wav", size: 10 }), null);
  assert.equal(sessions.recents().length, 2);
});

test("session store: at most RECENT_LIMIT recent sessions", () => {
  const { sessions, clock } = setup();
  for (let i = 0; i < RECENT_LIMIT + 5; i++) {
    clock.time = 1000 + i;
    sessions.remember(take(`take-${i}.wav`, 10 + i));
  }
  const list = sessions.recents();
  assert.equal(list.length, RECENT_LIMIT);
  assert.equal(list[0].name, `take-${RECENT_LIMIT + 4}.wav`);
  assert.equal(list.at(-1).name, "take-5.wav");
});

test("session store: a video's own title, told later, replaces the placeholder in place", () => {
  const { sessions, clock } = setup();
  sessions.remember(video("jNQXAC9IVRw", "YouTube video (jNQXAC9IVRw)"));
  clock.time = 2000;
  sessions.remember(take("Kyriaki.mp3", 90));
  sessions.setLast(sessions.recents()[1]);
  const told = sessions.update({ key: "yt:jNQXAC9IVRw", title: "Me at the zoo", channel: "jawed" });
  assert.equal(told.title, "Me at the zoo");
  assert.equal(told.opened, 1000);
  // Its place in the list stays, and so does the last session, told too.
  assert.deepEqual(
    sessions.recents().map((entry) => entry.title ?? entry.name),
    ["Kyriaki.mp3", "Me at the zoo"],
  );
  assert.equal(sessions.last().title, "Me at the zoo");
  assert.equal(sessions.last().channel, "jawed");
  // A session that is not listed, or a change of what it is, is not an update.
  assert.equal(sessions.update({ key: "yt:aaaaaaaaaaa", title: "Other" }), null);
  assert.equal(sessions.update({ key: "rec:90:8000", size: 91 }), null);
  assert.equal(sessions.recents()[0].size, 90);
});

test("session store: forgetting a session drops it, and the last session with it", () => {
  const { sessions } = setup();
  const entry = sessions.remember(take("Kyriaki.mp3", 90));
  sessions.setLast(entry);
  sessions.forget(entry.key);
  assert.deepEqual(sessions.recents(), []);
  assert.equal(sessions.last(), null);
});

test("session store: the last session, opened again on start, until it is cleared", () => {
  const { sessions, storage } = setup();
  assert.equal(sessions.last(), null);
  const entry = sessions.setLast(video("jNQXAC9IVRw", "Me at the zoo"));
  assert.equal(entry.key, "yt:jNQXAC9IVRw");
  assert.equal(JSON.parse(storage.items.get(LAST_SESSION_KEY)).videoId, "jNQXAC9IVRw");
  assert.deepEqual(sessions.last(), entry);
  sessions.setLast(null);
  assert.equal(storage.items.has(LAST_SESSION_KEY), false);
  assert.equal(sessions.last(), null);
  // Something stored by another version, or broken: no session.
  storage.items.set(LAST_SESSION_KEY, "{not json");
  assert.equal(sessions.last(), null);
  storage.items.set(LAST_SESSION_KEY, JSON.stringify({ kind: "score", key: "demo" }));
  assert.equal(sessions.last(), null);
});

test("session store: a score's recording is kept with the score, and put back as it was", () => {
  const { sessions, storage } = setup();
  assert.equal(sessions.attached("demo"), null);
  assert.equal(sessions.attachedRaw("demo"), null);
  assert.equal(sessions.attach("demo", take("Take.wav", 90)), true);
  assert.deepEqual(sessions.attached("demo"), { name: "Take.wav", size: 90, duration: 8, type: "audio/wav" });
  const before = sessions.attachedRaw("demo");
  sessions.attach("demo", take("Other.wav", 50, 4));
  assert.equal(sessions.attached("demo").name, "Other.wav");
  // "Open without sheet music instead": the score gets back what it had…
  sessions.restoreAttachment("demo", before);
  assert.equal(sessions.attached("demo").name, "Take.wav");
  // …or nothing, when it had nothing.
  sessions.restoreAttachment("demo", null);
  assert.equal(storage.items.has(recordingKey("demo")), false);
  assert.equal(sessions.attached("demo"), null);
  // No score key, or no recording: nothing is kept.
  assert.equal(sessions.attach(null, take("Take.wav", 90)), false);
  assert.equal(sessions.attach("demo", { name: "No length.wav", size: 1 }), false);
  assert.equal(sessions.attached(undefined), null);
  assert.equal(sessions.restoreAttachment(null, before), false);
});

test("session store: a recording's file comes back from the device as a File named as it was opened", async () => {
  const { sessions } = setup();
  const entry = sessions.remember(takeFile("Kyriaki.mp3", 90));
  assert.equal(entry.key, fileKey("Kyriaki.mp3", 90));
  assert.equal(await sessions.file(entry), null);
  assert.deepEqual(await sessions.keep(entry, audio(90)), { stored: true, evicted: [] });
  const file = await sessions.file({ ...entry, name: "Kyriaki.mp3" });
  assert.ok(file instanceof File);
  assert.equal(file.name, "Kyriaki.mp3");
  assert.equal(file.size, 90);
  assert.equal(file.type, "audio/wav");
  assert.deepEqual([...(await sessions.keptKeys())], [fileKey("Kyriaki.mp3", 90)]);
  // Not a recording that can be kept or found.
  assert.deepEqual(await sessions.keep({ name: "x.wav" }, audio(1)), { stored: false, reason: "invalid" });
  assert.equal(await sessions.file({ name: "x.wav" }), null);
  // Nor one known only by its size and length: another file may share them, so it is asked for.
  assert.deepEqual(await sessions.keep(take("Kyriaki.mp3", 90), audio(90)), { stored: false, reason: "invalid" });
  assert.equal(await sessions.file(take("Kyriaki.mp3", 90)), null);
  assert.equal(await sessions.file({ ...take("Kyriaki.mp3", 90), fp: "not a print" }), null);
});

test("session store: two files of the same size and length are kept apart, each under its own fingerprint", async () => {
  const { sessions, clock } = setup();
  // Two stems of one project: the same format and length, other sounds.
  const bass = takeFile("stem-bass.wav", 80, 4);
  const mix = takeFile("stem-mix.wav", 80, 4);
  const bassEntry = sessions.remember(bass);
  assert.equal((await sessions.keep(bass, audio(80, 1))).stored, true);
  clock.time = 2000;
  const mixEntry = sessions.remember(mix);
  assert.equal((await sessions.keep(mix, audio(80, 2))).stored, true);
  // Two recent sessions, two files.
  assert.notEqual(bassEntry.key, mixEntry.key);
  assert.deepEqual(
    sessions.recents().map((entry) => entry.name),
    ["stem-mix.wav", "stem-bass.wav"],
  );
  assert.deepEqual([...(await sessions.keptKeys())].sort(), [bassEntry.key, mixEntry.key].sort());
  // Each comes back with its own sound.
  const bassFile = await sessions.file(bassEntry);
  const mixFile = await sessions.file(mixEntry);
  assert.equal(new Uint8Array(await bassFile.arrayBuffer())[0], 1);
  assert.equal(new Uint8Array(await mixFile.arrayBuffer())[0], 2);
  assert.deepEqual([bassFile.name, mixFile.name], ["stem-bass.wav", "stem-mix.wav"]);
  // A score keeps which one it has.
  sessions.attach("demo", bass);
  assert.equal(sessions.attached("demo").fp, bass.fp);
  assert.equal(new Uint8Array(await (await sessions.file(sessions.attached("demo"))).arrayBuffer())[0], 1);
});

test("session store: a file over the limit is not kept, and the least recently used go to make room", async () => {
  const { sessions, clock } = setup();
  assert.deepEqual(await sessions.keep(takeFile("Big.wav", 101), audio(101)), { stored: false, reason: "too-large" });
  // 60 + 61 + 62 = 183 bytes of 250.
  for (const [i, name] of ["a.wav", "b.wav", "c.wav"].entries()) {
    clock.time = 1000 + i * 10;
    assert.equal((await sessions.keep(takeFile(name, 60 + i), audio(60 + i))).stored, true);
  }
  // a was used last: b is the least recently used, and goes to make room for d (183 + 90 > 250).
  clock.time = 2000;
  assert.ok(await sessions.file(takeFile("a.wav", 60)));
  clock.time = 3000;
  const result = await sessions.keep(takeFile("d.wav", 90), audio(90));
  assert.deepEqual(result, { stored: true, evicted: [fileKey("b.wav", 61)] });
  assert.equal(await sessions.file(takeFile("b.wav", 61)), null);
  assert.deepEqual(
    [...(await sessions.keptKeys())].sort(),
    [fileKey("a.wav", 60), fileKey("c.wav", 62), fileKey("d.wav", 90)].sort(),
  );
});

test("session store: nothing throws when the device keeps nothing", async () => {
  const storage = memoryStorage({ broken: true });
  const files = new RecordingStore({ indexedDB: { open: () => { throw new Error("no IndexedDB"); } }, storage: null });
  const sessions = new SessionStore({ storage, files });
  assert.equal(sessions.remember(take("Kyriaki.mp3", 90))?.key ?? null, "rec:90:8000");
  assert.deepEqual(sessions.recents(), []);
  assert.equal(sessions.last(), null);
  assert.equal(sessions.setLast(take("Kyriaki.mp3", 90)).key, "rec:90:8000");
  assert.equal(sessions.attach("demo", take("Kyriaki.mp3", 90)), false);
  assert.equal(sessions.attached("demo"), null);
  assert.deepEqual(await sessions.keep(takeFile("Kyriaki.mp3", 90), audio(90)), { stored: false, reason: "unavailable" });
  assert.equal(await sessions.file(takeFile("Kyriaki.mp3", 90)), null);
  assert.deepEqual([...(await sessions.keptKeys())], []);
  // No storage at all.
  const none = new SessionStore({ storage: undefined, files });
  assert.deepEqual(none.recents(), []);
  assert.equal(none.attach("demo", take("Kyriaki.mp3", 90)), false);
  // A store whose answers throw.
  const throwing = new SessionStore({
    storage: memoryStorage(),
    files: { save: async () => { throw new Error("x"); }, load: async () => { throw new Error("x"); }, list: async () => { throw new Error("x"); } },
  });
  assert.deepEqual(await throwing.keep(takeFile("a.wav", 9), audio(9)), { stored: false, reason: "error" });
  assert.equal(await throwing.file(takeFile("a.wav", 9)), null);
  assert.deepEqual([...(await throwing.keptKeys())], []);
});

test("session store: the recent list survives a corrupt entry", () => {
  const { sessions, storage } = setup();
  storage.items.set(
    RECENT_KEY,
    JSON.stringify([
      { kind: "youtube", videoId: "jNQXAC9IVRw", title: "Zoo", opened: 5 },
      { kind: "recording", name: "", size: 1, duration: 1, opened: 4 },
      "nonsense",
      { kind: "recording", name: "Take.wav", size: 10, duration: 2, opened: 9 },
    ]),
  );
  assert.deepEqual(
    sessions.recents().map((entry) => entry.key),
    ["rec:10:2000", "yt:jNQXAC9IVRw"],
  );
});
