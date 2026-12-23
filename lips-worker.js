// Checks lips against the voice with SyncNet. Runs in the background; frames and sound stay in the browser.
import * as ort from './lips/ort.webgpu.min.mjs';
const base = new URL('./', import.meta.url).href, V = 12; // lags tested: 12 frames each way, 40 ms per frame
Object.assign(ort.env.wasm, { proxy: false, numThreads: self.crossOriginIsolated ? Math.min(4, navigator.hardwareConcurrency || 1) : 1, wasmPaths: { mjs: base + 'speech/ort-wasm-simd-threaded.asyncify.mjs', wasm: base + 'speech/ort-wasm-simd-threaded.asyncify.wasm' } }); ort.env.logLevel = 'error';
const say = (type, x = {}) => postMessage({ type, ...x }), T = (d, dims, t = 'float32') => new ort.Tensor(t, d, dims);
let net, mf, embs, still, buf, tracks, shot, nextId, prev, speech;

async function open() {
  const get = async n => { const r = await fetch(base + 'lips/' + n + '.bin'); if (!r.ok) throw Error('Could not download the lip-sync model (' + r.status + ')'); return new Uint8Array(await r.arrayBuffer()) };
  const [face, voice, lips, sound] = await Promise.all(['face', 'voice', 'lips', 'sound'].map(get)), cpu = b => ort.InferenceSession.create(b, { executionProviders: ['wasm'] });
  net = { face: await cpu(face), voice: await cpu(voice), sound: await cpu(sound), lips: await cpu(lips) };
}
// ---------- Sound ----------
function mfcc(x) { // same recipe SyncNet was trained with: 25 ms frames every 10 ms, 26 mel bands, 13 numbers
  const N = 512, n = Math.max(1, 1 + Math.ceil((x.length - 400) / 160)), out = new Float32Array(n * 13), mel = f => 2595 * Math.log10(1 + f / 700), hz = m => 700 * (10 ** (m / 2595) - 1), top = mel(8000);
  const bin = Array.from({ length: 28 }, (_, i) => Math.floor((N + 1) * hz(top * i / 27) / 16000)), re = new Float64Array(N), im = new Float64Array(N), P = new Float64Array(257), y = i => i < x.length ? (i ? x[i] - .97 * x[i - 1] : x[0]) * 32768 : 0;
  for (let k = 0; k < n; k++) {
    re.fill(0); im.fill(0); for (let i = 0; i < 400; i++) re[i] = y(k * 160 + i);
    for (let i = 1, j = 0; i < N; i++) { let b = N >> 1; for (; j & b; b >>= 1) j ^= b; j ^= b; if (i < j) { const t = re[i]; re[i] = re[j]; re[j] = t } }
    for (let L = 2; L <= N; L <<= 1) { const a = -2 * Math.PI / L; for (let i = 0; i < N; i += L) for (let j = 0; j < L / 2; j++) { const c = Math.cos(a * j), s = Math.sin(a * j), p = i + j, q = p + L / 2, r = re[q] * c - im[q] * s, m = re[q] * s + im[q] * c; re[q] = re[p] - r; im[q] = im[p] - m; re[p] += r; im[p] += m } }
    let E = 0; for (let i = 0; i < 257; i++) E += P[i] = (re[i] ** 2 + im[i] ** 2) / N;
    const F = Array.from({ length: 26 }, (_, j) => { let s = 0; for (let i = bin[j]; i < bin[j + 1]; i++) s += P[i] * (i - bin[j]) / (bin[j + 1] - bin[j]); for (let i = bin[j + 1]; i < bin[j + 2]; i++) s += P[i] * (bin[j + 2] - i) / (bin[j + 2] - bin[j + 1]); return Math.log(s || 2.2e-16) });
    for (let c = 0; c < 13; c++) { let s = 0; for (let j = 0; j < 26; j++) s += F[j] * Math.cos(Math.PI * c * (2 * j + 1) / 52); out[k * 13 + c] = c ? s * Math.sqrt(2 / 26) * (1 + 11 * Math.sin(Math.PI * c / 22)) : Math.log(E || 2.2e-16) }
  }
  return { n, out };
}
async function soundEmb(m, from, count) { const x = new Float32Array(count * 260); for (let b = 0; b < count; b++) for (let c = 0; c < 13; c++) for (let t = 0; t < 20; t++) x[b * 260 + c * 20 + t] = m.out[Math.min(m.n - 1, (from + b) * 4 + t) * 13 + c]; return (await net.sound.run({ x: T(x, [count, 1, 13, 20]) })).y.data }
async function emb(i) { const n = Math.max(1, Math.floor((mf.n - 20) / 4)); i = Math.max(0, Math.min(n - 1, i)); const b = i >> 5; embs[b] ??= await soundEmb(mf, b * 32, 32); return embs[b].subarray((i & 31) * 1024, (i & 31) * 1024 + 1024) }
async function findSpeech(x) { // Silero voice detector: tells speech from music and noise
  let state = T(new Float32Array(256), [2, 1, 128]), ctx = new Float32Array(64); const sr = T(BigInt64Array.from([16000n]), [], 'int64'), p = [], out = [];
  for (let i = 0; i + 512 <= x.length; i += 512) { const c = new Float32Array(576); c.set(ctx); c.set(x.subarray(i, i + 512), 64); const r = await net.voice.run({ input: T(c, [1, 576]), state, sr }); state = r.stateN; ctx = c.slice(512); p.push(r.output.data[0]) }
  let a = -1, gap = 0; p.push(0, 0, 0, 0, 0, 0, 0, 0, 0, 0); p.forEach((v, i) => { if (v > (a < 0 ? .5 : .35)) { if (a < 0) a = i; gap = 0 } else if (a >= 0 && ++gap > 7) { const s = a * .032, e = (i - gap + 1) * .032; if (e - s > .3) out.push([s, e]); a = -1 } }); return out;
}
// ---------- Faces ----------
const box = new OffscreenCanvas(640, 640), bx = box.getContext('2d', { willReadFrequently: true }), crop = new OffscreenCanvas(224, 224), cx = crop.getContext('2d', { willReadFrequently: true }), tiny = new OffscreenCanvas(24, 24), tx = tiny.getContext('2d', { willReadFrequently: true });
async function faces(bmp) {
  const k = 640 / Math.max(bmp.width, bmp.height); bx.fillStyle = '#000'; bx.fillRect(0, 0, 640, 640); bx.drawImage(bmp, 0, 0, bmp.width * k, bmp.height * k);
  const d = bx.getImageData(0, 0, 640, 640).data, x = new Float32Array(3 * 409600); for (let i = 0; i < 409600; i++) { x[i] = d[i * 4 + 2]; x[409600 + i] = d[i * 4 + 1]; x[819200 + i] = d[i * 4] }
  const o = await net.face.run({ input: T(x, [1, 3, 640, 640]) }), L = [];
  for (const s of [8, 16, 32]) { const c = o['cls_' + s].data, b = o['obj_' + s].data, B = o['bbox_' + s].data, K = o['kps_' + s].data, w = 640 / s; for (let i = 0; i < c.length; i++) { const v = Math.sqrt(Math.max(0, c[i]) * Math.max(0, b[i])); if (v < .7) continue; const X = i % w, Y = Math.floor(i / w), W = Math.exp(B[i * 4 + 2]) * s, H = Math.exp(B[i * 4 + 3]) * s, kp = j => (K[i * 10 + j] + X) * s; const e1 = kp(0), e2 = kp(2), nose = (kp(4) - e1) / (e2 - e1 || 1); L.push({ v, x: (X + B[i * 4]) * s / k, y: (Y + B[i * 4 + 1]) * s / k, r: Math.max(W, H) / 2 / k, side: !(nose > .12 && nose < .88) }) } }
  const keep = []; for (const f of L.sort((a, b) => b.v - a.v)) if (!keep.some(g => Math.hypot(f.x - g.x, f.y - g.y) < Math.max(f.r, g.r) * .8)) keep.push(f);
  return keep.filter(f => f.r * 2 / bmp.height > .07).sort((a, b) => b.r - a.r).slice(0, 3);
}
async function flush(last) {
  const F = buf; if (F.length >= 5) {
    const at = []; for (let i = 0; i < F.length; i += 6) at.push(i); if (at.at(-1) !== F.length - 1) at.push(F.length - 1); const seen = new Map();
    for (const i of at) for (const f of await faces(F[i].bmp)) { let t = tracks.filter(t => t.i !== F[i].i && Math.hypot(t.x - f.x, t.y - f.y) < f.r * .9 && Math.abs(t.r - f.r) < f.r * .5 && F[i].i - t.i < 20).sort((a, b) => Math.hypot(a.x - f.x, a.y - f.y) - Math.hypot(b.x - f.x, b.y - f.y))[0]; if (!t) tracks.push(t = { id: nextId++ }); Object.assign(t, f, { i: F[i].i }); if (!seen.has(t.id)) seen.set(t.id, []); seen.get(t.id).push({ ...f, k: i }) }
    for (const [id, P] of seen) {
      const a = P[0].k, b = P.at(-1).k; if (b - a < 5) continue; const r = P.map(p => p.r).sort((x, y) => x - y)[P.length >> 1], pix = [], starts = [];
      for (let i = a; i <= b; i++) { const q = P.findIndex(p => p.k >= i), h = P[q], l = P[Math.max(0, q - 1)], w = h.k === l.k ? 0 : (i - l.k) / (h.k - l.k), x = l.x + (h.x - l.x) * w, y = l.y + (h.y - l.y) * w; cx.fillStyle = 'rgb(110,110,110)'; cx.fillRect(0, 0, 224, 224); const z = 224 / (2.8 * r); cx.setTransform(z, 0, 0, z, -(x - 1.4 * r) * z, -(y - r) * z); cx.drawImage(F[i].bmp, 0, 0); cx.setTransform(1, 0, 0, 1, 0, 0); pix.push(cx.getImageData(0, 0, 224, 224).data) }
      for (let i = a; i + 4 <= b; i++) if (F[i].i % 2 === 0) starts.push(i);
      for (let g = 0; g < starts.length; g += 8) {
        const G = starts.slice(g, g + 8), S = 50176, x = new Float32Array(G.length * 15 * S); G.forEach((s, n) => { for (let f = 0; f < 5; f++) { const d = pix[s - a + f]; for (let c = 0; c < 3; c++) { const o = (n * 15 + c * 5 + f) * S; for (let p = 0; p < S; p++) x[o + p] = d[p * 4 + 2 - c] } } });
        const y = (await net.lips.run({ x: T(x, [G.length, 15, 224, 224]) })).y.data;
        for (let n = 0; n < G.length; n++) { const e = y.subarray(n * 1024, n * 1024 + 1024), i = F[G[n]].i, dist = q => { let s = 0; for (let j = 0; j < 1024; j++) s += (e[j] - q[j]) ** 2; return Math.sqrt(s) }, d = []; for (let l = -V; l <= V; l++) d.push(+dist(await emb(i + l)).toFixed(2)); const p = P.reduce((m, q) => Math.abs(q.k - G[n]) < Math.abs(m.k - G[n]) ? q : m); say('rec', { r: { t: i / 25, shot, id, h: +(r * 2 / F[0].bmp.height).toFixed(2), side: p.side, d, q: +dist(still).toFixed(2) } }) }
      }
    }
  }
  const keep = last ? [] : F.slice(-4); for (const f of F) if (!keep.includes(f)) f.bmp.close(); buf = keep;
}
let chain = Promise.resolve(); onmessage = ({ data }) => { chain = chain.then(() => handle(data)).catch(x => say('error', { why: String(x?.message || x) })) };
async function handle(d) {
  if (d.type === 'start') { if (!net) await open(); mf = mfcc(d.pcm); embs = []; buf = []; tracks = []; shot = 0; nextId = 1; prev = null; const hush = mfcc(Float32Array.from({ length: 16000 }, (_, i) => Math.sin(i * i * 12.9898) * 1.4e-4)); still = (await soundEmb(hush, 8, 1)).slice(); speech = await findSpeech(d.pcm); say('ready', { speech }) }
  else if (d.type === 'frame') {
    tx.drawImage(d.bmp, 0, 0, 24, 24); const p = tx.getImageData(0, 0, 24, 24).data; let df = 0; if (prev) for (let i = 0; i < p.length; i += 4) df += Math.abs(p[i] - prev[i]) + Math.abs(p[i + 1] - prev[i + 1]) + Math.abs(p[i + 2] - prev[i + 2]); prev = p;
    if (df / 1728 > 18) { await flush(true); tracks = []; shot++ } buf.push({ i: d.i, bmp: d.bmp }); if (buf.length >= 54) await flush(false); say('ack', { i: d.i });
  } else if (d.type === 'end') { await flush(true); say('done') }
}
