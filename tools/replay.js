#!/usr/bin/env node
// Repassa um log de diagnóstico (Documentos/Overlay iRacing/logs/*.jsonl.gz) pelo mesmo código do overlay
// e aponta o que parece errado: ordem pulando, bandeira azul, spotter, voltas do lap log, bandeirada.
// Uso: node tools/replay.js <arquivo.jsonl.gz> [--every 1]
const fs = require('fs');
const zlib = require('zlib');
const { StateBuilder } = require('../src/shared/state');

const file = process.argv[2];
if (!file) { console.error('uso: node tools/replay.js <log.jsonl.gz>'); process.exit(1); }
const lines = zlib.gunzipSync(fs.readFileSync(file), { finishFlush: zlib.constants.Z_SYNC_FLUSH }).toString('utf8').split('\n');

const b = new StateBuilder();
const tel = {}; let ses = null;
const fmt = (x) => (x > 0 ? `${Math.floor(x / 60)}:${(x % 60).toFixed(3).padStart(6, '0')}` : 'sem tempo');
let prevOrder = null; let prevBlueRaw = false; let prevBlue = false; let prevLaps = 0; let prevSide = ''; let prevRawSide = '';
let prevSess = null; let prevState = null; let prevWarn = null;
const out = [];
const name = (st, idx) => { const c = (st.classes || []).flatMap((x) => x.drivers).find((d) => d.idx === idx); return c ? c.name : `#${idx}`; };

for (const ln of lines) {
  if (!ln.trim()) continue;
  let r; try { r = JSON.parse(ln); } catch (e) { continue; }
  if (r.s) { ses = r.s; continue; }
  Object.assign(tel, r.v);
  if (!ses) continue;
  const st = b.build(tel, ses, { nowMs: r.t });
  const T = (tel.SessionTime || 0).toFixed(1).padStart(7);
  const sess = `${tel.SessionNum}`;
  if (sess !== prevSess) { out.push(`${T}  == sessão ${sess} (${(st.session || {}).type || '?'})`); prevSess = sess; prevOrder = null; prevLaps = 0; }
  if (tel.SessionState !== prevState) { out.push(`${T}  SessionState ${prevState} -> ${tel.SessionState}`); prevState = tel.SessionState; }
  // ordem da sua classe
  const cls = (st.classes || []).find((c) => c.id === st.playerClassId);
  if (cls) {
    const ord = cls.drivers.map((d) => d.idx);
    const me = cls.drivers.find((d) => d.isPlayer);
    if (prevOrder) {
      for (const d of cls.drivers) {
        const before = prevOrder.indexOf(d.idx); const now = ord.indexOf(d.idx);
        if (before >= 0 && Math.abs(before - now) >= 2) out.push(`${T}  pulo na classificação: ${d.name} P${before + 1} -> P${now + 1}`);
      }
      const pb = prevOrder.indexOf(me && me.idx); const pn = ord.indexOf(me && me.idx);
      if (me && pb !== pn) out.push(`${T}  você P${pb + 1} -> P${pn + 1}${me.finished ? ' (já terminou)' : ''}`);
    }
    prevOrder = ord;
  }
  // bandeira azul (o que o iRacing manda x o que o overlay mostra)
  const blueRaw = !!(tel.SessionFlags & 0x20);
  const blue = !!(st.flags && (st.flags.list || []).includes('blue'));
  if (blueRaw !== prevBlueRaw || blue !== prevBlue) out.push(`${T}  azul: iRacing=${blueRaw ? 'SIM' : 'não'} overlay=${blue ? 'SIM' : 'não'}`);
  prevBlueRaw = blueRaw; prevBlue = blue;
  // spotter
  const rawSide = { 0: '', 1: '', 2: 'E', 3: 'D', 4: 'ED', 5: 'EE', 6: 'DD' }[tel.CarLeftRight] || '';
  const rd = st.radar || {}; const side = (rd.left ? 'E' : '') + (rd.right ? 'D' : '');
  if (rawSide !== prevRawSide || side !== prevSide) out.push(`${T}  spotter: iRacing=${rawSide || '-'} overlay=${side || '-'}`);
  prevRawSide = rawSide; prevSide = side;
  // lap log
  const L = (st.laps && st.laps.list) || [];
  if (L.length > prevLaps) for (const l of L.slice(prevLaps)) out.push(`${T}  lap log: volta ${l.lap} ${fmt(l.time)}${l.invalid ? ' (inválida)' : ''}`);
  prevLaps = L.length;
  const w = st.warning ? st.warning.kind : null;
  if (w !== prevWarn) { out.push(`${T}  aviso: ${w || '-'}`); prevWarn = w; }
}
console.log(out.join('\n'));
