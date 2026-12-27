// The tuner's microphone lifecycle, with getUserMedia, AudioContext and requestAnimationFrame mocked.
import test from 'node:test';
import assert from 'node:assert/strict';
import { CLIP_HOLD_MS, CLIP_LEVEL, ChromaticTuner, SILENT_MICROPHONE_MS, TUNER_ANALYSIS_INTERVAL_MS } from '../src/audio/tuner.js';
import { micLost, micSilent, micTrouble } from '../src/audio/mic-trouble.js';

function deferred() {
  let resolve, reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}
const settle = () => new Promise((r) => setTimeout(r, 0));

class FakeTrack {
  constructor() {
    this.readyState = 'live';
    this.listeners = {};
  }
  stop() {
    this.readyState = 'ended';
  }
  addEventListener(type, fn) {
    (this.listeners[type] ||= []).push(fn);
  }
  // The device went away (unplugged, permission revoked): the browser ends the track.
  end() {
    this.readyState = 'ended';
    for (const fn of this.listeners.ended || []) fn();
  }
}
const fakeStream = () => {
  const tracks = [new FakeTrack()];
  return { tracks, getTracks: () => tracks };
};

// One test environment: every getUserMedia call returns a promise the test settles, every
// AudioContext is recorded, and animation frames run only when the test advances the clock.
function environment({ contextState = 'running', resume = null, hz = 220, sampleRate = 48000 } = {}) {
  const env = { requests: [], contexts: [], frames: [], now: 0 };
  class FakeContext {
    constructor() {
      this.state = contextState;
      this.sampleRate = sampleRate;
      this.closed = false;
      env.contexts.push(this);
    }
    resume() {
      return resume ? resume.promise.then(() => (this.state = 'running')) : Promise.resolve((this.state = 'running'));
    }
    close() {
      this.closed = true;
      this.state = 'closed';
      return Promise.resolve();
    }
    createAnalyser() {
      return {
        fftSize: 2048,
        getFloatTimeDomainData(buf) {
          for (let i = 0; i < buf.length; i++) buf[i] = 0.4 * Math.sin((2 * Math.PI * hz * i) / sampleRate);
        },
      };
    }
    createMediaStreamSource() {
      return { connect() {} };
    }
  }
  const saved = {};
  for (const key of ['navigator', 'AudioContext', 'requestAnimationFrame', 'cancelAnimationFrame']) {
    saved[key] = Object.getOwnPropertyDescriptor(globalThis, key);
  }
  const define = (key, value) => Object.defineProperty(globalThis, key, { value, configurable: true, writable: true });
  define('navigator', {
    mediaDevices: {
      getUserMedia: () => {
        const d = deferred();
        env.requests.push(d);
        return d.promise;
      },
    },
  });
  define('AudioContext', FakeContext);
  let id = 0;
  define('requestAnimationFrame', (fn) => {
    env.frames.push({ id: ++id, fn });
    return id;
  });
  define('cancelAnimationFrame', (cancel) => {
    env.frames = env.frames.filter((f) => f.id !== cancel);
  });
  // Run animation frames for `ms` at a display refresh rate of `fps`.
  env.run = (ms, fps = 60) => {
    const end = env.now + ms;
    while (env.now + 1000 / fps <= end + 1e-9) {
      env.now += 1000 / fps;
      const due = env.frames;
      env.frames = [];
      for (const f of due) f.fn(env.now);
    }
  };
  env.restore = () => {
    for (const [key, desc] of Object.entries(saved)) {
      if (desc) Object.defineProperty(globalThis, key, desc);
      else delete globalThis[key];
    }
  };
  return env;
}

test('two starts at once (the tuner opening as OpenStand comes back, a double tap on Try again) open the microphone once', async (t) => {
  const env = environment();
  t.after(env.restore);
  const tuner = new ChromaticTuner(() => {});
  const first = tuner.start();
  const second = tuner.start();
  assert.equal(first, second, 're-entrant start() shares the request in flight');
  assert.equal(env.requests.length, 1);
  const stream = fakeStream();
  env.requests[0].resolve(stream);
  assert.equal(await first, true);
  assert.equal(tuner.active, true);
  assert.equal(await tuner.start(), true, 'start() while listening is a no-op');
  assert.equal(env.requests.length, 1);
  assert.equal(env.contexts.length, 1);

  tuner.stop();
  assert.equal(stream.tracks[0].readyState, 'ended');
  assert.ok(env.contexts[0].closed);
  assert.equal(env.frames.length, 0, 'no analysis loop left behind');
});

test('closing the tuner while the microphone request is pending releases it', async (t) => {
  const env = environment();
  t.after(env.restore);
  const tuner = new ChromaticTuner(() => assert.fail('no readings after stop'));
  const pending = tuner.start();
  tuner.stop(); // dialog closed / app hidden before the permission prompt was answered
  const stream = fakeStream();
  env.requests[0].resolve(stream);
  assert.equal(await pending, false);
  assert.equal(stream.tracks[0].readyState, 'ended', 'the late stream is stopped at once');
  assert.equal(env.contexts.length, 0, 'no AudioContext is created');
  assert.equal(tuner.active, false);
  env.run(500);
  assert.equal(env.frames.length, 0);
});

test('stop() while the AudioContext is resuming resolves false instead of throwing', async (t) => {
  const resume = deferred();
  const env = environment({ contextState: 'suspended', resume });
  t.after(env.restore);
  const tuner = new ChromaticTuner(() => {});
  const pending = tuner.start();
  const stream = fakeStream();
  env.requests[0].resolve(stream);
  await settle();
  assert.equal(env.contexts.length, 1);
  tuner.stop();
  resume.resolve();
  assert.equal(await pending, false);
  assert.equal(stream.tracks[0].readyState, 'ended');
  assert.ok(env.contexts[0].closed);
  assert.equal(tuner.active, false);
  assert.equal(env.frames.length, 0);
});

test('a restart after a cancelled start keeps only the new microphone', async (t) => {
  const env = environment();
  t.after(env.restore);
  const tuner = new ChromaticTuner(() => {});
  const stale = tuner.start();
  tuner.stop();
  const fresh = tuner.start();
  assert.equal(env.requests.length, 2);
  const late = fakeStream();
  const live = fakeStream();
  env.requests[1].resolve(live);
  env.requests[0].resolve(late);
  assert.equal(await stale, false);
  assert.equal(await fresh, true);
  assert.equal(late.tracks[0].readyState, 'ended');
  assert.equal(live.tracks[0].readyState, 'live');
  assert.equal(env.contexts.length, 1);
  tuner.stop();
  assert.equal(live.tracks[0].readyState, 'ended');
  assert.ok(env.contexts[0].closed);
});

test('a refused permission can be retried', async (t) => {
  const env = environment();
  t.after(env.restore);
  const tuner = new ChromaticTuner(() => {});
  const refused = tuner.start();
  env.requests[0].reject(new Error('Permission denied'));
  await assert.rejects(refused, /Permission denied/);
  assert.equal(tuner.starting, null);
  const retry = tuner.start();
  env.requests[1].resolve(fakeStream());
  assert.equal(await retry, true);
  tuner.stop();
});

test('without getUserMedia, start() explains that reference tones still work', async (t) => {
  const env = environment();
  t.after(env.restore);
  Object.defineProperty(globalThis, 'navigator', { value: {}, configurable: true, writable: true });
  await assert.rejects(new ChromaticTuner(() => {}).start(), /not supported/);
});

test('analysis runs about 30 times a second, whatever the display refresh rate', async (t) => {
  for (const fps of [60, 120, 144, 165]) {
    const env = environment();
    const readings = [];
    const tuner = new ChromaticTuner((hz) => readings.push(hz));
    const started = tuner.start();
    env.requests[0].resolve(fakeStream());
    await started;
    env.run(2000, fps);
    tuner.stop();
    env.restore();
    const perSecond = tuner.analyses / 2;
    assert.ok(perSecond >= 27 && perSecond <= 35, `${fps} Hz display: ${perSecond} analyses/s`);
    assert.ok(Math.abs(readings.at(-1) - 220) < 0.5, `reading ${readings.at(-1)}`);
  }
  assert.ok(TUNER_ANALYSIS_INTERVAL_MS >= 1000 / 35 && TUNER_ANALYSIS_INTERVAL_MS <= 1000 / 20);
});

// A peak that clips shows on the level meter for CLIP_HOLD_MS after the last one: a frame or two of
// clipping is gone in a thirtieth of a second, too soon to be seen. A second clip holds it from then
// on; a new opening starts with nothing held.
test('a peak that clips is reported as clipped for CLIP_HOLD_MS after the last one', async (t) => {
  const env = environment(); // a 220 Hz tone peaking at 0.4: no clipping
  t.after(env.restore);
  const infos = [];
  const tuner = new ChromaticTuner((hz, info) => infos.push({ at: env.now, ...info }));
  const started = tuner.start();
  env.requests[0].resolve(fakeStream());
  await started;
  env.run(500);
  assert.ok(infos.length > 10 && infos.every((info) => !info.clipped && info.level < CLIP_LEVEL), 'a peak of 0.4 does not clip');
  const tone = tuner.analyser.getFloatTimeDomainData;
  // One analysis hears a single sample at full scale.
  const clipOnce = () => {
    tuner.analyser.getFloatTimeDomainData = (buffer) => {
      tone(buffer);
      buffer[100] = 1;
    };
    const from = infos.length;
    while (infos.length === from) env.run(1000 / 60);
    tuner.analyser.getFloatTimeDomainData = tone;
    assert.ok(infos.at(-1).level >= CLIP_LEVEL && infos.at(-1).clipped, 'the clipping frame itself');
    return infos.at(-1).at;
  };
  const held = (from, to) => infos.filter((info) => info.at > from && info.at <= to);
  let clip = clipOnce();
  env.run(1500);
  const during = held(clip, clip + CLIP_HOLD_MS - 1);
  const after = held(clip + CLIP_HOLD_MS, Infinity);
  assert.ok(during.length >= 25 && during.every((info) => info.clipped && info.level < CLIP_LEVEL), `held for ${CLIP_HOLD_MS} ms`);
  assert.ok(after.length >= 10 && after.every((info) => !info.clipped), 'then let go');

  clip = clipOnce();
  env.run(600);
  const second = clipOnce();
  env.run(1500);
  assert.ok(held(clip, second + CLIP_HOLD_MS - 1).every((info) => info.clipped), 'a second clip holds it from then on');
  assert.ok(held(second + CLIP_HOLD_MS, Infinity).every((info) => !info.clipped));

  clipOnce();
  tuner.stop();
  const again = tuner.start();
  env.requests[1].resolve(fakeStream());
  await again;
  const from = infos.length;
  env.run(200);
  assert.ok(infos.length > from && infos.slice(from).every((info) => !info.clipped), 'a new opening holds nothing');
  tuner.stop();
});

test('the analyser frame follows the device sample rate, so a 96 or 192 kHz interface still reads E1', async () => {
  for (const [sampleRate, frame] of [
    [44100, 4096],
    [48000, 4096],
    [96000, 8192],
    [192000, 16384],
  ]) {
    const env = environment({ sampleRate, hz: 41.2034 });
    const readings = [];
    const tuner = new ChromaticTuner((hz) => readings.push(hz));
    try {
      const started = tuner.start();
      env.requests[0].resolve(fakeStream());
      await started;
      assert.equal(tuner.analyser.fftSize, frame, `${sampleRate} Hz`);
      assert.equal(tuner.buffer.length, frame);
      env.run(300);
    } finally {
      tuner.stop();
      env.restore();
    }
    assert.ok(readings.length > 5 && readings.every((hz) => hz && Math.abs(1200 * Math.log2(hz / 41.2034)) < 2), `${sampleRate} Hz: ${readings.slice(-3)}`);
  }
});

test('when the microphone goes away the tuner stops and says so', async (t) => {
  const env = environment();
  t.after(env.restore);
  let ended = 0;
  const tuner = new ChromaticTuner(() => {}, { onEnded: () => ended++ });
  const started = tuner.start();
  const stream = fakeStream();
  env.requests[0].resolve(stream);
  await started;
  stream.tracks[0].end();
  assert.equal(ended, 1);
  assert.equal(tuner.active, false);
  assert.ok(env.contexts[0].closed);
  assert.equal(env.frames.length, 0);
});

test('a microphone that gives nothing but zeros since it opened is reported once, after a few seconds, and stays open', async (t) => {
  const env = environment({ hz: 0 }); // the analyser reads exact zeros: Android silences a switched-off microphone
  t.after(env.restore);
  let silent = 0;
  let sound = 0;
  let atReport = -1;
  const readings = [];
  const tuner = new ChromaticTuner((hz) => readings.push(hz), {
    onSilent: () => {
      silent++;
      atReport = readings.length;
    },
    onSound: () => sound++,
  });
  const started = tuner.start();
  const stream = fakeStream();
  env.requests[0].resolve(stream);
  await started;
  env.run(SILENT_MICROPHONE_MS - 500);
  assert.equal(silent, 0, 'not before the time is up');
  env.run(1000);
  assert.equal(silent, 1);
  env.run(5000);
  assert.equal(silent, 1, 'said once per opening');
  assert.equal(sound, 0);
  assert.equal(readings.length, atReport, 'no reading follows the report while it stays silent, so nothing overwrites what the app says');
  assert.equal(tuner.active, true, 'still listening, to hear the microphone switched on');
  assert.equal(stream.tracks[0].readyState, 'live');
  tuner.stop();
  assert.equal(stream.tracks[0].readyState, 'ended');
});

test('sound after the silence was reported (Android\'s Unblock, a call ending) is read at once', async (t) => {
  const env = environment({ hz: 0 });
  t.after(env.restore);
  const said = [];
  const readings = [];
  let atReport = -1;
  const tuner = new ChromaticTuner((hz) => readings.push(hz), {
    onSilent: () => {
      said.push('silent');
      atReport = readings.length;
    },
    onSound: () => said.push('sound'),
  });
  const started = tuner.start();
  env.requests[0].resolve(fakeStream());
  await started;
  env.run(SILENT_MICROPHONE_MS + 500);
  assert.deepEqual(said, ['silent']);
  assert.equal(readings.length, atReport, 'nothing read since the report');
  // The system lets the microphone through: the same open stream now carries a 220 Hz tone.
  tuner.analyser.getFloatTimeDomainData = (buf) => {
    for (let i = 0; i < buf.length; i++) buf[i] = 0.4 * Math.sin((2 * Math.PI * 220 * i) / 48000);
  };
  env.run(500);
  assert.deepEqual(said, ['silent', 'sound'], 'told once, before the first reading');
  assert.ok(readings.length > 5 && Math.abs(readings.at(-1) - 220) < 0.5, `reading ${readings.at(-1)}`);
  // Quiet again afterwards is quiet, not a new report: it heard something.
  tuner.analyser.getFloatTimeDomainData = (buf) => buf.fill(0);
  env.run(SILENT_MICROPHONE_MS * 2);
  assert.deepEqual(said, ['silent', 'sound']);
  assert.equal(readings.at(-1), null);
  tuner.stop();
  // A new opening starts afresh: silent again is reported again.
  const again = tuner.start();
  env.requests[1].resolve(fakeStream());
  await again;
  tuner.analyser.getFloatTimeDomainData = (buf) => buf.fill(0);
  env.run(SILENT_MICROPHONE_MS + 500);
  assert.deepEqual(said, ['silent', 'sound', 'silent']);
  tuner.stop();
});

test('a microphone that heard anything is never reported as silent, even through long quiet', async (t) => {
  const env = environment();
  t.after(env.restore);
  let silent = 0;
  const tuner = new ChromaticTuner(() => {}, { onSilent: () => silent++ });
  const started = tuner.start();
  env.requests[0].resolve(fakeStream());
  await started;
  env.run(500); // the 220 Hz tone: heard
  tuner.analyser.getFloatTimeDomainData = (buf) => buf.fill(0); // then exact silence for a long time
  env.run(SILENT_MICROPHONE_MS * 3);
  assert.equal(silent, 0);
  tuner.stop();
  // A new opening starts afresh: silent from the start is reported.
  const again = tuner.start();
  env.requests[1].resolve(fakeStream());
  await again;
  tuner.analyser.getFloatTimeDomainData = (buf) => buf.fill(0);
  env.run(SILENT_MICROPHONE_MS + 500);
  assert.equal(silent, 1);
  tuner.stop();
});

test('what the tuner says when the microphone cannot listen, and what it offers', () => {
  const named = (name) => Object.assign(new Error('x'), { name });
  for (const name of ['NotAllowedError', 'SecurityError']) {
    const t = micTrouble(named(name), { tap: 'Click' });
    assert.deepEqual([t.retry, t.refused], [true, true], name);
    assert.match(t.text, /^Microphone access is blocked. Allow it in your settings and click Try again, or tune by ear/);
  }
  const missing = micTrouble(named('NotFoundError'));
  assert.deepEqual([missing.retry, missing.refused], [true, false]);
  assert.match(missing.text, /^No microphone found. Connect one and tap Try again/);
  for (const name of ['NotReadableError', 'AbortError']) {
    const t = micTrouble(named(name));
    assert.deepEqual([t.retry, t.refused], [true, false], name);
    assert.match(t.text, /^The microphone could not start. It may be in use by another app, switched off or unplugged./);
  }
  const other = micTrouble(new TypeError('Something odd'));
  assert.deepEqual([other.text, other.retry, other.refused], ['Something odd', true, false]);
  // Without getUserMedia at all there is nothing to try again; the error says what still works.
  const unsupported = micTrouble(new Error('Microphone access is not supported here.'), { canAsk: false });
  assert.deepEqual([unsupported.retry, unsupported.refused], [false, false]);
  const lost = micLost({ tap: 'Tap' });
  assert.deepEqual([lost.retry, lost.refused], [true, false]);
  assert.match(lost.text, /^The microphone was disconnected. Tap Try again to listen again/);
  const silent = micSilent({ tap: 'Click' });
  assert.deepEqual([silent.retry, silent.refused], [true, true], 'like a refusal: only Try again asks again');
  assert.equal(
    silent.text,
    "The microphone hears nothing at all. It may be muted, by its own switch or in the system's sound settings. Turn it on and play, or click Try again, or tune by ear with the reference tones below.",
    'a desktop names no Android setting: its privacy switch is a refusal there',
  );
  const silentAndroid = micSilent({ tap: 'Tap', android: true });
  assert.deepEqual([silentAndroid.retry, silentAndroid.refused], [true, true]);
  assert.equal(
    silentAndroid.text,
    'The microphone hears nothing at all. It may be off for all apps (Quick Settings › Mic access), muted, or in use by a call or another app. Turn it on and play, or tap Try again, or tune by ear with the reference tones below.',
  );
  for (const t of [micTrouble(named('NotAllowedError')), missing, lost, silent, silentAndroid]) assert.doesNotMatch(t.text, /[“”]/, 'button names bare, as elsewhere');
});
