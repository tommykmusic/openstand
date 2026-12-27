// The strobe's link to its AudioWorklet, public/worklets/strobe/strobe-worklet.js (StrobeAnalyser): it
// loads the module into the tuner's AudioContext, feeds it the tuner's input, tells it the pitch to turn
// against, and hands its reports (about 60 a second) to the tuner. Where AudioWorklet or AudioWorkletNode
// is missing (an old WebView) attachStrobe() resolves null, where the module cannot load or its node
// cannot be made it rejects, and a processor that stops later lets go of its nodes and says so
// (onError): each time the tuner keeps to its needle.

// The name the worklet registers its processor under (PROCESSOR_NAME there; a test keeps them equal).
export const STROBE_PROCESSOR = "openstand-strobe";

export function strobeWorkletUrl() {
  return new URL("worklets/strobe/strobe-worklet.js", document.baseURI).href;
}

const modules = new WeakMap(); // AudioContext → its addModule promise, a failure included

// Connects `source` (an AudioNode of `context`) to a new strobe processor. Resolves { setTarget, detach },
// or null where this context has no AudioWorklet or AudioWorkletNode, or closed while the module loaded.
// Rejects when the module cannot load or its node cannot be made (a module that registers no
// STROBE_PROCESSOR). onReport gets each report the processor posts. A processor that throws, in its
// constructor or in process(), only reaches its node's onprocessorerror, later (Chromium sends an
// ErrorEvent of type "error"; keep the handler property, as a "processorerror" listener hears nothing):
// the link then lets go of its nodes as detach() does, and calls onError, once.
export async function attachStrobe(context, source, onReport, { url, onError } = {}) {
  if (!context?.audioWorklet || typeof globalThis.AudioWorkletNode !== "function") return null;
  let loading = modules.get(context);
  if (!loading) modules.set(context, (loading = context.audioWorklet.addModule(url || strobeWorkletUrl())));
  await loading;
  if (context.state === "closed") return null;
  const node = new globalThis.AudioWorkletNode(context, STROBE_PROCESSOR, {
    numberOfInputs: 1,
    numberOfOutputs: 1,
    outputChannelCount: [1],
    channelCount: 1,
    channelCountMode: "explicit",
    channelInterpretation: "speakers",
  });
  // The processor writes nothing to its output. Its silent output still goes to the speakers through
  // a gain of 0: a node on the way to the destination is always run, whatever the browser.
  const mute = context.createGain();
  mute.gain.value = 0;
  node.connect(mute);
  mute.connect(context.destination);
  source.connect(node);
  node.port.onmessage = ({ data }) => onReport(data);
  let sent = { hz: NaN, listening: null };
  let detached = false;
  const detach = () => {
    if (detached) return;
    detached = true;
    node.port.onmessage = null;
    node.onprocessorerror = null;
    try {
      node.port.postMessage({ type: "close" });
    } catch {}
    for (const disconnect of [() => source.disconnect(node), () => node.disconnect(), () => mute.disconnect()]) {
      try {
        disconnect();
      } catch {}
    }
  };
  // The processor has stopped for good (as the stretch engine's does, recording.js): nothing more comes
  // from it, and its caller is told.
  node.onprocessorerror = () => {
    if (detached) return;
    detach();
    onError?.();
  };
  return {
    // The pitch to turn against (Hz, 0 for none) and whether a note is being played. Only a change is
    // passed on: the tuner calls this with every reading.
    setTarget(hz, listening) {
      if (detached) return;
      const target = Number.isFinite(hz) && hz > 0 ? hz : 0;
      const on = Boolean(listening) && target > 0;
      if (target === sent.hz && on === sent.listening) return;
      sent = { hz: target, listening: on };
      node.port.postMessage({ type: "target", hz: target, listening: on });
    },
    detach,
  };
}
