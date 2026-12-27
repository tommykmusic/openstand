// The strobe when it cannot run, or stops (src/audio/strobe.js, and ChromaticTuner in src/audio/tuner.js):
// its module failing to load, no AudioWorklet or no AudioWorkletNode, and a processor that throws once it
// runs (processorerror). Each time the tuner starts and reads on from its detector, says once that the
// strobe is unavailable, and passes on no report of it after that. Nor does the tuner wait for a module
// still loading. getUserMedia, the AudioContext with its audio worklet, AudioWorkletNode and
// requestAnimationFrame are faked, as in tuner-mic.test.mjs; the detector hears a 220 Hz tone.
import test from 'node:test';
import assert from 'node:assert/strict';
import { ChromaticTuner } from '../src/audio/tuner.js';
import { STROBE_PROCESSOR, attachStrobe } from '../src/audio/strobe.js';

const settle = () => new Promise((r) => setTimeout(r, 0));
const URL_GIVEN = 'http://localhost/worklets/strobe/strobe-worklet.js';

// A fake Web Audio node. It records the nodes it feeds: disconnect() drops them all, and disconnect(node)
// that one, throwing when the two are not connected, as Web Audio does.
class FakeNode {
  constructor(context, kind) {
    this.kind = kind;
    this.outputs = [];
    context.nodes.push(this);
  }
  connect(node) {
    if (!this.outputs.includes(node)) this.outputs.push(node);
    return node;
  }
  disconnect(node) {
    if (node === undefined) {
      this.outputs = [];
      return;
    }
    if (!this.outputs.includes(node)) throw new Error('InvalidAccessError: the nodes are not connected');
    this.outputs = this.outputs.filter((n) => n !== node);
  }
}

// The strobe's processor node. report() is the processor posting a report: the port's handler gets it.
// lateReport() is one already on its way to the handler the port had when it was set (handlers keeps
// each one set). fail() is the processor throwing, in its constructor or in process(): the browser only
// calls the node's onprocessorerror, later (Chromium with an event of type "error": a "processorerror"
// listener hears nothing there, so the link sets the handler property; tests/e2e/strobe.e2e.mjs makes a
// real processor throw).
class FakeWorkletNode extends FakeNode {
  constructor(context, name, options) {
    super(context, 'worklet');
    this.name = name;
    this.options = options;
    this.posted = [];
    this.handlers = [];
    this.onprocessorerror = null;
    const node = this;
    let onmessage = null;
    this.port = {
      get onmessage() {
        return onmessage;
      },
      set onmessage(handler) {
        onmessage = handler;
        if (handler) node.handlers.push(handler);
      },
      postMessage(message) {
        node.posted.push(message);
      },
    };
    context.worklets.push(this);
  }
  report(data) {
    this.port.onmessage?.({ data });
  }
  lateReport(data) {
    this.handlers.at(-1)?.({ data });
  }
  fail() {
    this.onprocessorerror?.(new Event('error'));
  }
}

// A fake AudioContext. Its analysers read a steady tone; `addModule` answers the audio worklet's
// addModule (resolving at once by default); without `worklet` it has no audioWorklet at all.
class FakeContext {
  constructor({ addModule = () => Promise.resolve(), worklet = true, hz = 220, sampleRate = 48000 } = {}) {
    this.state = 'running';
    this.sampleRate = sampleRate;
    this.currentTime = 0;
    this.nodes = [];
    this.worklets = [];
    this.modules = [];
    this.hz = hz;
    this.destination = new FakeNode(this, 'destination');
    if (worklet) {
      this.audioWorklet = {
        addModule: (url) => {
          this.modules.push(url);
          return addModule(url);
        },
      };
    }
  }
  resume() {
    this.state = 'running';
    return Promise.resolve();
  }
  close() {
    this.state = 'closed';
    return Promise.resolve();
  }
  createAnalyser() {
    const node = new FakeNode(this, 'analyser');
    node.fftSize = 2048;
    node.getFloatTimeDomainData = (buf) => {
      for (let i = 0; i < buf.length; i++) buf[i] = 0.4 * Math.sin((2 * Math.PI * this.hz * i) / this.sampleRate);
    };
    return node;
  }
  createMediaStreamSource() {
    return new FakeNode(this, 'microphone');
  }
  createGain() {
    const node = new FakeNode(this, 'gain');
    node.gain = { value: 1 };
    return node;
  }
  createBiquadFilter() {
    const node = new FakeNode(this, 'biquad');
    node.frequency = { value: 350 };
    node.Q = { value: 1 };
    return node;
  }
}

class FakeTrack {
  constructor() {
    this.readyState = 'live';
  }
  stop() {
    this.readyState = 'ended';
  }
  addEventListener() {}
}

// Globals for one test, put back after it.
function globals(t, values) {
  const saved = {};
  for (const [key, value] of Object.entries(values)) {
    saved[key] = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { value, configurable: true, writable: true });
  }
  t.after(() => {
    for (const [key, desc] of Object.entries(saved)) {
      if (desc) Object.defineProperty(globalThis, key, desc);
      else delete globalThis[key];
    }
  });
}

// One tuner's world: a microphone that opens at once, every AudioContext made with `contextOptions`,
// AudioWorkletNode (or none), and animation frames that run only when the test advances the clock.
function environment(t, { workletNode = true, ...contextOptions } = {}) {
  const env = { contexts: [], frames: [], now: 0 };
  let id = 0;
  globals(t, {
    navigator: { mediaDevices: { getUserMedia: async () => ({ getTracks: () => [new FakeTrack()] }) } },
    AudioContext: class extends FakeContext {
      constructor() {
        super(contextOptions);
        env.contexts.push(this);
      }
    },
    AudioWorkletNode: workletNode ? FakeWorkletNode : undefined,
    document: { baseURI: 'http://localhost/' }, // strobeWorkletUrl()
    requestAnimationFrame: (fn) => {
      env.frames.push({ id: ++id, fn });
      return id;
    },
    cancelAnimationFrame: (cancel) => {
      env.frames = env.frames.filter((f) => f.id !== cancel);
    },
  });
  // Animation frames for `ms` at 60 Hz.
  env.run = (ms) => {
    const end = env.now + ms;
    while (env.now + 1000 / 60 <= end + 1e-9) {
      env.now += 1000 / 60;
      const due = env.frames;
      env.frames = [];
      for (const f of due) f.fn(env.now);
    }
  };
  return env;
}

// A tuner with the strobe asked for, recording its readings, the strobe's reports and its states.
function strobeTuner() {
  const seen = { readings: [], reports: [], states: [] };
  const tuner = new ChromaticTuner((hz) => seen.readings.push(hz), {
    onStrobe: (report) => seen.reports.push(report),
    onStrobeState: (state) => seen.states.push(state),
  });
  return { tuner, seen };
}

// The detector reads on: at least ten readings in half a second, the last one the tone's.
function readsOn(env, seen, hz = 220) {
  const from = seen.readings.length;
  env.run(500);
  const fresh = seen.readings.slice(from);
  assert.ok(fresh.length >= 10 && fresh.every((r) => r !== null) && Math.abs(fresh.at(-1) - hz) < 0.5, `readings ${fresh.slice(-3)}`);
}

const REPORT = { target: 220, cents: 1.2, signal: true };

test('start() does not wait on the strobe: while its module loads the tuner listens and reads on, and the strobe starts once it has loaded', async (t) => {
  let release;
  const env = environment(t, { addModule: () => new Promise((done) => (release = done)) });
  const { tuner, seen } = strobeTuner();
  let timer;
  const late = new Promise((done) => (timer = setTimeout(() => done('still waiting after 200 ms'), 200)));
  const started = await Promise.race([tuner.start(), late]);
  clearTimeout(timer);
  assert.equal(started, true, 'start() does not wait on the strobe');
  assert.deepEqual([tuner.strobeState, seen.states], ['loading', []]);
  readsOn(env, seen);
  assert.deepEqual([tuner.strobeState, seen.states], ['loading', []], 'still loading');
  release();
  await settle();
  assert.deepEqual([tuner.strobeState, seen.states], ['on', ['on']]);
  env.contexts[0].worklets[0].report(REPORT);
  assert.deepEqual(seen.reports, [REPORT]);
  tuner.stop();
});

test('the strobe whose module cannot load: the tuner starts and reads on, and says once that the strobe is unavailable', async (t) => {
  const env = environment(t, { addModule: () => Promise.reject(new Error('404: strobe-worklet.js')) });
  const { tuner, seen } = strobeTuner();
  assert.equal(await tuner.start(), true);
  await settle();
  assert.deepEqual(env.contexts[0].modules, ['http://localhost/worklets/strobe/strobe-worklet.js']);
  assert.deepEqual(seen.states, ['unavailable']);
  assert.deepEqual([tuner.strobeState, tuner.strobe, env.contexts[0].worklets.length], ['unavailable', null, 0]);
  readsOn(env, seen);
  assert.deepEqual(seen.states, ['unavailable'], 'said once');
  assert.equal(seen.reports.length, 0);
  tuner.stop();
  assert.equal(tuner.strobeState, 'off');
});

test('without AudioWorklet, or without AudioWorkletNode, the tuner starts and reads on, and says once that the strobe is unavailable', async (t) => {
  for (const [what, options] of [
    ['no audioWorklet on the context', { worklet: false }],
    ['no AudioWorkletNode', { workletNode: false }],
  ]) {
    await t.test(what, async (t) => {
      const env = environment(t, options);
      const { tuner, seen } = strobeTuner();
      assert.equal(await tuner.start(), true);
      await settle();
      assert.deepEqual(seen.states, ['unavailable']);
      assert.deepEqual([tuner.strobeState, tuner.strobe], ['unavailable', null]);
      assert.deepEqual(env.contexts[0].modules, [], 'no module asked for');
      readsOn(env, seen);
      assert.deepEqual(seen.states, ['unavailable'], 'said once');
      assert.equal(seen.reports.length, 0);
      tuner.stop();
    });
  }
});

test('a processor that throws once the strobe runs: its nodes are let go, the strobe is unavailable, said once, and the tuner reads on', async (t) => {
  const env = environment(t);
  const { tuner, seen } = strobeTuner();
  assert.equal(await tuner.start(), true);
  await settle();
  assert.deepEqual(seen.states, ['on']);
  const context = env.contexts[0];
  const node = context.worklets[0];
  assert.equal(node.name, STROBE_PROCESSOR);
  const head = tuner.input.output; // what the detector and the strobe hear
  const mute = node.outputs[0];
  assert.ok(head.outputs.includes(node) && mute.kind === 'gain' && mute.gain.value === 0 && mute.outputs.includes(context.destination));
  node.report(REPORT);
  assert.deepEqual(seen.reports, [REPORT], 'reports pass while it runs');
  readsOn(env, seen);

  node.fail();
  assert.deepEqual(seen.states, ['on', 'unavailable']);
  assert.deepEqual([tuner.strobeState, tuner.strobe], ['unavailable', null]);
  assert.ok(!head.outputs.includes(node) && node.outputs.length === 0 && mute.outputs.length === 0, 'the strobe\'s nodes are disconnected');
  const posted = node.posted.length;
  node.report(REPORT);
  node.lateReport(REPORT); // one already on its way
  assert.equal(seen.reports.length, 1, 'no report is passed on after it');
  node.fail(); // a second error
  assert.deepEqual(seen.states, ['on', 'unavailable'], 'said once');
  tuner.setStrobeTarget(330, true);
  assert.equal(node.posted.length, posted, 'nothing more is sent to it');
  readsOn(env, seen);
  tuner.stop();
  assert.equal(tuner.strobeState, 'off');
  assert.deepEqual(seen.states, ['on', 'unavailable']);
});

test('an error from the strobe of an earlier opening, or after stop(), changes nothing', async (t) => {
  const env = environment(t);
  const { tuner, seen } = strobeTuner();
  await tuner.start();
  await settle();
  const first = env.contexts[0].worklets[0];
  const firstError = first.onprocessorerror; // an error event already on its way when the tuner stops
  tuner.stop();
  first.fail();
  firstError?.(new Event('error'));
  assert.deepEqual([tuner.strobeState, seen.states], ['off', ['on']]);

  assert.equal(await tuner.start(), true);
  await settle();
  const second = env.contexts[1].worklets[0];
  assert.deepEqual(seen.states, ['on', 'on']);
  first.fail();
  firstError?.(new Event('error'));
  first.lateReport(REPORT);
  assert.deepEqual([tuner.strobeState, seen.states, seen.reports], ['on', ['on', 'on'], []], 'the earlier opening\'s strobe');
  second.report(REPORT);
  assert.deepEqual(seen.reports, [REPORT], 'this opening\'s strobe reports on');
  readsOn(env, seen);
  tuner.stop();
  second.fail();
  assert.deepEqual(seen.states, ['on', 'on']);
});

test('a processor that throws before its link is handed over: unavailable, said once, and nothing of it is kept', async (t) => {
  const env = environment(t);
  const { tuner, seen } = strobeTuner();
  // The error comes as the node is made, before attachStrobe resolves (a browser fires it later: this
  // is the order the tuner must survive all the same).
  const Made = globalThis.AudioWorkletNode;
  globalThis.AudioWorkletNode = class extends Made {
    constructor(...args) {
      super(...args);
      queueMicrotask(() => this.fail());
    }
  };
  assert.equal(await tuner.start(), true);
  await settle();
  assert.deepEqual(seen.states, ['unavailable']);
  assert.deepEqual([tuner.strobeState, tuner.strobe], ['unavailable', null]);
  const node = env.contexts[0].worklets[0];
  assert.equal(node.outputs.length, 0, 'let go');
  node.lateReport(REPORT);
  assert.equal(seen.reports.length, 0);
  readsOn(env, seen);
  tuner.stop();
});

test('attachStrobe rejects when its module cannot load, for every attach on that context, and resolves null without AudioWorklet', async (t) => {
  globals(t, { AudioWorkletNode: FakeWorkletNode });
  let asked = 0;
  const refusing = new FakeContext({
    addModule: () => {
      asked++;
      return Promise.reject(new Error('404: strobe-worklet.js'));
    },
  });
  const source = refusing.createMediaStreamSource();
  await assert.rejects(attachStrobe(refusing, source, () => {}, { url: URL_GIVEN }), /404/);
  await assert.rejects(attachStrobe(refusing, source, () => {}, { url: URL_GIVEN }), /404/, 'the failure is kept for the context');
  assert.deepEqual([asked, refusing.worklets.length, source.outputs.length], [1, 0, 0]);

  const plain = new FakeContext({ worklet: false });
  assert.equal(await attachStrobe(plain, plain.createMediaStreamSource(), () => {}, { url: URL_GIVEN }), null);
  globalThis.AudioWorkletNode = undefined;
  const nodeless = new FakeContext();
  assert.equal(await attachStrobe(nodeless, nodeless.createMediaStreamSource(), () => {}, { url: URL_GIVEN }), null);
  assert.deepEqual(nodeless.modules, []);
});

test('attachStrobe: on processorerror the link lets go of its nodes and tells its caller, once', async (t) => {
  globals(t, { AudioWorkletNode: FakeWorkletNode });
  const context = new FakeContext();
  const source = context.createGain();
  const reports = [];
  let errors = 0;
  const link = await attachStrobe(context, source, (report) => reports.push(report), { url: URL_GIVEN, onError: () => errors++ });
  const node = context.worklets[0];
  const mute = node.outputs[0];
  assert.equal(node.name, STROBE_PROCESSOR);
  assert.ok(source.outputs.includes(node) && mute.outputs.includes(context.destination) && mute.gain.value === 0);
  link.setTarget(220, true);
  node.report(REPORT);
  assert.deepEqual([reports.length, errors], [1, 0]);

  node.fail();
  assert.equal(errors, 1);
  assert.ok(!source.outputs.includes(node) && node.outputs.length === 0 && mute.outputs.length === 0, 'disconnected');
  assert.deepEqual([node.port.onmessage, node.onprocessorerror], [null, null]);
  node.report(REPORT);
  node.fail();
  assert.deepEqual([reports.length, errors], [1, 1], 'nothing more, and told once');
  const posted = node.posted.length;
  link.setTarget(330, true);
  link.detach();
  assert.equal(node.posted.length, posted, 'a link let go sends nothing more');
  assert.deepEqual(node.posted.at(-1), { type: 'close' });

  // Without onError, an error still lets go of the nodes.
  const quiet = new FakeContext();
  const quietSource = quiet.createGain();
  await attachStrobe(quiet, quietSource, () => {}, { url: URL_GIVEN });
  quiet.worklets[0].fail();
  assert.equal(quietSource.outputs.length, 0);
});
