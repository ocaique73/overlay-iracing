// Desenha cada overlay com estados de verdade (gerados pelo mesmo StateBuilder do app) pra conferir o visual.
(function () {
  const SB = window.OverlayState.StateBuilder;
  const N = 6; const PLAYER = 2; const L = 4000;
  const names = ['Henrique Dias', 'Sam Turner', 'Player iRacing', 'Max Verhagen', 'Tom Becker', 'Diego Ramos'];
  const session = (type) => ({
    WeekendInfo: { TrackLength: '4.0 km', WeekendOptions: { IncidentLimit: '17' }, TrackPitSpeedLimit: '60.00 kph' },
    DriverInfo: { DriverCarIdx: PLAYER, Drivers: names.map((n, i) => ({ CarIdx: i, UserName: n, CarClassID: 1, CarClassShortName: 'GT3', CarClassColor: '0x33ceff', CarClassRelSpeed: 80, CarClassEstLapTime: 100, IRating: 2000 + i * 100, LicString: 'A 3.0', FlairID: [31, 223, 31, 77, 101, 71][i], CarScreenName: 'Porsche 911 GT3 R' })) },
    SplitTimeInfo: { Sectors: [{ SectorStartPct: 0 }, { SectorStartPct: 0.33 }, { SectorStartPct: 0.66 }] },
    SessionInfo: { Sessions: [{ SessionNum: 0, SessionType: 'Qualify', ResultsPositions: [] }, { SessionNum: 1, SessionType: type, SessionTime: '1200.0000 sec', SessionLaps: 'unlimited', ResultsPositions: [] }] },
  });
  const tel = (o) => Object.assign({ SessionNum: 1, SessionState: 4, SessionFlags: 0x4, PlayerCarIdx: PLAYER, IsOnTrack: 1, PlayerTrackSurface: 3, CarLeftRight: 1,
    CarIdxTrackSurface: Array(N).fill(3), CarIdxOnPitRoad: Array(N).fill(false), CarIdxPosition: Array(N).fill(0), CarIdxClassPosition: Array(N).fill(0),
    CarIdxEstTime: Array(N).fill(0), LapCurrentLapTime: 10, LapLastLapTime: -1, LapCompleted: 0, SessionTimeRemain: 600, Lap: 3, Speed: 50, RPM: 6000, Gear: 4, FuelLevel: 40 }, o);

  // dirige algumas voltas e devolve o estado no momento pedido
  function drive({ type = 'Race', laps, invalid = [], stopAt, extra = () => ({}) }) {
    const b = new SB(); const ses = session(type);
    let T = 1000; let done = 0; let last = -1; let irBest = -1; let st = null;
    for (let Lp = 0; Lp < laps.length; Lp++) {
      const lt = laps[Lp]; const n = Math.round(lt * 30);
      for (let k = 0; k < n; k++) {
        const cur = k / 30; const pct = (cur / lt) % 1; T += 1 / 30;
        if (k === 45 && Lp >= 1) { last = laps[Lp - 1]; if (irBest < 0 || last < irBest) irBest = last; }
        const off = invalid.includes(Lp) && cur > 30 && cur < 31;
        const others = [0.12, 0.08, null, -0.004, -0.05, -0.2].map((d, i) => (i === PLAYER ? pct : (pct + d + 1) % 1));
        st = b.build(tel(Object.assign({ SessionTime: T, LapCurrentLapTime: cur, LapLastLapTime: last, LapCompleted: done, LapBestLapTime: irBest,
          LapDeltaToBestLap: irBest > 0 ? cur - pct * irBest : 0, LapDeltaToBestLap_OK: irBest > 0, PlayerTrackSurface: off ? 0 : 3,
          CarIdxLapDistPct: others, CarIdxLap: others.map((p, i) => done + 1 + (i < 2 && p < pct ? 1 : 0)), CarIdxLapCompleted: others.map((p, i) => done + (i < 2 && p < pct ? 1 : 0)) }, extra(Lp, cur, T))), ses, { nowMs: T * 1000 });
        if (stopAt && stopAt(Lp, cur)) return st;
      }
      done += 1;
    }
    return st;
  }

  const cases = [];
  const add = (title, id, w, h, st, opts = {}) => cases.push({ title, id, w, h, st, opts });

  const race = drive({ laps: [101, 100.6, 100.9], stopAt: (l, c) => l === 2 && c > 60 });
  add('Delta (corrida, meio da volta)', 'delta', 300, 185, race);
  add('Classificação (corrida, bandeiras)', 'standings', 380, 200, race);
  add('Relative', 'relative', 360, 200, race);
  add('Sessão', 'session', 260, 90, race);
  const lapEnd = drive({ laps: [101, 100.6, 100.9], stopAt: (l, c) => l === 2 && c > 2 });
  const qual = drive({ type: 'Qualify', laps: [99, 101, 100.6, 100.9], invalid: [0, 2], stopAt: (l, c) => l === 3 && c > 50 });
  add('Lap log (quali: 1 e 3 inválidas)', 'laplog', 340, 160, qual);
  add('Delta (quali)', 'delta', 300, 185, qual);
  const pen = (stage) => drive({ laps: [101, 101], stopAt: (l, c) => l === 1 && c > 20, extra: (l, c) => (l === 1 ? { SessionFlags: 0x10000, OnPitRoad: stage !== 'go' && c > 10 && (stage !== 'notServed' || c < 15) } : {}) });
  add('Punição: na pista', 'flags', 270, 280, pen('go'));
  add('Punição: no pit lane', 'flags', 270, 280, pen('pit'));
  add('Punição: saiu sem cumprir', 'flags', 270, 280, pen('notServed'));
  const ended = drive({ laps: [101, 101], stopAt: (l, c) => l === 1 && c > 20, extra: (l) => (l === 1 ? { SessionState: 5, SessionTimeRemain: 170 } : {}) });
  add('Sessão encerrada', 'session', 260, 90, drive({ laps: [101, 101], stopAt: (l, c) => l === 1 && c > 20, extra: (l) => (l === 1 ? { SessionState: 6, SessionTimeRemain: -1 } : {}) }));
  add('Sessão no grid (antes da largada)', 'session', 260, 90, drive({ laps: [101], stopAt: (l, c) => c > 5, extra: () => ({ SessionState: 1, SessionTimeRemain: 89 }) }));
  add('Sessão depois da bandeirada (tempo p/ terminar)', 'session', 260, 90, drive({ laps: [101, 101], stopAt: (l, c) => l === 1 && c > 20, extra: (l) => (l === 1 ? { SessionState: 5, SessionTimeRemain: 98 } : {}) }));
  add('Contra o tempo (Time Attack)', 'timetrial', 280, 150, Object.assign({}, race, { timetrial: { active: true, mode: 'attack', bestLap: 105.769, lastLap: 106.2, lastInvalid: false, need: 0, streak: [], curClean: true, curOut: false, resetAgo: 99, done: false, bestAvg: -1, timeLeft: 9800 } }));
  add('Contra o relógio (exemplo)', 'timetrial', 280, 150, Object.assign({}, race, { timetrial: { active: true, need: 4, streak: [81.42, 81.37], curClean: true, curOut: false, resetAgo: 99, done: false, bestAvg: -1, timeLeft: 1471 } }));
  add('Contra o relógio: incidente', 'timetrial', 280, 150, Object.assign({}, race, { timetrial: { active: true, need: 4, streak: [], curClean: false, curOut: false, resetAgo: 1, done: false, bestAvg: -1, timeLeft: 1300 } }));
  add('Contra o relógio: cumprida', 'timetrial', 280, 150, Object.assign({}, race, { timetrial: { active: true, need: 4, streak: [81.4, 81.3, 81.5, 81.2], curClean: true, curOut: false, resetAgo: 99, done: true, bestAvg: 81.35, timeLeft: 900 } }));
  add('Contra o relógio: sem número (auto)', 'timetrial', 280, 150, Object.assign({}, race, { timetrial: { active: true, need: 0, streak: [81.4], curClean: true, curOut: false, resetAgo: 99, done: false, bestAvg: -1, timeLeft: 900 } }));
  add('Classificação: corrida acabou, ainda no carro (aparece)', 'standings', 380, 200, Object.assign({}, race, { raceFinished: true, inCar: true }));
  add('Classificação: corrida acabou, segurou ESC (some)', 'standings', 380, 200, Object.assign({}, race, { raceFinished: true, inCar: false }));
  const rad = (left, right, off) => Object.assign({}, race, { radar: { left, right, ahead: null, behind: null, sideOffset: off, near: true } });
  add('Radar: carro à DIREITA ficando pra trás (−4 m)', 'radar', 180, 200, rad(0, 1, -4));
  add('Radar: carro à DIREITA mais pra frente (+4 m)', 'radar', 180, 200, rad(0, 1, 4));
  add('Radar: carro à ESQUERDA ficando pra trás (−4 m)', 'radar', 180, 200, rad(1, 0, -4));
  add('Radar: carro à ESQUERDA mais pra frente (+4 m)', 'radar', 180, 200, rad(1, 0, 4));
  const rad2 = (o) => Object.assign({}, race, { radar: Object.assign({ left: 0, right: 0, leftM: [], rightM: [], cars: [], near: true }, o) });
  add('Radar: 3 lado a lado (esq. +2 m, dir. −3 m)', 'radar', 180, 200, rad2({ left: 1, right: 1, leftM: [2], rightM: [-3] }));
  add('Radar: carro atrás a 8 m e na frente a 14 m', 'radar', 180, 200, rad2({ behind: -8, ahead: 14 }));
  add('Radar: dois pela esquerda + um atrás', 'radar', 180, 200, rad2({ left: 2, leftM: [1, 4], behind: -11 }));
  add('Radar', 'radar', 180, 200, race);

  // classificação multiclasse com total por categoria e pneus
  const mc = (() => {
    const c1 = JSON.parse(JSON.stringify(race.classes[0]));
    c1.drivers.forEach((d, i) => { d.tire = i === 1 ? 1 : 0; d.tireName = i === 1 ? 'Wet' : 'Dry'; });
    const c2 = JSON.parse(JSON.stringify(c1)); c2.id = 9; c2.name = 'LMP2'; c2.color = '#8a5cff'; c2.drivers = c2.drivers.slice(0, 4).map((d, i) => Object.assign(d, { idx: 20 + i, isPlayer: false, name: ['Ana Costa', 'Leo Park', 'Kai Mori', 'Ivo Brandt'][i] }));
    const c3 = JSON.parse(JSON.stringify(c2)); c3.id = 10; c3.name = 'GT4'; c3.color = '#33ce66'; c3.drivers = c3.drivers.slice(0, 3).map((d, i) => Object.assign(d, { idx: 30 + i }));
    c1.color = '#ffda59';
    return Object.assign({}, race, { multiclass: true, classes: [c2, c1, c3], playerClassId: c1.id });
  })();
  add('Classificação multiclasse (total por categoria + pneus)', 'standings', 400, 300, mc, { tireCmp: true });
  const wx = (w) => Object.assign({}, qual, { weather: Object.assign({ precip: 0, wetness: 1, trend: 0, declaredWet: false, skies: 1, air: 22.4, track: 31.2, windKmh: 10, humidity: 0.5, dynamic: true, startChance: 25, tireTip: null, onWet: false }, w) });
  add('Lap log + clima (seco, chance de chuva)', 'laplog', 300, 184, wx({}));
  add('Lap log + clima (chovendo, pneu seco → aviso)', 'laplog', 300, 204, wx({ precip: 0.42, wetness: 5, trend: 1, skies: 3, tireTip: 'wantWet', air: 17, track: 19 }));
  add('Lap log + clima (secando, de pneu de chuva)', 'laplog', 300, 204, wx({ precip: 0, wetness: 2, trend: -1, skies: 2, tireTip: 'wantDry', onWet: true }));
  const pmState = Object.assign({}, race, {
    fuel: { level: 18.4, max: 100, perLap: 2.46, lapsLeft: 7.5, lapsToGo: 12.6, toFinish: -12.6 },
    pit: Object.assign({}, race.pit, { service: { flags: 0x0f | 0x10, fuel: 18, compound: 0, tires: [{ idx: 0, name: 'Dry' }, { idx: 1, name: 'Wet' }], frAvail: 1, tc: 4 } }),
    pitMenu: { open: true, sel: 2, rows: ['tires', 'fr', 'repair', 'ws', 'fuel', 'fuelNeed'], vals: { fuel: 18, fuelNeed: 16, tires: 1, fr: false, ws: true, tc: 4 }, pending: ['tires'], tcKeys: false },
  });
  const fl = (pen, stage, stall, extra) => Object.assign({}, race, { flags: Object.assign({ list: [], primary: null, penalty: pen, reason: null, stage, served: false, stall: Object.assign({ badPark: 0, repairLeft: 0, optRepairLeft: 0 }, stall || {}) }, extra || {}) });
  add('Punição: indo pro box', 'flags', 420, 110, fl('black', 'go'));
  add('Punição: saiu antes', 'flags', 420, 110, fl('black', 'notServed'));
  add('Reparo: parado, faltando 1:52', 'flags', 420, 110, fl('repair', 'inStall', { repairLeft: 112 }));
  add('Parado fora da vaga', 'flags', 420, 110, fl('black', 'inStall', { badPark: 102 }));
  add('Reparo feito', 'flags', 420, 110, fl(null, null, {}, { served: true, servedKind: 'repair' }));
  // classificação com gap pro líder + diferença pra mim + carros entre nós na pista
  const relState = (() => {
    const st = JSON.parse(JSON.stringify(race)); const L = st.classes[0].drivers;
    const me = L.findIndex((d) => d.isPlayer);
    L.forEach((d, i) => { d.gap = i === 0 ? null : i * 1.7 + (i > me ? 0.4 : 0); d.gapLaps = 0; });
    st.relative = L.map((d, i) => ({ idx: d.idx, rel: (me - i) * 0.03, gap: (me - i) * 1.7, pos: d.pos, name: d.name, classColor: d.classColor, carName: d.carName, isPlayer: d.isPlayer }))
      .concat([{ idx: 90, rel: 0.012, gap: 0.8, pos: 14, name: 'Retardatário Silva', classColor: '#33ce66', carName: 'bmw m4 gt4', lapState: -1 },
        { idx: 91, rel: -0.01, gap: -0.5, pos: 3, name: 'Kai Mori', classColor: '#8a5cff', carName: 'porsche 963', lapState: 1 }]);
    st.isRace = true; return st;
  })();
  add('Classificação: diferença pra mim + carros na pista entre nós', 'standings', 420, 330, relState, { gapMode: 'me', onTrack: true, tireCmp: true });
  add('Classificação: gap pro líder', 'standings', 420, 330, relState, { gapMode: 'leader', tireCmp: true });
  add('Radar estilo barras (vermelho): chegando pela esquerda, quase saindo pela direita', 'radar', 420, 120, Object.assign({}, race, { spot: { left: [-3], right: [3.5], unknown: [], carM: 4.7 } }), { look: 'bars', barW: 6, barColor: 'red' });
  add('Radar estilo barras (laranja): lado a lado', 'radar', 420, 120, Object.assign({}, race, { spot: { left: [0.3], right: [-0.5], unknown: [], carM: 4.7 } }), { look: 'bars', barW: 6, barColor: 'orange' });
  const sepState = (() => { const st = JSON.parse(JSON.stringify(relState)); const L = st.classes[0].drivers; L[0].finished = true; L[2].out = true; st.relative = st.relative.filter((r) => r.idx !== 91); st.relative.find((r) => r.idx === 90).lapState = 1; return st; })();
  add('Classificação: divisão marcada, bandeirada, abandonou (apagado), retardatário com posição vermelha', 'standings', 420, 160, sepState, { gapMode: 'me', onTrack: true, tireCmp: true, opacity: 70 });
  add('Menu de box (setas)', 'pitmenu', 300, 316, pmState, { hotkey: 'Ctrl+Shift+P' });
  const svc = (x) => Object.assign({}, pmState, { pit: Object.assign({}, pmState.pit, { service: Object.assign({}, pmState.pit.service, x) }) });
  add('Menu de box: corrida sem reparo rápido, consertando', 'pitmenu', 300, 316, svc({ frAvail: 0, frLimit: 0, inStall: true, repairLeft: 0, optRepairLeft: 149 }), {});
  add('Quadriculada antes de cruzar a linha', 'flags', 270, 150, Object.assign({}, race, { flags: { list: ['checkered'], primary: 'checkered', toLine: true, penalty: null, stall: {} } }));
  add('Quadriculada antes de cruzar (bandeira ao lado)', 'flags', 270, 150, Object.assign({}, race, { flags: { list: ['checkered'], primary: 'checkered', toLine: true, penalty: null, stall: {} } }), { flagStyle: 'side' });
  add('Quadriculada depois de cruzar', 'flags', 270, 150, Object.assign({}, race, { flags: { list: ['checkered'], primary: 'checkered', toLine: false, penalty: null, stall: {} } }));
  add('Punição limite de incidentes: na pista', 'flags', 270, 150, fl('black', 'go', {}, { need: 'pass', reason: 'incidentLimit' }));
  add('Punição só passar: no pit lane', 'flags', 270, 150, fl('black', 'pitRoad', {}, { need: 'pass', reason: 'incidentLimit' }));
  add('Punição parar: no pit lane', 'flags', 270, 150, fl('black', 'pitRoad', {}, { need: 'stop', reason: 'cutting' }));
  add('Punição tipo desconhecido: na pista', 'flags', 270, 150, fl('black', 'go', {}, { need: null, reason: 'pitSpeeding' }));
  add('Punição tipo desconhecido: no pit lane', 'flags', 270, 150, fl('black', 'pitRoad', {}, { need: null, reason: 'pitSpeeding' }));
  add('Punição parado na vaga', 'flags', 270, 150, fl('black', 'inStall', {}, { need: 'stop', reason: null }));
  add('Punição passou reto e era parar', 'flags', 270, 150, fl('black', 'notServed', {}, { need: 'stop', reason: null }));
  add('Punição saiu antes da hora', 'flags', 270, 150, fl('black', 'notServed', {}, { need: 'stop', stopped: true }));
  add('Punição parou e era só passar', 'flags', 270, 150, fl('black', 'inStall', {}, { need: 'pass' }));
  add('Conserto: obrigatório', 'flags', 420, 110, fl('repair', 'inStall', { inStall: true, repairLeft: 112, optRepairLeft: 149 }));
  add('Conserto: falta o completo (sem bandeira)', 'flags', 420, 110, fl(null, null, { inStall: true, optRepairLeft: 149 }, { served: true, servedKind: 'repair' }));
  add('Conserto: carro 100%', 'flags', 420, 110, fl(null, null, { inStall: true, repairDone: true }));
  add('Menu de box fechado (some)', 'pitmenu', 300, 80, Object.assign({}, pmState, { pitMenu: { open: false, rows: [] } }));

  add('Menu de box fechado mas pronto (invisível)', 'pitmenu', 300, 80, Object.assign({}, pmState, { pitMenu: Object.assign({}, pmState.pitMenu, { open: false }) }));

  const errors = [];
  for (const c of cases) {
    const wrap = document.createElement('div'); wrap.className = 'case';
    wrap.innerHTML = `<b>${c.title}</b>`;
    const box = document.createElement('div'); box.className = 'box'; box.style.width = c.w + 'px'; box.style.height = c.h + 'px';
    document.body.dataset.overlay = c.id;
    const el = document.createElement('div'); box.appendChild(el); wrap.appendChild(box); document.body.appendChild(wrap);
    try {
      window.Overlays[c.id].render(el, c.st, { t: I18N.get('pt'), opts: c.opts, w: c.w, h: c.h, edit: false, now: Date.now() });
      if (!el.innerHTML.trim()) { el.innerHTML = '<div style="color:#ffb3b3;font:700 12px sans-serif;padding:6px">(vazio)</div>'; }
    } catch (e) { errors.push(c.title + ': ' + e.message); el.textContent = 'ERRO: ' + e.message; }
  }
  window.__renderErrors = errors;
  window.__summary = cases.map((c) => `${c.title}: ${c.id === 'delta' ? (c.st.delta.value === null ? 'sem delta' : c.st.delta.value.toFixed(3)) : ''}`);
})();
