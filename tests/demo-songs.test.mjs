// The demo songs (src/catalog.js): public/songs/songs.json tells the truth about the files beside it, every file is
// a score the app can play from the first measure to the last, and each one says where it comes from.
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import test from "node:test";
import { catalogItems, isDemoKey, matchesSearch, normalizeSearchText } from "../src/catalog.js";
import { assertWellFormed, bodyPartIds, openstandLeadPartId, listPartIds, measuresOf, partBody, tabNotes, timeline } from "./fixtures/tab/helpers.mjs";

const folder = new URL("../public/songs/", import.meta.url);
const { songs } = JSON.parse(readFileSync(new URL("songs.json", folder), "utf8"));
const xmlOf = ({ id }) => readFileSync(new URL(`${id}.musicxml`, folder), "utf8");

const MAJOR = ["C♭", "G♭", "D♭", "A♭", "E♭", "B♭", "F", "C", "G", "D", "A", "E", "B", "F♯", "C♯"];
const MINOR = ["A♭", "E♭", "B♭", "F", "C", "G", "D", "A", "E", "B", "F♯", "C♯", "G♯", "D♯", "A♯"];

test("songs.json lists every file in public/songs, once, and nothing else", () => {
  const files = readdirSync(folder).filter((name) => name !== "songs.json");
  assert.deepEqual(files.sort(), songs.map(({ id }) => `${id}.musicxml`).sort());
  for (const { id } of songs) assert.match(id, /^[a-z0-9]+(-[a-z0-9]+)*$/, "an id is lowercase words with hyphens");
  assert.equal(new Set(songs.map(({ title }) => title)).size, songs.length);
});

for (const song of songs) {
  test(`${song.title}: a complete score, as songs.json describes it`, () => {
    const xml = xmlOf(song);
    assertWellFormed(xml);
    assert.equal(xml.match(/<work-title>([^<]*)</)?.[1], song.title);
    // Who wrote it: a demo song is one that everybody may play, change and pass on.
    const source = xml.match(/<miscellaneous-field name="source">([^<]+)</)?.[1];
    assert.ok(source?.trim(), 'the file has no <miscellaneous-field name="source"> that says who wrote it');

    const ids = bodyPartIds(xml);
    assert.deepEqual(ids, listPartIds(xml));
    assert.ok(ids.includes(openstandLeadPartId(xml).split("/")[0]), "a part to follow");
    const [, fifths, mode] = xml.match(/<key><fifths>(-?\d+)<\/fifths><mode>(major|minor)<\/mode><\/key>/);
    assert.equal(`${(mode === "minor" ? MINOR : MAJOR)[Number(fifths) + 7]} ${mode}`, song.key);

    for (const id of ids) {
      const body = partBody(xml, id);
      const measures = measuresOf(body);
      assert.equal(measures.length, song.measures, `${id}: measures`);
      const pickup = /<measure\b[^>]*implicit="yes"/.test(body.slice(0, body.indexOf(">") + 1));
      let divisions = 0, beats = 0, beatType = 0;
      measures.forEach(({ number, content }, i) => {
        divisions = Number(content.match(/<divisions>(\d+)</)?.[1] ?? divisions);
        const time = content.match(/<beats>(\d+)<\/beats><beat-type>(\d+)</);
        if (time) [, beats, beatType] = time.map(Number);
        if (!i) assert.equal(`${beats}/${beatType}`, song.meter, `${id}: meter`);
        const full = (divisions * beats * 4) / beatType;
        const { max } = timeline(content);
        if (pickup && !i) assert.ok(max > 0 && max < full, `${id}: the pickup is ${max} of ${full}`);
        else assert.equal(max, full, `${id} measure ${number}: ${max} of ${full}`);
      });
      assert.ok(tabNotes(body).some((note) => !note.rest), `${id} has notes`);
    }
  });
}

test("the library's rows: a key of their own for each song, found by title, style and key", () => {
  const items = catalogItems(songs);
  assert.deepEqual(items.map(({ key }) => key), songs.map(({ id }) => `song:${id}`));
  for (const item of items) {
    assert.ok(item.bundled && isDemoKey(item.key));
    assert.equal(item.filename, `${item.id}.musicxml`);
  }
  assert.ok(isDemoKey("demo"), "Aegean Morning");
  for (const other of ["", null, undefined, 42, "a".repeat(64), "nine-lanterns"]) assert.equal(isDemoKey(other), false, String(other));

  const find = (words) => {
    const tokens = normalizeSearchText(words).split(" ").filter(Boolean);
    return items.filter((item) => matchesSearch(item.search, tokens)).map(({ id }) => id);
  };
  assert.deepEqual(find("lanterns nine"), ["nine-lanterns"]);
  assert.deepEqual(find("ZEIBEKIKO"), ["nine-lanterns"]);
  assert.deepEqual(find("minor hasapiko"), ["harbour-steps"]);
  assert.equal(find("demo").length, songs.length);
  assert.equal(find("").length, songs.length);
  assert.deepEqual(find("nine tide"), []);
});

test("search ignores case, accents, punctuation and the two forms of sigma", () => {
  assert.equal(normalizeSearchText("  Ηλιόλουστος, Ουρανός! "), "ηλιολουστοσ ουρανοσ");
  assert.equal(normalizeSearchText("ΗΛΙΌΛΟΥΣΤΟΣ ΟΥΡΑΝΌΣ"), "ηλιολουστοσ ουρανοσ");
  assert.equal(normalizeSearchText("L'été (n° 2)"), "l ete n 2");
  assert.equal(normalizeSearchText(null), "");
});
