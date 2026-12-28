// Simulação de ultrapassagens pra testar o radar sem precisar olhar do lado na pista.
// Cada carro tem a faixa VERDADEIRA (-1 esquerda, 0 sua faixa, +1 direita); o "spotter" é calculado
// igual o do iRacing (carro sobreposto = menos de ~4,6 m pra frente/trás) e o radar tem que acertar.
const { StateBuilder } = require('../src/shared/state');
const L = 4000; const N = 6; const PLAYER = 0; const HZ = 60;
const session = () => ({
  WeekendInfo: { TrackLength: `${L / 1000} km`, WeekendOptions: {} },
  DriverInfo: { DriverCarIdx: PLAYER, Drivers: Array.from({ length: N }, (_, i) => ({ CarIdx: i, UserName: `P${i}`, CarClassID: 1, CarClassEstLapTime: 100 })) },
  SessionInfo: { Sessions: [{ SessionNum: 0, SessionType: 'Race', ResultsPositions: [] }] },
});
const OVERLAP = 4.6;
function spotter(cars) {
  let l = 0; let r = 0;
  for (const c of cars) if (Math.abs(c.m) < OVERLAP) { if (c.lane < 0) l++; else if (c.lane > 0) r++; }
  l = Math.min(2, l); r = Math.min(2, r);
  if (l && r) return 4; if (l === 2) return 5; if (r === 2) return 6; if (l) return 2; if (r) return 3; return 1;
}
// cars: [{ m0, v (m/s relativo a você, + = mais rápido que você), lane, idx }]
function run(name, cars, seconds, opts = {}) {
  const b = new StateBuilder(); const ses = session(); const errs = []; let T = 100; const lag = opts.lag || 0; const hist = []; const onset = {};
  const P0 = opts.startPct !== undefined ? opts.startPct : 0.5;
  for (let k = 0; k < seconds * HZ; k++) {
    const dt = 1 / HZ; T += dt;
    const live = cars.map((c) => ({ ...c, m: c.m0 + c.v * (k * dt), lane: typeof c.lane === 'function' ? c.lane(k * dt) : c.lane }));
    hist.push(spotter(live)); const clr = hist[Math.max(0, hist.length - 1 - Math.round(lag * HZ))];
    const pPct = (P0 + (k * dt * 40) / L) % 1; // você a 40 m/s
    const pct = Array(N).fill(-1); pct[PLAYER] = pPct;
    for (const c of live) pct[c.idx] = ((pPct + c.m / L) % 1 + 1) % 1;
    const tel = { SessionNum: 0, SessionState: opts.state || 4, SessionFlags: 4, PlayerCarIdx: PLAYER, IsOnTrack: 1, PlayerTrackSurface: 3, SessionTime: T,
      CarLeftRight: clr, PaceMode: opts.paceMode !== undefined ? opts.paceMode : 4, CarIdxPaceLine: opts.paceLine || Array(N).fill(-1),
      CarIdxLapDistPct: pct, CarIdxLap: pct.map((p) => (p < 0 ? -1 : 3)), CarIdxLapCompleted: pct.map((p) => (p < 0 ? -1 : 2)),
      CarIdxTrackSurface: pct.map((p) => (p < 0 ? -1 : 3)), CarIdxOnPitRoad: Array(N).fill(false) };
    const st = b.build(tel, ses, { nowMs: T * 1000 }); const r = st.radar;
    if (opts.check) opts.check(r, live, k * dt, errs);
    else {
      // regras gerais: cada lado com carro sobreposto mostra a barra na altura dele; lado sem carro não mostra
      if (k * dt < lag + 0.05) continue;
      for (const side of [-1, 1]) {
        const truth = live.filter((c) => c.lane === side && Math.abs(c.m) < OVERLAP - 0.3).sort((a, b) => Math.abs(a.m) - Math.abs(b.m));
        const shown = side < 0 ? r.leftM : r.rightM; const on = side < 0 ? r.left : r.right;
        const nm = side < 0 ? 'esquerda' : 'direita';
        // com o spotter atrasado, o começo do aviso atrasa junto (o radar não chuta o lado)
        if (truth.length) { onset[side] = onset[side] === undefined ? k * dt : onset[side]; } else onset[side] = undefined;
        if (truth.length && !on && k * dt - onset[side] <= lag + 0.02) continue;
        if (truth.length && !on) errs.push(`${(k * dt).toFixed(2)}s: carro à ${nm} (${truth[0].m.toFixed(1)} m) e o radar não mostrou`);
        if (truth.length && on && Math.abs(shown[0] - truth[0].m) > 0.5) errs.push(`${(k * dt).toFixed(2)}s: à ${nm} o carro está a ${truth[0].m.toFixed(1)} m e a barra em ${shown[0].toFixed(1)} m`);
        const anyNear = live.some((c) => c.lane === side && Math.abs(c.m) < (lag ? 6.1 : OVERLAP + 0.3));
        if (!anyNear && on) errs.push(`${(k * dt).toFixed(2)}s: barra à ${nm} sem carro do lado`);
      }
    }
  }
  return errs;
}
// desenho de verdade (o mesmo código do overlay) pra conferir o que aparece na tela
let R = null;
function renderRadar(radar, w = 180, h = 200) {
  if (!R) {
    const vm = require('vm'); const fs = require('fs'); const path = require('path');
    const c = { console }; c.window = c; vm.createContext(c);
    for (const f of ['i18n.js', 'common.js', 'flair.js', 'overlays.js']) vm.runInContext(fs.readFileSync(path.join(__dirname, '../src/renderer', f), 'utf8'), c);
    R = c.Overlays.radar;
  }
  const el = {}; R.render(el, { radar }, { opts: {}, w, h, edit: false, t: {} });
  const rects = [...el.innerHTML.matchAll(/<rect x="([^"]+)" y="([^"]+)" width="([^"]+)" height="([^"]+)"([^>]*)>/g)].map((m) => ({ x: +m[1], y: +m[2], w: +m[3], h: +m[4], rest: m[5] }));
  const me = rects.find((r) => /fill="#fff"/.test(r.rest));
  const bars = rects.filter((r) => /url\(#r[lr]\)/.test(r.rest)).map((r) => ({ ...r, side: /#rl/.test(r.rest) ? -1 : 1 }));
  const boxes = rects.filter((r) => /#f5c400/.test(r.rest)).map((r) => ({ ...r, side: r.x + r.w / 2 < me.x ? -1 : r.x > me.x + me.w ? 1 : 0 }));
  return { me, bars, boxes };
}
const overlapsY = (a, b) => a.y < b.y + b.h - 0.5 && b.y < a.y + a.h - 0.5;
module.exports = { run, renderRadar, overlapsY };
if (require.main === module) {
  const cases = [
    ['passando pela direita', [{ idx: 1, m0: 15, v: -4, lane: 1 }], 8],
    ['passando pela esquerda', [{ idx: 1, m0: 15, v: -4, lane: -1 }], 8],
    ['sendo passado pela esquerda', [{ idx: 1, m0: -15, v: 4, lane: -1 }], 8],
  ];
  for (const [n, c, s] of cases) { const e = run(n, c, s); console.log(e.length ? `FALHOU ${n}: ${e.slice(0, 3).join(' | ')}` : `OK   ${n}`); }
}
