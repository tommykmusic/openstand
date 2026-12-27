// The Recording engine's AudioWorklet module. scripts/build-stretch-worklet.mjs (npm run build:worklet)
// bundles this entry, the unmodified signalsmith-stretch 1.3.2 module and OpenStand's processor into one
// file without import statements, public/worklets/stretch/stretch-worklet.js, which src/audio/recording.js
// loads with audioWorklet.addModule(). One file sidesteps static-import support inside worklets, which
// varies across WebView versions.
//
// Import order matters: the hook must be in place before the package module evaluates and registers its
// processor, so that OpenStand's own can take the name instead.
import { hook } from "./register-hook.js";
import "signalsmith-stretch";
import { defineRefusedProcessor, defineWindowStretch, wasmRefusal } from "./stretch-window.js";

hook.restore();
if (!hook.Base) throw new Error("signalsmith-stretch did not register its processor");
// The page's CSP governs the whole worklet scope, so one check as the module loads decides for every node.
const refusal = wasmRefusal();
registerProcessor("signalsmith-stretch", refusal === null ? defineWindowStretch(hook.Base) : defineRefusedProcessor(refusal));
