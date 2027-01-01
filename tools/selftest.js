#!/usr/bin/env node
// Testes de cenários difíceis com telemetria sintética (largada, bandeira azul, spotter, volta inválida, bandeirada).
const { StateBuilder } = require('../src/shared/state');
const N = 6; const PLAYER = 2; const L = 4000; // pista de 4 km
const session = (type) => ({
  WeekendInfo: { TrackLength: `${L / 1000} km`, WeekendOptions: {} },
  DriverInfo: { DriverCarIdx: PLAYER, Drivers: Array.from({ length: N }, (_, i) => ({ CarIdx: i, UserName: `P${i}`, CarClassID: 1, CarClassShortName: 'GT3', CarClassRelSpeed: 80, CarClassEstLapTime: 100, IRating: 2000, LicString: 'A 3.0', FlairID: 31 })) },
  SessionInfo: { Sessions: [{ SessionNum: 0, SessionType: 'Qualify', ResultsPositions: Array.from({ length: N }, (_, i) => ({ CarIdx: i, Position: i + 1, ClassPosition: i })) }, { SessionNum: 1, SessionType: type, ResultsPositions: [] }] },
  QualifyResultsInfo: { Results: Array.from({ length: N }, (_, i) => ({ CarIdx: i, Position: i, ClassPosition: i })) },
});
function tel(o) {
  return Object.assign({ SessionNum: 1, SessionState: 4, SessionFlags: 0x4, PlayerCarIdx: PLAYER, IsOnTrack: 1, PlayerTrackSurface: 3, CarLeftRight: 1,
    CarIdxTrackSurface: Array(N).fill(3), CarIdxOnPitRoad: Array(N).fill(false), CarIdxPosition: Array(N).fill(0), CarIdxClassPosition: Array(N).fill(0),
    CarIdxEstTime: Array(N).fill(0), LapCurrentLapTime: 10, LapLastLapTime: -1, LapCompleted: 0 }, o);
}
let fails = 0;
const check = (name, ok, info = '') => { console.log(`${ok ? 'OK  ' : 'FALHOU'} ${name}${info ? '  ' + info : ''}`); if (!ok) fails++; };
const order = (st) => st.classes[0].drivers.map((d) => d.idx).join(',');

// 1) largada com o grid dos dois lados da linha e o contador do iRacing "adiantado" pros carros atrás da linha
{
  const b = new StateBuilder(); let st;
  // P0 e P1 já passaram a linha (pct 0.01/0.005), P2..P5 atrás (0.997..0.985). iRacing: Lap=1 pra todos (bug: os de trás contam como volta 1 + 0.99)
  const pct0 = [0.010, 0.005, 0.997, 0.993, 0.989, 0.985];
  for (let k = 0; k < 600; k++) {
    const dt = k / 60; const pct = pct0.map((p, i) => (p + dt * (40 - i * 0.1) / L) % 1);
    const lap = pct.map((p, i) => (pct0[i] > 0.5 && p < 0.5 ? 2 : 1));
    st = b.build(tel({ SessionTime: 100 + dt, SessionState: k < 30 ? 3 : 4, SessionFlags: k > 60 ? 0x20 : 0x4, CarIdxLapDistPct: pct, CarIdxLap: lap, CarIdxLapCompleted: lap.map((x) => x - 1) }), session('Race'), { nowMs: k * 16 });
    if (k === 20) check('antes da verde = grid', order(st) === '0,1,2,3,4,5', order(st));
  }
  check('depois da verde, ordem certa mesmo com a volta bugada', order(st) === '0,1,2,3,4,5', order(st));
  check('bandeira azul falsa da largada escondida', !st.flags.list.includes('blue'));
}
// 2) fração vira na linha antes do contador de voltas
{
  const b = new StateBuilder(); let st; let worst = '0,1,2,3,4,5';
  for (let k = 0; k < 1200; k++) {
    const dt = k / 60; const pct = Array.from({ length: N }, (_, i) => (0.9 - i * 0.004 + dt * 40 / L) % 1);
    const lap = pct.map((p, i) => (p < 0.5 ? (p < 0.003 ? 5 : 6) : 5)); // 1 quadro atrasado
    st = b.build(tel({ SessionTime: 500 + dt, CarIdxLapDistPct: pct, CarIdxLap: lap, CarIdxLapCompleted: lap.map((x) => x - 1) }), session('Race'), { nowMs: k * 16 });
    if (k > 30 && order(st) !== '0,1,2,3,4,5') worst = order(st);
  }
  check('linha de chegada não embaralha a ordem', worst === '0,1,2,3,4,5', worst);
}
// 3) spotter do iRacing atrasado: carro já 10 m atrás, iRacing ainda diz "carro à esquerda"
{
  const b = new StateBuilder();
  const base = { SessionTime: 900, CarIdxLap: Array(N).fill(3), CarIdxLapCompleted: Array(N).fill(2), CarLeftRight: 2 };
  let pct = [0.30, 0.31, 0.5, 0.5 - 10 / L, 0.70, 0.80];
  let st = b.build(tel({ ...base, CarIdxLapDistPct: pct }), session('Race'), { nowMs: 0 });
  check('spotter limpa quando o carro já passou', !st.radar.left, `left=${st.radar.left}`);
  pct = [0.30, 0.31, 0.5, 0.5 - 2 / L, 0.70, 0.80];
  st = b.build(tel({ ...base, SessionTime: 900.1, CarIdxLapDistPct: pct }), session('Race'), { nowMs: 100 });
  check('spotter continua quando o carro está do lado', st.radar.left === 1);
}
// 4) volta inválida no quali: aviso por 5 s
{
  const b = new StateBuilder(); let st; const seen = [];
  for (let k = 0; k < 60 * 12; k++) {
    const dt = k / 60;
    st = b.build(tel({ SessionNum: 0, SessionTime: 50 + dt, PlayerTrackSurface: dt > 1 && dt < 1.5 ? 0 : 3, CarIdxLapDistPct: Array.from({ length: N }, (_, i) => 0.1 * i + dt / 100), CarIdxLap: Array(N).fill(2), CarIdxLapCompleted: Array(N).fill(1), LapCompleted: 1 }), session('Race'), { nowMs: k * 16 });
    if (st.warning && st.warning.kind === 'lapInvalid') seen.push(dt);
  }
  const span = seen.length ? seen[seen.length - 1] - seen[0] : 0;
  check('aviso de volta inválida fica ~5 s e some', span > 3 && span < 6, `${span.toFixed(1)} s`);
}
// 5) bandeirada: P0 e P1 param depois da linha, você (P2) passa eles depois da linha
{
  const b = new StateBuilder(); let st;
  const p = [0.98, 0.97, 0.96, 0.5, 0.4, 0.3]; const lc = [9, 9, 9, 9, 9, 9];
  for (let k = 0; k < 60 * 30; k++) {
    const dt = 1 / 60;
    for (let i = 0; i < N; i++) {
      const stopped = (i < 2 && lc[i] === 10 && p[i] > 0.01);
      if (!stopped) p[i] += dt * 45 / L;
      if (p[i] >= 1) { p[i] -= 1; lc[i] += 1; }
    }
    const leaderDone = lc[0] >= 10;
    st = b.build(tel({ SessionTime: 2000 + k / 60, SessionState: leaderDone ? 5 : 4, CarIdxLapDistPct: p.slice(), CarIdxLap: lc.map((x) => x + 1), CarIdxLapCompleted: lc.slice(), LapCompleted: lc[PLAYER] }), session('Race'), { nowMs: k * 16 });
  }
  const me = st.classes[0].drivers.findIndex((d) => d.isPlayer);
  check('passar depois da linha não conta', me === 2, `você P${me + 1} (${order(st)})`);
  check('corrida terminada é detectada (some só quando sair do carro)', st.raceFinished === true && st.inCar === true);
}
// 6) bandeira azul de verdade (carro uma volta à frente chegando por trás) continua aparecendo
{
  const b = new StateBuilder();
  const pct = [0.30, 0.31, 0.5, 0.5 - 60 / L, 0.70, 0.80]; const lap = [5, 5, 5, 6, 5, 5];
  const st = b.build(tel({ SessionTime: 1500, SessionFlags: 0x20, CarIdxLapDistPct: pct, CarIdxLap: lap, CarIdxLapCompleted: lap.map((x) => x - 1) }), session('Race'), { nowMs: 0 });
  check('bandeira azul real aparece', st.flags.list.includes('blue'));
}
// 7) punição: indo pro box, no pit lane, parado, saiu sem cumprir, cumprida
{
  const b = new StateBuilder(); const seq = [];
  const step = (k, flag, onPit, stall) => { const st = b.build(tel({ SessionTime: 3000 + k, SessionFlags: flag, OnPitRoad: onPit, PlayerCarInPitStall: stall, CarIdxLapDistPct: [0.1, 0.2, 0.3, 0.4, 0.5, 0.6], CarIdxLap: Array(N).fill(4), CarIdxLapCompleted: Array(N).fill(3) }), session('Race'), { nowMs: k * 1000 }); seq.push(st.flags.served ? 'cumprida' : (st.flags.stage || '-')); };
  step(0, 0x10000, false, false); step(1, 0x10000, true, false); step(2, 0x10000, false, false); step(5, 0x10000, false, false);
  step(6, 0x10000, true, false); step(7, 0x10000, true, true); step(8, 0x4, true, false); step(14, 0x4, false, false);
  check('passos da punição', seq.join(' ') === 'go pitRoad go notServed pitRoad inStall cumprida -', seq.join(' '));
}
// 7b) reparo obrigatório (bola laranja) e carro fora da vaga
{
  const b = new StateBuilder(); const seq = [];
  const REP = 0x100000;
  const step = (k, flag, onPit, stall, extra) => { const st = b.build(tel(Object.assign({ SessionTime: 3000 + k, SessionFlags: flag, OnPitRoad: onPit, PlayerCarInPitStall: stall, CarIdxLapDistPct: [0.1, 0.2, 0.3, 0.4, 0.5, 0.6], CarIdxLap: Array(N).fill(4), CarIdxLapCompleted: Array(N).fill(3) }, extra || {})), session('Race'), { nowMs: k * 1000 }); seq.push(st.flags.served ? 'feito:' + st.flags.servedKind : (st.flags.stage || '-') + (st.flags.stall.badPark ? '!' + st.flags.stall.badPark : '') + (st.flags.stall.repairLeft ? '@' + Math.round(st.flags.stall.repairLeft) : '')); };
  step(0, 0x10000 | REP, false, false); step(1, 0x10000 | REP, true, false); step(2, 0x10000 | REP, true, false, { PlayerCarPitSvStatus: 102 });
  step(3, 0x10000 | REP, true, true, { PitRepairLeft: 120 }); step(4, REP, true, true, { PitRepairLeft: 100 }); step(6, REP, false, false); step(9, REP, false, false);
  step(10, REP, true, true, { PitRepairLeft: 30 }); step(11, 0x4, true, false);
  check('reparo: fora da vaga, reparando, saiu antes, voltou, feito', seq.join(' ') === 'go pitRoad pitRoad!102 inStall@120 inStall@100 go notServed inStall@30 feito:repair', seq.join(' '));
}
// 8) relógio da sessão: acaba o tempo, iRacing começa a contar a desaceleração -> fica em 0:00
{
  const b = new StateBuilder(); const ses = session('Race'); ses.SessionInfo.Sessions[1].SessionTime = '1200.0000 sec';
  const seen = [];
  const step = (k, state, remain) => { const st = b.build(tel({ SessionTime: 4000 + k, SessionState: state, SessionTimeRemain: remain, CarIdxLapDistPct: [0.1, 0.2, 0.3, 0.4, 0.5, 0.6], CarIdxLap: Array(N).fill(4), CarIdxLapCompleted: Array(N).fill(3) }), ses, { nowMs: k * 1000 }); seen.push(Math.round(st.session.timeRemain)); };
  step(0, 3, 300); step(1, 4, 1200); step(2, 4, 3); step(3, 4, 0); step(4, 4, -1); step(5, 5, 180); step(6, 6, 170);
  check('relógio não reinicia depois do fim', seen.join(' ') === '1200 1200 3 0 0 0 0', seen.join(' '));
  const st5 = b.build(tel({ SessionTime: 4010, SessionState: 5, SessionTimeRemain: 98, CarIdxLapDistPct: [0.1, 0.2, 0.3, 0.4, 0.5, 0.6], CarIdxLap: Array(N).fill(4), CarIdxLapCompleted: Array(N).fill(3) }), ses, { nowMs: 10000 });
  check('depois da bandeirada mostra o tempo pra terminar a volta (com nome)', st5.session.phase === 'checkered' && st5.session.phaseClock === 98, st5.session.phase + ' ' + st5.session.phaseClock);
  const b2 = new StateBuilder(); const st1 = b2.build(tel({ SessionTime: 30, SessionState: 1, SessionTimeRemain: 89, CarIdxLapDistPct: [0.1, 0.2, 0.3, 0.4, 0.5, 0.6], CarIdxLap: Array(N).fill(0), CarIdxLapCompleted: Array(N).fill(0) }), ses, { nowMs: 0 });
  check('antes da largada mostra o tempo até a largada (com nome)', st1.session.phase === 'grid' && st1.session.phaseClock === 89, st1.session.phase + ' ' + st1.session.phaseClock);
}
// 9) delta "sua melhor volta": simula o iRacing de verdade (LapBestLapTime conta volta inválida,
//    o delta dele é contra essa volta, a classificação oficial só tem volta válida)
function deltaRun({ type, laps, invalid = [], startLap = 0, offBest = -1, irBest0 = -1, okDrop = [], clockLag = 0, irBias = 0 }) {
  const b = new StateBuilder(); const ses = session(type);
  let T = 7000 + startLap * 200; let done = startLap; let last = -1; const out = []; let st;
  let irBest = irBest0; let validBest = offBest; const res = () => (validBest > 0 ? [{ CarIdx: PLAYER, Position: 1, ClassPosition: 0, FastestTime: validBest, LastTime: last }] : []);
  for (let L = 0; L < laps.length; L++) {
    const lt = laps[L]; const n = Math.round(lt * 60); const bad = invalid.includes(L);
    for (let k = 0; k < n; k++) {
      const cur0 = k / 60; const pct = (cur0 / lt) % 1; T += 1 / 60;
      // iRacing real: o relógio da volta anterior continua por clockLag s depois da linha
      const cur = (L > 0 && cur0 < clockLag) ? laps[L - 1] + cur0 : cur0;
      if (k === 90 && L >= 1) {
        last = laps[L - 1];
        if (irBest < 0 || last < irBest) irBest = last; // iRacing: melhor volta mesmo inválida (na corrida e no treino)
        if (!invalid.includes(L - 1) && (validBest < 0 || last < validBest)) validBest = last;
      }
      ses.SessionInfo.Sessions[1].ResultsPositions = res();
      const off = bad && cur > 30 && cur < 31;
      const irDelta = irBest > 0 ? cur0 - pct * irBest - irBias * pct : 0;
      const ok = irBest > 0 && !okDrop.some(([a, z]) => L === a[0] && cur > a[1] && cur < z);
      st = b.build(tel({ SessionNum: 1, SessionTime: T, PlayerTrackSurface: off ? 0 : 3, LapCurrentLapTime: cur, LapLastLapTime: last, LapCompleted: done, LapBestLapTime: irBest, LapDeltaToBestLap: irDelta, LapDeltaToBestLap_OK: ok,
        CarIdxLapDistPct: [0.9, 0.8, pct, 0.6, 0.5, 0.4], CarIdxLap: [1, 1, done + 1, 1, 1, 1], CarIdxLapCompleted: [0, 0, done, 0, 0, 0], CarIdxTrackSurface: [3, 3, off ? 0 : 3, 3, 3, 3] }), ses, { nowMs: T * 1000 });
      if (k === n - 3) out.push(st.delta.value === null ? 'nada' : st.delta.value.toFixed(2));
      if (k === Math.round(n / 2) && L === laps.length - 1) out.push('meio:' + (st.delta.value === null ? 'nada' : 'ok'));
    }
    done += 1;
  }
  return out.join(' ');
}
{
  let r = deltaRun({ type: 'Qualify', laps: [99.0, 101.0, 100.9, 100.5], invalid: [0] });
  check('quali: sem volta válida não aparece; depois bate com a classificação', r === 'nada nada -0.10 meio:ok -0.40', r);
  r = deltaRun({ type: 'Qualify', laps: [100.5], startLap: 4, offBest: 100.9, irBest0: 99.0 });
  check('app aberto no meio do quali (melhor do iRacing inválida): aparece certo', r === 'meio:ok -0.40', r);
  r = deltaRun({ type: 'Race', laps: [100.5], startLap: 4, offBest: 100.9, irBest0: 100.9 });
  check('app aberto no meio da corrida: aparece na hora', r === 'meio:ok -0.40', r);
  r = deltaRun({ type: 'Race', laps: [102, 101, 101.5, 100.8], invalid: [1] });
  check('corrida: toda volta vale, delta igual ao do iRacing', r === 'nada -1.00 0.50 meio:ok -0.20', r);
  r = deltaRun({ type: 'Practice', laps: [101, 100.6, 100.9] });
  check('treino limpo', r === 'nada -0.40 meio:ok 0.30', r);
  // do log real: relógio da volta atrasa 1,5 s na linha e o delta do iRacing erra ~0,34 s por volta
  r = deltaRun({ type: 'Race', laps: [82.3, 81.2, 80.75, 81.1, 81.09], clockLag: 1.5, irBias: 0.34 });
  // (a 2ª volta ainda usa o do iRacing, porque a 1ª volta não foi gravada inteira; dali em diante é o nosso)
  check('log real: delta na linha bate com o tempo da volta', r === 'nada -1.44 -0.45 0.35 meio:ok 0.34', r);
}
// 10) setores na corrida: mesmo com saída de pista em toda volta, a diferença por setor aparece
{
  const b = new StateBuilder(); const ses = session('Race'); ses.SplitTimeInfo = { Sectors: [{ SectorStartPct: 0 }, { SectorStartPct: 0.33 }, { SectorStartPct: 0.66 }] };
  const laps = [100, 101, 100.6]; const lapsShown = new Set(); let T = 8000; let done = 0; let last = -1; let splits = []; let st;
  for (let L = 0; L < laps.length; L++) {
    const lt = laps[L]; const n = Math.round(lt * 60);
    for (let k = 0; k < n; k++) {
      const cur = k / 60; const pct = (cur / lt) % 1; T += 1 / 60;
      if (k === 90 && L >= 1) last = laps[L - 1];
      const off = cur > 50 && cur < 51;
      st = b.build(tel({ SessionTime: T, PlayerTrackSurface: off ? 0 : 3, LapCurrentLapTime: cur, LapLastLapTime: last, LapCompleted: done,
        CarIdxLapDistPct: [0.9, 0.8, pct, 0.6, 0.5, 0.4], CarIdxLap: [9, 9, L + 1, 9, 9, 9], CarIdxLapCompleted: [8, 8, done, 8, 8, 8], CarIdxTrackSurface: [3, 3, off ? 0 : 3, 3, 3, 3] }), ses, { nowMs: T * 1000 });
      if (st.sectors.lapDone) lapsShown.add(st.sectors.lapDone.time + ':' + (st.sectors.lapDone.diff === null ? '-' : st.sectors.lapDone.diff.toFixed(1)) + ':' + st.sectors.lapDone.status);
      const x = st.sectors.latest; if (L === 2 && x && x.split !== null && x.split !== undefined) splits.push(x.k + ':' + x.split.toFixed(2));
    }
    done += 1;
  }
  const u = [...new Set(splits)];
  check('diferença por setor funciona na corrida', u.length >= 2 && u.some((z) => z.startsWith('1:')), u.join(' '));
  check('tempo da volta aparece no overlay de setores', [...lapsShown].join(' ') === '100:-:green 101:1.0:yellow', [...lapsShown].join(' '));
  check('volta da corrida com saída de pista não fica inválida', st.laps.list.every((l) => !l.invalid), st.laps.list.map((l) => l.lap + (l.invalid ? '*' : '')).join(','));
}
// 11) (do log real) o iRacing manda -1 em todas as posições por um instante e tem carro na garagem: ninguém pula pra P1
{
  const b = new StateBuilder(); const ses = session('Race');
  ses.SessionInfo.Sessions[1].ResultsPositions = Array.from({ length: N }, (_, i) => ({ CarIdx: i, Position: i + 1, ClassPosition: i, FastestTime: 100 + i, LastTime: 101 }));
  let st;
  for (let k = 0; k < 20; k++) {
    const pct = [0.9, 0.8, 0.7, 0.6, 0.5, -1].map((p) => (p < 0 ? -1 : p + k * 0.001));
    st = b.build(tel({ SessionTime: 9000 + k / 10, CarIdxLapDistPct: pct, CarIdxLap: [5, 5, 5, 5, 5, -1], CarIdxLapCompleted: [4, 4, 4, 4, 4, -1], CarIdxTrackSurface: [3, 3, 3, 3, 3, -1],
      CarIdxPosition: k > 10 ? Array(N).fill(-1) : [1, 2, 3, 4, 5, 6], CarIdxClassPosition: k > 10 ? Array(N).fill(-1) : [1, 2, 3, 4, 5, 6] }), ses, { nowMs: k * 100 });
  }
  check('carro na garagem não pula pra P1 quando o iRacing manda -1', order(st) === '0,1,2,3,4,5', order(st));
}
// 12) (do log real) volta inválida no quali: o iRacing manda -1, mas o lap log mostra o tempo (riscado)
{
  const b = new StateBuilder(); const ses = session('Qualify');
  const laps = [101, 99.5, 100.8]; let T = 500; let done = 0; let last = -1; let st;
  for (let L = 0; L < laps.length; L++) {
    const lt = laps[L]; const n = Math.round(lt * 60);
    for (let k = 0; k < n; k++) {
      const cur = k / 60; const pct = (cur / lt) % 1; T += 1 / 60;
      if (k === 90 && L >= 1) last = L - 1 === 1 ? -1 : laps[L - 1];
      const off = L === 1 && cur > 30 && cur < 31;
      st = b.build(tel({ SessionTime: T, PlayerTrackSurface: off ? 0 : 3, LapCurrentLapTime: cur, LapLastLapTime: last, LapCompleted: done,
        CarIdxLapDistPct: [0.9, 0.8, pct, 0.6, 0.5, 0.4], CarIdxLap: [1, 1, L + 1, 1, 1, 1], CarIdxLapCompleted: [0, 0, done, 0, 0, 0], CarIdxTrackSurface: [3, 3, off ? 0 : 3, 3, 3, 3] }), ses, { nowMs: T * 1000 });
    }
    done += 1;
  }
  const lv = st.laps.list.find((l) => l.lap === 2);
  check('volta inválida aparece com o tempo (riscada)', lv && lv.invalid && Math.abs(lv.time - 99.5) < 0.05, lv ? lv.time.toFixed(3) : 'sem volta 2');
}
// 13) contra o relógio: voltas limpas viram ✓, incidente zera na hora, volta de saída do box não conta
{
  const b = new StateBuilder(); const ses = session('Time Trial'); ses.SessionInfo.Sessions[1].SessionType = 'Time Trial';
  let T = 100; let done = 0; let inc = 0; const seq = [];
  const laps = [100, 100, 100, 100, 100, 100, 100, 100];
  for (let L = 0; L < laps.length; L++) {
    const n = 6000;
    for (let k = 0; k < n; k++) {
      const cur = k / 60; const pct = cur / 100; T += 1 / 60;
      if (L === 2 && k === 3000) inc += 1; // incidente no meio da volta 3
      const st = b.build(tel({ SessionTime: T, OnPitRoad: L === 0 && k < 600, PlayerCarMyIncidentCount: inc, LapCurrentLapTime: cur, LapLastLapTime: L ? 100 + L / 100 : -1, LapCompleted: done,
        CarIdxLapDistPct: [0.9, 0.8, pct, 0.6, 0.5, 0.4], CarIdxLap: [1, 1, L + 1, 1, 1, 1], CarIdxLapCompleted: [0, 0, done, 0, 0, 0] }), ses, { nowMs: T * 1000 });
      if (k === n - 1) seq.push(st.timetrial ? st.timetrial.streak.length + (st.timetrial.curClean ? '' : 'x') : 'nada');
      if (L === 2 && k === 3010 && !(st.timetrial.resetAgo < 5)) seq.push('SEM-AVISO');
    }
    done += 1;
  }
  // volta 1 = saída do box (não conta), 2 limpa, 3 incidente (zera), 4..8 limpas
  check('contra o relógio: conta, zera no incidente e ignora a saída do box', seq.join(' ') === '0 0 0x 0 1 2 3 4', seq.join(' ')); // (contagem lida no fim de cada volta, antes de cruzar a linha)
  check('contra o relógio usa o layout da corrida', b.build(tel({ SessionTime: T + 1, CarIdxLapDistPct: [0.9, 0.8, 0.1, 0.6, 0.5, 0.4], CarIdxLap: Array(N).fill(9), CarIdxLapCompleted: Array(N).fill(8), LapCompleted: 8 }), ses, { nowMs: (T + 1) * 1000 }).profileKey === 'race');
}
// 14) contra o tempo (Time Attack): o iRacing roda como 'Lone Qualify' com nome 'TIME ATTACK'
{
  const b = new StateBuilder(); const ses = session('Lone Qualify'); ses.SessionInfo.Sessions[1].SessionName = 'TIME ATTACK';
  let T = 100; let done = 0; let inc = 0; let st;
  const laps = [100, 99, 98.5, 99.2];
  for (let L = 0; L < laps.length; L++) {
    const lt = laps[L]; const n = Math.round(lt * 60);
    for (let k = 0; k < n; k++) {
      const cur = k / 60; const pct = cur / lt; T += 1 / 60;
      if (L === 2 && k === 3000) inc += 1;
      st = b.build(tel({ SessionTime: T, PlayerCarMyIncidentCount: inc, LapCurrentLapTime: cur, LapLastLapTime: L ? laps[L - 1] : -1, LapCompleted: done,
        CarIdxLapDistPct: [0.9, 0.8, pct, 0.6, 0.5, 0.4], CarIdxLap: [1, 1, L + 1, 1, 1, 1], CarIdxLapCompleted: [0, 0, done, 0, 0, 0] }), ses, { nowMs: T * 1000 });
    }
    done += 1;
  }
  const tt = st.timetrial;
  check('contra o tempo: reconhece, usa layout da corrida e guarda a melhor volta limpa', tt && tt.mode === 'attack' && st.profileKey === 'race' && Math.abs(tt.bestLap - 99) < 0.01 && st.session.type === 'Time Attack', tt ? tt.mode + ' ' + st.profileKey + ' ' + tt.bestLap + ' ' + st.session.type : 'nada');
}
// 15) desenho do radar: carro que você está passando desce (fica pra trás) dos DOIS lados (no lado direito estava invertido)
{
  const vm = require('vm'); const fs = require('fs'); const path = require('path');
  const ctxw = { window: {}, console }; ctxw.window = ctxw; vm.createContext(ctxw);
  for (const f of ['i18n.js', 'common.js', 'flair.js', 'overlays.js']) vm.runInContext(fs.readFileSync(path.join(__dirname, '../src/renderer', f), 'utf8'), ctxw);
  const R = ctxw.Overlays.radar;
  const barY = (left, right, off, id) => {
    const el = {}; R.render(el, { radar: { left, right, sideOffset: off, near: true, ahead: null, behind: null } }, { opts: {}, w: 180, h: 200, edit: false, t: {} });
    const m = el.innerHTML.match(new RegExp('<rect x="[^"]+" y="([^"]+)"[^>]*fill="url\\(#' + id + '\\)"')); return m ? parseFloat(m[1]) : NaN;
  };
  const rBack = barY(0, 1, -4, 'rr'); const rFront = barY(0, 1, 4, 'rr'); const lBack = barY(1, 0, -4, 'rl'); const lFront = barY(1, 0, 4, 'rl');
  check('radar: carro ficando pra trás desce e o da frente sobe, nos dois lados', rBack > rFront && lBack > lFront && Math.abs(rBack - lBack) < 0.01, `dir ${rBack}/${rFront} esq ${lBack}/${lFront}`);
}
// 16) radar com ultrapassagens simuladas (o carro tem faixa de verdade e o spotter é calculado como o do iRacing)
{
  const { run } = require('./radartest');
  const rcase = (name, cars, secs, opts) => { const e = run(name, cars, secs, opts); check('radar: ' + name, e.length === 0, e.slice(0, 2).join(' | ')); };
  rcase('passando um carro pela direita', [{ idx: 1, m0: 15, v: -4, lane: 1 }], 8);
  rcase('passando um carro pela esquerda', [{ idx: 1, m0: 15, v: -4, lane: -1 }], 8);
  rcase('sendo passado pela direita', [{ idx: 1, m0: -15, v: 4, lane: 1 }], 8);
  rcase('sendo passado pela esquerda', [{ idx: 1, m0: -15, v: 4, lane: -1 }], 8);
  rcase('ultrapassagem lenta (0,5 m/s) pela direita', [{ idx: 1, m0: 6, v: -0.5, lane: 1 }], 25);
  // três lado a lado: A está do seu lado esquerdo (quase parado em relação a você) e B passa pela direita
  rcase('três lado a lado: cada barra segue o seu carro', [{ idx: 1, m0: 1.5, v: -0.15, lane: -1 }, { idx: 2, m0: -12, v: 3, lane: 1 }], 9);
  // e agora B (direita) fica mais perto de você do que A (esquerda): não pode trocar os lados
  rcase('três lado a lado: não troca os lados quando o da direita fica mais perto', [{ idx: 1, m0: 3.8, v: 0, lane: -1 }, { idx: 2, m0: -10, v: 2.5, lane: 1 }], 7);
  rcase('dois carros pela esquerda', [{ idx: 1, m0: 12, v: -3, lane: -1 }, { idx: 2, m0: 17, v: -3, lane: -1 }], 10);
  // um carro sai do seu lado esquerdo e outro chega na mesma faixa (o spotter continua dizendo "1 à esquerda")
  rcase('troca de carro do mesmo lado', [{ idx: 1, m0: 1, v: -2, lane: -1 }, { idx: 2, m0: 9, v: -3, lane: -1 }], 8);
  // ultrapassagem bem em cima da linha de chegada (a fração da volta vira de 0,99 pra 0,00)
  rcase('passando na linha de chegada', [{ idx: 1, m0: 15, v: -4, lane: 1 }], 8, { startPct: 0.9985 });
  // o spotter do iRacing atrasado 0,3 s
  rcase('spotter atrasado 0,3 s', [{ idx: 1, m0: 15, v: -4, lane: 1 }], 8, { lag: 0.3 });
  // fila formada atrás do carro-madrinha: sem aviso
  {
    let shown = 0;
    run('formação', [{ idx: 1, m0: 0.5, v: 0, lane: 1 }, { idx: 2, m0: 8, v: 0, lane: 0 }], 3, { state: 3, paceMode: 1, paceLine: [0, 1, 0, -1, -1, -1], check: (r) => { if (r.near) shown++; } });
    check('radar: sem aviso com a fila formada atrás do carro-madrinha', shown === 0, `${shown} quadros com aviso`);
  }
  // três lado a lado que já começa junto (ninguém estava do lado antes): não chuta, desenha os dois lados no seu carro
  {
    let swapped = 0; let both = 0;
    run('3 juntos', [{ idx: 1, m0: 3, v: -0.2, lane: -1 }, { idx: 2, m0: 3.2, v: -0.2, lane: 1 }], 2, { check: (r, live, t) => {
      if (t < 0.1) return;
      if (r.left && r.right) both++;
      if (r.leftM[0] > 0.1 && Math.abs(r.leftM[0] - live[1].m) < 0.05) swapped++;
    } });
    check('radar: três lado a lado "do nada" não troca os lados', swapped === 0 && both > 0, `trocado ${swapped}, os dois lados ${both}`);
  }
}
// 17) o que aparece NA TELA bate com a pista: carro sobreposto de verdade = desenho encostado no seu;
//     carro que já passou (mais de um carro de distância) = desenho já fora do lado do seu carro
{
  const { run, renderRadar, overlapsY } = require('./radartest');
  for (const [nm, cars] of [['passando pela direita', [{ idx: 1, m0: 15, v: -4, lane: 1 }]], ['sendo passado pela esquerda', [{ idx: 1, m0: -15, v: 4, lane: -1 }]], ['três lado a lado', [{ idx: 1, m0: 1.5, v: -0.15, lane: -1 }, { idx: 2, m0: -12, v: 3, lane: 1 }]]]) {
    const errs = [];
    run(nm, cars, 8, { check: (r, live, t) => {
      const g = renderRadar(r);
      for (const c of live) {
        if (c.lane === 0) continue;
        const drawn = [...g.bars.filter((b) => b.side === c.lane), ...g.boxes.filter((b) => b.side === c.lane)];
        const beside = drawn.some((b) => overlapsY(b, g.me));
        if (Math.abs(c.m) < 4.2 && !beside) errs.push(`${t.toFixed(2)}s: carro do lado (${c.m.toFixed(1)} m) e o desenho não está do lado`);
        if (Math.abs(c.m) > 5.2 && beside) errs.push(`${t.toFixed(2)}s: carro já a ${c.m.toFixed(1)} m e o desenho ainda aparece do lado`);
      }
    } });
    check('radar na tela: ' + nm, errs.length === 0, errs.slice(0, 2).join(' | '));
  }
}
// clima: chuva, pista molhando, aviso de pneu e tendência
{
  const b = new StateBuilder(); let st;
  const ses = session('Race'); ses.DriverInfo.DriverTires = [{ TireIndex: 0, TireCompoundType: 'Dry' }, { TireIndex: 1, TireCompoundType: 'Wet' }];
  ses.WeekendInfo.TrackPrecipitation = '40 %'; ses.WeekendInfo.TrackSkies = 'Dynamic';
  const base = { CarIdxLapDistPct: Array(N).fill(0.5), CarIdxLap: Array(N).fill(2), CarIdxLapCompleted: Array(N).fill(1), PlayerTireCompound: 0, Skies: 3, AirTemp: 18, TrackTempCrew: 22 };
  st = b.build(tel({ ...base, SessionTime: 100, Precipitation: 0, TrackWetness: 1 }), ses, { nowMs: 0 });
  check('clima seco: sem aviso', st.weather && st.weather.tireTip === null && st.weather.trend === 0 && st.weather.startChance === 40, JSON.stringify(st.weather));
  for (let k = 1; k <= 20; k++) st = b.build(tel({ ...base, SessionTime: 100 + k * 10, Precipitation: Math.min(0.6, k * 0.03), TrackWetness: k > 12 ? 4 : k > 6 ? 3 : 1 }), ses, { nowMs: k * 10000 });
  check('chovendo: tendência piorando', st.weather.trend === 1, `trend=${st.weather.trend}`);
  check('pista molhada com pneu seco: avisa pneu de chuva', st.weather.tireTip === 'wantWet', String(st.weather.tireTip));
  st = b.build(tel({ ...base, SessionTime: 320, Precipitation: 0.6, TrackWetness: 5, PlayerTireCompound: 1 }), ses, { nowMs: 320000 });
  check('já de pneu de chuva: sem aviso', st.weather.tireTip === null && st.weather.onWet === true, String(st.weather.tireTip));
  const ses2 = session('Race'); ses2.DriverInfo.DriverTires = [{ TireIndex: 0, TireCompoundType: 'AllPurpose' }];
  st = new StateBuilder().build(tel({ ...base, SessionTime: 100, Precipitation: 0.5, TrackWetness: 6 }), ses2, { nowMs: 0 });
  check('carro sem pneu de chuva: nunca manda trocar', st.weather.tireTip === null);
}

// menu de box: comandos certos pro iRacing
{
  const { PitMenu, CMD } = require('../src/main/pitmenu');
  const sent = []; const keys = [];
  const pm = new PitMenu((c, v) => sent.push([c, v]), (k) => keys.push(k));
  const mk = (sv, fuel) => ({ pit: { service: Object.assign({ flags: 0x0f, fuel: 0, compound: 0, tires: [{ idx: 0, name: 'Dry' }, { idx: 1, name: 'Wet' }], frAvail: 1, tc: 4 }, sv) }, fuel: Object.assign({ level: 20, max: 100, perLap: 2.5, toFinish: -12, lapsToGo: 12.8 }, fuel) });
  let now = 1000;
  pm.update(mk({}), now);
  check('menu: começa fechado', !pm.view().open);
  pm.toggle(now);
  check('menu: linhas do carro (pneu primeiro, combustível por último)', pm.view().rows.join(',') === 'tires,fr,repair,ws,fuel,fuelNeed', pm.view().rows.join(','));
  const go = (id) => { pm.sel = pm.rows().indexOf(id); };
  go('fuel'); pm.change(1, now += 300); check('menu: + combustível manda 1 L', JSON.stringify(sent.pop()) === JSON.stringify([CMD.fuel, 1]));
  pm.update(mk({ flags: 0x0f | 0x10, fuel: 1 }), now += 50); // iRacing confirmou
  pm.change(-1, now += 300); check('menu: voltar pra 0 L limpa o combustível', JSON.stringify(sent.pop()) === JSON.stringify([CMD.clearFuel, 0]));
  go('fuelNeed'); pm.change(1, now += 300);
  check('menu: "p/ terminar" põe o que falta + 1 volta', JSON.stringify(sent.pop()) === JSON.stringify([CMD.fuel, 15]), JSON.stringify(sent));
  pm.update(mk({ flags: 0x0f | 0x10, fuel: 15 }), now += 50);
  go('tires'); sent.length = 0; pm.change(1, now += 300); // pneus: os 4 de seco → os 4 de chuva
  check('menu: pneus = composto de chuva nos 4', JSON.stringify(sent) === JSON.stringify([[CMD.tc, 1], [CMD.lf, 0], [CMD.rf, 0], [CMD.lr, 0], [CMD.rr, 0]]), JSON.stringify(sent));
  check('menu: mostra o pedido antes do iRacing confirmar', pm.view().vals.tires === 1);
  pm.update(mk({ flags: 0x1f, fuel: 15, compound: 1 }), now += 50);
  check('menu: confirmado pelo iRacing', pm.view().pending.length === 0 && pm.view().vals.tires === 1);
  sent.length = 0; pm.change(1, now += 300);
  check('menu: pneus → não trocar', JSON.stringify(sent) === JSON.stringify([[CMD.clearTires, 0]]), JSON.stringify(sent));
  go('fr'); sent.length = 0; pm.change(1, now += 300);
  check('menu: liga reparo rápido', JSON.stringify(sent) === JSON.stringify([[CMD.fr, 0]]));
  go('ws'); sent.length = 0; pm.change(1, now += 300);
  check('menu: liga tear-off', JSON.stringify(sent) === JSON.stringify([[CMD.ws, 0]]));
  check('menu: TC fora do menu (vai na rodinha pelo iRacing)', !pm.rows().includes('tc'));
  pm.update(mk({}), now += 13000);
  check('menu: fecha sozinho depois de 12 s parado', !pm.view().open);
  pm.toggle(now); pm.update(null, now += 16);
  check('menu: fecha quando sai do jogo', !pm.open);
  // segurando a tecla: acelera de 5 em 5 e não passa do tanque
  const pm2 = new PitMenu((c, v) => sent.push([c, v])); sent.length = 0; now = 0;
  pm2.update(mk({ flags: 0 }, { level: 90 }), now); pm2.toggle(now);
  pm2.sel = pm2.rows().indexOf('fuel');
  for (let k = 0; k < 30; k++) { pm2.change(1, now += 60); pm2.update(mk({ flags: 0 }, { level: 90 }), now); }
  check('menu: combustível não passa do que cabe no tanque', sent.length > 0 && sent[sent.length - 1][1] === 10, JSON.stringify(sent.slice(-2)));
}

// pneu de chuva automático ao entrar no pit lane
{
  const { PitMenu, CMD } = require('../src/main/pitmenu');
  const sent = []; const pm = new PitMenu((c, v) => sent.push([c, v]));
  const mk = (onPit, tip, flags, cmp) => ({ pit: { onPitRoad: onPit, service: { flags, fuel: 0, compound: cmp, tires: [{ idx: 0, name: 'Hard' }, { idx: 1, name: 'Wet' }], frAvail: 1, tc: null } }, fuel: {}, weather: { tireTip: tip } });
  let st = mk(false, 'wantWet', 0x3f, 0); pm.update(st, 0); pm.autoTyres(st, 0);
  st = mk(true, 'wantWet', 0x3f, 0); pm.update(st, 100); pm.autoTyres(st, 100);
  check('chuva: ao entrar no pit lane pede os 4 de chuva', JSON.stringify(sent) === JSON.stringify([[CMD.tc, 1], [CMD.lf, 0], [CMD.rf, 0], [CMD.lr, 0], [CMD.rr, 0]]), JSON.stringify(sent));
  check('chuva: avisa na tela', pm.view().notice === 'autoWet');
  sent.length = 0; st = mk(true, 'wantWet', 0x3f, 1); pm.update(st, 200); pm.autoTyres(st, 200);
  check('chuva: não repete dentro do pit lane', sent.length === 0);
  const pm2 = new PitMenu((c, v) => sent.push([c, v])); pm2.setOptions({ autoWet: false });
  st = mk(false, 'wantWet', 0x3f, 0); pm2.update(st, 0); pm2.autoTyres(st, 0); st = mk(true, 'wantWet', 0x3f, 0); pm2.update(st, 100); pm2.autoTyres(st, 100);
  check('chuva: desligado no painel não mexe', sent.length === 0);
  const pm3 = new PitMenu((c, v) => sent.push([c, v]));
  st = mk(false, null, 0x3f, 0); pm3.update(st, 0); pm3.autoTyres(st, 0); st = mk(true, null, 0x3f, 0); pm3.update(st, 100); pm3.autoTyres(st, 100);
  check('chuva: pista seca não mexe', sent.length === 0);
}

// classificação: prioridade pra quem está em volta de mim
{
  const src = require('fs').readFileSync(require('path').join(__dirname, '../src/renderer/overlays.js'), 'utf8');
  const pick = new Function(src.slice(src.indexOf('  function leadersFor'), src.indexOf('  function timeCell(')) + '; return pickSingle;')();
  const L = (n, me) => Array.from({ length: n }, (_, i) => ({ p: i + 1, isPlayer: i + 1 === me }));
  const show = (n, me, r) => pick(L(n, me), r).map((d) => d.p).join(',');
  check('classificação 10 linhas: 3 primeiros + 3 na frente + eu + 3 atrás', show(30, 15, 10) === '1,2,3,12,13,14,15,16,17,18', show(30, 15, 10));
  check('classificação 6 linhas: só o 1º + em volta', show(30, 15, 6) === '1,13,14,15,16,17', show(30, 15, 6));
  check('classificação 3 linhas: só em volta', show(30, 15, 3) === '14,15,16', show(30, 15, 3));
  check('classificação lanterna: mostra mais da frente', show(30, 30, 10) === '1,2,3,24,25,26,27,28,29,30', show(30, 30, 10));
  check('classificação perto do topo: lista sem buraco', show(30, 6, 10) === '1,2,3,4,5,6,7,8,9,10', show(30, 6, 10));
}

// delta na corrida: grid depois da linha → a 1ª volta já vira referência, delta aparece na 2ª volta
{
  const b = new StateBuilder(); const ses = session('Race'); let T = 5000; let st; let last = -1; let done = 0;
  const run = (state, secs, f) => { for (let k = 0; k < secs * 60; k++) { T += 1 / 60; st = b.build(tel(Object.assign({ SessionNum: 1, SessionTime: T, SessionState: state, LapLastLapTime: last, LapCompleted: done }, f(k / 60))), ses, { nowMs: T * 1000 }); } };
  const pos = (pct, cur) => ({ LapCurrentLapTime: cur, CarIdxLapDistPct: [0.03, 0.025, pct, 0.015, 0.01, 0.005], CarIdxLap: Array(N).fill(done + 1), CarIdxLapCompleted: Array(N).fill(done) });
  run(3, 3, () => pos(0.02, 0)); // grid
  const L1 = 110; run(4, L1 * 0.98, (c) => pos(0.02 + c / L1, c)); // 1ª volta (largando parado, do grid depois da linha)
  done = 1; const L2 = 100; let mid = null;
  run(4, 0.5, (c) => pos(c / L2, c)); last = L1; // tempo da 1ª volta chega meio segundo depois
  run(4, 50, (c) => pos((c + 0.5) / L2, c + 0.5));
  mid = st.delta.value;
  check('delta na corrida: já aparece na 2ª volta (contra a 1ª)', mid !== null && mid < -2, String(mid));
}

// spotter de barras: some na hora que o carro não encosta mais, mesmo com o iRacing ainda dizendo "carro do lado"
{
  const b = new StateBuilder(); const seq = [];
  const at = (k, m, clr) => {
    const me = 0.5; const pct = [0.2, 0.3, me, me + m / L, 0.7, 0.8];
    const st = b.build(tel({ SessionTime: 9000 + k * 0.25, CarLeftRight: clr, CarIdxLapDistPct: pct, CarIdxLap: Array(N).fill(3), CarIdxLapCompleted: Array(N).fill(2) }), session('Race'), { nowMs: k * 50 });
    const sp = st.spot; seq.push(sp.left.length ? 'E' : sp.right.length ? 'D' : sp.unknown.length ? '?' : '-');
  };
  at(0, -9, 1); at(1, -2.5, 1); at(2, -1, 2); at(3, 2, 2); at(4, 4.5, 2); at(5, 5.2, 2); at(6, 7, 2); at(7, 9, 1);
  check('barras: só aparece com lado conhecido (sem amarelo dos dois lados), some ao passar de 1 carro mesmo com iRacing atrasado', seq.join('') === '--EE----', seq.join('')); // a 4,5 m e passando rápido já some (antecipação)
}

// volta com box: entra no log (PIT) com o tempo medido e vira referência do delta se ainda não tem nenhuma
{
  const b = new StateBuilder(); const ses = session('Race'); let T = 6000; let st; let last = -1; let done = 3; let onPit = false;
  const run = (secs, f) => { for (let k = 0; k < secs * 60; k++) { T += 1 / 60; st = b.build(tel(Object.assign({ SessionTime: T, LapLastLapTime: last, LapCompleted: done, OnPitRoad: onPit }, f(k / 60))), ses, { nowMs: T * 1000 }); } };
  const pos = (pct, cur) => ({ LapCurrentLapTime: cur, CarIdxLapDistPct: [0.9, 0.8, pct, 0.6, 0.5, 0.4], CarIdxLap: [4, 4, done + 1, 4, 4, 4], CarIdxLapCompleted: [3, 3, done, 3, 3, 3] });
  run(30, (c) => pos(0.7 + c / 100, 70 + c)); // conectou no meio da volta
  run(5, (c) => pos(c / 120, c)); // cruzou a linha: volta com box começa
  onPit = true; run(20, (c) => pos((5 + c) / 120, 5 + c)); onPit = false; // passou pelo box
  run(120 * 0.995 - 25, (c) => pos((25 + c) / 120, 25 + c));
  done = 4; run(0.5, (c) => pos(c / 100, c)); // o iRacing não dá tempo pra volta com box (-1)
  run(40, (c) => pos((0.5 + c) / 100, 0.5 + c));
  const lp = b.laps[b.laps.length - 1];
  check('volta com box: aparece no log com tempo medido (PIT)', lp && lp.pit && lp.time > 100, JSON.stringify(lp));
  check('volta com box: delta já funciona na volta seguinte', st.delta.value !== null && st.delta.value < -5, String(st.delta.value));
}

// classificação: retardatário perto dos 30 s não fica piscando; a menos de 20 s aparece na hora
{
  const src = require('fs').readFileSync(require('path').join(__dirname, '../src/renderer/overlays.js'), 'utf8');
  const vis = new Function(src.slice(src.indexOf('  const TRK_IN_S'), src.indexOf('  function trkForget')) + '; return trkVisible;')();
  const seq = []; let t = 0;
  const step = (gap, ms) => { t += ms; seq.push(vis(7, gap, t) ? 'S' : '-'); };
  step(40, 0); step(29, 100); step(30.2, 100); step(29.8, 100); step(29.9, 1000); step(29.7, 1500); step(29.6, 600); step(31, 100); step(18, 100);
  check('retardatário: entra, sai, só volta depois de 3 s abaixo de 30 s; a menos de 20 s volta na hora', seq.join('') === '-S----S-S', seq.join(''));
}

// diferença pra mim: funciona mesmo com você e o outro uma volta atrás do líder (ex.: depois de reboque)
{
  const b = new StateBuilder(); let st;
  for (let k = 0; k < 1200; k++) {
    const t = k / 60; const prog = [3.2, 2.0, 2.1 + t * 40 / L, 1.5, 1.4, 2.15 + t * 40 / L];
    st = b.build(tel({ SessionTime: 500 + t, CarIdxLapDistPct: prog.map((p) => p % 1), CarIdxLap: prog.map((p) => Math.floor(p) + 1), CarIdxLapCompleted: prog.map((p) => Math.floor(p)) }), session('Race'), { nowMs: k * 16 });
  }
  const d5 = st.classes[0].drivers.find((d) => d.idx === 5); const d1 = st.classes[0].drivers.find((d) => d.idx === 1);
  check('diferença pra mim: carro 5 s na frente aparece', d5.gapMe !== null && Math.abs(d5.gapMe + 5) < 0.6, String(d5.gapMe));
  check('diferença pra mim: carro atrás (uma volta atrás do líder) também', d1.gapMe !== null && d1.gapMe > 0 && d1.lapsMe === 0, `${d1.gapMe} ${d1.lapsMe}`);
}

// largada: com o spotter do iRacing mudo não dá pra saber o lado → não mostra nada; quando ele acorda, só o lado certo
{
  const b = new StateBuilder(); const seq = []; let T = 700;
  const at = (dt, state, m, clr, extra) => {
    T += dt; const pct = [0.3, 0.32, 0.02, 0.02 + m / L, 0.9, 0.95];
    const st = b.build(tel(Object.assign({ SessionTime: T, SessionState: state, CarLeftRight: clr, CarIdxLapDistPct: pct, CarIdxLap: Array(N).fill(1), CarIdxLapCompleted: Array(N).fill(0) }, extra || {})), session('Race'), { nowMs: T * 1000 });
    const sp = st.spot; seq.push((sp.left.length ? 'E' : '') + (sp.right.length ? 'D' : '') + (sp.unknown.length ? '?' : '') || '-'); return st;
  };
  at(0, 3, -8, 1); at(1, 4, -8, 1); at(1, 4, -6, 1); at(1, 4, -2, 1); at(1, 4, 2, 1); at(1, 4, 6, 1); at(5, 4, 2, 2); at(1, 4, 2, 1); at(10, 4, 1, 1);
  check('largada: iRacing mudo não mostra nada (nunca os dois lados); quando ele acorda, só o lado certo', seq.join(' ') === '- - - - - - E E -', seq.join(' '));
  seq.length = 0; const b3 = new StateBuilder();
  const pct3 = [0.3, 0.02 - 1 / L, 0.02, 0.02 + 1 / L, 0.9, 0.95];
  const s3 = b3.build(tel({ SessionTime: 50, SessionState: 4, CarLeftRight: 4, CarIdxLapDistPct: pct3, CarIdxLap: Array(N).fill(1), CarIdxLapCompleted: Array(N).fill(0) }), session('Race'), { nowMs: 1 });
  check('barras: carro dos dois lados sem histórico acende as duas', s3.spot.left.length === 1 && s3.spot.right.length === 1, JSON.stringify(s3.spot));
}

// antecipação proporcional à velocidade da passagem (em metros): rápido antecipa mais, sem corte
{
  const leadOf = (v) => {
    const b = new StateBuilder(); let st; let m = 0;
    for (let k = 0; k <= 20; k++) { m = -v + k * 0.05 * v; const pct = [0.2, 0.3, 0.5, 0.5 + m / L, 0.7, 0.8]; st = b.build(tel({ SessionTime: 100 + k * 0.05, CarLeftRight: 2, CarIdxLapDistPct: pct, CarIdxLap: Array(N).fill(3), CarIdxLapCompleted: Array(N).fill(2) }), session('Race'), { nowMs: k * 50 }); }
    return st.spot.left.length ? st.spot.left[0] - m : NaN;
  };
  const slow = leadOf(3); const fast = leadOf(30);
  check('barras: antecipação cresce com a velocidade da passagem', Math.abs(slow - 0.24) < 0.05 && Math.abs(fast - 2.4) < 0.2, `${slow} ${fast}`);
}

// passagem que inverte: ele vinha me passando (+6 m/s), freou e ficou pra trás. A antecipação não pode seguir empurrando pra frente.
{
  const b = new StateBuilder(); let errMax = 0; let st; const f = (t) => (t < 1 ? -4 + 6 * t : 2 + 6 * (t - 1) - 5 * (t - 1) * (t - 1)); // 10 m/s² de freada
  for (let k = 0; k <= 130; k++) {
    const t = k / 60; const m = f(t);
    for (let rep = 0; rep < 2; rep++) st = b.build(tel({ SessionTime: 100 + t, CarLeftRight: 2, CarIdxLapDistPct: [0.2, 0.3, 0.5, 0.5 + m / L, 0.7, 0.8], CarIdxLap: Array(N).fill(3), CarIdxLapCompleted: Array(N).fill(2) }), session('Race'), { nowMs: k * 16 + rep });
    if (t > 0.3 && st.spot.left.length) errMax = Math.max(errMax, Math.abs(st.spot.left[0] - f(t + 0.08)));
  }
  check('barras: carro que freia no meio da ultrapassagem não fica "pra frente" (nem treme com dado repetido)', errMax < 0.12, String(errMax));
}

// conserto no box: mostra o que falta do reparo completo mesmo sem bandeira, e avisa quando ficou 100%
{
  const b = new StateBuilder(); const seq = [];
  const step = (k, stallOn, must, opt) => { const st = b.build(tel({ SessionTime: 4000 + k, SessionFlags: 0x4, OnPitRoad: true, PlayerCarInPitStall: stallOn, PitRepairLeft: must, PitOptRepairLeft: opt }), session('Race'), { nowMs: k * 1000 }); const q = st.flags.stall; seq.push(!q.inStall ? 'fora' : q.repairLeft ? 'obrig' : q.optRepairLeft ? 'opc' : q.repairDone ? '100%' : 'parado'); };
  step(0, false, 30, 60); step(1, true, 30, 60); step(2, true, 0, 60); step(3, true, 0, 0); step(20, true, 0, 0); step(21, false, 0, 0);
  check('conserto: obrigatório → completo → 100%', seq.join(' ') === 'fora obrig opc 100% parado fora', seq.join(' '));
}

// punição: PASSAR ou PARAR, deduzido pela causa; sem certeza não chuta
{
  const go = (steps) => { const b = new StateBuilder(); const ses = session('Race'); ses.WeekendInfo.TrackPitSpeedLimit = '60.00 kph'; ses.WeekendInfo.WeekendOptions = Object.assign({}, ses.WeekendInfo.WeekendOptions, { IncidentLimit: 25, IncidentWarningInitialLimit: 17, IncidentWarningSubsequentLimit: 17 });
    return steps.map(([k, flag, pit, stall, inc, speed], i) => { const st = b.build(tel({ SessionTime: 5000 + k, SessionFlags: flag, OnPitRoad: pit, PlayerCarInPitStall: stall, PlayerCarMyIncidentCount: inc, Speed: speed === undefined ? 30 : speed }), ses, { nowMs: i * 1000 }); return st.flags.penalty === 'black' ? `${st.flags.stage}/${st.flags.need}` : '-'; }).join(' '); };
  const B = 0x10000; const F = 0x80000;
  let r = go([[0, 4, false, false, 16], [1, B, false, false, 16], [1.2, B, false, false, 18], [60, B, true, false, 18], [90, 4, false, false, 18]]);
  check('punição por incidentes (16→18, limite 17): só passar', r === 'go/null go/pass pitRoad/pass -'.replace(/^/, '- '), r);
  r = go([[0, 4, true, false, 3, 10], [1, 4, true, false, 3, 81 / 3.6], [3, 4, false, false, 3], [4, B, false, false, 3], [60, B, true, false, 3, 10], [90, B, true, true, 3, 0]]);
  check('punição por passar muito do limite no pit (81 em 60): parar', /go\/stop pitRoad\/stop inStall\/stop$/.test(r), r);
  r = go([[0, F, false, false, 3], [0.5, B | F, false, false, 3], [60, B, true, false, 3], [70, B, true, true, 3, 0]]);
  check('punição por cortar a pista (preta enrolada antes): parar', r === '- go/stop pitRoad/stop inStall/stop', r);
  r = go([[0, 4, true, false, 3, 65 / 3.6], [1, B, true, false, 3, 65 / 3.6], [5, B, false, false, 3], [9, B, false, false, 3], [60, B, true, false, 3], [90, B, false, false, 3], [95, B, false, false, 3]]);
  check('punição sem tipo certo: não chuta; passou reto e continuou → era parar', /pitRoad\/null/.test(r) && /notServed\/stop$/.test(r), r);
}

// o iRacing só manda os carros mais perto: quem some dos dados continua correndo; abandono é outra coisa
{
  const b = new StateBuilder(); let st; const seen = { 0: new Set(), 1: new Set(), 5: new Set() }; let order1 = '';
  let ses = session('Race'); const yaml = (laps, out) => { ses = JSON.parse(JSON.stringify(ses)); ses.SessionInfo.Sessions[1].ResultsPositions = Array.from({ length: N }, (_, i) => ({ CarIdx: i, Position: i + 1, ClassPosition: i, LapsComplete: laps[i], ReasonOutId: out[i] })); };
  const T = 100; let last = -1; // todo mundo a 100 s por volta
  for (let k = 0; k < 4 * 420; k++) {
    const time = k / 4; const prog = [0.5, 0.45, 0.4, 0.35, 0.3, 0.25].map((p) => 2 + p + time / T);
    if (time > 60) prog[5] = 2 + 0.25 + 60 / T; // o último bate aos 60 s
    const vis = [!(time > 50 && time < 330), true, true, true, true, time < 65];
    const lapsNow = prog.map(Math.floor);
    if (Math.floor(time / 20) !== last) { last = Math.floor(time / 20); yaml(lapsNow, [0, 0, 0, 0, 0, time > 100 ? 1 : 0]); }
    st = b.build(tel({ SessionTime: 6000 + time, CarIdxBestLapTime: Array(N).fill(T), CarIdxLastLapTime: Array(N).fill(T), CarIdxLapDistPct: prog.map((p, i) => (vis[i] ? p % 1 : -1)), CarIdxTrackSurface: vis.map((v) => (v ? 3 : -1)), CarIdxLap: lapsNow.map((x, i) => (vis[i] ? x + 1 : -1)), CarIdxLapCompleted: lapsNow.map((x, i) => (vis[i] ? x : -1)) }), ses, { nowMs: k * 250 });
    const L2 = st.classes[0].drivers; for (const i of [0, 1, 5]) seen[i].add(L2.find((d) => d.idx === i).out);
    if (time > 60 && time < 320 && L2[0].idx !== 0) order1 = `${time}: ${order(st)}`;
  }
  const L2 = st.classes[0].drivers;
  check('carro que o iRacing parou de mandar não vira "fora"', !seen[0].has(true) && !seen[1].has(true));
  check('e continua líder enquanto está sumido', order1 === '', order1);
  check('quem abandonou de verdade aparece "fora"', L2.find((d) => d.idx === 5).out === true);
}

// largada: quem sai do box não pode ganhar uma volta de graça (aparecia em P1 a corrida toda)
{
  const b = new StateBuilder(); let st;
  for (let k = 0; k < 4 * 120; k++) {
    const time = k / 4; const go = Math.max(0, time - 10); // verde aos 10 s
    const pct = [0.999, 0.997, 0.995, 0.993, 0.991].map((p) => (p + go / 100) % 1); const laps = [0.999, 0.997, 0.995, 0.993, 0.991].map((p) => Math.floor(p + go / 100));
    const out = time > 25; // o do box sai 15 s depois
    pct.push(out ? 0.005 + (time - 25) / 100 : 0.004); laps.push(out ? 1 : 0);
    const gone = time > 20 && time < 30; if (gone) { pct[5] = -1; laps[5] = -1; } // some dos dados bem nessa hora (aconteceu na corrida de verdade)
    st = b.build(tel({ SessionTime: 100 + time, SessionState: time < 10 ? 3 : 4, CarIdxLapDistPct: pct, CarIdxLap: laps, CarIdxLapCompleted: laps.map((x) => x - 1), CarIdxTrackSurface: [3, 3, 3, 3, 3, gone ? -1 : out ? 3 : 1], CarIdxOnPitRoad: [false, false, false, false, false, !out && !gone] }), session('Race'), { nowMs: k * 250 });
  }
  check('largou do box: fica em último, sem volta de graça', order(st) === '0,1,2,3,4,5', order(st));
}

// rebocado pro box no meio da volta: a diferença é de onde ele está agora, não de antes do reboque
{
  const b = new StateBuilder(); let st;
  for (let k = 0; k < 4 * 118; k++) {
    const time = k / 4; const tow = time > 105; // bate em 2,3x e volta pro box no começo da mesma volta
    const prog = [0.5, 0.48, 0.46, 0.44, 0.42, 0.40].map((p) => 1 + p + time / 100); if (tow) prog[5] = 2.004; else if (time > 95) prog[5] = 1.4 + 0.95;
    st = b.build(tel({ SessionTime: 6000 + time, CarIdxLapDistPct: prog.map((p) => p % 1), CarIdxLap: prog.map(Math.floor), CarIdxLapCompleted: prog.map((p) => Math.floor(p) - 1), CarIdxTrackSurface: [3, 3, 3, 3, 3, tow ? 1 : 3], CarIdxOnPitRoad: [false, false, false, false, false, tow] }), session('Race'), { nowMs: k * 250 });
  }
  const L2 = st.classes[0].drivers; const q = L2.find((d) => d.idx === 5); const fifth = L2.find((d) => d.idx === 4);
  check('rebocado: diferença de onde ele está agora', q.gapLaps >= 1 || q.gap > fifth.gap + 30, `${q.gap} ${q.gapLaps} / ${fifth.gap}`);
}

// menu fechado: as linhas continuam vindo, pro overlay deixar pronto e abrir na hora
{
  const { PitMenu } = require('../src/main/pitmenu');
  const pm = new PitMenu(() => true, () => true); pm.update({ pit: { service: { flags: 0, fuel: 0, compound: 0, tires: [{ idx: 0, name: 'Dry' }], frAvail: 0, tc: null } }, fuel: {} }, 1000); const v = pm.view();
  check('menu de box fechado já vem montado', v.open === false && v.rows.length > 3, JSON.stringify(v.rows));
}

{
  const { decodeText } = require('../src/main/irsdk');
  const z = Buffer.from([0, 65]);
  check('nome com acento (UTF-8 e formato antigo)', decodeText(Buffer.concat([Buffer.from('José', 'utf8'), z])) === 'José' && decodeText(Buffer.concat([Buffer.from('José', 'latin1'), z])) === 'José');
}

// volante: botão aperta só uma vez, direcional manda o lado certo
{
  const { Wheel } = require('../src/main/wheel');
  const ev = []; let cur = { b: 0, pov: 65535 };
  const w = new Wheel((e) => ev.push(e.type === 'button' ? 'b' + e.n : e.type + ':' + e.dir), (id) => (id === 3 ? cur : null));
  w.poll(5000);
  cur = { b: 1 << 24, pov: 65535 }; w.poll(5016); w.poll(5032); // segura o botão 25
  cur = { b: 0, pov: 9000 }; w.poll(5048);
  cur = { b: 0, pov: 18000 }; w.poll(5064); w.poll(5080);
  check('volante: botão 25 (PS do G29) dispara 1 vez e direcional certo', ev.join(',') === 'b25,pov:right,pov:down,povHold:down', ev.join(','));
}

console.log(fails ? `\n${fails} teste(s) falharam` : '\ntudo certo');
process.exit(fails ? 1 : 0);
