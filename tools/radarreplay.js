#!/usr/bin/env node
// Linha do tempo do radar num log real: o que o iRacing mandou (spotter + carros perto, em metros)
// x o que o NOSSO radar mostrou naquele momento (gravado no log desde a 0.8.29) x o que o código atual mostraria.
// Uso: node tools/radarreplay.js <log.jsonl.gz>
const fs = require('fs'); const zlib = require('zlib');
const { StateBuilder, parseTrackLengthM } = require('../src/shared/state');
const lines = zlib.gunzipSync(fs.readFileSync(process.argv[2]), { finishFlush: zlib.constants.Z_SYNC_FLUSH }).toString('utf8').split('\n');
const b = new StateBuilder(); const tel = {}; let ses = null; let prevKey = ''; let n = 0;
const SIDE = { 0: '-', 1: '-', 2: 'E', 3: 'D', 4: 'E+D', 5: 'EE', 6: 'DD' };
const f = (x) => (x === null || x === undefined ? '·' : (x > 0 ? '+' : '') + Number(x).toFixed(1));
for (const ln of lines) {
  if (!ln.trim()) continue; let r; try { r = JSON.parse(ln); } catch (e) { continue; }
  if (r.s) { ses = r.s; continue; }
  Object.assign(tel, r.v); if (!ses) continue;
  const st = b.build(tel, ses, { nowMs: r.t }); const R = st.radar;
  const len = parseTrackLengthM((ses.WeekendInfo || {}).TrackLength);
  const pi = tel.PlayerCarIdx; const pp = (tel.CarIdxLapDistPct || [])[pi];
  const near = [];
  (tel.CarIdxLapDistPct || []).forEach((p, i) => {
    if (i === pi || p < 0 || pp < 0) return; let d = p - pp; if (d > 0.5) d -= 1; if (d < -0.5) d += 1;
    const m = d * len; if (Math.abs(m) <= 12) near.push(`#${i}:${f(m)}m`);
  });
  const rec = r.o && r.o.radar ? `gravado E${r.o.l || 0}${f((r.o.lm || [])[0])} D${r.o.r || 0}${f((r.o.rm || [])[0])}` : 'gravado ?';
  const now = `agora E${R.left}${f(R.leftM[0])} D${R.right}${f(R.rightM[0])}`;
  const key = `${tel.CarLeftRight}|${R.left}|${R.right}|${r.o && r.o.radar ? r.o.radar.l + ',' + r.o.radar.r : ''}`;
  // imprime quando muda alguma coisa e, enquanto tem carro do lado, a cada ~0,2 s
  const busy = tel.CarLeftRight >= 2 || R.left || R.right;
  if (key !== prevKey || (busy && n++ % 6 === 0)) {
    console.log(`${Number(tel.SessionTime).toFixed(2).padStart(8)}  iRacing:${SIDE[tel.CarLeftRight] || '?'}`.padEnd(24) + `${rec.padEnd(26)}${now.padEnd(24)}perto: ${near.join(' ')}`);
    prevKey = key;
  }
}
