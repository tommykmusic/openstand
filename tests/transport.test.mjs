import test from 'node:test';
import assert from 'node:assert/strict';
import { Transport, countInSequence } from '../src/transport.js';
import { classifyScoreParts } from '../src/score/import.js';

function setup() {
  const notes = [];
  const audio = {
    now: 0,
    start: async () => {},
    stop() {},
    note(kind, pitch, time, duration) { notes.push({ kind, pitch, time, duration }); },
    click() {}
  };
  const player = new Transport(audio, () => {});
  player.setScore({
    parts: [{ id: 'P1', instrument: 'violin' }],
    measures: [0, 4].map(startBeat => ({ startBeat, beats: 4, timeSignature: '4/4' })),
    tempos: [{ beat: 0, bpm: 120 }, { beat: 4, bpm: 60 }],
    events: [
      { beat: 3, duration: 2, midi: 60, velocity: .8, partId: 'P1' },
      { beat: 4, duration: 1, midi: 67, velocity: .8, partId: 'P1' }
    ],
    totalBeats: 8
  });
  return { player, audio, notes };
}

test('slowing down preserves a written tempo change and the pitch of a sustained note', async () => {
  const { player, audio, notes } = setup();
  player.rate = .5;
  player.seek(3);
  await player.play();
  try {
    assert.equal(notes[0].pitch, 60);
    assert.equal(notes[0].duration, 3);
    audio.now = player.anchor + 1;
    assert.equal(player.position(), 4);
    audio.now = player.anchor + 3;
    assert.equal(player.position(), 5);
  } finally {
    player.pause();
  }
});

test('a single-bar loop wraps and includes a note tied across its beginning', async () => {
  const { player, audio, notes } = setup();
  player.first = player.last = 1;
  player.loop = true;
  await player.play();
  try {
    for (let elapsed = 0; elapsed < 4.2; elapsed += .025) {
      audio.now = player.anchor + elapsed;
      player.pump();
      assert.equal(player.measureIndex(), 1);
    }
    const leading = notes.filter(note => note.pitch === 67);
    assert.equal(leading.length, 2);
    assert.ok(Math.abs(leading[1].time - leading[0].time - 4) < 1e-9);
    assert.equal(notes.filter(note => note.pitch === 60 && note.duration === 1).length, 2);
  } finally {
    player.pause();
  }
});

test('9-beat meters count in from 7, 8, 9 and generate all 9 eighth-note metronome pulses', async () => {
  assert.deepEqual(countInSequence('9/8'), { labels: ['7', '8', '9'], pulseBeats: 0.5 });
  assert.deepEqual(countInSequence('9/4'), { labels: ['7', '8', '9'], pulseBeats: 1 });
  assert.deepEqual(countInSequence('2+2+2+3/8'), { labels: ['7', '8', '9'], pulseBeats: 0.5 });
  assert.deepEqual(countInSequence('4/4'), { labels: ['1', '2', '3', '4'], pulseBeats: 1 });

  const clicks = [];
  const audio = {
    now: 0,
    start: async () => {},
    stop() {},
    note() {},
    click(time, accent, countVoice) { clicks.push({ time, accent, countVoice }); },
  };
  const player = new Transport(audio, () => {});
  player.setScore({
    parts: [{ id: 'P1', instrument: 'bouzouki' }],
    measures: [{ startBeat: 0, beats: 4.5, timeSignature: '9/8' }],
    tempos: [{ beat: 0, bpm: 120 }],
    events: [{ beat: 0, duration: 0.5, midi: 62, velocity: 0.8, partId: 'P1' }],
    totalBeats: 4.5,
  });
  assert.equal(player.clicks.length, 9, '9/8 measure should produce 9 eighth-note pulses');

  player.countIn = true;
  await player.play();
  try {
    assert.equal(player.countingIn, true);
    assert.equal(player.countLabel, '7');
    for (let t = 0; t <= 1.0; t += 0.05) {
      audio.now = t;
      player.pump();
    }
    const countClicks = clicks.filter(c => c.countVoice);
    assert.equal(countClicks.length, 3, 'Count-in for 9/8 schedules exactly 3 pulses (7, 8, 9)');
    assert.equal(player.countingIn, false);
  } finally {
    player.pause();
  }
});

test('routes Lead/Bouzouki sound to the treble piano staff when a vocal staff sits on top', () => {
  const result = classifyScoreParts([
    { id: 'P1', name: 'Soprano', clef: 'G', instrument: 'piano' },
    { id: 'P2', name: 'Piano', clef: 'G', instrument: 'piano' },
    { id: 'P3', name: 'Piano', clef: 'F', instrument: 'piano' },
  ]);
  assert.equal(result.leadPartId, 'P2');
  assert.deepEqual(result.vocalPartIds, ['P1']);
  assert.equal(result.parts[0].instrument, 'vocal');
  assert.equal(result.parts[1].displayName, 'Piano · Treble (Lead)');
  assert.equal(result.parts[2].displayName, 'Piano · Bass clef');
});


test('5 BPM (the speed box minimum) plays, clicks and counts in at 5 BPM', async () => {
  const notes = [];
  const clicks = [];
  const audio = {
    now: 0,
    start: async () => {},
    stop() {},
    note(kind, pitch, time, duration) { notes.push({ pitch, time, duration }); },
    click(time, accent, countVoice) { clicks.push({ time, accent, countVoice }); },
  };
  const player = new Transport(audio, () => {});
  player.setScore({
    parts: [{ id: 'P1', instrument: 'violin' }],
    measures: [0, 4].map(startBeat => ({ startBeat, beats: 4, timeSignature: '4/4' })),
    tempos: [{ beat: 0, bpm: 96 }],
    events: [
      { beat: 0, duration: 1, midi: 60, velocity: 0.8, partId: 'P1' },
      { beat: 1, duration: 3, midi: 64, velocity: 0.8, partId: 'P1' },
      { beat: 4, duration: 4, midi: 67, velocity: 0.8, partId: 'P1' },
    ],
    totalBeats: 8,
  });
  player.rate = 5 / 96; // what the speed box sets for 5 BPM
  player.metro = true;
  player.countIn = true;
  await player.play();
  try {
    const beat = 60 / 5; // 12 s a beat
    const count = clicks.filter((click) => click.countVoice);
    assert.ok(count.length >= 1);
    // The count-in: four clicks a beat apart, then the music.
    for (let now = 0; now < player.anchor; now += 0.025) {
      audio.now = now;
      player.pump();
    }
    const counted = clicks.filter((click) => click.countVoice).map((click) => click.time);
    assert.equal(counted.length, 4);
    for (let i = 1; i < 4; i++) assert.ok(Math.abs(counted[i] - counted[i - 1] - beat) < 1e-9);
    assert.ok(Math.abs(player.anchor - counted[0] - 4 * beat) < 1e-9);

    // Two bars of music at 12 s a beat: notes and metronome clicks where they belong.
    const start = player.anchor;
    for (let now = start; now < start + 8 * beat - 0.05; now += 0.05) {
      audio.now = now;
      player.pump();
    }
    const at = (pitch) => notes.find((note) => note.pitch === pitch);
    assert.ok(Math.abs(at(60).time - start) < 1e-6);
    assert.ok(Math.abs(at(60).duration - beat) < 1e-6);
    assert.ok(Math.abs(at(64).time - (start + beat)) < 1e-6);
    assert.ok(Math.abs(at(64).duration - 3 * beat) < 1e-6);
    assert.ok(Math.abs(at(67).time - (start + 4 * beat)) < 1e-6);
    const metronome = clicks.filter((click) => !click.countVoice).map((click) => click.time - start);
    assert.equal(metronome.length, 8);
    metronome.forEach((time, i) => assert.ok(Math.abs(time - i * beat) < 1e-6, `click ${i} at ${time}`));
    assert.equal(player.measureIndex(), 1);
  } finally {
    player.pause();
  }
});

test('a loop wrap can change the speed from the next pass on (the speed trainer), seamlessly', async () => {
  const { player, audio, notes } = setup();
  player.first = player.last = 1; // beats 4–8 at 60 BPM: 4 s a pass
  player.loop = true;
  const wraps = [];
  player.onLoopWrap = ({ at }) => {
    wraps.push(at);
    return wraps.length === 1 ? 0.5 : undefined;
  };
  await player.play();
  const start = player.anchor;
  const positions = [];
  try {
    for (let elapsed = 0; elapsed < 13; elapsed += 0.025) {
      audio.now = start + elapsed;
      player.pump();
      positions.push([elapsed, player.position()]);
    }
    // One call per pass, with the time the new pass starts: 4 s, then 8 s at half speed.
    assert.equal(wraps.length, 2);
    assert.ok(Math.abs(wraps[0] - (start + 4)) < 1e-9, `first wrap at ${wraps[0] - start}`);
    assert.ok(Math.abs(wraps[1] - (start + 12)) < 1e-9, `second wrap at ${wraps[1] - start}`);
    assert.equal(player.rate, 0.5);
    // The loop's first note starts each pass, and lasts twice as long from the second pass on.
    const leading = notes.filter((note) => note.pitch === 67);
    assert.deepEqual(leading.map((note) => Math.round((note.time - start) * 1000) / 1000), [0, 4, 12]);
    assert.deepEqual(leading.map((note) => note.duration), [1, 2, 2]);
    // The cursor runs on to the end of the first pass at its own speed (the new speed is already
    // set, 140 ms ahead), then from the start at half speed.
    const at = (t) => positions.find(([elapsed]) => elapsed >= t - 1e-9)[1];
    assert.ok(Math.abs(at(3.95) - 7.95) < 0.03, `before the wrap: ${at(3.95)}`);
    assert.ok(Math.abs(at(4.5) - 4.25) < 0.03, `after the wrap: ${at(4.5)}`);
    assert.ok(positions.every(([, beat]) => beat >= 4 - 1e-9 && beat < 8), "the cursor stays in the loop");
    for (let i = 1; i < positions.length; i++) {
      const [t, beat] = positions[i];
      const [, before] = positions[i - 1];
      if (Math.abs(t - 4) > 0.03 && Math.abs(t - 12) > 0.03) assert.ok(beat >= before - 1e-9, `the cursor never steps back mid-pass (${t})`);
    }
  } finally {
    player.pause();
  }
});

test('a pause just before a speed change at a wrap keeps the exact position, and a restart forgets the change', async () => {
  const { player, audio } = setup();
  player.first = player.last = 1;
  player.loop = true;
  player.onLoopWrap = () => 0.75;
  await player.play();
  const start = player.anchor;
  for (let elapsed = 0; elapsed <= 3.9; elapsed += 0.025) {
    audio.now = start + elapsed;
    player.pump();
  }
  assert.equal(player.rate, 0.75, "the new speed is set when the wrap is scheduled");
  audio.now = start + 3.93;
  player.pause();
  assert.ok(Math.abs(player.beat - 7.93) < 1e-6, `paused at ${player.beat}`);
  assert.equal(player.previous, null);
  assert.equal(player.rate, 1, "the wrap was not heard: it goes, with its speed");
});

// Runs the pump from `from` to `to` seconds after `start`, in its 25 ms steps.
function pumpFor(player, audio, start, from, to) {
  for (let elapsed = from; elapsed <= to + 1e-9; elapsed += 0.025) {
    audio.now = start + elapsed;
    player.pump();
  }
}

test('a wrap is heard (onLoopPass) once the audio gets there, not when it is scheduled 140 ms ahead', async () => {
  const { player, audio } = setup();
  player.first = player.last = 1; // beats 4–8 at 60 BPM: 4 s a pass
  player.loop = true;
  const asked = [];
  const heard = [];
  player.onLoopWrap = ({ at }) => {
    asked.push(at);
    return 0.5;
  };
  player.onLoopPass = ({ at, rate }) => heard.push({ at, rate, now: audio.now });
  await player.play();
  let start = player.anchor;
  try {
    pumpFor(player, audio, start, 0, 3.9);
    assert.equal(asked.length, 1, "the wrap is scheduled ahead");
    assert.equal(heard.length, 0, "and not heard yet");
    // A pause before it is heard: the pass that was ending stays, at its own speed.
    audio.now = start + 3.93;
    player.pause();
    assert.deepEqual([heard.length, player.rate], [0, 1]);
    // Played again, that pass ends (0.07 s at its own speed) and the wrap comes again, heard this time.
    start = audio.now + 0.035; // where the music starts again (the new speed moves player.anchor on)
    await player.play();
    pumpFor(player, audio, start, 0, 0.2);
    assert.equal(asked.length, 2);
    assert.equal(heard.length, 1);
    assert.ok(Math.abs(heard[0].at - (start + 0.07)) < 1e-6, `the wrap at ${heard[0].at - start}`);
    assert.ok(heard[0].now >= heard[0].at && heard[0].now - heard[0].at < 0.026, "heard within one pump");
    assert.equal(heard[0].rate, 0.5);
    assert.equal(player.rate, 0.5);
  } finally {
    player.pause();
  }
});

test('a seek or a change before the wrap is heard drops it with its speed; a speed the change sets stays', async () => {
  const { player, audio } = setup();
  player.first = player.last = 1;
  player.loop = true;
  const heard = [];
  let trainer = true; // the speed trainer: on, it asks for half speed at the wrap
  player.onLoopWrap = () => (trainer ? 0.5 : undefined);
  player.onLoopPass = (pass) => heard.push(pass);
  await player.play();
  try {
    let start = player.anchor;
    pumpFor(player, audio, start, 0, 3.9);
    assert.equal(player.rate, 0.5, "the wrap is scheduled, 0.1 s ahead");
    audio.now = start + 3.92;
    player.seek(7.5);
    assert.deepEqual([heard.length, player.rate], [0, 1], "a seek: the wrap goes, with its speed");
    start = player.anchor;
    pumpFor(player, audio, start, 0, 0.4);
    assert.equal(player.rate, 0.5, "and comes again 0.5 s on");
    audio.now = start + 0.45;
    trainer = false; // a speed set by hand turns the trainer off
    player.change(() => {
      player.rate = 0.8;
    });
    assert.deepEqual([heard.length, player.rate], [0, 0.8], "a change: the wrap goes, and the speed it sets stays");
    assert.ok(Math.abs(player.beat - 7.95) < 1e-6, `from where it was: ${player.beat}`);
  } finally {
    player.pause();
  }
});

test('a pause just after the wrap is heard, before the pump saw it, still counts it', async () => {
  const { player, audio } = setup();
  player.first = player.last = 1;
  player.loop = true;
  const heard = [];
  player.onLoopWrap = () => 0.5;
  player.onLoopPass = (pass) => heard.push(pass);
  await player.play();
  const start = player.anchor;
  pumpFor(player, audio, start, 0, 3.9);
  audio.now = start + 4.01;
  player.pause();
  assert.equal(heard.length, 1);
  assert.equal(player.rate, 0.5);
  assert.ok(Math.abs(player.beat - 4.005) < 1e-6, `in the new pass, at half speed: ${player.beat}`);
});

test('without a hook, or with a hook that returns nothing, a loop keeps its speed', async () => {
  const { player, audio } = setup();
  player.first = player.last = 1;
  player.loop = true;
  let calls = 0;
  player.onLoopWrap = () => {
    calls++;
  };
  await player.play();
  const start = player.anchor;
  try {
    for (let elapsed = 0; elapsed < 8.5; elapsed += 0.025) {
      audio.now = start + elapsed;
      player.pump();
    }
    assert.equal(calls, 2);
    assert.equal(player.rate, 1);
    audio.now = start + 8.5;
    assert.ok(Math.abs(player.position() - 4.5) < 1e-6);
  } finally {
    player.pause();
  }
});
