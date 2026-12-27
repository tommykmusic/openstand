import test from 'node:test';
import assert from 'node:assert/strict';
import { Transport, countInSequence } from '../src/transport.js';

function rig() {
  const calls = { clicks: [], notes: [], stops: 0 };
  const audio = {
    now: 0,
    start: async () => {},
    stop() { calls.stops++; },
    note(kind, midi, time) { calls.notes.push({ midi, time }); },
    click(time, accent, countVoice) { calls.clicks.push({ time, accent, countVoice }); },
  };
  return { audio, calls, player: new Transport(audio, () => {}) };
}

const scoreOf = (measures, events = []) => {
  let start = 0;
  const bars = measures.map((m, index) => {
    const bar = { index, label: String(index + 1), startBeat: start, ...m };
    start += m.beats;
    return bar;
  });
  return { parts: [{ id: 'P1', instrument: 'bouzouki' }], measures: bars, tempos: [{ beat: 0, bpm: 120 }], events, totalBeats: start };
};

test('count-ins: short meters get two bars, pickups are counted from the bar start, 9-beat leads with 7-8-9', () => {
  assert.deepEqual(countInSequence('2/4').labels, ['1', '2', '1', '2']);
  assert.deepEqual(countInSequence('6/8'), { labels: ['1', '2', '1', '2'], pulseBeats: 1.5 });
  assert.deepEqual(countInSequence('12/8'), { labels: ['1', '2', '3', '4'], pulseBeats: 1.5 });
  assert.deepEqual(countInSequence('4/4', 4).labels, ['1', '2', '3']);
  assert.deepEqual(countInSequence('3/4', 3).labels, ['1', '2', '3', '1', '2']);
  assert.deepEqual(countInSequence('9/8', 9).labels, ['6', '7', '8']);
  assert.deepEqual(countInSequence('9/8').labels, ['7', '8', '9']);
  assert.equal(countInSequence('18/16').labels.length, 18);
});

test('metronome accents bar lines, the 7 of 9-beat bars and the groups of 7/8, 5/8 and additive signatures', () => {
  const { player } = rig();
  player.setScore(scoreOf([
    { beats: 3.5, timeSignature: '7/8' },
    { beats: 2.5, timeSignature: '5/8' },
    { beats: 4.5, timeSignature: '9/8' },
    { beats: 4.5, timeSignature: '2+2+2+3/8' },
    { beats: 3, timeSignature: '6/8' },
  ]));
  const accents = player.clicks.map((c) => c.accent);
  assert.deepEqual(accents.slice(0, 7), [2, 0, 0, 1, 0, 1, 0]);
  assert.deepEqual(accents.slice(7, 12), [2, 0, 1, 0, 0]);
  assert.deepEqual(accents.slice(12, 21), [2, 0, 0, 0, 0, 0, 2, 0, 0]);
  assert.deepEqual(accents.slice(21, 30), [2, 0, 1, 0, 1, 0, 2, 0, 0]);
  assert.deepEqual(accents.slice(30), [2, 0]);
});

test('a pickup bar keeps its real pulse numbers: count 6-7-8, the pickup is pulse 9, the next bar line is accented', async () => {
  const { player, audio, calls } = rig();
  player.setScore(scoreOf([
    { beats: 0.5, nominalBeats: 4.5, pickup: true, timeSignature: '9/8' },
    { beats: 4.5, nominalBeats: 4.5, timeSignature: '9/8' },
  ], [{ beat: 0, duration: 0.5, midi: 62, velocity: 0.8, partId: 'P1' }]));
  assert.deepEqual(player.clicks.slice(0, 2).map((c) => c.accent), [0, 2]);
  assert.deepEqual(player.beatInMeasure(), { pulse: 9, total: 9 });
  player.countIn = true;
  await player.play();
  try {
    const labels = player.countPoints.map((p) => p.label);
    assert.deepEqual(labels, ['6', '7', '8']);
    for (let t = 0; t <= 1.2; t += 0.025) { audio.now = t; player.pump(); }
    const counts = calls.clicks.filter((c) => c.countVoice);
    assert.equal(counts.length, 3);
    // The pickup note sounds exactly one eighth (0.25 s at 120) after the "8".
    assert.ok(Math.abs(calls.notes[0].time - (counts[2].time + 0.25)) < 1e-9);
  } finally {
    player.pause();
  }
});

test('resuming mid-bar with count-in starts again from that bar line, in step with the count', async () => {
  const { player, audio, calls } = rig();
  player.setScore(scoreOf([{ beats: 4.5, timeSignature: '9/8' }, { beats: 4.5, timeSignature: '9/8' }],
    [{ beat: 4.5, duration: 0.5, midi: 62, velocity: 0.8, partId: 'P1' }]));
  player.beat = 4.5 + 3; // paused on pulse 7 of bar 2
  player.countIn = true;
  player.metro = true;
  await player.play();
  try {
    assert.equal(player.beat, 4.5);
    assert.deepEqual(player.countPoints.map((p) => p.label), ['7', '8', '9']);
    for (let t = 0; t <= 1.2; t += 0.025) { audio.now = t; player.pump(); }
    const counts = calls.clicks.filter((c) => c.countVoice);
    const firstPulse = calls.clicks.find((c) => !c.countVoice);
    assert.ok(Math.abs(firstPulse.time - (counts[2].time + 0.25)) < 1e-9, 'music starts one pulse after "9"');
    assert.equal(firstPulse.accent, 2);
  } finally {
    player.pause();
  }
});

test('switching the metronome during playback does not restart (or re-strike) the music', async () => {
  const { player, audio, calls } = rig();
  player.setScore(scoreOf([{ beats: 4, timeSignature: '4/4' }, { beats: 4, timeSignature: '4/4' }],
    [{ beat: 0, duration: 8, midi: 50, velocity: 0.8, partId: 'P1' }]));
  await player.play();
  try {
    for (let t = 0; t <= 0.6; t += 0.025) { audio.now = t; player.pump(); }
    const stops = calls.stops;
    const notes = calls.notes.length;
    player.setMetronome(true);
    for (let t = 0.625; t <= 2.2; t += 0.025) { audio.now = t; player.pump(); }
    assert.equal(calls.stops, stops, 'no audio.stop()');
    assert.equal(calls.notes.length, notes, 'the held note is not struck again');
    const times = calls.clicks.map((c) => +c.time.toFixed(3));
    assert.ok(times.includes(1.035) && times.includes(1.535) && times.includes(2.035), JSON.stringify(times));
  } finally {
    player.pause();
  }
});
