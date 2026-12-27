// Recording files kept on the device (IndexedDB), against an in-memory IndexedDB that is as strict
// as a browser about transactions.
import test from "node:test";
import assert from "node:assert/strict";
import { createFakeIndexedDB } from "./helpers/fake-indexeddb.mjs";
import {
  RecordingStore,
  RECORDING_FILE_LIMIT,
  RECORDING_TOTAL_LIMIT,
} from "../src/practice/recording-store.js";

const DB = "openstand-recordings";
const audio = (size, type = "audio/mpeg") => new Blob([new Uint8Array(size)], { type });

// A store on a fresh fake with small limits (100 bytes a file, 250 in all) and a clock the test
// sets. told: the store can ask how much room the browser has left (StorageManager.estimate).
function setup({ fileLimit = 100, totalLimit = 250, told = false } = {}) {
  const fake = createFakeIndexedDB();
  const clock = { time: 1000 };
  const estimate = async () => ({ quota: fake.quota, usage: fake.usage() });
  const store = new RecordingStore({
    indexedDB: fake,
    storage: told ? { estimate } : null,
    fileLimit,
    totalLimit,
    now: () => clock.time,
  });
  return { fake, store, clock };
}

// Every blob has its entry and every entry its blob, and no callback threw.
function assertConsistent(fake) {
  const keys = (name) => fake.records(DB, name).map((record) => record.key);
  assert.deepEqual(keys("files"), keys("meta"));
  assert.deepEqual(fake.exceptions, []);
}

const keys = async (store) => (await store.list()).map((record) => record.key);

test("recording store: 60 MB a file and 200 MB in all, unless told otherwise", () => {
  assert.equal(RECORDING_FILE_LIMIT, 60 * 1024 * 1024);
  assert.equal(RECORDING_TOTAL_LIMIT, 200 * 1024 * 1024);
  const store = new RecordingStore({ indexedDB: createFakeIndexedDB() });
  assert.equal(store.fileLimit, RECORDING_FILE_LIMIT);
  assert.equal(store.totalLimit, RECORDING_TOTAL_LIMIT);
  // A file limit above the total could never be met.
  assert.equal(new RecordingStore({ fileLimit: 500, totalLimit: 300 }).fileLimit, 300);
});

test("recording store: keeps a file with its name and type, and lists and measures what is kept", async () => {
  const { fake, store } = setup();
  assert.deepEqual(await store.save("rec:100:5000", audio(100), { name: "Tune.mp3", type: "audio/mpeg" }), {
    stored: true,
    evicted: [],
  });
  const loaded = await store.load("rec:100:5000");
  assert.equal(loaded.name, "Tune.mp3");
  assert.equal(loaded.type, "audio/mpeg");
  assert.equal(loaded.size, 100);
  assert.ok(loaded.blob instanceof Blob);
  assert.equal((await loaded.blob.arrayBuffer()).byteLength, 100);
  assert.equal(await store.load("rec:1:1"), null);

  // Without a type the blob's own is kept.
  await store.save("rec:10:1000", audio(10, "audio/wav"), { name: "Take.wav" });
  const entry = (await store.list()).find((record) => record.key === "rec:10:1000");
  assert.equal(entry.type, "audio/wav");
  assert.deepEqual(await store.usage(), { bytes: 110, count: 2, limit: 250, fileLimit: 100 });
  assertConsistent(fake);
});

test("recording store: a file over the limit is refused before storage is touched", async () => {
  const fake = createFakeIndexedDB();
  const store = new RecordingStore({ indexedDB: fake });
  const big = new Blob([new Uint8Array(RECORDING_FILE_LIMIT + 1)]);
  assert.deepEqual(await store.save("rec:big", big), { stored: false, reason: "too-large" });
  assert.equal(fake.opens, 0);

  const small = setup();
  assert.equal((await small.store.save("exact", audio(100))).stored, true);
  assert.deepEqual(await small.store.save("over", audio(101)), { stored: false, reason: "too-large" });
  assert.deepEqual(await keys(small.store), ["exact"]);
});

test("recording store: room is made by dropping the least recently used files, and loading counts as use", async () => {
  const { fake, store, clock } = setup();
  await store.save("a", audio(100));
  clock.time += 10;
  await store.save("b", audio(100));
  clock.time += 10;
  await store.load("a"); // a is now used later than b
  clock.time += 10;
  assert.deepEqual(await store.save("c", audio(100)), { stored: true, evicted: ["b"] });
  assert.deepEqual(await keys(store), ["c", "a"]);
  clock.time += 10;
  // 250 bytes fit exactly.
  assert.deepEqual(await store.save("d", audio(50)), { stored: true, evicted: [] });
  clock.time += 10;
  assert.deepEqual(await store.save("e", audio(100)), { stored: true, evicted: ["a"] });
  assert.deepEqual(await keys(store), ["e", "d", "c"]);
  assert.deepEqual(await store.usage(), { bytes: 250, count: 3, limit: 250, fileLimit: 100 });
  assert.equal(await store.load("b"), null);
  assertConsistent(fake);
});

test("recording store: a file as large as the store drops all the others, oldest first", async () => {
  const { fake, store, clock } = setup({ fileLimit: 250, totalLimit: 250 });
  await store.save("a", audio(100));
  clock.time += 1;
  await store.save("b", audio(100));
  clock.time += 1;
  assert.deepEqual(await store.save("c", audio(250)), { stored: true, evicted: ["a", "b"] });
  assert.deepEqual(await keys(store), ["c"]);
  assertConsistent(fake);
});

test("recording store: saving under a kept key replaces the file without counting it twice", async () => {
  const { fake, store, clock } = setup();
  await store.save("a", audio(100), { name: "Take 1.mp3" });
  const [first] = await store.list();
  clock.time += 50;
  await store.save("b", audio(100));
  clock.time += 50;
  // a + b + a would not fit, but the old a goes: nothing else is dropped.
  assert.deepEqual(await store.save("a", audio(100), { name: "Take 2.mp3" }), { stored: true, evicted: [] });
  const entry = (await store.list()).find((record) => record.key === "a");
  assert.equal(entry.name, "Take 2.mp3");
  assert.equal(entry.added, first.added);
  assert.ok(entry.used > first.used);
  assert.deepEqual(await store.usage(), { bytes: 200, count: 2, limit: 250, fileLimit: 100 });
  assertConsistent(fake);
});

test("recording store: the order of use holds when the clock stands still or goes back", async () => {
  const { store, clock } = setup();
  clock.time = 5000;
  await store.save("a", audio(100));
  await store.save("b", audio(100)); // the same millisecond
  clock.time = 1000; // the clock went back
  await store.load("a");
  assert.deepEqual(await store.save("c", audio(100)), { stored: true, evicted: ["b"] });
  const [c, a] = await store.list();
  assert.deepEqual([c.key, a.key], ["c", "a"]);
  assert.ok(c.used > a.used && a.used > 5001);
});

test("recording store: when the browser refuses the space, the least recently used files are dropped on their own first", async () => {
  // A nearly full phone: the store's own budget has room, the browser has 50 bytes.
  const { fake, store, clock } = setup({ totalLimit: 1000 });
  for (const key of ["a", "b", "c"]) {
    await store.save(key, audio(100));
    clock.time += 1;
  }
  fake.quota = fake.usage() + 50;
  let before = fake.transactions;
  assert.deepEqual(await store.save("new1", audio(100)), { stored: true, evicted: ["a"] });
  // Refused, a dropped in a transaction of its own (the browser counts nothing a transaction
  // deletes against what it writes), then kept.
  assert.equal(fake.transactions - before, 3);
  clock.time += 1;
  assert.deepEqual(await store.save("new2", audio(100)), { stored: true, evicted: ["b"] });
  assert.deepEqual(await keys(store), ["new2", "new1", "c"]);
  assertConsistent(fake);

  // At least the file's size goes at once, however small the files.
  const small = setup({ totalLimit: 1000 });
  const names = Array.from({ length: 20 }, (_, i) => `k${String(i).padStart(2, "0")}`);
  for (const key of names) {
    await small.store.save(key, audio(10));
    small.clock.time += 1;
  }
  small.fake.quota = small.fake.usage();
  before = small.fake.transactions;
  assert.deepEqual(await small.store.save("big", audio(50)), {
    stored: true,
    evicted: names.slice(0, 5),
  });
  assert.equal(small.fake.transactions - before, 3);
  assertConsistent(small.fake);

  // Full to the byte: room for c only once a and b are both gone (a for the budget, b for c's
  // longer name), so it takes a second round.
  const full = setup();
  await full.store.save("a", audio(100), { name: "a.mp3" });
  full.clock.time += 1;
  await full.store.save("b", audio(100), { name: "b.mp3" });
  full.clock.time += 1;
  full.fake.quota = full.fake.usage();
  before = full.fake.transactions;
  assert.deepEqual(await full.store.save("c", audio(100), { name: "c, the long one.mp3" }), {
    stored: true,
    evicted: ["a", "b"],
  });
  assert.equal(full.fake.transactions - before, 5);
  assert.deepEqual(await keys(full.store), ["c"]);
  assertConsistent(full.fake);
});

test("recording store: told the room the browser has, it drops only what the file is missing, and nothing that could not be enough", async () => {
  const told = setup({ told: true });
  const blind = setup();
  for (const { store, clock } of [told, blind]) {
    for (const key of ["a", "b", "c"]) {
      await store.save(key, audio(30));
      clock.time += 1;
    }
  }
  told.fake.quota = told.fake.usage() + 40;
  blind.fake.quota = blind.fake.usage() + 40;
  // 40 bytes of room for a 60-byte file: a's 30 are enough.
  assert.deepEqual(await told.store.save("d", audio(60)), { stored: true, evicted: ["a"] });
  // Not told, it drops the file's whole size.
  assert.deepEqual(await blind.store.save("d", audio(60)), { stored: true, evicted: ["a", "b"] });
  assertConsistent(told.fake);
  assertConsistent(blind.fake);

  // No room, and a's 30 bytes could never make room for 100: a stays.
  const { fake, store, clock } = setup({ told: true });
  await store.save("a", audio(30), { name: "a.mp3" });
  clock.time += 1;
  fake.quota = fake.usage();
  const before = fake.transactions;
  assert.deepEqual(await store.save("b", audio(100)), { stored: false, reason: "quota" });
  assert.equal(fake.transactions - before, 2);
  assert.deepEqual(await keys(store), ["a"]);
  assertConsistent(fake);
});

test("recording store: a browser that keeps refusing gets two rounds of dropping, and the file's own key keeps what it had", async () => {
  const { fake, store, clock } = setup();
  for (const key of ["k1", "k2", "k3", "k4", "k5"]) {
    await store.save(key, audio(30));
    clock.time += 1;
  }
  for (let i = 0; i < 3; i++) fake.failNext("put", "QuotaExceededError");
  const before = fake.transactions;
  assert.deepEqual(await store.save("k1", audio(40), { name: "new.mp3" }), {
    stored: false,
    reason: "quota",
    evicted: ["k2", "k3", "k4", "k5"],
  });
  // Three tries, and between them two rounds that each drop at least the file's size.
  assert.equal(fake.transactions - before, 5);
  // What k1 had, though least recently used, is not dropped to make room for its replacement.
  const kept = (await store.list()).map(({ key, name, size }) => [key, name, size]);
  assert.deepEqual(kept, [["k1", "", 30]]);
  // With room again it takes one transaction.
  const fits = fake.transactions;
  assert.deepEqual(await store.save("k1", audio(40), { name: "new.mp3" }), {
    stored: true,
    evicted: [],
  });
  assert.equal(fake.transactions - fits, 1);
  assertConsistent(fake);
});

test("recording store: a request that fails undoes the whole call", async () => {
  const { fake, store } = setup();
  await store.save("a", audio(100));
  fake.failNext("put"); // the blob goes in; its entry would not
  assert.deepEqual(await store.save("b", audio(100)), { stored: false, reason: "error" });
  assert.deepEqual(await keys(store), ["a"]);
  assertConsistent(fake);

  fake.failNext("getAll");
  assert.equal(await store.load("a"), null);
  fake.failNext("getAll");
  assert.deepEqual(await store.list(), []);
  fake.failNext("getAll");
  assert.equal(await store.usage(), null);
  fake.failNext("delete");
  assert.equal(await store.remove("a"), false);
  fake.failNext("clear");
  assert.equal(await store.clear(), false);
  assert.deepEqual(await keys(store), ["a"]);

  assert.equal(await store.remove("a"), true);
  assert.equal(await store.remove("a"), true); // already gone: nothing to do
  await store.save("b", audio(10));
  assert.equal(await store.clear(), true);
  assert.deepEqual(await store.usage(), { bytes: 0, count: 0, limit: 250, fileLimit: 100 });
  assertConsistent(fake);
});

test("recording store: without IndexedDB, or when it will not open, nothing is kept and nothing throws", async () => {
  const none = new RecordingStore({ indexedDB: null });
  assert.deepEqual(await none.save("a", audio(10)), { stored: false, reason: "unavailable" });
  assert.equal(await none.load("a"), null);
  assert.deepEqual(await none.list(), []);
  assert.equal(await none.usage(), null);
  assert.equal(await none.remove("a"), false);
  assert.equal(await none.clear(), false);

  const { fake, store } = setup();
  fake.failOpen = "throw";
  assert.deepEqual(await store.save("a", audio(10)), { stored: false, reason: "unavailable" });
  fake.failOpen = "error";
  assert.deepEqual(await store.save("a", audio(10)), { stored: false, reason: "unavailable" });
  // Each call tries again: once the database opens, it works.
  fake.failOpen = null;
  assert.deepEqual(await store.save("a", audio(10)), { stored: true, evicted: [] });
  assert.equal(fake.opens, 3);
  assertConsistent(fake);
});

test("recording store: a connection the browser closes, or close(), is opened again on the next call", async () => {
  const { fake, store } = setup();
  await store.save("a", audio(10));
  assert.equal(fake.opens, 1);
  fake.closeAll(DB);
  assert.equal((await store.load("a")).size, 10);
  assert.equal(fake.opens, 2);
  store.close();
  assert.deepEqual(await keys(store), ["a"]);
  assert.equal(fake.opens, 3);
  assertConsistent(fake);
});

test("recording store: a connection dropped without a close event is opened again at once", async () => {
  const { fake, store } = setup();
  await store.save("a", audio(10));
  // The connection is closed but the store was not told: it can start no transaction.
  (await store.open()).close();
  assert.equal((await store.load("a")).size, 10);
  assert.equal(fake.opens, 2);
  assert.deepEqual(await store.save("b", audio(20)), { stored: true, evicted: [] });
  assert.equal(fake.opens, 2);
  assertConsistent(fake);

  // Connections that can never start a transaction: each call opens once more, then gives up.
  const dead = {
    opens: 0,
    open() {
      dead.opens += 1;
      const request = {};
      setImmediate(() => {
        request.result = {
          transaction() {
            throw new DOMException("The database connection is closing.", "InvalidStateError");
          },
          close() {},
        };
        request.onsuccess();
      });
      return request;
    },
  };
  const stuck = new RecordingStore({ indexedDB: dead });
  assert.equal(await stuck.load("a"), null);
  assert.equal(dead.opens, 2);
  assert.deepEqual(await stuck.save("a", audio(10)), { stored: false, reason: "error" });
  assert.equal(dead.opens, 4);
});

test("recording store: a newer version of the app gets the database without being blocked", async () => {
  const { fake, store } = setup();
  await store.save("a", audio(10));
  const newer = await new Promise((resolve, reject) => {
    const request = fake.open(DB, 2);
    request.onblocked = () => reject(new Error("blocked by the old connection"));
    request.onerror = () => reject(request.error);
    request.onsuccess = () => resolve(request.result);
  });
  assert.equal(newer.version, 2);
  // This older app can no longer open it, and says so.
  assert.deepEqual(await store.save("b", audio(10)), { stored: false, reason: "unavailable" });
});

test("recording store: calls made together run in order, each all or nothing", async () => {
  const { fake, store } = setup(); // the clock stands still
  const [a, b, c, list, loaded] = await Promise.all([
    store.save("a", audio(100)),
    store.save("b", audio(100)),
    store.save("c", audio(100)),
    store.list(),
    store.load("a"),
  ]);
  assert.deepEqual([a, b, c], [
    { stored: true, evicted: [] },
    { stored: true, evicted: [] },
    { stored: true, evicted: ["a"] },
  ]);
  assert.deepEqual(list.map((record) => record.key), ["c", "b"]);
  assert.equal(loaded, null);
  assertConsistent(fake);
});

test("recording store: calls without a key or a blob are refused without opening storage", async () => {
  const { fake, store } = setup();
  for (const [key, blob] of [["", audio(1)], [null, audio(1)], ["k", "text"], ["k", { size: 3 }]]) {
    assert.deepEqual(await store.save(key, blob), { stored: false, reason: "invalid" });
  }
  assert.equal(await store.load(""), null);
  assert.equal(await store.remove(undefined), false);
  assert.equal(fake.opens, 0);
});

test("fake IndexedDB: a request made after an await throws, as in a browser", async () => {
  const fake = createFakeIndexedDB();
  const db = await new Promise((resolve) => {
    const request = fake.open("strict", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("rows", { keyPath: "key" });
    request.onsuccess = () => resolve(request.result);
  });
  const tx = db.transaction("rows", "readwrite");
  const complete = new Promise((resolve) => {
    tx.oncomplete = resolve;
  });
  const rows = tx.objectStore("rows");
  rows.put({ key: "now" });
  await new Promise((resolve) => setTimeout(resolve, 5));
  assert.throws(() => rows.put({ key: "later" }), { name: "TransactionInactiveError" });
  await complete;
  assert.deepEqual(fake.records("strict", "rows"), [{ key: "now" }]);
  assert.throws(() => db.transaction("rows").objectStore("rows").put({ key: "x" }), {
    name: "ReadOnlyError",
  });
});

test("fake IndexedDB: what a transaction puts must fit in the room left before it, whatever it deletes, as in Chromium", async () => {
  const fake = createFakeIndexedDB();
  const db = await new Promise((resolve) => {
    const request = fake.open("quota", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("rows", { keyPath: "key" });
    request.onsuccess = () => resolve(request.result);
  });
  // Resolves "complete", or the name of the error that aborted the transaction.
  const write = (work) =>
    new Promise((resolve) => {
      const tx = db.transaction("rows", "readwrite");
      work(tx.objectStore("rows"));
      tx.oncomplete = () => resolve("complete");
      tx.onabort = () => resolve(tx.error.name);
    });
  const row = (key) => ({ key, blob: new Blob([new Uint8Array(100)]) });
  const kept = () => fake.records("quota", "rows").map((record) => record.key);
  assert.equal(await write((rows) => rows.put(row("a"))), "complete");
  const quota = fake.usage() + 50;
  fake.quota = quota;
  const swap = (rows) => {
    rows.delete("a");
    rows.put(row("b"));
  };
  assert.equal(await write(swap), "QuotaExceededError");
  assert.deepEqual(kept(), ["a"]);
  // A transaction that only deletes goes through even over the quota.
  fake.quota = 0;
  assert.equal(await write((rows) => rows.delete("a")), "complete");
  fake.quota = quota;
  assert.equal(await write((rows) => rows.put(row("b"))), "complete");
  assert.deepEqual(kept(), ["b"]);
});
