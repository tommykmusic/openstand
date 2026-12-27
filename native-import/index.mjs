import { readScoreStream } from './container.mjs';
import { readMetadata } from './metadata.mjs';
import { transcribeSib } from './notation.mjs';

/** Return practice notation for a local file, entirely on the current device. */
export async function readSib(input, filename = 'Score.sib') {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  if (bytes.byteLength > 64 * 1024 * 1024) throw new Error('The score exceeds the 64 MB import limit.');
  // A few archives label plain MusicXML as .sib. Detect its document format.
  const encoding = bytes[0] === 0xfe && bytes[1] === 0xff ? 'utf-16be' :
    bytes[0] === 0xff && bytes[1] === 0xfe ? 'utf-16le' : 'utf-8';
  const decoder = new TextDecoder(encoding);
  const head = decoder.decode(bytes.subarray(0, 8192));
  if (/^\s*</.test(head) && /<score-partwise(?:\s|>)/.test(head)) return decoder.decode(bytes);
  if (bytes.length < 42 || head.slice(1, 9) !== 'SIBELIUS') {
    throw new Error('Choose a native Sibelius .sib score or a MusicXML score.');
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const major = view.getUint16(10), revision = view.getUint16(12);
  const supported = (major === 0x45 && (revision === 0x13 || revision === 1)) ||
    (major === 0x39 && revision === 0x15) ||
    (major === 0x3e && (revision === 0 || revision === 1)) ||
    (major === 0x36 && revision === 1);
  if (!supported) {
    throw new Error('OpenStand cannot read this Sibelius format revision (' +
      major.toString(16).padStart(4, '0') + '.' + revision.toString(16).padStart(4, '0') +
      '). This version supports 0036.0001, 0039.0015, 003e.0000, 003e.0001, 0045.0001 and 0045.0013.');
  }
  const records = await readScoreStream(bytes);
  const metadata = readMetadata(records, filename, revision, major);
  return transcribeSib(records, metadata);
}
