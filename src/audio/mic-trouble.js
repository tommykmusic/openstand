// What the tuner says when its microphone cannot listen, and what it offers then:
// - retry: Try again shows under the message;
// - refused: only Try again asks again. Coming back to OpenStand does not, so Android never shows its
//   permission prompt, or its "Unblock microphone" dialog, on every return.
// `tap` is the screen's word for it ("Tap" or "Click"). The tuner names its button bare, as the rest of
// the app does ("Press Play to try again").

const BY_EAR = "or tune by ear with the reference tones below.";

// A failed start: getUserMedia refused or failed, or opening the audio graph failed. Without
// getUserMedia at all (canAsk false) there is nothing to try again.
export function micTrouble(err, { canAsk = true, tap = "Tap" } = {}) {
  const verb = tap.toLowerCase();
  const name = err?.name;
  if (name === "NotAllowedError" || name === "SecurityError")
    return {
      text: `Microphone access is blocked. Allow it in your settings and ${verb} Try again, ${BY_EAR}`,
      retry: canAsk,
      refused: true,
    };
  if (name === "NotFoundError")
    return { text: `No microphone found. Connect one and ${verb} Try again, ${BY_EAR}`, retry: canAsk, refused: false };
  // Chromium reports a microphone held by another app this way, and also one switched off or failing.
  if (name === "NotReadableError" || name === "AbortError")
    return {
      text: `The microphone could not start. It may be in use by another app, switched off or unplugged. Check it and ${verb} Try again, ${BY_EAR}`,
      retry: canAsk,
      refused: false,
    };
  return {
    text: err?.message || `The microphone is not available. Tune by ear with the reference tones below.`,
    retry: canAsk,
    refused: false,
  };
}

// The microphone went away while listening (unplugged, or its permission taken back).
export function micLost({ tap = "Tap" } = {}) {
  return {
    text: `The microphone was disconnected. ${tap} Try again to listen again, ${BY_EAR}`,
    retry: true,
    refused: false,
  };
}

// The microphone gave nothing but digital silence since it opened. It stays open, so the tuner hears
// it as soon as it is switched on. Android 12 and later silence it, rather than refuse it, while
// Microphone access is switched off for all apps (the Quick Settings tile reads "Mic access"), and
// during a call or while another app records a call, and show their own "Unblock" dialog at every
// start: so only Try again opens it anew. On a desktop, Windows' privacy switch is a refusal
// (micTrouble), and silence a muted input.
export function micSilent({ tap = "Tap", android = false } = {}) {
  const why = android
    ? "It may be off for all apps (Quick Settings › Mic access), muted, or in use by a call or another app."
    : "It may be muted, by its own switch or in the system's sound settings.";
  return {
    text: `The microphone hears nothing at all. ${why} Turn it on and play, or ${tap.toLowerCase()} Try again, ${BY_EAR}`,
    retry: true,
    refused: true,
  };
}
