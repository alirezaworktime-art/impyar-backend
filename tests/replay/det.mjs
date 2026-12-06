// Determinism shim shared by the recorder (tests/replay/record.mjs, inside tests/srv.mjs when RECORD is set) and the replayer
// (tests/replay/replay.mjs). For every request the server handles it
//   - freezes the clock at one instant (Date.now() / new Date() return it for the whole request),
//   - re-seeds Math.random, crypto.getRandomValues and crypto.randomUUID from the request's sequence number in its session,
// so the same request on the same database gives the same bytes in the recording, in replay A and in replay B.
// usage: import { installDet } from './det.mjs'; const det = installDet(); det.begin(seq, epochMs); ...; det.end();
// Not a test by itself; plain node, no dependencies.

// 32-bit seed from a string (FNV-1a), then sfc32 (small, fast, well distributed; identical on every platform)
const fnv = s => { let h = 0x811c9dc5; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0 } return h };
const sfc32 = (a, b, c, d) => () => { a >>>= 0; b >>>= 0; c >>>= 0; d >>>= 0; let t = (a + b) | 0; a = b ^ (b >>> 9); b = (c + (c << 3)) | 0; c = (c << 21) | (c >>> 11); d = (d + 1) | 0; t = (t + d) | 0; c = (c + t) | 0; return (t >>> 0) / 4294967296 };

export function installDet() {
  const RD = globalThis.Date; // may already be the FAKE_NOW clock of tests/srv.mjs: used when no request is running
  let frozen = null, rnd = sfc32(1, 2, 3, 4);
  const now = () => frozen !== null ? frozen : RD.now();
  globalThis.Date = class extends RD { constructor(...a) { super(...(a.length ? a : [now()])) } static now() { return now() } };
  Math.random = () => rnd();
  const C = globalThis.crypto;
  C.getRandomValues = arr => { const u8 = new Uint8Array(arr.buffer, arr.byteOffset, arr.byteLength); for (let i = 0; i < u8.length; i++) u8[i] = Math.floor(rnd() * 256); return arr };
  C.randomUUID = () => { const b = C.getRandomValues(new Uint8Array(16)); b[6] = (b[6] & 0x0f) | 0x40; b[8] = (b[8] & 0x3f) | 0x80; const x = [...b].map(v => v.toString(16).padStart(2, '0')).join('');
    return `${x.slice(0, 8)}-${x.slice(8, 12)}-${x.slice(12, 16)}-${x.slice(16, 20)}-${x.slice(20)}` };
  return {
    now: () => now(),
    begin(seq, t) { frozen = Number(t); const s = 'impyar-replay|' + seq; rnd = sfc32(fnv(s), fnv(s + '|b'), fnv(s + '|c'), fnv(s + '|d')); for (let i = 0; i < 12; i++) rnd() },
    end() { frozen = null }
  };
}
