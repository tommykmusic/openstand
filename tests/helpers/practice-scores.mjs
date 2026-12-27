// Made-up scores for the end-to-end checks that need something no demo song has. Each function gives a whole
// MusicXML file as text.
import { readFileSync } from "node:fs";

// A tune that climbs and falls through these notes, a new one for every beat.
const TUNE = ["D5", "E5", "F5", "A5", "G5", "F5", "E5", "C5", "B4", "D5", "A4"];
const DIVISIONS = 84; // to a quarter note: halves, thirds and sevenths of it are whole numbers

function file({ title, composer = "", parts }) {
  const list = parts.map(({ name }, i) => `<score-part id="P${i + 1}"><part-name>${name}</part-name></score-part>`).join("");
  const body = parts.map(({ measures }, i) => `<part id="P${i + 1}">${measures.map((m, k) => `<measure number="${k + 1}">${m}</measure>`).join("\n")}</part>`);
  return `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0"><work><work-title>${title}</work-title></work>
<identification>${composer && `<creator type="composer">${composer}</creator>`}</identification>
<part-list>${list}</part-list>
${body.join("\n")}
</score-partwise>
`;
}

const attributes = (beats, beatType, clef = "<sign>G</sign><line>2</line>") =>
  `<attributes><divisions>${DIVISIONS}</divisions><key><fifths>0</fifths></key><time><beats>${beats}</beats><beat-type>${beatType}</beat-type></time><clef>${clef}</clef></attributes>`;
const note = (pitch, duration, type, extra = "") =>
  `<note><pitch><step>${pitch[0]}</step><octave>${pitch[1]}</octave></pitch><duration>${duration}</duration><voice>1</voice><type>${type}</type>${extra}</note>`;

/** One part in quarter notes. `repeat` ([first, last], counted from 1) is played twice. */
export function plainScore({ title, measures, beats = 4, repeat = [] }) {
  const [first, last] = repeat;
  return file({
    title,
    parts: [
      {
        name: "Bouzouki",
        measures: Array.from({ length: measures }, (_, i) =>
          [
            i ? "" : attributes(beats, 4),
            i + 1 === first ? '<barline location="left"><bar-style>heavy-light</bar-style><repeat direction="forward"/></barline>' : "",
            ...Array.from({ length: beats }, (_, beat) => note(TUNE[(i * beats + beat) % TUNE.length], DIVISIONS, "quarter")),
            i + 1 === last ? '<barline location="right"><bar-style>light-heavy</bar-style><repeat direction="backward"/></barline>' : "",
          ].join(""),
        ),
      },
    ],
  });
}

// `count` quarter notes in the time of `normal`, under one beam. Some notation programs write them so, and
// OpenSheetMusicDisplay stops at them (src/score/beam-guard.js).
function beamedQuarters(from, count, normal) {
  return Array.from({ length: count }, (_, i) => {
    const [beam, tuplet] = i === 0 ? ["begin", '<notations><tuplet type="start"/></notations>'] : i === count - 1 ? ["end", '<notations><tuplet type="stop"/></notations>'] : ["continue", ""];
    return note(
      TUNE[(from + i) % TUNE.length],
      (DIVISIONS * normal) / count,
      "quarter",
      `<time-modification><actual-notes>${count}</actual-notes><normal-notes>${normal}</normal-notes></time-modification><beam number="1">${beam}</beam>${tuplet}`,
    );
  }).join("");
}

/** 224 measures of 4/4 for bouzouki and bass, with beamed quarter-note triplets and septuplets among the eighths. */
export function longScore(title) {
  const eighths = (i) =>
    Array.from({ length: 8 }, (_, k) =>
      note(TUNE[(i * 3 + k) % TUNE.length], DIVISIONS / 2, "eighth", `<beam number="1">${k % 4 === 0 ? "begin" : k % 4 === 3 ? "end" : "continue"}</beam>`),
    ).join("");
  const bars = [eighths, (i) => beamedQuarters(i, 3, 2) + beamedQuarters(i + 3, 3, 2), eighths, (i) => beamedQuarters(i, 7, 4)];
  return file({
    title,
    parts: [
      { name: "Bouzouki", measures: Array.from({ length: 224 }, (_, i) => (i ? "" : attributes(4, 4)) + bars[i % 4](i)) },
      {
        name: "Bass",
        measures: Array.from({ length: 224 }, (_, i) => (i ? "" : attributes(4, 4, "<sign>F</sign><line>4</line>")) + ["D3", "A2", "G2", "A2"].map((pitch) => note(pitch, DIVISIONS, "quarter")).join("")),
      },
    ],
  });
}

/**
 * The 52 measures of the demo song Letter from the Island under another name. The app does not look for a demo song
 * on YouTube, as nobody has recorded one; under the name of a piece with many recordings it finds videos.
 */
export function letterNamed(title, composer) {
  const song = readFileSync(new URL("../../public/songs/letter-from-the-island.musicxml", import.meta.url), "utf8");
  return song
    .replace(/<work-title>[^<]*</, `<work-title>${title}<`)
    .replace("<identification>", `<identification><creator type="composer">${composer}</creator>`);
}
