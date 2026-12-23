// Subtitle and dialogue rules for Filipino. Independent of the page, so easy to extend and test.
const Rules = (() => {
  const ts = s => { s = Math.max(0, s); const m = Math.floor(s / 60); return String(m).padStart(2, '0') + ':' + (s - m * 60).toFixed(2).padStart(5, '0') };
  const norm = s => s.replace(/[’‘`]/g, "'").replace(/[“”]/g, '"');
  const reEsc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  // Whole word, linker allowed (inang, akong). "ina" does not match inside "mag-ina".
  const word = w => new RegExp(`(?<![\\p{L}\\p{N}-])(?:${w})(?:ng|'y|'t)?(?![\\p{L}\\p{N}]|-\\p{L})`, 'iu');
  const has = (t, w) => word(w).test(t);

  function parse(raw) {
    const out = [], tm = '(?:(\\d+):)?(\\d{1,2}):(\\d{1,2})[.,](\\d{1,3})';
    const re = new RegExp(tm + '\\s*-->\\s*' + tm), sec = a => (+a[0] || 0) * 3600 + +a[1] * 60 + +a[2] + +('0.' + a[3]);
    for (const b of raw.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split(/\n\s*\n/)) {
      const L = b.split('\n'), i = L.findIndex(l => re.test(l)); if (i < 0) continue;
      const m = L[i].match(re).slice(1); let text = norm(L.slice(i + 1).join('\n').replace(/<[^>]*>|\{\\[^}]*\}/g, '').trim()), who = '';
      const sp = text.match(/^\[?([\p{Lu}][\p{L} .'-]{1,24})\]?:\s+/u); if (sp) { who = sp[1].trim(); text = text.slice(sp[0].length) }
      out.push({ s: sec(m.slice(0, 4)), e: sec(m.slice(4)), text, who });
    }
    return out;
  }
  function dist(a, b) {
    if (Math.abs(a.length - b.length) > 1) return 9;
    let p = [...Array(b.length + 1).keys()];
    for (let i = 1; i <= a.length; i++) { const c = [i]; for (let j = 1; j <= b.length; j++) c[j] = Math.min(p[j] + 1, c[j - 1] + 1, p[j - 1] + (a[i - 1] !== b[j - 1])); p = c }
    return p[b.length];
  }
  const flat = c => c.text.replace(/\s+/g, ' ');
  const q = s => '“' + s + '”';

  function timing(cues, dur) {
    const out = [], add = (rule, c, sev, title, proof, fix, impact = 'Viewers will struggle to follow the conversation.') => out.push({ rule, s: c.s, e: Math.max(c.e, c.s + .3), sev, cat: 'Subtitle', title, proof, impact, fix });
    cues.forEach((c, i) => {
      const n = cues[i + 1], len = c.e - c.s, t = flat(c), chars = t.length;
      if (!t) return add('blank', c, 2, 'Empty subtitle', `Cue ${i + 1} has a time but no text.`, 'Add the missing line or delete the cue.');
      if (len <= 0) return add('time', c, 3, 'Wrong subtitle timing', `Cue ${i + 1} ends (${ts(c.e)}) before it starts (${ts(c.s)}).`, 'Correct the start and end of the cue.');
      if (n && c.e - n.s > .05) add('overlap', c, 2, 'Two subtitles overlap', `${q(t)} runs until ${ts(c.e)}, but ${q(flat(n))} already starts at ${ts(n.s)}.`, `End the first one before ${ts(n.s)}.`);
      if (dur && c.e > dur + .25) add('past', c, 2, 'Subtitle runs past the video', `The subtitle ends at ${ts(c.e)}, but the video is only ${ts(dur)} long.`, 'Resync the SRT. Check that it belongs to this version of the episode.');
      const cps = chars / len;
      if (cps > 21) add('speed', c, cps > 28 ? 2 : 1, 'Subtitle is too fast to read', `${chars} characters in ${len.toFixed(2)} seconds (${cps.toFixed(0)} per second): ${q(t)}`, 'Shorten the line or extend the cue. The limit here is 21 characters per second.');
      else if (len < .6) add('short', c, 1, 'Subtitle only flashes', `${q(t)} is on screen for only ${len.toFixed(2)} seconds.`, 'Extend it to at least 0.6 seconds.');
      if (len > 8) add('long', c, 1, 'Subtitle stays too long', `${q(t)} is on screen for ${len.toFixed(1)} seconds.`, 'Check whether it stays up after the line is finished.');
      const L = c.text.split('\n'), w = Math.max(...L.map(x => x.length));
      if (L.length > 2 || w > 42) add('width', c, 1, 'Subtitle is too wide or has too many lines', `Lines: ${L.length}. Longest: ${w} characters. ${q(t)}`, 'Split into at most 2 lines of 42 characters or fewer.');
      if (n && t.length > 6 && t.toLowerCase() === flat(n).toLowerCase()) add('dupe', { s: c.s, e: n.e }, 1, 'Subtitle is repeated', `Two cues in a row say ${q(t)}.`, 'If it is said only once, delete one.');
    });
    return out;
  }

  function language(cues, cast) {
    const out = [], add = (rule, c, sev, title, proof, fix, impact) => out.push({ rule, s: c.s, e: c.e, sev, cat: 'Dialogue', title, proof, impact, fix });
    const names = cast.map(p => p.name.trim()).filter(Boolean), parts = [...new Set(names.flatMap(n => n.split(/\s+/)))].filter(n => n.length > 3);
    for (const c of cues) {
      const t = flat(c); if (!t) continue;
      if (/[\u3400-\u9fff\u3040-\u30ff\uac00-\ud7af]/.test(t)) add('cjk', c, 3, 'Leftover Chinese or other foreign script', q(t), 'Translate and replace the leftover text.', 'The episode looks unfinished.');
      if (/\uFFFD|Ã.|â€/.test(t)) add('mojibake', c, 2, 'Broken characters', q(t), 'Export the SRT again as UTF-8.', 'The line cannot be read properly.');
      if (/\b(TODO|TBD|XXX|lorem ipsum)\b|\[(insert|name|pangalan)[^\]]*\]/i.test(t)) add('todo', c, 3, 'Leftover placeholder', q(t), 'Replace it with the real line.', 'The episode looks unfinished.');
      const w = t.toLowerCase().match(/[a-zñ']+/g) || [];
      const en = w.filter(x => /^(the|is|are|was|were|and|of|to|that|this|with|you|your|have|has|for|what|my|he|she|they|it|i)$/.test(x)).length;
      if (w.length > 3 && en >= 2 && en / w.length > .25 && !has(t, "ang|mga|sa|na|ako|ko|ka|mo|siya|niya|ba|po|hindi|ay|si|ni|yung|'yung|lang|pa")) add('english', c, 1, 'The whole line is in English', q(t), 'Translate it if this was not intended. Ignore it if the character really talks this way.', 'It may have been missed in translation.');
      let m = t.match(/\b(ang ang|ng ng|sa sa|ko ko|mo mo|si si|ay ay|mga mga)\b/i);
      if (m) add('double', c, 1, 'Doubled word', `${q(m[0])} in ${q(t)}`, 'Delete one.', 'It reads as a spelling mistake.');
      m = t.match(/\b(nag|mag|naka|maka|ipag|nakipag|makipag) (\p{Ll}{3,})/iu);
      if (m) add('prefix', c, 1, 'Prefix is separated from its word', `${q(m[0])} in ${q(t)}`, `Join them, with a hyphen before a vowel: ${q(m[1] + (/^[aeiou]/i.test(m[2]) ? '-' : '') + m[2])}`, 'It reads as a spelling mistake.');
      m = t.match(/\bng (hindi|biglaan|bigla|walang|maayos|mabuti|mabilis|dahan-dahan|tuluyan)\b/i);
      if (m) add('nang', c, 1, 'Should probably be “nang”, not “ng”', `${q(m[0])} in ${q(t)}`, `Use ${q('nang ' + m[1])} if it describes how something is done.`, 'It reads as a spelling mistake.');
      for (const x of new Set(t.match(/\p{Lu}\p{Ll}{3,}/gu) || [])) { const lo = x.toLowerCase(); if (parts.some(n => n.toLowerCase() === lo)) continue; const start = /(^|[.!?…]\s*["']?)$/.test(t.slice(0, t.indexOf(x))), near = parts.find(n => dist(n.toLowerCase(), lo) === 1 && (!start || n[0].toLowerCase() === lo[0])); if (near) add('spell', c, 2, `“${near}” may be misspelled`, `Written as ${q(x)} in ${q(t)}`, `Change to ${q(near)} if this is the same person.`, 'Viewers will think it is a different character.') }
      for (const p of cast) {
        const first = p.name.trim().split(/\s+/)[0]; if (!first || !p.sex) continue;
        const wrong = p.sex === 'B' ? 'kuya|mang|tito|lolo|tatay|sir|mister|mr\\.?|don|ginoong' : "ate|aling|tita|lola|nanay|ma'am|mam|mrs\\.?|ms\\.?|miss|donya|ginang";
        m = t.match(new RegExp(`(?<!\\p{L})(${wrong}) ${reEsc(first)}(?!\\p{L})`, 'iu'));
        if (m) add('title:' + first, c, 3, `Wrong form of address for ${first}`, `${q(m[0])} in ${q(t)}, but ${first} is ${p.sex === 'B' ? 'female' : 'male'}.`, 'Correct it in both the voice and the subtitle.', 'Viewers will be confused about who is being addressed.');
      }
      const sp = cast.find(p => c.who && p.name.toLowerCase().split(/\s+/)[0] === c.who.toLowerCase().split(/\s+/)[0]);
      if (sp && sp.sex) {
        const bad = sp.sex === 'L' ? 'mag-?ina' : 'mag-?ama', good = sp.sex === 'L' ? 'mag-ama' : 'mag-ina';
        m = t.match(new RegExp(`(?:naming|aming|kaming|kami[^.!?]{0,12})\\s*${bad}(?!\\p{L})`, 'iu'));
        if (m) add('magina', c, 3, sp.sex === 'L' ? 'Should be “mag-ama” (father and child), but says “mag-ina”' : 'Should be “mag-ina” (mother and child), but says “mag-ama”', `${sp.name} (${sp.sex === 'L' ? 'male' : 'female'}) is speaking: ${q(t)}`, `Change to ${q(good)}. Redo the voice and correct the subtitle.`, 'Viewers will get the family relationship wrong.');
      }
    }
    return out;
  }

  // Pairs Filipino and English cues that overlap in time. Split lines end up in one group.
  function pair(fil, en) {
    const g = [], all = [...fil.map(c => ({ c, k: 'f' })), ...en.map(c => ({ c, k: 'en' }))].sort((a, b) => a.c.s - b.c.s);
    for (const x of all) {
      const l = g.at(-1), len = l ? Math.min(x.c.e - x.c.s, l.e - l.s) : 0;
      if (l && l.e - x.c.s > .4 * len) { l[x.k].push(x.c); l.e = Math.max(l.e, x.c.e) }
      else { const n = { s: x.c.s, e: x.c.e, f: [], en: [] }; n[x.k].push(x.c); g.push(n) }
    }
    return g;
  }
  const REL = [
    ['mother', 'mother|mom|mommy|mama', 'ina|nanay|nay|inay|mama|mommy|mom|ermat|mag-ina', 'ama|tatay|itay|papa|daddy|dad'],
    ['father', 'father|dad|daddy|papa', 'ama|tatay|tay|itay|papa|daddy|dad|erpat|mag-ama', 'ina|nanay|inay|mama|mommy|mom'],
    ['grandmother', 'grandmother|grandma', 'lola', 'lolo'], ['grandfather', 'grandfather|grandpa', 'lolo', 'lola'],
    ['aunt', 'aunt|auntie', 'tita|tiya|tiyahin|auntie', 'tito|tiyo|tiyuhin'], ['uncle', 'uncle', 'tito|tiyo|tiyuhin|uncle', 'tita|tiya|tiyahin'],
    ['ex-spouse', 'ex-wife|ex-husband', 'dating asawa|ex|ex-wife|ex-husband|ex-asawa|dati kong asawa|dati niyang asawa', '']];
  function compare(fil, en, cast) {
    const out = [], names = cast.map(p => p.name.trim().split(/\s+/)[0]).filter(n => n.length > 1);
    for (const g of pair(fil, en)) {
      if (!g.f.length || !g.en.length) continue;
      const F = g.f.map(flat).join(' '), E = g.en.map(flat).join(' '), proof = `Filipino: ${q(F)}\nEnglish: ${q(E)}`;
      const add = (rule, sev, title, fix, impact) => out.push({ rule, s: g.f[0].s, e: g.f.at(-1).e, sev, cat: 'Translation', title, proof, fix, impact });
      if (F.toLowerCase() === E.toLowerCase()) { if (F.split(' ').length > 3) add('same', 2, 'Line was not translated', 'Translate to Filipino or Taglish.', 'The dialogue was left in English.'); continue }
      const eNeg = has(E, "not|no|never|nothing|nobody|none|cannot|without|neither|nor") || /n't\b/i.test(E), fNeg = has(F, "hindi|hinding-hindi|di|huwag|wag|wala|ayaw|ayoko|ni|never|no|not|nothing");
      if (eNeg && !fNeg) add('neg', 3, 'Missing negation (“hindi”), so the meaning is reversed', 'Put back “hindi”, “huwag” or “wala” in the voice and subtitle.', 'The character says the opposite of the script.');
      if (!eNeg && has(F.replace(/\b(hindi|di) ?(ba|lang|na lang)\b|\b(huwag|'?wag) (ka|kang|kayong|po kayong|mo nang) mag-alala/gi, ''), 'hindi|huwag|wag') && !/\b(refuse|fail|stop|hardly|only|just|unless|un\w+|im\w+|in\w+able|deny|hate|lack)\w*/i.test(E)) add('neg2', 2, 'Has a “hindi” that is not in the English', 'Listen again and check which one matches the script.', 'The meaning may be reversed.');
      const eI = has(E, 'I|me|my|mine|we|us|our'), eU = has(E, 'you|your|yours'), f1 = has(F, 'ako|ko|akin|sakin|kami|namin|amin|tayo|natin|atin|kita'), f2 = has(F, 'ikaw|ka|mo|iyo|yo|kayo|ninyo|niyo|nyo|inyo');
      if (eI && !eU && f2 && !f1) add('person', 3, 'Should be “I” (ako), but says “you” (ikaw)', 'Correct who is being referred to, in the voice and subtitle.', 'The speaker’s own action or feeling is pinned on the listener.');
      if (eU && !eI && f1 && !f2 && !has(F, 'kita')) add('person', 3, 'Should be “you” (ikaw), but says “I” (ako)', 'Correct who is being referred to, in the voice and subtitle.', 'It changes who did it or felt it.');
      const eN = names.filter(n => has(E, reEsc(n))), fN = names.filter(n => has(F, reEsc(n))), typo = n => n.length > 3 && (F.match(/\p{Lu}\p{Ll}{2,}/gu) || []).some(x => dist(x.toLowerCase(), n.toLowerCase()) === 1), miss = eN.filter(n => !fN.includes(n) && !typo(n)), extra = fN.filter(n => !eN.includes(n));
      if (miss.length && extra.length) add('name', 3, `Wrong person: ${extra.join(', ')} instead of ${miss.join(', ')}`, `Change to ${q(miss.join(', '))}, and check that the right person is in the scene.`, 'The story points to the wrong person.');
      else if (miss.length) add('name', 1, `${miss.join(', ')} is not mentioned`, 'Check that it is still clear who is meant.', 'Viewers may not know who is being talked about.');
      for (const [label, e, ok, bad] of REL) if (has(E, e) && !has(F, ok) && bad && has(F, bad)) add('rel:' + label, 3, `Should say “${label}”, but names a different relative`, `Correct the word. It should refer to the ${label}.`, 'Viewers will get the family relationship wrong.');
        else if (!bad && has(E, e) && !has(F, ok)) add('rel:' + label, 2, 'Not clear that this is an ex-spouse', 'Add “dating asawa” or “ex”.', 'Viewers will think they are still married.');
      const num = s => (s.replace(/(\d)[, ](?=\d{3}\b)/g, '$1').match(/\d+(?:\.\d+)?/g) || []).sort().join(' '); const a = num(F), b = num(E);
      if (a && b && a !== b) add('num', 2, 'Numbers do not match', `Match the script: ${b.replace(/ /g, ', ')} in English, ${a.replace(/ /g, ', ')} in Filipino.`, 'Amounts, ages or dates in the story may contradict each other.');
    }
    return out;
  }

  // ---------- Lips against the voice ----------
  // recs: one per 80 ms and face, with SyncNet distance at 25 lags (d) and distance to silence (q).
  // Limits were measured on real footage: matching speech stays under about 9.5, wrong speech over about 11.
  function lips(recs, speech, cues) {
    const out = [], W = 20, shots = {}, slots = [], add = (rule, s, e, sev, title, proof, impact, fix) => out.push({ rule, s, e, sev, cat: 'Lip sync', title, proof, impact, fix, group: 'lips' });
    const talk = (a, b) => speech.reduce((n, [s, e]) => n + Math.max(0, Math.min(b, e) - Math.max(a, s)), 0) / (b - a);
    for (const x of recs) ((shots[x.shot] ??= {})[x.id] ??= []).push(x);
    for (const [shot, F] of Object.entries(shots)) {
      const by = {};
      for (const [id, R] of Object.entries(F)) for (let i = 0; i + W <= R.length; i += 5) {
        const w = R.slice(i, i + W); if (w[W - 1].t - w[0].t > 2) continue; const m = w[0].d.map((_, k) => w.reduce((a, x) => a + x.d[k], 0) / W), lo = Math.min(...m), conf = [...m].sort((a, b) => a - b)[12] - lo, lag = (m.indexOf(lo) - 12) * 40, q = w.reduce((a, x) => a + x.q, 0) / W, side = w.filter(x => x.side).length > W * .4;
        const kind = side ? 'unsure' : lo <= 8.5 && conf >= 1.5 || lo <= 9.5 && conf >= 2.5 ? 'match' : lo >= 11 && conf < 4 ? 'off' : 'unsure'; (by[Math.round(w[0].t / .4)] ??= []).push({ id, kind, lo, conf, lag, q, h: w[0].h, side, a: w[0].t, b: w[W - 1].t + .2 });
      }
      for (const k of Object.keys(by).map(Number).sort((a, b) => a - b)) {
        const L = by[k], a = Math.min(...L.map(x => x.a)), b = Math.max(...L.map(x => x.b)), v = talk(a, b), hit = L.filter(x => x.kind === 'match').sort((x, y) => x.lo - y.lo)[0], S = { shot, a, b, n: L.length, kind: 'unsure' };
        if (v >= .8) { if (hit) Object.assign(S, { kind: Math.abs(hit.lag) >= 200 && hit.conf >= 4 ? 'lag' : 'match', id: hit.id, lag: hit.lag }); else if (L.every(x => x.kind === 'off')) { const f = L.sort((x, y) => y.h - x.h)[0]; Object.assign(S, { kind: L.some(x => x.q >= 12) ? 'wrong' : 'shut', lo: f.lo }) } }
        else if (v <= .05) S.kind = L.some(x => !x.side && x.q >= 13) ? 'mute' : 'quiet'; else S.kind = 'edge'; slots.push(S);
      }
    }
    const line = (a, b) => { const c = cues.filter(c => Math.min(c.e, b) - Math.max(c.s, a) > .3).map(flat).join(' '); return c ? `\nLine: ${q(c)}` : '' }, spoken = slots.filter(s => /match|lag|wrong|shut/.test(s.kind)), good = slots.filter(s => /match|lag/.test(s.kind));
    const lags = good.map(s => s.lag).sort((a, b) => a - b), mid = lags[lags.length >> 1] || 0, all = good.length > 5 && Math.abs(mid) >= 200, dir = l => l > 0 ? 'after' : 'before', FIX = 'Play this part at 0.5× and watch the mouth.';
    if (all) add('lagall', 0, 3, 3, `Voice is ${dir(mid) === 'after' ? 'late' : 'early'} through the whole episode`, `The voice comes about ${(Math.abs(mid) / 1000).toFixed(2)} seconds ${dir(mid)} the lips.`, 'Every line looks dubbed.', `Move the voice track ${(Math.abs(mid) / 1000).toFixed(2)} seconds ${mid > 0 ? 'earlier' : 'later'}, then check again.`);
    const runs = []; for (const s of slots) { if (/unsure|edge/.test(s.kind)) continue; const l = runs.at(-1); if (l && l.kind === s.kind && l.shot === s.shot && s.a - l.last < 1.3) { l.b = s.b; l.last = s.a; l.n++; if (s.lag) l.lags.push(s.lag); l.faces = Math.max(l.faces, s.n) } else runs.push({ ...s, last: s.a, n: 1, faces: s.n, lags: s.lag ? [s.lag] : [] }) }
    for (const x of runs) {
      const near = runs.some(y => y.shot === x.shot && /match/.test(y.kind)), secs = (x.b - x.a).toFixed(1), who = x.faces > 1 ? `none of the ${x.faces} visible faces` : 'the visible face';
      if (x.kind === 'wrong' && (x.n > 1 || !near)) add('wrong', x.a, x.b, x.n > 1 ? 2 : 1, near ? 'Lips stop matching the voice partway' : 'Lips do not match the voice', `For ${secs} seconds ${x.faces > 1 ? who + ' moves' : who + ' does not move'} in time with the voice.${line(x.a, x.b)}`, 'The character looks dubbed, or the wrong person is moving their mouth.', FIX + ' If the speaker is on screen, redo the lip sync for this line. If the speaker is off screen, mark it Not an issue.');
      if (x.kind === 'shut' && x.n > 1) add('shut', x.a, x.b, near ? 2 : 1, near ? 'Mouth closes before the line ends' : 'Voice plays but no visible mouth is moving', `A voice is heard for ${secs} seconds while ${x.faces > 1 ? 'the visible mouths stay' : 'the visible mouth stays'} still.${line(x.a, x.b)}`, 'Viewers may not know who is talking.', FIX + ' If this person should be speaking, redo the lip sync. If it is a reaction shot, narration or a thought, mark it Not an issue.');
      if (x.kind === 'lag' && !all && x.n > 1) { const l = x.lags.sort((a, b) => a - b)[x.lags.length >> 1]; add('lag', x.a, x.b, 2, `Voice is ${l > 0 ? 'late' : 'early'} by ${(Math.abs(l) / 1000).toFixed(2)} seconds`, `The lips match, but the voice comes ${dir(l)} them.${line(x.a, x.b)}`, 'The line looks out of sync.', `Move this line ${(Math.abs(l) / 1000).toFixed(2)} seconds ${l > 0 ? 'earlier' : 'later'}, then check again.`) }
      if (x.kind === 'mute' && x.n > 1) add('mute', x.a, x.b, 1, 'Mouth moves but no voice is heard', `A visible mouth keeps moving for ${secs} seconds with no speech in the sound.`, 'It looks like a line is missing.', FIX + ' Add the missing voice or replace the shot. Ignore it if the person is eating, laughing or crying.');
    }
    for (const c of cues) { const H = good.filter(s => s.kind === 'match' && s.a >= c.s - .2 && s.b <= c.e + .2); const i = H.findIndex((s, k) => k && s.shot === H[k - 1].shot && s.id !== H[k - 1].id); if (i > 0) add('switch', c.s, c.e, 1, 'One line is spoken by two mouths', `The first part matches one face and the rest matches another.${line(c.s, c.e)}`, 'The line seems to jump to another person.', FIX + ' If the subtitle holds two speakers, split it. If not, redo the lip sync on one person.') }
    const len = L => { let t = 0, e = -1; for (const s of [...L].sort((a, b) => a.a - b.a)) { t += Math.max(0, s.b - Math.max(e, s.a)); e = Math.max(e, s.b) } return Math.round(t) };
    return { issues: out, checked: len(spoken), good: len(good), speech: Math.round(speech.reduce((n, [s, e]) => n + e - s, 0)) };
  }

  // ---------- Heard speech against the subtitle ----------
  const toks = t => (norm(t).toLowerCase().match(/[\p{L}\p{N}]+(?:[-'][\p{L}\p{N}]+)*/gu) || []).map(w => w.replace(/^'|'$/g, ''));
  // Spelling differences that sound the same should not count against a match.
  const sound = w => w.replace(/[-']/g, '').replace(/iy/g, 'y').replace(/uw/g, 'w').replace(/[ou]/g, 'u').replace(/[ei]/g, 'i').replace(/ph/g, 'f').replace(/c|q/g, 'k').replace(/(.)\1+/g, '$1');
  function lev(a, b) { let p = [...Array(b.length + 1).keys()]; for (let i = 1; i <= a.length; i++) { const c = [i]; for (let j = 1; j <= b.length; j++) c[j] = Math.min(p[j] + 1, c[j - 1] + 1, p[j - 1] + (a[i - 1] !== b[j - 1])); p = c } return p[b.length] }
  const same = (a, b) => a === b ? 1 : 1 - lev(a, b) / Math.max(a.length, b.length);
  const spread = segs => segs.flatMap(g => { const w = toks(g.text), d = (g.e - g.s) / (w.length || 1); return w.map((x, i) => ({ w: x, k: sound(x), t: g.s + d * (i + .5) })) });
  // Global word alignment. Returns the heard words that belong to each cue, and the ones that belong to none.
  function align(cues, segs) {
    const A = cues.flatMap((c, n) => { const w = toks(c.text), d = (c.e - c.s) / (w.length || 1); return w.map((x, i) => ({ k: sound(x), n, t: c.s + d * (i + .5) })) }), B = spread(segs), M = A.length, N = B.length;
    const H = Array.from({ length: M + 1 }, () => new Float32Array(N + 1)), sc = (a, b) => { if (Math.abs(a.t - b.t) > 6) return -3; const s = same(a.k, b.k); return s >= .6 ? 3 * s : -1.2 };
    for (let i = 1; i <= M; i++) H[i][0] = -i * .6; for (let j = 1; j <= N; j++) H[0][j] = -j * .6;
    for (let i = 1; i <= M; i++) for (let j = 1; j <= N; j++) H[i][j] = Math.max(H[i - 1][j - 1] + sc(A[i - 1], B[j - 1]), H[i - 1][j] - .6, H[i][j - 1] - .6);
    const hit = cues.map(() => 0), own = Array(N).fill(-1);
    for (let i = M, j = N; i && j;) { const v = sc(A[i - 1], B[j - 1]); if (Math.abs(H[i][j] - H[i - 1][j - 1] - v) < 1e-3) { i--; j--; if (v > 0) { hit[A[i].n]++; own[j] = A[i].n } } else if (Math.abs(H[i][j] - H[i - 1][j] + .6) < 1e-3) i--; else j-- }
    const got = own.slice(); for (let j = 0; j < N; j++) if (own[j] < 0) {
      let a = j, b = j; while (a >= 0 && own[a] < 0) a--; while (b < N && own[b] < 0) b++;
      const L = a >= 0 ? own[a] : -1, R = b < N ? own[b] : -1; got[j] = L >= 0 && L === R ? L : cues.findIndex(c => B[j].t >= c.s - .3 && B[j].t <= c.e + .3);
      if (got[j] < 0 && b - a <= 3) got[j] = R >= 0 && B[b].t - B[j].t < 1.5 ? R : L >= 0 && B[j].t - B[a].t < 1.5 ? L : -1; // one or two stray words at the edge of a line
    }
    return { hit, len: cues.map(c => toks(c.text).length), words: cues.map((_, n) => B.filter((b, j) => got[j] === n)), extra: B.filter((b, j) => got[j] < 0) };
  }
  const JUNK = /^(thank(s| you)( so much)?( for watching)?|salamat( po)?( sa (inyong )?(panonood|pakikinig))?|(please )?(like and )?subscribe.*|you|bye|music|musika)$/i;
  // Speech models invent text over music: drop stock phrases and loops.
  function tidyHeard(segs) {
    // The model times whole passages, so long ones are divided at punctuation, by length.
    const cut = segs.flatMap(g => { const P = String(g.text).match(/[^.?!,;]+[.?!,;]*["”]?/g) || [String(g.text)], L = []; for (const p of P) { const l = L.at(-1); if (l && (!/[.?!]["”]?$/.test(l.trim()) || toks(p).length < 2) && (l + p).length < 60) L[L.length - 1] += p; else L.push(p) } const n = L.reduce((a, x) => a + x.length, 0); let t = g.s; return L.map(x => { const s = t; t += (g.e - g.s) * x.length / n; return { s, e: t, text: x } }) });
    return cut.map(g => ({ s: +g.s.toFixed(2), e: +Math.max(g.e, g.s + .2).toFixed(2), text: norm(String(g.text)).replace(/\s+/g, ' ').trim(), who: '' })).filter(g => { const w = toks(g.text); return w.length && !JUNK.test(w.join(' ')) && !/^[\[(].*[\])]$/.test(g.text) && !(w.length > 7 && new Set(w).size / w.length < .35) });
  }
  function heard(cues, segs, cast) {
    const out = [], add = (rule, c, sev, title, proof, fix, impact) => out.push({ rule, s: c.s, e: c.e, sev, cat: 'Voice and sound', title, proof, impact, fix, group: 'heard' });
    if (!segs.length || !cues.length) return out;
    const R = align(cues, segs), names = cast.map(p => p.name.trim().split(/\s+/)[0]).filter(n => n.length > 2);
    const LISTEN = 'Play this part and listen. If the voice is wrong, redo it. If the subtitle is wrong, correct it. If only the speech reader misheard, mark it Not an issue.';
    cues.forEach((c, n) => {
      if (R.len[n] < 1) return; const t = flat(c), W = R.words[n], h = W.map(x => x.w).join(' '), ratio = R.hit[n] / R.len[n], proof = `Subtitle: ${q(t)}\nHeard: ${h ? q(h) : 'no matching words'}`;
      if (!W.length) { if (R.len[n] > 2) add('unheard', c, 1, 'Subtitle line was not heard', proof, LISTEN, 'The voice line may be missing, or music may be covering it.'); return }
      if (ratio < .35 && R.len[n] > 2) return add('differs', c, 2, 'Voice does not match the subtitle', proof, LISTEN, 'Viewers hear one thing and read another.');
      if (ratio < .5) return;
      const F = 'hindi|hinding-hindi|di|huwag|wag|wala|ayaw|ayoko', a = has(t, F), b = has(h, F), diff = [];
      if (a !== b) diff.push(a ? 'the subtitle has a negation (“hindi”, “wala”) that was not heard' : 'a negation (“hindi”, “wala”) was heard that is not in the subtitle');
      if ((has(t, 'mag-?ina') && has(h, 'mag-?ama')) || (has(t, 'mag-?ama') && has(h, 'mag-?ina'))) diff.push('“mag-ina” and “mag-ama” are swapped');
      const me = 'ako|ko|akin', you = 'ikaw|ka|mo|iyo'; if ((has(t, me) && !has(t, you) && has(h, you) && !has(h, me)) || (has(t, you) && !has(t, me) && has(h, me) && !has(h, you))) diff.push('“I” and “you” are swapped');
      const near = (nm, ws) => ws.some(w => same(sound(w), sound(nm.toLowerCase())) >= .6), tw = toks(t), hw = W.map(x => x.w), tn = names.filter(x => near(x, tw)), hn = names.filter(x => near(x, hw)), gone = tn.filter(x => !hn.includes(x)), other = hn.filter(x => !tn.includes(x));
      if (gone.length && other.length) diff.push(`the subtitle says ${gone.join(', ')}, but ${other.join(', ')} was heard`);
      if (diff.length) add('key', c, 2, 'A key word may differ between voice and subtitle', proof + '\nDifference: ' + diff.join('; ') + '.', LISTEN, 'This word changes the meaning of the line.');
    });
    let run = []; const end = () => { if (run.length > 2) add('nosub', { s: Math.max(0, run[0].t - .3), e: run.at(-1).t + .4 }, run.length > 4 ? 2 : 1, 'Speech with no subtitle', `Heard: ${q(run.map(x => x.w).join(' '))}`, 'Listen, then add the missing subtitle. Ignore it if this is only background sound or a song.', 'Viewers watching on mute will miss this line.'); run = [] };
    for (const w of R.extra) { if (run.length && w.t - run.at(-1).t > 1.5) end(); run.push(w) } end();
    return out;
  }
  const text = (fil, en, cast, dur) => [...timing(fil, dur), ...language(fil, cast), ...(en.length ? compare(fil, en, cast) : [])].map(x => ({ ...x, group: 'text' }));
  return { parse, text, ts, flat, pair, heard, align, tidyHeard, lips };
})();
if (typeof module !== 'undefined') module.exports = Rules;
