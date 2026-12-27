// A score opened with the file picker and the same score reopened from Library > Saved on device must
// share one key: what is kept per score (the YouTube recording chosen for it) is stored under it.
import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { scoreKey, isSavedScoreKey, moveTitleKeyedPref, openedScoreKey, saveScore } from "../src/library.js";

const xml = `<?xml version="1.0" encoding="UTF-8"?><score-partwise version="4.0"><work><work-title>Ηλιόλουστη Κυριακή</work-title></work></score-partwise>`;

// Just enough of IndexedDB for saveScore: one "scores" store whose puts complete asynchronously.
function fakeIndexedDB() {
  const rows = new Map();
  const db = {
    transaction() {
      const tx = {
        objectStore: () => ({
          put(row) {
            rows.set(row.key, { ...row });
            setTimeout(() => tx.oncomplete?.());
          },
        }),
      };
      return tx;
    },
  };
  return {
    rows,
    open() {
      const req = {};
      setTimeout(() => {
        req.result = db;
        req.onsuccess?.();
      });
      return req;
    },
  };
}

// library.js opens its database once, so the tests that save share one.
const savedOnDevice = fakeIndexedDB();

function memoryStorage(entries = {}) {
  const map = new Map(Object.entries(entries));
  return {
    map,
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
  };
}

test("scoreKey is the SHA-256 of the score's MusicXML (UTF-8) as 64 lowercase hex digits", async () => {
  assert.equal(await scoreKey("abc"), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  assert.equal(await scoreKey(xml), createHash("sha256").update(xml, "utf8").digest("hex"));
  assert.notEqual(await scoreKey(xml), await scoreKey(xml.replace("Κυριακή", "Δευτέρα")));
});

test("saveScore files an opened score under scoreKey(score.xml), the key openFile gives it", async () => {
  const fake = savedOnDevice;
  fake.rows.clear();
  globalThis.indexedDB = fake;
  try {
    const score = { xml, title: "Ηλιόλουστη Κυριακή", measures: new Array(32) };
    const key = await saveScore({ name: "iliolousti.musicxml" }, score);
    assert.equal(key, await scoreKey(score.xml));
    assert.ok(isSavedScoreKey(key));
    const row = fake.rows.get(key);
    assert.equal(row.title, "Ηλιόλουστη Κυριακή");
    assert.equal(row.filename, "iliolousti.musicxml");
    assert.equal(row.xml, xml);
    assert.equal(row.measures, 32);
  } finally {
    delete globalThis.indexedDB;
  }
});

test("isSavedScoreKey tells a saved score's key from the demo, bundled scores and titles", async () => {
  assert.equal(isSavedScoreKey(await scoreKey(xml)), true);
  for (const other of ["demo", "song:nine-lanterns", "Ηλιόλουστη Κυριακή", "BA7816BF8F01CFEA414140DE5DAE2223B00361A396177A9CB410FF61F20015AD", "", null, undefined, 42])
    assert.equal(isSavedScoreKey(other), false, String(other));
});

test("moveTitleKeyedPref moves a pick kept under an opened file's title to its library key, once", async () => {
  const key = await scoreKey(xml);
  const pick = JSON.stringify({ videoId: "recordH-008", title: "Ηλιόλουστη Κυριακή", channel: "", duration: "", manual: true });
  const storage = memoryStorage({ "openstand-yt:Ηλιόλουστη Κυριακή": pick, "openstand-volume": "70" });
  assert.equal(moveTitleKeyedPref(storage, "openstand-yt:", "Ηλιόλουστη Κυριακή", key), true);
  assert.equal(storage.getItem(`openstand-yt:${key}`), pick);
  assert.equal(storage.getItem("openstand-yt:Ηλιόλουστη Κυριακή"), null);
  assert.equal(storage.getItem("openstand-volume"), "70");
  // Already moved: nothing left under the title.
  assert.equal(moveTitleKeyedPref(storage, "openstand-yt:", "Ηλιόλουστη Κυριακή", key), false);
  assert.equal(storage.getItem(`openstand-yt:${key}`), pick);
});

test("moveTitleKeyedPref keeps a pick the file already has, and leaves bundled scores and the demo alone", async () => {
  const key = await scoreKey(xml);
  const own = JSON.stringify({ videoId: "recordI-009", manual: true });
  const old = JSON.stringify({ videoId: "recordH-008", manual: true });
  const storage = memoryStorage({ [`openstand-yt:${key}`]: own, "openstand-yt:Ηλιόλουστη Κυριακή": old });
  assert.equal(moveTitleKeyedPref(storage, "openstand-yt:", "Ηλιόλουστη Κυριακή", key), false);
  assert.equal(storage.getItem(`openstand-yt:${key}`), own);
  assert.equal(storage.getItem("openstand-yt:Ηλιόλουστη Κυριακή"), old);
  // A bundled score or the demo with the same title has a pick of its own: the file's stays put.
  for (const other of ["song:nine-lanterns", "demo", null])
    assert.equal(moveTitleKeyedPref(storage, "openstand-yt:", "Ηλιόλουστη Κυριακή", other), false);
  assert.equal(storage.getItem("openstand-yt:Ηλιόλουστη Κυριακή"), old);
  assert.equal(storage.map.size, 2);
  // No title, or nothing kept under it: nothing to move.
  assert.equal(moveTitleKeyedPref(storage, "openstand-yt:", "", key), false);
  assert.equal(moveTitleKeyedPref(memoryStorage(), "openstand-yt:", "Ηλιόλουστη Κυριακή", key), false);
});

// A Sibelius file as the app's reader turned it into MusicXML before it read repeats (no <barline>),
// and as it does now: a start repeat, a 1st ending with its end repeat, a 2nd ending, a final bar line.
const sibBefore =
  `<?xml version="1.0" encoding="UTF-8"?><score-partwise version="4.0"><work><work-title>Εννιά φανάρια</work-title></work>` +
  `<part-list><score-part id="P1"><part-name>Μπουζούκι</part-name></score-part></part-list><part id="P1">` +
  [1, 2, 3, 4].map((n) => `<measure number="${n}"><note><rest measure="yes"/><duration>1024</duration><voice>1</voice></note></measure>`).join("") +
  `</part></score-partwise>`;
const sibNow = sibBefore
  .replace(`<measure number="1">`, `<measure number="1"><barline location="left"><bar-style>heavy-light</bar-style><repeat direction="forward"/></barline>`)
  .replace(
    `<measure number="2">`,
    `<measure number="2"><barline location="left"><ending number="1" type="start">1.</ending></barline>`,
  )
  .replace(
    `</note></measure><measure number="3">`,
    `</note><barline location="right"><bar-style>light-heavy</bar-style><ending number="1" type="stop"/><repeat direction="backward"/></barline></measure>` +
      `<measure number="3"><barline location="left"><ending number="2" type="start">2.</ending></barline>`,
  )
  .replace(`</note></measure></part>`, `</note><barline location="right"><bar-style>light-heavy</bar-style></barline></measure></part>`);

test("a Sibelius file keeps the key it had before its repeats were read; other files are keyed by their MusicXML", async () => {
  assert.notEqual(sibNow, sibBefore);
  assert.equal((sibNow.match(/<barline/g) || []).length, 5);
  // Its YouTube pick, syncs, loops, tone and recording were kept under scoreKey of the old MusicXML.
  assert.equal(await openedScoreKey(sibNow, { sibelius: true }), await scoreKey(sibBefore));
  assert.equal(await openedScoreKey(sibBefore, { sibelius: true }), await scoreKey(sibBefore), "a file without repeats");
  // MusicXML and MXL files always had their bar lines: their key is their MusicXML's.
  assert.equal(await openedScoreKey(sibNow), await scoreKey(sibNow));
  assert.equal(await openedScoreKey(xml), await scoreKey(xml));
});

test("a Sibelius file opened again replaces its library row: the repeats come in, no second row", async () => {
  const fake = savedOnDevice;
  fake.rows.clear();
  globalThis.indexedDB = fake;
  try {
    // Saved before the reader read repeats.
    const old = await saveScore({ name: "ennia-fanaria.sib" }, { xml: sibBefore, title: "Εννιά φανάρια", measures: new Array(4) });
    assert.equal(old, await scoreKey(sibBefore));
    // Opened again: openFile's key, the one it had.
    const key = await openedScoreKey(sibNow, { sibelius: true });
    const saved = await saveScore({ name: "ennia-fanaria.sib" }, { xml: sibNow, title: "Εννιά φανάρια", measures: new Array(4) }, key);
    assert.equal(saved, old);
    assert.equal(fake.rows.size, 1);
    assert.equal(fake.rows.get(old).xml, sibNow, "the row reopens with the repeats");
  } finally {
    delete globalThis.indexedDB;
  }
});
