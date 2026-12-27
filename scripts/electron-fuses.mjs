// Electron fuses (https://www.electronjs.org/docs/latest/tutorial/fuses): feature switches compiled into
// electron.exe as a "fuse wire", one ASCII byte per fuse right after a sentinel string, a version byte
// and a length byte. Read and flipped in place here, without the @electron/fuses dependency.
export const FUSE_SENTINEL = "dL7pKGdnNz796PbbjQWNKmHXBZaB9tsX";
// Fuse wire version 1, in wire order.
export const FUSES_V1 = [
  "RunAsNode",
  "EnableCookieEncryption",
  "EnableNodeOptionsEnvironmentVariable",
  "EnableNodeCliInspectArguments",
  "EnableEmbeddedAsarIntegrityValidation",
  "OnlyLoadAppFromAsar",
  "LoadBrowserProcessSpecificV8Snapshot",
  "GrantFileProtocolExtraPrivileges",
  "WasmTrapHandlers",
];
const DISABLED = 0x30; // '0'
const ENABLED = 0x31; // '1'

// Where the wire starts, after checking that `bytes` holds exactly one version-1 wire.
function locate(bytes) {
  const sentinel = Buffer.from(FUSE_SENTINEL, "latin1");
  const at = bytes.indexOf(sentinel);
  if (at < 0) throw new Error("No Electron fuse wire found.");
  if (bytes.indexOf(sentinel, at + 1) >= 0)
    throw new Error("More than one Electron fuse wire found.");
  const version = bytes[at + sentinel.length];
  const length = bytes[at + sentinel.length + 1];
  if (version !== 1) throw new Error(`Unknown Electron fuse wire version ${version}.`);
  const start = at + sentinel.length + 2;
  if (!length || start + length > bytes.length)
    throw new Error("The Electron fuse wire is truncated.");
  return { start, length };
}

// The wire as text ('101100011') and as { fuseName: '0' | '1' | 'r' }.
export function readFuses(bytes) {
  const { start, length } = locate(bytes);
  const wire = Buffer.from(bytes.subarray(start, start + length)).toString("latin1");
  const states = {};
  [...wire].forEach((state, index) => {
    states[FUSES_V1[index] || "fuse" + index] = state;
  });
  return { wire, states };
}

// A copy of `bytes` with the named fuses disabled. Throws, changing nothing, when a fuse is missing
// from the wire or is not an on/off fuse (a removed fuse reads 'r').
export function disableFuses(bytes, names) {
  const { start, length } = locate(bytes);
  const next = Buffer.from(bytes);
  for (const name of names) {
    const index = FUSES_V1.indexOf(name);
    if (index < 0 || index >= length) throw new Error(`This Electron has no ${name} fuse.`);
    const state = next[start + index];
    if (state !== DISABLED && state !== ENABLED)
      throw new Error(`The ${name} fuse cannot be switched (${String.fromCharCode(state)}).`);
    next[start + index] = DISABLED;
  }
  return next;
}
