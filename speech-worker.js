// Runs the Filipino speech model (Whisper small, tuned on Philippine speech) in the background. Nothing is sent anywhere: model and audio stay in the browser.
import { pipeline, env } from './speech/transformers.min.js';
const base = new URL('speech/', import.meta.url).href; let models, asr = null, which = '';
const say = (type, x = {}) => postMessage({ type, ...x });
env.allowLocalModels = true; env.allowRemoteModels = false; env.localModelPath = base; env.useBrowserCache = false; if ('useWasmCache' in env) env.useWasmCache = false; env.useCustomCache = true;
Object.assign(env.backends.onnx.wasm, { proxy: false, numThreads: self.crossOriginIsolated ? Math.min(4, navigator.hardwareConcurrency || 1) : 1, wasmPaths: { mjs: base + 'ort-wasm-simd-threaded.asyncify.mjs', wasm: base + 'ort-wasm-simd-threaded.asyncify.wasm' } });
let box; const store = async () => box ??= await caches.open('drama-checker-speech-v1').catch(() => null) ?? false;
async function part(url) {
  const c = await store(), hit = c && await c.match(url).catch(() => null); if (hit) return hit;
  const r = await fetch(url); if (!r.ok) throw Error('Could not download the speech model (' + r.status + ')'); if (c) await c.put(url, r.clone()).catch(() => {}); return r;
}
let done = 0, total = 0;
// Model files are split into parts, so they are joined here as one download.
env.customCache = {
  async match(key) {
    const m = String(key).match(/(filipino)\/(.+)$/), f = m && models[m[1]][m[2]]; if (f === undefined || !m) return;
    if (!f) { const b = await (await part(base + m[1] + '/' + m[2])).arrayBuffer(); return new Response(b, { headers: { 'content-length': b.byteLength, 'content-type': 'application/json' } }) }
    let i = 0, rd = null; const next = async ctl => { for (;;) { if (!rd) { if (i >= f.parts.length) return ctl.close(); rd = (await part(base + m[1] + '/' + f.parts[i++])).body.getReader() } const x = await rd.read(); if (x.done) { rd = null; continue } done += x.value.length; say('load', { done, total }); return ctl.enqueue(x.value) } };
    return new Response(new ReadableStream({ pull: next }), { headers: { 'content-length': f.size } });
  }, async put() {}
};
async function open(name, device) {
  if (asr && which === name + device) return; if (asr) await asr.dispose(); asr = null;
  models ??= await (await fetch(base + 'models.json')).json(); done = 0; total = Object.values(models[name]).reduce((a, f) => a + (f?.size || 0), 0); say('load', { done, total });
  asr = await pipeline('automatic-speech-recognition', name, { device: { encoder_model: device, decoder_model_merged: 'wasm' }, dtype: { encoder_model: 'q4', decoder_model_merged: 'q8' } }); which = name + device;
}
async function gpu() { try { const a = await navigator.gpu?.requestAdapter(); return !!a && !a.info?.isFallbackAdapter && a.limits.maxStorageBufferBindingSize >= 128 * 2 ** 20 } catch { return false } }
onmessage = async ({ data }) => {
  if (data.type !== 'run') return;
  const name = 'filipino'; let device = 'wasm';
  try { if (data.gpu && await gpu()) device = 'webgpu'; // the encoder is the slow part, so only that goes to the graphics chip
    const run = async () => {
      await open(name, device); const x = data.pcm, R = 16000, f = R / 10, N = Math.floor(x.length / f), rms = Array.from({ length: N }, (_, i) => { let s = 0; for (let j = i * f; j < (i + 1) * f; j++) s += x[j] * x[j]; return Math.sqrt(s / f) });
      const floor = Math.max(.004, .05 * ([...rms].sort((a, b) => a - b)[Math.floor(N * .95)] || 0)); // quiet beds and tails are not speech
      // Quietest tenth of a second between two points, so cuts fall between words.
      const quiet = (a, b) => { let k = a, best = 1e9; for (let i = Math.max(1, a); i < Math.min(b, N - 1); i++) { const q = rms[i - 1] + rms[i] + rms[i + 1]; if (q < best) { best = q; k = i } } return k };
      const segs = []; let at = 0;
      while (at < N) {
        while (at < N && rms[at] < floor) at++; if (N - at < 3) break;
        const from = Math.max(0, at - 1), to = N - from > 270 ? quiet(from + 170, from + 268) : N, t = from / 10, dur = (to - from) / 10; if (rms.slice(from, to).filter(v => v > floor).length < 5) { at = to; continue } say('step', { at: t, of: N / 10 });
        const r = await asr(x.slice(from * f, to * f), { language: 'tagalog', task: 'transcribe', return_timestamps: true, max_new_tokens: 220 }), got = (r.chunks || []).filter(c => c.text.trim()); let end = dur;
        for (const c of got) { const [a, b] = c.timestamp, s = Math.min(a ?? 0, dur), e = Math.min(b ?? dur, dur); segs.push({ s: t + s, e: t + Math.max(e, s + .2), text: c.text }); end = e }
        // The model often stops after one sentence. If sound remains, carry on from there instead of skipping it.
        at = got.length && end > .5 && end < dur - 1 ? Math.max(from + 5, quiet(from + Math.round(end * 10) - 7, from + Math.round(end * 10) + 5)) : to;
      }
      return segs;
    };
    say('done', { segs: await run(), device });
  } catch (x) { say('error', { why: String(x?.message || x), device }) }
};
