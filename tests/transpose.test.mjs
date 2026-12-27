import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import { transposeMusicXML, fifthsAfterShift, keyNameForFifths, scoreBaseKey } from '../src/score/transpose.js';

const STEPS = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

function extractMidiNotes(xml, partId = 'P1') {
  const partMatch = xml.match(new RegExp(`<part\\b[^>]*\\bid=["']${partId}["'][^>]*>([\\s\\S]*?)<\\/part>`));
  if (!partMatch) return [];
  return [...partMatch[1].matchAll(/<pitch>\s*<step>([A-G])<\/step>(?:\s*<alter>(-?\d+)<\/alter>)?\s*<octave>(-?\d+)<\/octave>\s*<\/pitch>/g)]
    .map(m => ({
      step: m[1],
      alter: m[2] ? Number(m[2]) : 0,
      octave: Number(m[3]),
      midi: 12 * (Number(m[3]) + 1) + STEPS[m[1]] + (m[2] ? Number(m[2]) : 0),
    }));
}

test('transposes Aegean Morning across all -12..+12 semitones with exact MIDI shifts and clean enharmonics', () => {
  const demoXml = fs.readFileSync(new URL('../src/score/aegean-morning.musicxml', import.meta.url), 'utf8');
  const baseP1 = extractMidiNotes(demoXml, 'P1');
  const baseP2 = extractMidiNotes(demoXml, 'P2');
  const baseKey = scoreBaseKey(demoXml);
  assert.deepEqual(baseKey, { fifths: -1, mode: 'minor' });

  for (let shift = -12; shift <= 12; shift++) {
    const out = transposeMusicXML(demoXml, shift);
    const p1 = extractMidiNotes(out, 'P1');
    const p2 = extractMidiNotes(out, 'P2');
    assert.equal(p1.length, baseP1.length);
    assert.equal(p2.length, baseP2.length);
    for (let i = 0; i < p1.length; i++) {
      assert.equal(p1[i].midi, baseP1[i].midi + shift, `P1 note ${i} at shift ${shift}`);
      assert.ok(Math.abs(p1[i].alter) <= 1, `Clean sight-reading accidental at shift ${shift}: got alter ${p1[i].alter}`);
    }
    for (let i = 0; i < p2.length; i++) {
      assert.equal(p2[i].midi, baseP2[i].midi + shift, `P2 note ${i} at shift ${shift}`);
      assert.ok(Math.abs(p2[i].alter) <= 1);
    }
    const newKey = scoreBaseKey(out);
    assert.equal(newKey.fifths, fifthsAfterShift(-1, shift, 'minor'));
    assert.ok(Math.abs(newKey.fifths) <= 6);
    if (shift !== 0) assert.doesNotMatch(out, /<accidental\b/);
  }
});

test('preserves Greek Hijaz scale spelling and leaves percussion parts untouched', () => {
  // D Hijaz (D Eb F# G A Bb C D) transposed +2 semitones -> E Hijaz (E F G# A B C D E)
  const hijazXml = `<?xml version="1.0" encoding="UTF-8"?><score-partwise version="4.0">
    <part-list>
      <score-part id="P1"><part-name>Bouzouki</part-name></score-part>
      <score-part id="P2"><part-name>Drums</part-name><midi-instrument id="P2-I"><midi-channel>10</midi-channel></midi-instrument></score-part>
    </part-list>
    <part id="P1"><measure number="1">
      <attributes><key><fifths>-1</fifths><mode>minor</mode></key></attributes>
      <note><pitch><step>D</step><octave>4</octave></pitch><duration>1</duration></note>
      <note><pitch><step>E</step><alter>-1</alter><octave>4</octave></pitch><duration>1</duration></note>
      <note><pitch><step>F</step><alter>1</alter><octave>4</octave></pitch><duration>1</duration></note>
      <note><pitch><step>G</step><octave>4</octave></pitch><duration>1</duration></note>
    </measure></part>
    <part id="P2"><measure number="1">
      <attributes><clef><sign>percussion</sign></clef></attributes>
      <note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration></note>
    </measure></part>
  </score-partwise>`;

  const up2 = transposeMusicXML(hijazXml, 2);
  const notes = extractMidiNotes(up2, 'P1').map(n => `${n.step}${n.alter === 1 ? '#' : n.alter === -1 ? 'b' : ''}${n.octave}`);
  assert.deepEqual(notes, ['E4', 'F4', 'G#4', 'A4']);
  assert.equal(keyNameForFifths(scoreBaseKey(up2).fifths, 'minor'), 'E minor');

  const drumNotes = extractMidiNotes(up2, 'P2');
  assert.equal(drumNotes[0].step, 'C');
  assert.equal(drumNotes[0].octave, 4);
});
