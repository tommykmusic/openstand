// The two ways the pitch shifter gets the video's audio inside YouTube's player frame. The frame's CSP
// blocks AudioWorklet modules, so the shifter runs on the frame's main thread and an engine carries audio
// to it and back. Each engine connects `source` (the video's MediaElementAudioSourceNode) to `output` (the
// wet gain) through the shifter between start() and stop(); `delayFrames` is the delay it adds to the
// shifter's own.

// MediaStreamTrackProcessor hands out 10 ms chunks and the generator side keeps about 1024 frames queued,
// a constant measured on Electron.
export const PUMP_DELAY_FRAMES = 1024;

export function hasTrackPump(win) {
  return (
    typeof win.MediaStreamTrackProcessor === "function" &&
    typeof win.MediaStreamTrackGenerator === "function" &&
    typeof win.AudioData === "function" &&
    typeof win.MediaStream === "function"
  );
}

// Teardown steps throw when the browser has already taken that part down (a node no longer connected, a
// stream already closed); the remaining steps must still run.
function quietly(step) {
  try {
    step();
  } catch {
    // already gone
  }
}

// The preferred engine: source → MediaStreamAudioDestinationNode → MediaStreamTrackProcessor → shifter
// → MediaStreamTrackGenerator → MediaStreamAudioSourceNode → output. It measured glitch-free in Electron,
// unlike the ScriptProcessor below. onFailure(error) is called once if the running pump breaks; the pump
// has stopped by then.
export function createTrackPump(win, context, source, output, shifter, onFailure) {
  let running = null;

  function release(pump) {
    quietly(() => source.disconnect(pump.sink));
    if (pump.back) quietly(() => pump.back.disconnect());
    if (pump.reader) pump.reader.cancel().catch(() => {});
    if (pump.writer) pump.writer.close().catch(() => {});
    for (const track of pump.sink.stream.getTracks()) track.stop();
    if (pump.generator) pump.generator.stop();
  }

  async function run(pump) {
    let inputs = null;
    let outputs = null;
    let planes = null;
    try {
      while (running === pump) {
        const { value: chunk, done } = await pump.reader.read();
        if (done) break;
        let shifted;
        try {
          const frames = chunk.numberOfFrames;
          if (!inputs || inputs[0].length !== frames) {
            inputs = [new Float32Array(frames), new Float32Array(frames)];
            outputs = [new Float32Array(frames), new Float32Array(frames)];
            planes = new Float32Array(2 * frames);
          }
          chunk.copyTo(inputs[0], { planeIndex: 0, format: "f32-planar" });
          chunk.copyTo(inputs[1], { planeIndex: chunk.numberOfChannels > 1 ? 1 : 0, format: "f32-planar" });
          shifter.process(inputs, outputs, frames);
          planes.set(outputs[0], 0);
          planes.set(outputs[1], frames);
          // AudioData copies `data`, so the planes buffer can be reused for the next chunk.
          shifted = new win.AudioData({
            format: "f32-planar",
            sampleRate: chunk.sampleRate,
            numberOfFrames: frames,
            numberOfChannels: 2,
            timestamp: chunk.timestamp,
            data: planes,
          });
        } finally {
          chunk.close();
        }
        await pump.writer.write(shifted);
      }
    } catch (error) {
      // After stop() the pending read or write fails on purpose; only a failure of the running pump counts.
      if (running !== pump) return;
      running = null;
      release(pump);
      onFailure(error);
    }
  }

  return {
    kind: "track-pump",
    delayFrames: PUMP_DELAY_FRAMES,
    start() {
      if (running) return;
      const sink = context.createMediaStreamDestination();
      sink.channelCount = 2;
      source.connect(sink);
      const pump = { sink };
      try {
        const processor = new win.MediaStreamTrackProcessor({ track: sink.stream.getAudioTracks()[0] });
        pump.reader = processor.readable.getReader();
        pump.generator = new win.MediaStreamTrackGenerator({ kind: "audio" });
        pump.writer = pump.generator.writable.getWriter();
        pump.back = context.createMediaStreamSource(new win.MediaStream([pump.generator]));
        pump.back.connect(output);
      } catch (error) {
        release(pump);
        throw error;
      }
      running = pump;
      run(pump);
    },
    stop() {
      if (!running) return;
      const pump = running;
      running = null;
      release(pump);
    },
  };
}

// The fallback where the track APIs are missing. Chromium's ScriptProcessorNode drops a 128-frame quantum
// now and then (heard as a click; prototype run F), and the node adds two buffers of delay.
export function createScriptProcessorEngine(context, source, output, shifter, bufferSize) {
  let node = null;
  return {
    kind: "script-processor",
    delayFrames: 2 * bufferSize,
    start() {
      if (node) return;
      node = context.createScriptProcessor(bufferSize, 2, 2);
      node.onaudioprocess = (event) => {
        const input = event.inputBuffer;
        const left = input.getChannelData(0);
        const right = input.numberOfChannels > 1 ? input.getChannelData(1) : left;
        const result = event.outputBuffer;
        shifter.process([left, right], [result.getChannelData(0), result.getChannelData(1)], input.length);
      };
      source.connect(node);
      node.connect(output);
    },
    stop() {
      if (!node) return;
      const stopped = node;
      node = null;
      stopped.onaudioprocess = null;
      quietly(() => source.disconnect(stopped));
      quietly(() => stopped.disconnect());
    },
  };
}
