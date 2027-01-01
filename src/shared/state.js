// Transforma a telemetria crua + YAML da sessão no estado que os overlays desenham.
// Roda no processo principal do Electron e também no preview do navegador (sem APIs do Node).
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.OverlayState = factory();
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const FLAG = {
    checkered: 0x1, white: 0x2, green: 0x4, yellow: 0x8, red: 0x10, blue: 0x20, debris: 0x40,
    crossed: 0x80, yellowWaving: 0x100, oneLapToGreen: 0x200, greenHeld: 0x400,
    caution: 0x4000, cautionWaving: 0x8000, black: 0x10000, disqualify: 0x20000,
    furled: 0x80000, repair: 0x100000,
  };
  const ENGINE_PIT_LIMITER = 0x10;
  const RADAR_RANGE_M = 20;
  const RADAR_CLEAR_M = 6.0; // carro (~4,6 m) + folga
  // Radar: o iRacing não diz a posição lateral dos carros, só o aviso do spotter (carro à esquerda,
  // à direita, dois à esquerda...) e quanto cada um andou na volta. Mesma base do Marble Trace e do
  // irDashies; a parte de lembrar o lado de cada carro segue o irDashies (MIT).
  const RADAR_OVERLAP_M = 5.5; // a menos disso pra frente/trás o carro está sobreposto: é dele que o spotter fala
  const RADAR_SEARCH_M = 8;    // spotter fala de mais carros do que tem a 5,5 m (dado atrasado): procura até 8 m
  const RADAR_MEMORY_S = 3;    // o lado aprendido do spotter vale mais 3 s depois que o carro sai do lado
  const RADAR_KEEP_BONUS_M = 3; // carro que já estava naquele lado ganha essa vantagem na escolha
  const SPOT_CAR_M = 4.7;     // comprimento de um carro: a partir disso o carro do lado já não encosta no seu
  const SPOT_LEAD_S = 0.08;   // antecipação do desenho (s)
  const SPOT_ACC_MAX = 15;    // m/s² (freada forte)
  const SPOT_LEAD_MAX_M = 8;  // só trava de segurança. Era 1,2 m e cortava a antecipação justo nas passagens rápidas (erro de 1,3 m; sem o corte, 0,03 m)
  const RADAR_IN_LANE_M = 5;   // carro na mesma faixa não pode estar mais perto que um carro de distância

  function spotterDemand(clr) {
    switch (clr) {
      case 2: return { l: 1, r: 0 };
      case 3: return { l: 0, r: 1 };
      case 4: return { l: 1, r: 1 };
      case 5: return { l: 2, r: 0 };
      case 6: return { l: 0, r: 2 };
      default: return { l: 0, r: 0 };
    }
  }

  // Decide qual carro é o "da esquerda" e qual é o "da direita", e lembra disso por alguns segundos.
  // cars: [{ idx, m }] com m em metros (+ = na frente). Devolve Map idx -> { side: -1 | 1, guess }.
  class RadarLanes {
    constructor() { this.mem = new Map(); this.t = -1; }
    reset() { this.mem.clear(); this.t = -1; }
    sideOf(idx, time) {
      const r = this.mem.get(idx);
      return r && time - r.at <= RADAR_MEMORY_S ? r.side : 0;
    }
    update(time, cars, clr) {
      if (this.t >= 0 && time < this.t - 1) this.reset(); // sessão nova / replay voltou
      this.t = time;
      for (const [idx, r] of this.mem) if (time - r.at > RADAR_MEMORY_S) this.mem.delete(idx);
      const out = new Map();
      const d = spotterDemand(clr);
      const want = d.l + d.r;
      if (!want) return out;
      let cand = cars.filter((c) => Math.abs(c.m) <= RADAR_OVERLAP_M);
      if (cand.length < want) cand = cars.filter((c) => Math.abs(c.m) <= RADAR_SEARCH_M);
      const taken = new Set();
      // nota de cada carro pra um lado: distância, com vantagem pra quem já estava desse lado e
      // desvantagem grande pra quem estava do outro lado
      const score = (c, side) => {
        const was = this.sideOf(c.idx, time);
        return Math.abs(c.m) - (was === side ? RADAR_KEEP_BONUS_M : 0) + (was === -side ? 100 : 0);
      };
      const pick = (count, side) => cand.filter((c) => !taken.has(c.idx))
        .sort((a, b) => score(a, side) - score(b, side) || Math.abs(a.m) - Math.abs(b.m) || a.idx - b.idx)
        .slice(0, count);
      const knownL = cand.some((c) => this.sideOf(c.idx, time) === -1);
      const knownR = cand.some((c) => this.sideOf(c.idx, time) === 1);
      if (d.l && d.r && !knownL && !knownR) {
        // três lado a lado sem saber quem é quem (não veio de dois lado a lado): não chuta o lado.
        // Desenha os dois lados na altura do seu carro e não guarda nada.
        for (const c of cand.slice().sort((a, b) => Math.abs(a.m) - Math.abs(b.m)).slice(0, 2)) out.set(c.idx, { side: 0, guess: true });
        return out;
      }
      // o lado que já tem carro conhecido escolhe primeiro (no três lado a lado é ele que segura a ordem)
      const order = (d.l && d.r && knownR && !knownL) ? [[d.r, 1], [d.l, -1]] : [[d.l, -1], [d.r, 1]];
      for (const [count, side] of order) {
        for (const c of pick(count, side)) {
          taken.add(c.idx);
          out.set(c.idx, { side, guess: false });
          this.mem.set(c.idx, { side, at: time });
        }
      }
      return out;
    }
  }

  function num(v, d = 0) { return (typeof v === 'number' && isFinite(v)) ? v : d; }
  function arr(v) { return Array.isArray(v) ? v : []; }

  function parseTrackLengthM(str) {
    if (!str) return 4000;
    const m = String(str).match(/([\d.]+)\s*(km|mi)/i);
    if (!m) return 4000;
    const v = parseFloat(m[1]);
    return m[2].toLowerCase() === 'mi' ? v * 1609.34 : v * 1000;
  }

  function parseSeconds(str) {
    const m = String(str || '').match(/([\d.]+)\s*sec/);
    return m ? parseFloat(m[1]) : 0;
  }

  function shortLicense(lic) {
    const m = String(lic || '').match(/^([A-Za-z]+)\s*([\d.]+)/);
    if (!m) return { cls: '', sr: '' };
    return { cls: m[1].toUpperCase(), sr: (Math.floor(parseFloat(m[2]) * 10) / 10).toFixed(1) };
  }

  // tempo da referência numa fração da pista (interpolação linear)
  function interpRef(pts, pct, total) {
    let lo = 0; let hi = pts.length - 1;
    if (pct <= pts[0][0]) return pts[0][1] * (pct / Math.max(1e-6, pts[0][0]));
    if (pct >= pts[hi][0]) {
      const [p0, t0] = pts[hi];
      return t0 + (total - t0) * ((pct - p0) / Math.max(1e-6, 1 - p0));
    }
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (pts[m][0] <= pct) lo = m; else hi = m; }
    const [p0, t0] = pts[lo]; const [p1, t1] = pts[hi];
    return t0 + (t1 - t0) * ((pct - p0) / Math.max(1e-9, p1 - p0));
  }

  function parsePitLimit(str) {
    const m = String(str || '').match(/([\d.]+)\s*(kph|km\/h|mph)/i);
    if (!m) return 0;
    const v = parseFloat(m[1]);
    return /mph/i.test(m[2]) ? v * 1.609344 : v;
  }

  // quantas voltas limpas seguidas o contra o relógio pede (o iRacing pode mandar isso na sessão)
  function ttLapsFromSession(s, cur) {
    let found = 0;
    const walk = (o, depth) => {
      if (!o || typeof o !== 'object' || depth > 4 || found) return;
      for (const [k, v] of Object.entries(o)) {
        if (/(time\s*trial|^tt).*laps|laps.*(time\s*trial|tt)|consecutive/i.test(k) && /^\d+$/.test(String(v).trim())) { found = parseInt(v, 10); return; }
        if (typeof v === 'object') walk(v, depth + 1);
      }
    };
    walk(cur, 0); walk((s || {}).WeekendInfo, 0);
    return found > 0 && found <= 50 ? found : 0;
  }

  // layout por tipo de sessão
  function profileKeyOf(type) {
    const s = String(type || '').toLowerCase();
    if (s.includes('race')) return 'race';
    if (s.includes('time trial') || s.includes('timetrial')) return 'race'; // contra o relógio usa o layout da corrida
    if (s.includes('qual')) return 'qualify';
    return 'practice';
  }

  // tipo de carro pra escolher a faixa de temperatura dos pneus
  function tireProfileOf(d) {
    if (!d) return 'gt';
    const s = `${d.carPath} ${d.carName} ${d.className}`.toLowerCase();
    if (/stockcar|nascar|truck|arca|late ?model|latemodel|modified|legends|street ?stock|sprint ?car|midget|dirt/.test(s)) return 'stock';
    if (/formula ?vee|ff1600|formula ?4|\bf4\b|fiaf4|skip ?barber|skippy|usf ?2000|usf2000|pro ?mazda|pm18|ray ?ff|formula ?mazda|formula ?renault ?2/.test(s)) return 'formulaLow';
    if (/mercedes ?w1\d|\bw1[0-9]\b|formula ?1|\bf1\b|mclaren ?mp4|williams|lotus ?(49|79)|super ?formula|sf23|sf19|dallara ?(ir|dw12|f3|il15)|ir18|ir-18|indy|\bf3\b|fr ?3\.5|formula ?renault ?3|super ?formula ?lights|formula ?a|formula ?ir/.test(s)) return 'formula';
    if (/gtp|lmdh|lmp\d?|hpd|ligier|p217|radical|m ?hybrid|arx-?0|v-?series\.r|963|\bdp\b|daytona ?prototype/.test(s)) return 'proto';
    if (/tcr|supercar|elantra|civic ?type ?r|rs ?3 ?lms|v8 ?supercar|touring|btcc/.test(s)) return 'touring';
    if (/mx-?5|miata|gr ?86|toyota ?86|brz|solstice|spec ?racer|jetta|mini ?cooper|kia ?optima|street|global ?mx/.test(s)) return 'street';
    return 'gt';
  }

  function sofOf(irs) {
    const list = irs.filter((x) => x > 0);
    if (!list.length) return 0;
    const k = 1600 / Math.LN2;
    const sum = list.reduce((s, ir) => s + Math.pow(2, -ir / 1600), 0);
    return Math.round(k * Math.log(list.length / sum));
  }

  function normalizeColor(c, fallback) {
    if (c == null || c === '') return fallback;
    let s = String(c).replace(/^0x/i, '').replace(/^#/, '');
    if (!/^[0-9a-f]+$/i.test(s)) return fallback;
    s = s.padStart(6, '0').slice(-6);
    return '#' + s;
  }

  class StateBuilder {
    constructor(opts = {}) {
      this.store = opts.store || null; // { getPB(key), setPB(key, t) }
      this.reset();
    }

    reset() {
      this.cars = {}; // por carIdx: rastreio de setores e volta
      this.wxHist = [];
      this.sessionNum = -1;
      this.laps = [];
      this.playerLapsDone = -1;
      this.lapIncidentStart = 0;
      this.lapOffTrack = false;
      this.sessionBestSectors = {}; // por classe: [s1, s2, ...]
      this.pendingLap = null; // volta completada esperando o iRacing publicar o tempo
      this.lastWritten = null; this.tow = {}; this.lapHadPit = true; this.prevCurLap = undefined;
      this.finish = null; this.deltaLatch = null; this.lapShow = null;
      this.prevTickLast = -1;
      this.fuelLaps = []; // consumo das últimas voltas limpas
      this.fuelLapStart = null;
      this.fuelLapDirty = false; // passou no pit ou reabasteceu nessa volta
      this.prevFuel = null;
      this.trace = null; // volta atual: [[fração, tempo], ...]
      this.refPending = null;
      this.deltaStale = null;
      this.candidate = null; // volta que acabou, esperando o tempo oficial pra virar referência
      this.ref = null; // melhor volta válida: { pts, time }
      this.refAny = null; this.refInUse = null;
      this.prevPct = -1;
      this.warn = { offAt: -99, incPrev: null, incAt: -99, incDelta: 0 };
      this.incEvents = [];
      this.pen = { last: null, reason: null, pitOverAt: -99, offTrackAt: -99, raceStartAt: -99, prevState: -1, stage: null, wasInPit: false, leftPitAt: null, servedAt: -99 };
    }

    build(raw, sessionYaml, extra = {}) {
      const t = raw || {};
      const s = sessionYaml || {};
      const nowMs = extra.nowMs || Date.now();
      const sessionNum = num(t.SessionNum, 0);
      const weekend = s.WeekendInfo || {};
      // zera tudo (log de voltas, setores, consumo) quando muda a sessão, a pista ou o evento.
      // Só o número da sessão não basta: sair do Teste e entrar numa online pode repetir o número.
      const sessionKey = [sessionNum, num(t.SessionUniqueID, 0), weekend.SessionID, weekend.SubSessionID,
        weekend.TrackID, weekend.TrackName, weekend.EventType, (s.DriverInfo || {}).DriverCarIdx].join('|');
      if (sessionKey !== this.sessionKey) { this.reset(); this.sessionKey = sessionKey; this.sessionNum = sessionNum; }

      const driverInfo = s.DriverInfo || {};
      const sessions = arr((s.SessionInfo || {}).Sessions);
      const cur = sessions.find((x) => x.SessionNum === sessionNum) || sessions[sessions.length - 1] || {};
      const sectors = arr((s.SplitTimeInfo || {}).Sectors).map((x) => num(x.SectorStartPct)).sort((a, b) => a - b);
      if (!sectors.length || sectors[0] !== 0) sectors.unshift(0);
      const trackLen = parseTrackLengthM(weekend.TrackLength);
      const playerIdx = num(t.PlayerCarIdx, num(driverInfo.DriverCarIdx, 0));
      const sessionTime = num(t.SessionTime);
      const sessionType = String(cur.SessionType || '');
      // contra o tempo/relógio: o iRacing roda como 'Lone Qualify' com o nome 'TIME ATTACK' (visto na tela).
      // Olha tipo, nome da sessão e tipo do evento juntos.
      const sessKind = [cur.SessionType, cur.SessionName, (s.WeekendInfo || {}).EventType].map((x) => String(x || '')).join(' ');
      const isAttack = /time\s*attack/i.test(sessKind);
      const isTrial = /time\s*trial/i.test(sessKind);
      const isRace = /race/i.test(sessionType);

      const lapPct = arr(t.CarIdxLapDistPct);
      const lapNum = arr(t.CarIdxLap);
      const lapsDone = arr(t.CarIdxLapCompleted);
      const pos = arr(t.CarIdxPosition);
      const classPos = arr(t.CarIdxClassPosition);
      const lastLaps = arr(t.CarIdxLastLapTime);
      const bestLaps = arr(t.CarIdxBestLapTime);
      const onPit = arr(t.CarIdxOnPitRoad);
      // dos outros carros o iRacing manda pneu em uso, push-to-pass e reparos rápidos (combustível não)
      const tireCmp = arr(t.CarIdxTireCompound);
      const p2pCount = arr(t.CarIdxP2P_Count);
      const fastRep = arr(t.CarIdxFastRepairsUsed);
      const tireNames = ((s.DriverInfo || {}).DriverTires || []).reduce((m, x) => { m[num(x.TireIndex, -1)] = String(x.TireCompoundType || ''); return m; }, {});
      const surface = arr(t.CarIdxTrackSurface);
      // resultados oficiais da sessão (os mesmos que o iRacing mostra na tela dele)
      const official = {};
      for (const r of arr(cur.ResultsPositions)) {
        official[num(r.CarIdx, -1)] = {
          pos: num(r.Position, 0), classPos: num(r.ClassPosition, -1) + 1,
          best: num(r.FastestTime, -1), last: num(r.LastTime, -1),
        };
      }
      const myLast = num(t.LapLastLapTime, -1); const myBest = num(t.LapBestLapTime, -1);

      // ---------- pilotos ----------
      const drivers = [];
      for (const d of arr(driverInfo.Drivers)) {
        const idx = d.CarIdx;
        if (d.CarIsPaceCar || d.IsSpectator) continue;
        if (/pace car/i.test(d.UserName || '')) continue;
        const lic = shortLicense(d.LicString);
        const off = official[idx] || null;
        const isMe = idx === playerIdx;
        // última volta: a sua vem da mesma fonte do log de voltas; a dos outros, da telemetria (ou do resultado oficial)
        let lastT = num(lastLaps[idx], -1);
        if (isMe && myLast > 0) lastT = myLast;
        else if (!(lastT > 0) && off && off.last > 0) lastT = off.last;
        // melhor volta: vale a oficial; sem ela, a da telemetria
        let bestT = off && off.best > 0 ? off.best : num(bestLaps[idx], -1);
        // a sua melhor volta: a oficial; enquanto ela não sai, a sua melhor volta VÁLIDA (a mesma do delta).
        // O LapBestLapTime do iRacing conta até volta inválida — por isso o delta aparecia sem tempo na classificação.
        if (isMe && !(off && off.best > 0)) bestT = this.ref ? this.ref.time : (isRace ? num(bestLaps[idx], -1) : -1);
        const car = this.trackCar(idx, num(lapPct[idx], -1), num(lapsDone[idx], -1), sessionTime,
          sectors, !!onPit[idx], lastT, nowMs);
        drivers.push({
          idx,
          name: d.UserName || '',
          abbrev: d.AbbrevName || '',
          flair: num(d.FlairID, 0),
          number: d.CarNumber || '',
          classId: num(d.CarClassID, 0),
          className: d.CarClassShortName || (d.CarClassID ? `Classe ${d.CarClassID}` : ''),
          classColor: normalizeColor(d.CarClassColor, '#e10600'),
          classSpeed: num(d.CarClassRelSpeed, 0),
          classEstLap: num(d.CarClassEstLapTime, 0),
          carName: d.CarScreenName || '',
          carPath: d.CarPath || '',
          irating: num(d.IRating, 0),
          licClass: lic.cls,
          licSr: lic.sr,
          // o iRacing às vezes manda -1 em todas as posições por um instante: aí vale a oficial do resultado
          pos: num(pos[idx], 0) > 0 ? num(pos[idx], 0) : (off ? off.pos : 0),
          classPos: num(classPos[idx], 0) > 0 ? num(classPos[idx], 0) : (off ? off.classPos : 0),
          offClassPos: off ? off.classPos : 0,
          best: bestT,
          last: lastT,
          lastLapAt: car.lastLapAt,
          sectorsLast: car.sectorsLast,
          sectorsBest: car.sectorsBest,
          lapsDone: num(lapsDone[idx], 0),
          progress: car.prog || 0,
          surface: num(surface[idx], -1),
          lap: num(lapNum[idx], 0),
          pct: num(lapPct[idx], -1),
          onPit: !!onPit[idx],
          inWorld: num(surface[idx], -1) !== -1,
          isPlayer: idx === playerIdx,
          tire: tireCmp.length ? num(tireCmp[idx], -1) : -1,
          tireName: tireCmp.length ? (tireNames[num(tireCmp[idx], -1)] || '') : '',
          p2p: p2pCount.length ? num(p2pCount[idx], -1) : -1,
          fastRepairs: fastRep.length ? num(fastRep[idx], 0) : 0,
        });
      }
      // ---------- quem está correndo de verdade ----------
      // na pista ou fora dela (0/3), fora do pit = correndo, ordenado pela distância percorrida (volta atual + fração).
      // No box/garagem/pit lane a distância não diz nada da posição (o iRacing projeta o pit na pista):
      // esses ficam na posição oficial. Rebocado: congela a distância de onde o guincho pegou.
      // largada: antes da bandeira verde a ordem é o grid (resultado do quali), não a posição na pista
      const grid = {};
      const qres = ((s.QualifyResultsInfo || {}).Results) || arr((sessions.find((x) => /qual/i.test(String(x.SessionType || ''))) || {}).ResultsPositions);
      for (const r of arr(qres)) grid[num(r.CarIdx, -1)] = { pos: num(r.Position, -1) + 1, cls: num(r.ClassPosition, -1) + 1 };

      // distância percorrida confiável (volta + fração):
      // 1) na largada o grid fica dos dois lados da linha e o contador de voltas do iRacing fica uma volta
      //    "adiantado" pra uns carros (por isso aparecia gente de trás na sua frente e bandeira azul falsa).
      //    Nos primeiros segundos depois da verde, cada carro é colocado a menos de meia volta do pole.
      // 2) depois disso, a distância de cada carro só anda de forma contínua: quando a fração vira na linha
      //    um quadro antes (ou depois) do contador de voltas, o salto de 1 volta é descartado.
      const ssStart = num(t.SessionState, 0);
      const pf = this.progFix || (this.progFix = { off: {}, prev: {}, prevPct: {}, start: {}, greenAt: null, sawGrid: false });
      if (!isRace || ssStart < 4) { pf.off = {}; pf.prev = {}; pf.prevPct = {}; pf.start = {}; pf.greenAt = null; pf.sawGrid = isRace && ssStart > 0 && ssStart < 4; }
      else if (pf.greenAt === null && pf.sawGrid) pf.greenAt = sessionTime; // só quando a largada foi vista (não ao conectar no meio)
      const firstLap = Math.max(0, ...drivers.map((d) => d.lapsDone)) <= 2;
      const startWin = isRace && ssStart === 4 && pf.greenAt !== null && sessionTime - pf.greenAt < 12 && firstLap;
      let anchor = null;
      if (startWin) {
        const inW = drivers.filter((d) => d.surface !== -1 && d.pct >= 0 && !d.onPit);
        const gpos = (d) => (grid[d.idx] && grid[d.idx].pos > 0 ? grid[d.idx].pos : 900 + (d.pos || 99));
        anchor = inW.sort((a, b) => gpos(a) - gpos(b))[0] || null;
      }
      for (const d of drivers) {
        const inW = d.surface !== -1 && d.pct >= 0;
        if (!inW) { delete pf.prev[d.idx]; delete pf.prevPct[d.idx]; d.prog = null; continue; }
        const raw = d.lap + d.pct;
        let off = pf.off[d.idx] || 0;
        if (anchor && (d.onPit || d.surface === 1 || d.surface === 2)) {
          off = 0; // largando do box: a volta 0 do iRacing está certa (antes ganhava uma volta de graça e ia parar em P1)
        } else if (anchor) {
          let rel = d.pct - anchor.pct; if (rel > 0.5) rel -= 1; if (rel < -0.5) rel += 1;
          off = Math.round((anchor.lap + anchor.pct + rel) - raw);
        } else if (pf.prev[d.idx] !== undefined) {
          const pp = pf.prevPct[d.idx];
          const jump = raw + off - pf.prev[d.idx];
          if (off !== 0 && Math.abs(raw - pf.prev[d.idx]) < 0.5 && !pf.start[d.idx]) off = 0; // o contador alcançou: tira a correção
          else if (Math.abs(jump) > 0.5) {
            // só é "fora de sincronia" quando a fração está passando pela linha nesse instante
            // (virou e o contador não subiu, ou o contador subiu antes de virar). Parado no box o iRacing
            // às vezes conta a volta sem a fração mudar: isso é real (antes deixava o carro 1 volta pra trás).
            const wrapping = pp !== undefined && pp > 0.85 && (d.pct < 0.15 || d.pct > 0.85);
            if (wrapping && Math.abs(jump) < 1.5) off -= Math.round(jump);
            else { off = 0; pf.start[d.idx] = false; }
          }
        }
        if (anchor) pf.start[d.idx] = off !== 0; // correção da largada: fica valendo a corrida toda
        pf.off[d.idx] = off;
        d.prog = raw + off;
        pf.prev[d.idx] = d.prog;
        pf.prevPct[d.idx] = d.pct;
      }

      // O iRacing só manda os carros mais perto (serverTransmitMaxCars, 20 de fábrica). Quem não coube some dos
      // dados, mas continua correndo: NÃO é abandono. Abandono = o iRacing diz (ReasonOut) ou passou bem mais que
      // uma volta sem completar nenhuma. Enquanto isso a distância dele é estimada pelo ritmo.
      if (this.outSrc !== s || this.outNum !== num(t.SessionNum, 0)) {
        this.outSrc = s; this.outNum = num(t.SessionNum, 0); this.outInfo = {};
        this.outPrevAt = this.outAt === undefined ? sessionTime : this.outAt; this.outAt = sessionTime;
        const so = arr((s.SessionInfo || {}).Sessions).find((x) => num(x.SessionNum, -1) === this.outNum) || arr((s.SessionInfo || {}).Sessions)[this.outNum] || {};
        for (const r of arr(so.ResultsPositions)) this.outInfo[r.CarIdx] = { out: num(r.ReasonOutId, 0) !== 0, laps: num(r.LapsComplete, -1) };
      }
      const tow = this.tow || (this.tow = {});
      const topLaps = drivers.reduce((m, d) => (d.inWorld && d.lapsDone > m ? d.lapsDone : m), 0);
      for (const d of drivers) {
        const prev = tow[d.idx] || {};
        const inWorld = d.surface !== -1 && d.pct >= 0;
        const racingNow = !d.onPit && (d.surface === 0 || d.surface === 3) && d.pct >= 0;
        const live = inWorld ? d.prog : null;
        let towed = prev.towed;
        if (!inWorld && prev.racing && !d.onPit) towed = towed || { prog: prev.prog };
        if (inWorld) towed = null;
        d.racing = racingNow || !!towed;
        // no pit lane/box o carro continua contando pela distância real (o pit fica do lado da reta);
        // na garagem fica parado na última distância conhecida (quem para no box cai naturalmente).
        // Antes ia pela posição oficial, que no 1º giro ainda é a do grid e jogava quem estava no box na frente.
        d.rankProg = inWorld ? live : (towed ? towed.prog : (prev.prog !== undefined && prev.prog !== null ? prev.prog : null));
        const info = this.outInfo[d.idx] || {};
        let hidden = null; // desde quando sumiu dos dados
        d.retired = !!info.out; d.raceOut = isRace;
        if (isRace && !inWorld && !d.isPlayer && d.rankProg !== null && !d.retired) {
          hidden = prev.hidden && sessionTime >= prev.hidden.at ? prev.hidden : { at: sessionTime, prog: d.rankProg, moving: !!prev.racing };
          const lapT = d.best > 0 && d.last >= d.best && d.last < d.best * 1.1 ? d.last : d.best > 0 ? d.best * 1.03 : (d.classEstLap > 0 ? d.classEstLap * 1.05 : 100);
          if (info.laps > 0 && info.laps + 1 > hidden.prog + 0.02) {
            // completou volta: está correndo. O aviso chega atrasado, então ele já andou um pouco depois da linha:
            // vale a estimativa, no máximo o que dava pra andar desde o aviso anterior
            const line = info.laps + 1; const was = hidden.prog + (hidden.moving ? (sessionTime - hidden.at) / lapT : 0);
            const late = Math.max(0, Math.min(0.9, (sessionTime - this.outPrevAt) / lapT));
            hidden = { at: sessionTime, prog: Math.max(line, Math.min(was, line + late)), moving: true };
          }
          const est = hidden.prog + (hidden.moving ? (sessionTime - hidden.at) / lapT : 0);
          const nextLine = Math.floor(hidden.prog + 1e-6) + 1 - 0.002; // sem o iRacing confirmar, não passa da linha
          const news = Math.min(0.5, Math.max(0, sessionTime - this.outAt) / lapT); // o que pode ter andado desde o último aviso do iRacing
          d.rankProg = Math.min(est, Math.max(hidden.prog, nextLine + news));
          d.retired = est > nextLine + 0.6 || (!hidden.moving && sessionTime - hidden.at > lapT * 1.5);
          if (d.retired) d.rankProg = hidden.prog; // parou mesmo: vale o último ponto conhecido
          d.estimated = true;
          d.progress += d.rankProg - prev.prog; // a mesma estimativa vale pra diferença de tempo e de voltas
        }
        if (isRace && !inWorld && d.rankProg === null && !(info.laps > 0) && topLaps >= 2) d.retired = true; // líder já deu 2 voltas e ele nenhuma: nem largou
        tow[d.idx] = { racing: racingNow, prog: live !== null ? live : prev.prog, towed, hidden };
      }

      // depois da bandeirada: quem cruzou a linha terminou e fica parado na posição (passar alguém na
      // volta de desaceleração não conta). Igual ao Marble Trace: a bandeirada "sai" quando o líder cruza.
      const ssNow = num(t.SessionState, 0);
      if (isRace && ssNow >= 5) {
        const f = this.finish || (this.finish = { leaderBefore: Math.max(0, ...Object.values(this.prevLapsDone || {})), atFlag: null, done: {} });
        const leaderNow = Math.max(0, ...drivers.map((d) => d.lapsDone));
        if (!f.atFlag && (ssNow >= 6 || leaderNow > f.leaderBefore)) f.atFlag = { ...(this.prevLapsDone || {}) };
        if (f.atFlag) {
          for (const d of drivers) {
            if (f.atFlag[d.idx] === undefined) f.atFlag[d.idx] = d.lapsDone;
            const crossed = d.lapsDone > f.atFlag[d.idx];
            const left = d.surface === -1 && d.lap > 0;
            if ((crossed || left) && !f.done[d.idx]) f.done[d.idx] = { prog: d.lapsDone + 1, at: sessionTime };
          }
        }
        for (const d of drivers) {
          const fd = f.done[d.idx];
          if (fd) { d.rankProg = fd.prog; d.finishedAt = fd.at; d.finished = true; }
        }
      } else if (!isRace || ssNow < 5) this.finish = null;
      this.prevLapsDone = Object.fromEntries(drivers.map((d) => [d.idx, d.lapsDone]));


      const byIdx = {};
      for (const d of drivers) byIdx[d.idx] = d;
      const player = byIdx[playerIdx] || null;

      // cor de cada setor do jogador, estilo LMU: roxo = melhor da classe, verde = seu melhor, amarelo = mais lento
      const pcar = this.cars[playerIdx];
      if (pcar && player) {
        const cb = this.sessionBestSectors[player.classId] || [];
        // setores da sua melhor volta válida (pra diferença acumulada em cada parcial)
        let refLap = null;
        for (const l of this.laps) {
          if (l.invalid || !l.sectors || l.sectors.length !== sectors.length || !l.sectors.every((v) => v > 0)) continue;
          if (!refLap || l.time < refLap.time) refLap = l;
        }
        for (const list of [pcar.secInfo, pcar.secLast]) {
          (list || []).forEach((x, k) => {
            if (!x || x.status) return;
            if (refLap) {
              let cur = 0; let ref = 0; let ok = true;
              for (let i = 0; i <= k; i++) { if (!(list[i] && list[i].v > 0)) { ok = false; break; } cur += list[i].v; ref += refLap.sectors[i]; }
              x.split = ok ? cur - ref : null;
            } else x.split = null;
            if (!(cb[k] > 0) || x.v <= cb[k] + 0.0005) x.status = 'purple';
            else if (!(x.prevBest > 0) || x.v <= x.prevBest + 0.0005) x.status = 'green';
            else x.status = 'yellow';
            x.diff = x.prevBest > 0 ? x.v - x.prevBest : null;
          });
        }
      }

      // melhores setores da sessão por classe
      for (const d of drivers) {
        const sb = this.sessionBestSectors[d.classId] || (this.sessionBestSectors[d.classId] = []);
        d.sectorsBest.forEach((v, i) => { if (v > 0 && (!(sb[i] > 0) || v < sb[i])) sb[i] = v; });
      }

      // ---------- classificação ----------
      const liveRace = isRace && [4, 5, 6].includes(num(t.SessionState, 0)); // corrida em andamento, bandeirada ou volta de desaceleração
      const classesMap = {};
      for (const d of drivers) {
        const c = classesMap[d.classId] || (classesMap[d.classId] = {
          id: d.classId, name: d.className, color: d.classColor, speed: d.classSpeed, drivers: [],
        });
        c.drivers.push(d);
      }
      const classes = Object.values(classesMap).map((c) => {
        const list = c.drivers.slice();
        const official = (a, b) => { // posição oficial na classe
          const ap = a.classPos > 0 ? a.classPos : 999; const bp = b.classPos > 0 ? b.classPos : 999;
          return ap - bp;
        };
        const byBest = (a, b) => {
          const ab = a.best > 0 ? a.best : 1e9; const bb = b.best > 0 ? b.best : 1e9;
          return ab - bb;
        };
        if (liveRace) {
          // o iRacing só atualiza a posição oficial na linha de chegada: em corrida, quem está correndo
          // vai pela distância ao vivo; quem está no box/garagem entra pela posição oficial no meio deles
          const racing = list.filter((d) => d.rankProg !== null && d.rankProg !== undefined)
            .sort((a, b) => (b.rankProg - a.rankProg) || ((a.finishedAt || 1e9) - (b.finishedAt || 1e9)) || official(a, b));
          const offKey = (d) => (d.classPos > 0 ? d.classPos : 999);
          const rest = list.filter((d) => !(d.rankProg !== null && d.rankProg !== undefined)).sort((a, b) => offKey(a) - offKey(b));
          for (const d of rest) {
            if (offKey(d) >= 999) { racing.push(d); continue; } // sem posição conhecida: vai pro fim
            // logo depois do último carro na pista que está oficialmente à frente dele (não embaralha os outros)
            let at = 0;
            racing.forEach((o, i) => { if (offKey(o) < offKey(d)) at = i + 1; });
            racing.splice(at, 0, d);
          }
          list.length = 0; list.push(...racing);
        } else if (isRace) {
          // antes da largada: grid do quali; sem grid, a posição oficial
          const gk = (d) => (grid[d.idx] && grid[d.idx].cls > 0 ? grid[d.idx].cls : (d.classPos > 0 ? 500 + d.classPos : 999));
          list.sort((a, b) => (gk(a) - gk(b)) || official(a, b) || byBest(a, b));
        } else {
          // treino/quali: a ordem oficial do iRacing; quem ainda não está nela entra pela melhor volta
          const offc = (d) => (d.offClassPos > 0 && d.best > 0 ? d.offClassPos : 999);
          list.sort((a, b) => (offc(a) - offc(b)) || byBest(a, b) || official(a, b));
        }
        list.forEach((d, i) => { d.displayPos = i + 1; });
        const bestLap = Math.min(...list.map((d) => (d.best > 0 ? d.best : Infinity)));
        // gap até o líder da classe: corrida = segundos na pista (ou voltas atrás); treino/quali = diferença de melhor volta
        const leader = list[0];
        for (const d of list) {
          d.gap = null; d.gapLaps = 0;
          if (!leader || d === leader) continue;
          if (liveRace) {
            const lapsBehind = Math.floor(leader.progress - d.progress);
            if (d.finished && leader.finished) { // os dois terminaram: vale a hora da bandeirada, não a volta de desaceleração
              const fl = Math.round(leader.rankProg - d.rankProg);
              if (fl >= 1) d.gapLaps = fl; else d.gap = Math.max(0, d.finishedAt - leader.finishedAt);
              continue;
            }
            if (lapsBehind >= 1) { d.gapLaps = lapsBehind; continue; }
            if (d.estimated || leader.estimated) { d.gap = Math.max(0, leader.progress - d.progress) * (d.classEstLap > 0 ? d.classEstLap : 100); continue; }
            const lc = this.cars[leader.idx]; const dc = this.cars[d.idx];
            if (lc && dc && lc.cpt && dc.cpt && dc.cpIdx !== undefined) {
              const tl = lc.cpt.get(dc.cpIdx); const td = dc.cpt.get(dc.cpIdx);
              if (tl !== undefined && td !== undefined && td >= tl) d.gap = td - tl;
            }
            if (d.gap === null && dc && dc.cpJump) d.gap = Math.max(0, leader.progress - d.progress) * (d.classEstLap > 0 ? d.classEstLap : 100); // rebocado: pela distância
          } else if (!isRace && d.best > 0 && leader.best > 0) d.gap = d.best - leader.best;
        }
        // diferença pra MIM (coluna "Diferença pra mim"): medida direto entre você e cada carro.
        // Antes era (gap dele pro líder) − (seu gap pro líder), que some quando vocês dois estão uma volta
        // atrás do líder (ex.: depois de um reboque) — aí o gap pro líder vira "+1 V" e não tem segundos.
        if (player) {
          const pc = this.cars[player.idx];
          const estL = player.classEstLap > 0 ? player.classEstLap : (player.best > 0 ? player.best : 100);
          for (const d of list) {
            d.gapMe = null; d.lapsMe = 0;
            if (d === player) continue;
            if (liveRace) {
              if (d.progress === undefined || d.progress === null || player.progress === undefined || player.progress === null) continue;
              if (d.finished && player.finished) {
                const fl = Math.round(d.rankProg - player.rankProg);
                if (fl) d.lapsMe = fl; else d.gapMe = d.finishedAt - player.finishedAt;
                continue;
              }
              const diff = d.progress - player.progress; // + = na sua frente
              if (Math.abs(diff) >= 1) { d.lapsMe = diff > 0 ? Math.floor(diff) : -Math.floor(-diff); continue; }
              const dc = this.cars[d.idx];
              const A = diff > 0 ? dc : pc; const B = diff > 0 ? pc : dc; // A na frente, B atrás
              let g = null;
              if (!d.estimated && A && B && A.cpt && B.cpt && B.cpIdx !== undefined) {
                const ta = A.cpt.get(B.cpIdx); const tb = B.cpt.get(B.cpIdx);
                if (ta !== undefined && tb !== undefined && tb >= ta) g = tb - ta;
              }
              if (g === null) g = Math.abs(diff) * estL; // sem histórico (acabou de voltar do reboque): estimativa pela distância
              d.gapMe = diff > 0 ? -g : g;
            } else if (!isRace && d.best > 0 && player.best > 0) d.gapMe = d.best - player.best;
          }
        }
        // previsão de iRating se a corrida acabasse agora (só corrida)
        const ird = isRace ? iratingDeltas(list) : list.map(() => null);
        list.forEach((d, i) => { d.irDelta = ird[i]; });
        return {
          id: c.id, name: c.name, color: c.color, speed: c.speed,
          sof: sofOf(list.map((d) => d.irating)),
          sessionBest: isFinite(bestLap) ? bestLap : -1,
          sessionBestSectors: (this.sessionBestSectors[c.id] || []).slice(),
          drivers: list.map(slimDriver),
        };
      });
      classes.sort((a, b) => (b.speed - a.speed) || (a.id - b.id));

      // ---------- relativo ----------
      const relative = [];
      if (player && player.pct >= 0) {
        const estT = arr(t.CarIdxEstTime);
        const estLap = player.classEstLap > 0 ? player.classEstLap : (player.best > 0 ? player.best : 100);
        for (const d of drivers) {
          if (d.pct < 0 || !d.inWorld) continue;
          let rel = d.pct - player.pct;
          if (rel > 0.5) rel -= 1; if (rel < -0.5) rel += 1;
          const lapDiff = (d.prog !== null && player.prog !== null) ? d.prog - player.prog : (d.lap + d.pct) - (player.lap + player.pct);
          let lapState = 0;
          if (isRace && !d.isPlayer) {
            if (lapDiff > 0.5) lapState = 1; // vai te dar volta / está à frente em voltas
            else if (lapDiff < -0.5) lapState = -1; // você está dando volta nele
          }
          let gapS = rel * estLap;
          if (estT.length && d.classId === player.classId) {
            let g = num(estT[d.idx], 0) - num(estT[player.idx], 0);
            if (g > estLap / 2) g -= estLap; else if (g < -estLap / 2) g += estLap;
            if (Math.sign(g) === Math.sign(rel) || Math.abs(rel) < 0.002) gapS = g;
          }
          relative.push({
            idx: d.idx, name: d.name, number: d.number, classColor: d.classColor, carName: d.carName,
            licClass: d.licClass, licSr: d.licSr, pos: d.displayPos, onPit: d.onPit, flair: d.flair,
            isPlayer: d.isPlayer, gap: gapS, rel, lapState,
          });
        }
        relative.sort((a, b) => b.rel - a.rel);
      }

      // ---------- radar ----------
      const clr = num(t.CarLeftRight, 0);
      const radar = { left: 0, right: 0, ahead: null, behind: null, sideOffset: 0, leftM: [], rightM: [], cars: [], formation: false };
      const dem = spotterDemand(clr);
      radar.left = dem.l; radar.right = dem.r;
      // quali solo (Lone Qualify): os outros carros são fantasmas, não existem na pista
      const ghosts = /lone/i.test(sessionType);
      // largada/relargada com a fila formada atrás do carro-madrinha: ninguém está disputando, sem aviso
      const paceMode = num(t.PaceMode, 4);
      const myPaceLine = player ? num(arr(t.CarIdxPaceLine)[playerIdx], -1) : -1;
      // já em bandeira verde (sem amarela) não é mais formação: na largada em movimento tem que avisar na hora
      const underGreen = isRace && num(t.SessionState, 0) === 4 && !(num(t.SessionFlags, 0) & (FLAG.caution | FLAG.cautionWaving | FLAG.oneLapToGreen));
      radar.formation = paceMode >= 0 && paceMode <= 3 && myPaceLine >= 0 && !underGreen;
      // Nos ~10 s depois da largada o iRacing deixa o spotter mudo (CarLeftRight = livre mesmo com carro colado).
      // Sem ele não dá pra saber o lado: não mostra nada (o Caique prefere assim a acender os dois lados).
      const lanes = this.radarLanes || (this.radarLanes = new RadarLanes());
      const spot = { left: [], right: [], leftV: [], rightV: [], leftA: [], rightA: [], unknown: [], carM: SPOT_CAR_M, lead: SPOT_LEAD_S };
      if (player && player.pct >= 0 && !player.onPit && !ghosts && trackLen > 0) {
        const near = [];
        for (const d of drivers) {
          if (d.isPlayer || d.pct < 0 || d.onPit || !d.inWorld) continue;
          let rel = d.pct - player.pct;
          if (rel > 0.5) rel -= 1; if (rel < -0.5) rel += 1;
          const m = rel * trackLen;
          if (Math.abs(m) <= Math.max(RADAR_RANGE_M, RADAR_SEARCH_M)) near.push({ idx: d.idx, m });
        }
        const sides = lanes.update(sessionTime, near, clr);
        // ---------- spotter de barras ----------
        // NÃO espera o "livre" do spotter do iRacing (que chega atrasado): a barra mostra a sobreposição real
        // de cada carro com o seu, pela posição na pista. O iRacing só serve pra dizer DE QUE LADO o carro está.
        // Um pouquinho de antecipação (SPOT_LEAD_S): os dados chegam e são desenhados com atraso de alguns
        // centésimos; projeta a posição pra frente pela velocidade com que o carro está passando.
        const both = [];
        const sv = this.spotVel || (this.spotVel = new Map());
        for (const c of near) {
          // velocidade E aceleração da passagem: se ele vinha te passando e freou, a antecipação já desconta a
          // freada (só com a velocidade a barra continuava empurrando o carro pra frente enquanto ele ficava pra trás)
          const pv = sv.get(c.idx);
          let v = 0; let a = 0;
          if (pv && sessionTime === pv.t) { v = pv.v; a = pv.a; } // mesmo dado de antes: mantém (senão a barra tremia)
          else if (pv && sessionTime > pv.t && sessionTime - pv.t < 0.5) {
            const dt = sessionTime - pv.t;
            const kv = 1 - Math.exp(-dt / 0.06); const ka = 1 - Math.exp(-dt / 0.1);
            v = pv.v + ((c.m - pv.m) / dt - pv.v) * kv;
            a = pv.a + ((v - pv.v) / dt - pv.a) * ka;
          }
          if (!pv || sessionTime !== pv.t) sv.set(c.idx, { m: c.m, t: sessionTime, v, a });
          const ac = Math.max(-SPOT_ACC_MAX, Math.min(SPOT_ACC_MAX, a));
          const lead = Math.max(-SPOT_LEAD_MAX_M, Math.min(SPOT_LEAD_MAX_M, v * SPOT_LEAD_S + 0.5 * ac * SPOT_LEAD_S * SPOT_LEAD_S));
          const m = c.m + lead;
          if (Math.abs(m) >= SPOT_CAR_M) continue; // não encosta mais no seu carro: some na hora
          const sd = sides.get(c.idx);
          if (sd && sd.guess) { both.push(m); continue; } // carro dos dois lados: acende os dois (só não sabe quem é quem)
          const side = sd ? sd.side : lanes.sideOf(c.idx, sessionTime);
          if (!side) continue; // sem saber o lado não desenha
          (side < 0 ? spot.left : spot.right).push(Math.round(m * 100) / 100);
          (side < 0 ? spot.leftA : spot.rightA).push(Math.round(ac * 10) / 10);
          (side < 0 ? spot.leftV : spot.rightV).push(Math.round(v * 10) / 10); // velocidade relativa: o painel pode antecipar mais
        }
        if (both.length) {
          both.sort((a, b) => Math.abs(a) - Math.abs(b));
          spot.left.push(Math.round(both[0] * 100) / 100); spot.leftV.push(0); spot.leftA.push(0);
          spot.right.push(Math.round((both.length > 1 ? both[1] : both[0]) * 100) / 100); spot.rightV.push(0); spot.rightA.push(0);
        }
        if (sv.size > 80) sv.clear();
        const closest = near.reduce((b, c) => (b === null || Math.abs(c.m) < b ? Math.abs(c.m) : b), null);
        // o spotter do iRacing às vezes demora pra "limpar": se não tem nenhum carro a menos de um carro
        // de distância (pra frente ou pra trás), o lado já está livre
        const stale = (radar.left || radar.right) && (closest === null || closest > RADAR_CLEAR_M);
        if (stale) { radar.left = 0; radar.right = 0; }
        let guessed = false;
        for (const c of near) {
          const sd = stale ? null : sides.get(c.idx);
          if (sd) {
            if (sd.guess) { guessed = true; continue; } // três lado a lado ainda sem saber quem é quem
            (sd.side < 0 ? radar.leftM : radar.rightM).push(c.m);
            continue;
          }
          if (Math.abs(c.m) > RADAR_RANGE_M) continue;
          // carro fora do lado: na faixa lembrada (acabou de passar pela esquerda = continua desenhado à esquerda)
          const lane = lanes.sideOf(c.idx, sessionTime);
          let m = c.m;
          // sem aviso do spotter, um carro "sobreposto" é ruído da posição na pista: fica a um carro de distância
          if (lane === 0 && Math.abs(m) < RADAR_IN_LANE_M) m = m >= 0 ? RADAR_IN_LANE_M : -RADAR_IN_LANE_M;
          radar.cars.push({ m, lane });
          if (m >= 4.5 && (radar.ahead === null || m < radar.ahead)) radar.ahead = m;
          if (m <= -4.5 && (radar.behind === null || m > radar.behind)) radar.behind = m;
        }
        if (guessed) { radar.leftM = [0]; radar.rightM = [0]; }
        // o mais perto de cada lado primeiro
        radar.leftM.sort((a, b) => Math.abs(a) - Math.abs(b)); radar.rightM.sort((a, b) => Math.abs(a) - Math.abs(b));
        // spotter avisou mas não deu pra saber a distância (dado atrasado): desenha do lado, na altura do seu carro
        if (radar.left && !radar.leftM.length) radar.leftM.push(0);
        if (radar.right && !radar.rightM.length) radar.rightM.push(0);
        radar.left = radar.left ? Math.max(radar.left, Math.min(2, radar.leftM.length)) : 0;
        radar.right = radar.right ? Math.max(radar.right, Math.min(2, radar.rightM.length)) : 0;
        radar.sideOffset = radar.leftM.length ? radar.leftM[0] : radar.rightM.length ? radar.rightM[0] : 0;
      } else {
        lanes.update(sessionTime, [], 0);
        radar.left = 0; radar.right = 0;
      }
      if (radar.formation) { radar.left = 0; radar.right = 0; radar.leftM = []; radar.rightM = []; radar.cars = []; radar.ahead = null; radar.behind = null; }
      if (radar.formation) { spot.left = []; spot.right = []; spot.leftV = []; spot.rightV = []; spot.leftA = []; spot.rightA = []; spot.unknown = []; }
      radar.near = !!(radar.left || radar.right || radar.cars.length);
      radar.qualify = /qual/i.test(sessionType);

      // ---------- bandeiras ----------
      const sf = num(t.SessionFlags, 0);
      const flagList = [];
      for (const k of ['checkered', 'white', 'red', 'black', 'disqualify', 'repair', 'furled', 'yellowWaving', 'yellow', 'caution', 'cautionWaving', 'debris', 'blue', 'green']) {
        if (sf & FLAG[k]) flagList.push(k);
      }
      // bandeira azul: o iRacing às vezes manda na largada (contador de voltas bagunçado no grid).
      // Só mostra se tiver mesmo um carro logo atrás vindo te dar volta (ou de classe mais rápida).
      if (flagList.includes('blue') && isRace && player && player.prog !== null) {
        const early = this.progFix && this.progFix.greenAt !== null && sessionTime - this.progFix.greenAt < 45;
        const real = drivers.some((d) => {
          if (d.isPlayer || d.prog === null || d.onPit) return false;
          let rel = d.pct - player.pct; if (rel > 0.5) rel -= 1; if (rel < -0.5) rel += 1;
          if (rel > 0 || rel < -0.08) return false;
          const lapping = d.prog - player.prog > 0.5;
          const fasterClass = !early && d.classId !== player.classId && d.classSpeed > player.classSpeed;
          return lapping || fasterClass;
        });
        if (!real) flagList.splice(flagList.indexOf('blue'), 1);
      }
      let penalty = null;
      if (sf & FLAG.disqualify) penalty = 'disqualify';
      else if (sf & FLAG.black) penalty = 'black';
      else if (sf & FLAG.repair) penalty = 'repair';
      else if (sf & FLAG.furled) penalty = 'furled';
      // motivo provável da punição: o iRacing não informa o motivo na telemetria,
      // então deduzimos pelo que aconteceu logo antes (pit acima do limite, saída de pista, largada, limite de incidentes)
      const pen = this.pen;
      const sState = num(t.SessionState, 0);
      if (sState === 4 && pen.prevState !== 4 && pen.prevState !== -1) pen.raceStartAt = sessionTime;
      pen.prevState = sState;
      const pitLim = parsePitLimit(weekend.TrackPitSpeedLimit);
      const spdKmh = num(t.Speed, 0) * 3.6;
      if ((t.OnPitRoad || (player && player.onPit)) && pitLim > 0 && spdKmh > pitLim + 1.5) {
        if (sessionTime - pen.pitOverAt > 10 || sessionTime < pen.pitOverAt) pen.pitOverMax = 0; // outra passagem pelo pit
        pen.pitOverAt = sessionTime; pen.pitOverMax = Math.max(pen.pitOverMax || 0, spdKmh - pitLim);
      }
      if (num(t.PlayerTrackSurface, 3) === 0) pen.offTrackAt = sessionTime;
      if (penalty && penalty !== pen.last && penalty !== 'repair') {
        const incNow = num(t.PlayerCarMyIncidentCount, num(t.PlayerCarDriverIncidentCount, 0));
        const limRaw = (weekend.WeekendOptions && weekend.WeekendOptions.IncidentLimit) || '';
        const lim = /^\d+$/.test(String(limRaw)) ? parseInt(limRaw, 10) : 0;
        let reason = null;
        if (sessionTime - pen.pitOverAt < 6) reason = 'pitSpeeding';
        else if (isRace && sessionTime - pen.raceStartAt < 25) reason = 'jumpStart';
        else if (lim > 0 && incNow >= lim) reason = 'incidentLimit';
        else if (sessionTime - pen.offTrackAt < 6) reason = 'cutting';
        pen.reason = reason;
      }
      if (!penalty) pen.reason = null;
      // PASSAR ou PARAR? O SDK só diz "bandeira preta", não o tipo. Dá pra deduzir pela causa (Sporting Code):
      //  - passou do limite de avisos de incidentes da sessão (ex.: 17x) → drive-through: passar SEM parar (3.5.5)
      //  - cortou a pista e não devolveu o tempo (bandeira preta enrolada logo antes) → stop-and-hold: PARAR (8.1.1.5)
      //  - velocidade no pit bem acima do limite → PARAR. Visto num log real: 81 km/h com limite de 60 = 41 s parado na vaga.
      //  - um pouco acima do limite e largada queimada podem ser os dois tipos: não chuta (need = null)
      {
        const inc = num(t.PlayerCarMyIncidentCount, num(t.PlayerCarDriverIncidentCount, 0));
        const wo = weekend.WeekendOptions || {};
        const w1 = parseInt(wo.IncidentWarningInitialLimit, 10); const w2 = parseInt(wo.IncidentWarningSubsequentLimit, 10);
        const stepOf = (n) => (!(w1 > 0) || n < w1 ? 0 : 1 + (w2 > 0 ? Math.floor((n - w1) / w2) : 0));
        if (pen.incPrev !== undefined && inc < pen.incPrev) pen.incStepAt = -1e9;
        else if (pen.incPrev !== undefined && stepOf(inc) > stepOf(pen.incPrev)) pen.incStepAt = sessionTime;
        pen.incPrev = inc;
        if ((sf & FLAG.furled) && !(sf & FLAG.black)) pen.furledAt = sessionTime;
        if (penalty === 'black') {
          if (pen.last !== 'black') { pen.blackAt = sessionTime; pen.need = null; pen.stopped = false; }
          if (sessionTime - pen.blackAt < 3) { // o contador de incidentes às vezes chega um pouco depois da bandeira
            if (Math.abs(pen.blackAt - (pen.incStepAt === undefined ? -1e9 : pen.incStepAt)) < 3) { pen.need = 'pass'; pen.reason = 'incidentLimit'; }
            else if (pen.need === null && pen.blackAt - (pen.furledAt === undefined ? -1e9 : pen.furledAt) < 1.5) { pen.need = 'stop'; pen.reason = 'cutting'; }
            else if (pen.need === null && pen.reason === 'pitSpeeding' && (pen.pitOverMax || 0) >= 15) pen.need = 'stop';
          }
          if (t.PlayerCarInPitStall && num(t.Speed, 0) < 0.5) pen.stopped = true;
        } else { pen.need = null; pen.blackAt = undefined; }
      }
      // bandeira preta no iRacing = parar no box (stop-and-go ou parar e esperar). O SDK não diz qual,
      // então o aviso acompanha o que você está fazendo: indo pro box, no pit lane, parado no box,
      // saiu sem cumprir, ou cumprida.
      const onPitNow = !!t.OnPitRoad; const inStall = !!t.PlayerCarInPitStall;
      // a mesma lógica vale pro reparo obrigatório (bola laranja): entrar, parar e esperar o reparo acabar
      if (penalty === 'black' || penalty === 'repair') {
        if (pen.kind !== penalty) { pen.kind = penalty; pen.wasInPit = false; pen.leftPitAt = null; pen.sameVisit = penalty === 'black' && onPitNow; }
        if (!onPitNow) pen.sameVisit = false; // tomou a punição já dentro do pit (velocidade): essa passagem não conta, tem que voltar
        if (pen.sameVisit) { /* ainda na mesma passagem */ } else if (onPitNow) { if (!pen.wasInPit || pen.leftPitAt !== null) pen.stopped = false; pen.wasInPit = true; pen.leftPitAt = null; } else if (pen.wasInPit && pen.leftPitAt === null) pen.leftPitAt = sessionTime;
        pen.stage = pen.sameVisit ? 'go' : inStall ? 'inStall' : onPitNow ? 'pitRoad' : (pen.wasInPit && sessionTime - pen.leftPitAt > 2 ? 'notServed' : 'go');
        // passou reto pelo box e a bandeira continuou: então era de PARAR
        if (penalty === 'black' && pen.stage === 'notServed' && !pen.stopped) pen.need = 'stop';
      } else {
        if ((pen.last === 'black' || pen.last === 'repair') && pen.wasInPit) { pen.servedAt = sessionTime; pen.servedKind = pen.last; }
        pen.wasInPit = false; pen.leftPitAt = null; pen.stage = null; pen.kind = null;
      }
      // parado no box: o iRacing diz se o carro está mal estacionado (aí não conta) e quanto falta de reparo
      const svStatus = num(t.PlayerCarPitSvStatus, 0);
      const stall = {
        badPark: svStatus >= 100 && svStatus <= 104 ? svStatus : 0, // 100 muito à esquerda, 101 direita, 102 frente, 103 atrás, 104 torto
        repairLeft: Math.max(0, num(t.PitRepairLeft, 0)), optRepairLeft: Math.max(0, num(t.PitOptRepairLeft, 0)),
        serviceOn: svStatus === 1, inStall,
      };
      // reparo com o carro parado, com ou sem bandeira: o overlay mostra quanto falta pro carro ficar 100%
      const repTotal = stall.repairLeft + stall.optRepairLeft;
      if (!inStall) { pen.repairing = false; pen.repDoneAt = -1e9; } else if (repTotal > 0.5) pen.repairing = true;
      else if (pen.repairing) { pen.repairing = false; pen.repDoneAt = sessionTime; }
      stall.repairDone = inStall && sessionTime - (pen.repDoneAt === undefined ? -1e9 : pen.repDoneAt) < 8;
      pen.last = penalty;

      const primaryOrder = ['checkered', 'red', 'white', 'yellowWaving', 'cautionWaving', 'caution', 'yellow', 'debris', 'blue', 'green'];
      const primary = primaryOrder.find((k) => flagList.includes(k)) || null;

      // ---------- volta do jogador / log ----------
      const incidents = num(t.PlayerCarMyIncidentCount, num(t.PlayerCarDriverIncidentCount, 0));
      const limitRaw = (s.WeekendInfo && s.WeekendInfo.WeekendOptions && s.WeekendInfo.WeekendOptions.IncidentLimit) || '';
      const incidentLimit = /^\d+$/.test(String(limitRaw)) ? parseInt(limitRaw, 10) : 0;
      const trackTemp = num(t.TrackTempCrew, num(t.TrackTemp, 0));

      // ---------- clima ----------
      // O iRacing NÃO manda a previsão (a "caixa preta" do F11) pro SDK: só as condições de agora.
      // A tendência (chovendo mais / secando) a gente tira do histórico dos últimos minutos.
      const wk = weekend;
      const precip = Math.max(0, num(t.Precipitation, -1)); // 0..1 na linha de chegada
      const wetness = num(t.TrackWetness, 0); // 1 seca … 7 muito molhada (0 = desconhecido)
      const wh = this.wxHist || (this.wxHist = []);
      if (wh.length && sessionTime < wh[wh.length - 1].t - 1) wh.length = 0; // sessão nova
      if (!wh.length || sessionTime - wh[wh.length - 1].t >= 10) { wh.push({ t: sessionTime, p: precip, w: wetness }); if (wh.length > 40) wh.shift(); }
      const old = wh.find((e) => sessionTime - e.t <= 300) || wh[0];
      let trend = 0; // +1 piorando (mais chuva/molhando), −1 melhorando (secando)
      if (old && sessionTime - old.t >= 60) {
        if (wetness > old.w || precip - old.p > 0.05) trend = 1;
        else if (wetness < old.w || old.p - precip > 0.05) trend = -1;
      }
      const startChance = parseInt(String(wk.TrackPrecipitation || '').replace(/[^\d]/g, ''), 10);
      const myTireIdx = num(t.PlayerTireCompound, player ? num(arr(t.CarIdxTireCompound)[playerIdx], -1) : -1);
      const myTireName = String((((s.DriverInfo || {}).DriverTires || []).find((x) => num(x.TireIndex, -2) === myTireIdx) || {}).TireCompoundType || '');
      const hasWetTire = ((s.DriverInfo || {}).DriverTires || []).some((x) => /wet|rain/i.test(String(x.TireCompoundType || '')));
      const onWet = /wet|rain/i.test(myTireName);
      let tireTip = null; // só faz sentido em carro que tem pneu de chuva
      if (hasWetTire && myTireIdx >= 0) {
        if (!onWet && (wetness >= 4 || t.WeatherDeclaredWet)) tireTip = 'wantWet';
        else if (onWet && wetness > 0 && wetness <= 2 && !t.WeatherDeclaredWet && trend <= 0) tireTip = 'wantDry';
      }
      const weather = {
        precip, wetness, trend, declaredWet: !!t.WeatherDeclaredWet,
        skies: num(t.Skies, -1), // 0 limpo, 1 parcial, 2 quase nublado, 3 nublado
        air: num(t.AirTemp, 0), track: trackTemp,
        windKmh: num(t.WindVel, -1) >= 0 ? num(t.WindVel, 0) * 3.6 : -1,
        humidity: num(t.RelativeHumidity, -1),
        dynamic: /dynamic|realistic|forecast/i.test(String(wk.TrackSkies || '') + String(wk.TrackWeatherType || '')),
        startChance: Number.isFinite(startChance) ? startChance : -1,
        tireTip, onWet,
      };
      const playerLapsDone = num(t.LapCompleted, player ? player.lapsDone : 0);
      const lastNow = num(t.LapLastLapTime, -1);
      const fuel = num(t.FuelLevel, -1);
      const onPitRoad = !!t.OnPitRoad || !!(player && player.onPit);
      const raceStart = isRace && num(t.SessionState, 0) === 4 && this.progFix && this.progFix.greenAt !== null && sessionTime - this.progFix.greenAt < 20;
      const own = this.deltaTick(player, num(t.LapCurrentLapTime, -1), sessionTime, onPitRoad, raceStart);
      if (num(t.PlayerTrackSurface, 3) === 0) this.lapOffTrack = true;
      if (onPitRoad) { this.fuelLapDirty = true; this.lapHadPit = true; }
      // primeira leitura da sessão: o tempo que já está lá é de antes (não é volta nova)
      if (this.lastWritten === null) this.lastWritten = lastNow;
      if (fuel >= 0 && this.prevFuel !== null && fuel > this.prevFuel + 0.05) this.fuelLapDirty = true; // reabasteceu
      if (this.playerLapsDone === -1) { this.playerLapsDone = playerLapsDone; this.lapIncidentStart = incidents; }
      if (playerLapsDone > this.playerLapsDone) {
        // o iRacing marca a volta como completa antes de atualizar LapLastLapTime: guarda e espera o tempo novo
        // volta anterior que ficou sem tempo publicado: entra sem tempo, em vez de sumir
        if (this.pendingLap) {
          const q = this.pendingLap;
          this.laps.push({ lap: q.lap, time: -1, trackTemp: q.trackTemp, invalid: true, sectors: null, at: q.at });
        }
        this.pendingLap = {
          lap: playerLapsDone, at: sessionTime, trackTemp, reset: false, hadPit: this.lapHadPit,
          invalid: !isRace && (this.lapOffTrack || incidents > this.lapIncidentStart), // na corrida o iRacing não invalida volta
          off: this.lapOffTrack || incidents > this.lapIncidentStart, // saiu da pista / incidente (aparece riscada no log)
        };
        this.lapHadPit = onPitRoad;
        // consumo da volta (só voltas limpas, sem pit nem reabastecimento)
        if (fuel >= 0) {
          if (this.fuelLapStart !== null && !this.fuelLapDirty) {
            const used = this.fuelLapStart - fuel;
            if (used > 0.01) { this.fuelLaps.push(used); if (this.fuelLaps.length > 5) this.fuelLaps.shift(); }
          }
          this.fuelLapStart = fuel;
          this.fuelLapDirty = onPitRoad;
        }
        this.playerLapsDone = playerLapsDone;
        this.lapIncidentStart = incidents;
        this.lapOffTrack = false;
      }
      // ---------- contra o relógio (Time Trial) ----------
      // Missão do iRacing: N voltas seguidas sem nenhum incidente (dentro de 30 min). Qualquer incidente
      // zera a sequência na hora; a volta de saída do box não conta. Vale a média da melhor sequência.
      const isTT = isAttack || isTrial;
      if (isTT) {
        const tt = this.tt || (this.tt = { mode: isAttack ? 'attack' : 'trial', streak: [], lastInc: incidents, lastDone: playerLapsDone, curClean: true, curOut: true, resetAt: -99, bestAvg: -1, done: false, need: ttLapsFromSession(s, cur) });
        const offNow = num(t.PlayerTrackSurface, 3) === 0;
        if (incidents > tt.lastInc || (offNow && !onPitRoad)) {
          if (tt.streak.length || tt.curClean) { if (!tt.curOut) tt.resetAt = sessionTime; }
          if (!tt.curOut) { tt.streak = []; tt.curClean = false; }
        }
        tt.lastInc = incidents;
        if (onPitRoad) tt.curOut = true; // passou pelo box: essa volta não conta
        if (playerLapsDone > tt.lastDone) {
          if (!tt.curOut && tt.curClean) tt.streak.push({ lap: playerLapsDone, time: -1 });
          tt.curClean = true; tt.curOut = onPitRoad; tt.lastDone = playerLapsDone;
        }
        // tempos das voltas da sequência (chegam ~1 s depois da linha)
        for (const e of tt.streak) if (e.time <= 0) { const l = this.laps.find((x) => x.lap === e.lap && x.time > 0); if (l) e.time = l.time; }
        const need = tt.need > 0 ? tt.need : 0;
        if (need && tt.streak.length >= need) {
          tt.done = true;
          const win = tt.streak.slice(-need);
          if (win.every((e) => e.time > 0)) { const avg = win.reduce((a, e) => a + e.time, 0) / need; if (tt.bestAvg < 0 || avg < tt.bestAvg) tt.bestAvg = avg; }
        }
      } else this.tt = null;
      if (this.pendingLap) {
        const p = this.pendingLap;
        // Regras do Marble Trace pro LapLastLapTime:
        // - só olha depois que o relógio da volta nova zerou (senão ainda é o fim da volta anterior);
        // - o tempo vale se for diferente do ÚLTIMO TEMPO GRAVADO (o iRacing publica com atraso variável);
        // - igual ao último gravado: espera 1 s na volta nova (pode ser o iRacing atrasado);
        // - negativo = volta sem tempo (pit, reset, volta de saída): entra no log sem tempo.
        const curLap = num(t.LapCurrentLapTime, 0);
        if (curLap < 2 || curLap < (this.prevCurLap === undefined ? 1e9 : this.prevCurLap)) p.reset = true;
        const differs = Math.abs(lastNow - this.lastWritten) > 1e-4;
        const settled = p.reset && lastNow !== 0 && (differs || curLap >= LAP_SETTLE_S);
        if (settled) {
          this.lastWritten = lastNow;
          this.pendingLap = null;
          // volta de saída do box: o iRacing não cronometra; se o que está lá é o tempo antigo, ignora
          // volta com box (entrada ou saída): o iRacing não cronometra ou repete o tempo antigo.
          // Entra no log com o tempo que a gente mediu na linha, marcada como "PIT" (é mais lenta, mas vale
          // como referência do delta enquanto não tem volta melhor).
          const pitLap = p.hadPit;
          const lapNow = pitLap && !differs ? -1 : lastNow;
          {
            let timed = lapNow > 0;
            // volta inválida: o iRacing não dá o tempo (-1), então usa o que medimos na linha
            const ml = this.measuredLap;
            const measured = !timed && ml && Math.abs(ml.at - p.at) < 5 && ml.time > 10 ? ml.time : -1;
            // volta completa: aparece no overlay de setores por alguns segundos (tempo + diferença pra melhor anterior)
            const before = this.laps.filter((l) => l.time > 0 && !l.invalid).reduce((m, l) => (m < 0 || l.time < m ? l.time : m), -1);
            if (timed) this.lapShow = { time: lapNow, invalid: !!p.invalid, prevBest: before, at: sessionTime };
            this.laps.push({ lap: p.lap, time: timed ? lapNow : measured, trackTemp: p.trackTemp, invalid: pitLap ? false : (p.invalid || !timed), offTrack: !!p.off, measured: measured > 0, pit: pitLap, sectors: null, at: p.at });
            if (timed) this.adoptReference(lapNow, p.invalid && !isRace, sessionTime); // na corrida toda volta vale
            else if (pitLap && measured > 0) this.adoptReference(measured, false, sessionTime); // só vira referência se ainda não tiver nenhuma
            if (this.laps.length > 60) this.laps.shift();
          }
        }
      }
      this.prevCurLap = num(t.LapCurrentLapTime, 0);
      this.prevTickLast = lastNow;
      if (fuel >= 0) this.prevFuel = fuel;
      // setores da volta: chegam junto com a passagem pela linha (pode ser um tick antes ou depois)
      const pc = this.cars[playerIdx];
      for (const l of this.laps) {
        if (l.sectors || !pc || !pc.sectorsLastAt) continue;
        if (Math.abs(pc.sectorsLastAt - l.at) < 1.5) l.sectors = pc.sectorsLast.slice();
        else if (sessionTime - l.at > 3) l.sectors = [];
      }
      const validTimes = this.laps.filter((l) => !l.invalid && l.time > 0).map((l) => l.time);
      const logBest = validTimes.length ? Math.min(...validTimes) : -1;

      // ---------- delta ----------
      const bestLap = num(t.LapBestLapTime, -1);
      const playerClass = player ? classes.find((c) => c.id === player.classId) : null;
      const sessionBest = playerClass ? playerClass.sessionBest : -1;
      const sbs = playerClass ? playerClass.sessionBestSectors : [];
      const sessionOptimal = (sbs.length && sbs.length === sectors.length && sbs.every((x) => x > 0))
        ? sbs.reduce((a, b) => a + b, 0) : -1;
      let pbKey = null; let personalBest = -1;
      if (this.store && player) {
        pbKey = `${player.carPath}|${weekend.TrackID || weekend.TrackName || ''}`;
        personalBest = num(this.store.getPB(pbKey), -1);
        const validBest = this.ref ? this.ref.time : -1; // recorde só com volta válida
        if (validBest > 0 && (personalBest <= 0 || validBest < personalBest)) {
          this.store.setPB(pbKey, validBest); personalBest = validBest;
        }
      }
      // Delta direto do iRacing, como o Marble Trace. Três referências (escolhe no overlay):
      // sua melhor volta, a melhor da sessão (de qualquer um) ou a sua volta otimizada (melhores setores).
      const dRef = (name) => (t[name] !== undefined && t[`${name}_OK`] !== false ? num(t[name], 0) : null);
      const deltas = {
        best: dRef('LapDeltaToBestLap'),
        sessionBest: dRef('LapDeltaToSessionBestLap'),
        optimal: dRef('LapDeltaToOptimalLap'),
      };
      // o _OK do iRacing cai por um instante logo depois de uma volta nova melhor: segura o último valor até 2 s
      const dl = this.deltaLatch || (this.deltaLatch = {});
      for (const k of Object.keys(deltas)) {
        if (deltas[k] !== null) dl[k] = { v: deltas[k], at: sessionTime };
        else if (dl[k] && sessionTime - dl[k].at < 2) deltas[k] = dl[k].v;
        if (onPitRoad) deltas[k] = null;
      }
      // "Sua melhor volta" = a mesma volta que aparece na classificação (só volta VÁLIDA no treino/quali).
      // 1) se a melhor volta do iRacing é essa mesma volta: usa o delta do iRacing (o mais confiável, já
      //    funciona logo depois de abrir/atualizar o app);
      // 2) se a melhor do iRacing é uma volta inválida (mais rápida): usa o nosso delta, gravado contra a
      //    sua melhor volta válida; enquanto não tem a nossa gravação, corrige o do iRacing pela diferença.
      const offMe = official[playerIdx];
      const irBestT = num(t.LapBestLapTime, -1);
      let refBest = offMe && offMe.best > 0 ? offMe.best : (this.ref ? this.ref.time : -1);
      if (refBest <= 0 && isRace && irBestT > 0) refBest = irBestT; // na corrida toda volta vale
      if (this.ref && refBest > 0 && this.ref.time < refBest - 0.002) refBest = this.ref.time; // volta nova ainda não oficial
      const irOk = deltas.best !== null;
      let deltaVal = null; let deltaSrc = null;
      if (!onPitRoad && refBest > 0) {
        // 1º o nosso (no log real o do iRacing errava ~0,34 s por volta contra o tempo que a volta deu);
        // o do iRacing só enquanto ainda não temos a sua volta gravada (logo depois de abrir o app)
        if (own !== null && this.ref && Math.abs(this.ref.time - refBest) < 0.002) { deltaVal = own; deltaSrc = 'own'; }
        else if (irOk && irBestT > 0 && Math.abs(irBestT - refBest) < 0.002) { deltaVal = deltas.best; deltaSrc = 'iracing'; }
        else if (irOk && irBestT > 0 && player && player.pct >= 0) { deltaVal = deltas.best + (irBestT - refBest) * player.pct; deltaSrc = 'ajustado'; }
        else if (own !== null && this.ref) { deltaVal = own; deltaSrc = 'own'; }
      }
      if (isRace && player && player.finished) deltaVal = null; // terminou a corrida: volta de desaceleração não tem delta
      const refTime = refBest;
      // travou (mesmo valor por mais de 1,5 s): esconde em vez de mostrar um número parado
      if (deltaVal !== null) {
        const ds = this.deltaStale;
        if (ds && Math.abs(deltaVal - ds.v) < 0.0001) { if (sessionTime - ds.at > 3) deltaVal = null; }
        else this.deltaStale = { v: deltaVal, at: sessionTime };
      }
      const delta = {
        value: deltaVal,
        source: deltaSrc,
        byRef: { best: deltaVal, sessionBest: deltas.sessionBest, optimal: deltas.optimal },
        refTimes: { best: refBest, sessionBest: sessionBest, optimal: sessionOptimal },
        sessionOptimal,
        sessionBest,
        predicted: deltaVal !== null && refTime > 0 ? refTime + deltaVal : -1,
        personalBest,
        currentLap: num(t.LapCurrentLapTime, -1),
      };

      // ---------- sessão ----------
      const timeTotal = parseSeconds(cur.SessionTime);
      // relógio da sessão: depois da bandeirada o iRacing passa a contar o tempo da volta de desaceleração
      // (parecia que a corrida tinha recomeçado). Agora: antes da largada mostra o tempo total, na
      // bandeirada/desaceleração fica parado em 0:00 e, correndo, o relógio nunca volta pra trás.
      const ssClock = num(t.SessionState, 0);
      let clock = num(t.SessionTimeRemain, -1);
      const ck = this.clock && this.clock.num === sessionNum ? this.clock : (this.clock = { num: sessionNum, last: null, at: 0 });
      if (ssClock >= 5) clock = 0;
      else if (isRace && ssClock > 0 && ssClock < 4 && timeTotal > 0) clock = timeTotal;
      else if (clock >= 0 && ck.last !== null && ssClock === 4 && clock > ck.last + 2) clock = Math.max(0, ck.last - (sessionTime - ck.at));
      if (clock < 0 && timeTotal > 0 && ssClock === 4 && ck.last !== null) clock = 0;
      if (ssClock === 4 && clock >= 0) { ck.last = clock; ck.at = sessionTime; }
      // contagens que o iRacing mostra fora da corrida em si (com nome, pra não parecer que recomeçou):
      // antes da largada = tempo até a largada (grid); depois da bandeirada = tempo pra terminar a volta
      const rawRemain = num(t.SessionTimeRemain, -1);
      const phase = ssClock >= 6 ? 'over' : ssClock === 5 ? 'checkered' : (ssClock > 0 && ssClock < 4) ? 'grid' : 'run';
      const phaseClock = (phase === 'grid' || phase === 'checkered') && rawRemain >= 0 && rawRemain < 36000 ? rawRemain : null;
      const session = {
        type: isAttack ? 'Time Attack' : isTrial ? 'Time Trial' : sessionType,
        name: cur.SessionName || sessionType,
        timeRemain: clock,
        ended: ssClock >= 5,
        phase, phaseClock,
        timeTotal,
        lapsTotal: /^\d+$/.test(String(cur.SessionLaps)) ? parseInt(cur.SessionLaps, 10) : 0,
        lapsRemain: num(t.SessionLapsRemainEx, -1),
        lap: num(t.Lap, 0),
        trackName: weekend.TrackDisplayName || weekend.TrackName || '',
        trackTemp,
        airTemp: num(t.AirTemp, 0),
        fps: num(t.FrameRate, 0),
        isRace,
      };

      // ---------- painel ----------
      // temperatura de cada pneu: média da carcaça (esquerda/meio/direita), atualizada ao vivo
      const tireAvg = (k) => {
        const v = [t[k + 'tempCL'], t[k + 'tempCM'], t[k + 'tempCR']].filter((x) => typeof x === 'number' && isFinite(x) && x > 0);
        return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
      };
      const panel = {
        tires: [tireAvg('LF'), tireAvg('RF'), tireAvg('LR'), tireAvg('RR')],
        gear: num(t.Gear, 0),
        rpm: num(t.RPM, 0),
        speedKmh: num(t.Speed, 0) * 3.6,
        pitLimiter: !!(num(t.EngineWarnings, 0) & ENGINE_PIT_LIMITER),
        position: player ? (player.displayPos || player.classPos || 0) : 0,
        bestLap: bestLap > 0 ? bestLap : (player ? player.best : -1),
        shift: {
          first: num(driverInfo.DriverCarSLFirstRPM, 0),
          shift: num(driverInfo.DriverCarSLShiftRPM, 0),
          last: num(driverInfo.DriverCarSLLastRPM, 0),
          blink: num(driverInfo.DriverCarSLBlinkRPM, 0),
          redline: num(driverInfo.DriverCarRedLine, 0),
        },
      };

      // ---------- combustível ----------
      const fuelPerLap = this.fuelLaps.length ? this.fuelLaps.reduce((a, b) => a + b, 0) / this.fuelLaps.length : -1;
      const timedSession = timeTotal > 0 && session.timeRemain >= 0 && session.timeRemain < 360000 && !session.lapsTotal;
      const refLap = (bestLap > 0 ? bestLap : (player && player.best > 0 ? player.best : (player ? player.classEstLap : 0))) || 0;
      const myPct = player && player.pct >= 0 ? player.pct : 0;
      let lapsToGo = -1;
      if (session.lapsTotal > 0 && player) lapsToGo = Math.max(0, session.lapsTotal - (player.lapsDone + myPct));
      else if (timedSession && refLap > 0) lapsToGo = Math.max(0, Math.ceil(session.timeRemain / refLap + myPct) - myPct);
      const maxFuel = num(driverInfo.DriverCarFuelMaxLtr, 0) * (num(driverInfo.DriverCarMaxFuelPct, 1) || 1);
      const fuelState = {
        level: fuel, max: maxFuel, perLap: fuelPerLap,
        lapsLeft: fuelPerLap > 0 && fuel >= 0 ? fuel / fuelPerLap : -1,
        lapsToGo,
        toFinish: fuelPerLap > 0 && lapsToGo >= 0 && fuel >= 0 ? fuel - lapsToGo * fuelPerLap : null, // + sobra / − falta
      };

      // ---------- pit ----------
      const pitLimitKmh = parsePitLimit(weekend.TrackPitSpeedLimit);
      // o que está pedido pro próximo pit (o menu de box mostra e muda isso)
      const drvTires = ((s.DriverInfo || {}).DriverTires || []).map((x) => ({ idx: num(x.TireIndex, -1), name: String(x.TireCompoundType || '') })).filter((x) => x.idx >= 0);
      const service = t.PitSvFlags === undefined ? null : {
        flags: num(t.PitSvFlags, 0), fuel: num(t.PitSvFuel, 0), compound: num(t.PitSvTireCompound, myTireIdx),
        tires: drvTires, frAvail: num(t.FastRepairAvailable, -1),
        frLimit: parseInt(String((weekend.WeekendOptions || {}).FastRepairsLimit), 10) === 0 ? 0 : -1, // 0 = esta corrida não tem reparo rápido
        inStall: !!t.PlayerCarInPitStall, repairLeft: Math.max(0, num(t.PitRepairLeft, 0)), optRepairLeft: Math.max(0, num(t.PitOptRepairLeft, 0)),
        tc: typeof t.dcTractionControl === 'number' ? t.dcTractionControl : null,
      };
      const pit = { limiter: panel.pitLimiter, onPitRoad, speedKmh: panel.speedKmh, limitKmh: pitLimitKmh, service };

      // ---------- setores ao vivo do jogador ----------
      const live = pcar ? (pcar.secInfo || []).slice() : [];
      const lastSecs = pcar ? (pcar.secLast || []).slice() : [];
      const sinceLast = pcar && pcar.secLastAt >= 0 ? sessionTime - pcar.secLastAt : 1e9;
      const sectorState = {
        count: sectors.length,
        list: (!live.some(Boolean) && sinceLast < 6) ? lastSecs : live, // mostra a volta que acabou por 6 s
        best: pcar ? pcar.sectorsBest.slice() : [],
        currentLap: num(t.LapCurrentLapTime, -1),
        latest: null, // último setor completado (aparece por alguns segundos e some)
        now: sessionTime,
        lapDone: null, // volta que acabou de completar: { time, diff, status, at }
      };
      if (this.lapShow && sessionTime - this.lapShow.at < 6 && sessionTime >= this.lapShow.at) {
        const ls = this.lapShow; const cb = playerClass ? playerClass.sessionBest : -1;
        const diff = ls.prevBest > 0 ? ls.time - ls.prevBest : null;
        // a cor é decidida uma vez só (não fica trocando enquanto a melhor da classe atualiza)
        if (!ls.status) ls.status = ls.invalid ? 'invalid' : (cb > 0 && ls.time <= cb + 0.0005 && (ls.prevBest <= 0 || ls.time <= ls.prevBest)) ? 'purple' : (diff === null || diff <= 0) ? 'green' : 'yellow';
        sectorState.lapDone = { time: ls.time, diff, status: ls.status, at: ls.at };
      }

      {
        let latest = null;
        for (const list of [live, lastSecs]) {
          list.forEach((x, k) => { if (x && x.at !== undefined && (!latest || x.at > latest.at)) latest = { ...x, k }; });
        }
        sectorState.latest = latest;
      }
      panel.tireProfile = tireProfileOf(player);

      const warning = this.warningOf(t, incidents, sessionTime, !isRace && (this.lapOffTrack || incidents > this.lapIncidentStart));
      // "correndo" = no carro, na pista, fora do pit e a sessão ainda não acabou; senão o overlay de incidentes mostra o resumo
      const driving = !!t.IsOnTrack && !onPitRoad && num(t.SessionState, 4) < 5;

      return {
        connected: true,
        nowMs,
        profileKey: profileKeyOf(isAttack || isTrial ? 'race' : sessionType), // contra o tempo usa o layout da corrida
        fuel: fuelState,
        pit,
        sectors: sectorState,
        playerIdx,
        playerClassId: player ? player.classId : null,
        multiclass: classes.length > 1,
        sectorsCount: sectors.length,
        classes,
        relative,
        radar, spot,
        raceFinished: isRace && (!!(player && player.finished) || num(t.SessionState, 0) >= 6),
        inCar: !!t.IsOnTrack, // segurou ESC / está na garagem = false
        // o iRacing acende a quadriculada ANTES de você cruzar: até lá é 'cruze a linha', não 'acabou'
        flags: { list: flagList, primary, toLine: primary === 'checkered' && isRace && !!t.IsOnTrack && num(t.SessionState, 0) < 6 && !!player && player.inWorld && !player.finished, penalty, reason: this.pen.reason, stage: this.pen.stage, need: this.pen.need || null, stopped: !!this.pen.stopped, served: sessionTime - this.pen.servedAt < 5, servedKind: this.pen.servedKind || 'black', stall },
        incidents: { count: incidents, limit: incidentLimit, driving, breakdown: this.incBreakdown() },
        timetrial: this.tt ? { active: true, mode: this.tt.mode,
          bestLap: this.laps.filter((l) => l.time > 0 && !l.invalid).reduce((m, l) => (m < 0 || l.time < m ? l.time : m), -1),
          lastLap: this.laps.length ? this.laps[this.laps.length - 1].time : -1, lastInvalid: this.laps.length ? !!this.laps[this.laps.length - 1].invalid : false,
          need: this.tt.need, streak: this.tt.streak.map((e) => e.time), curClean: this.tt.curClean, curOut: this.tt.curOut,
          resetAgo: sessionTime - this.tt.resetAt, done: this.tt.done, bestAvg: this.tt.bestAvg, timeLeft: num(t.SessionTimeRemain, -1), onTrack: !!t.IsOnTrack } : null,
        warning,
        incWarning: this.incWarn,
        laps: { list: this.laps.slice(), best: logBest },
        weather,
        delta,
        session,
        panel,
      };
    }

    // Avisos que o iRacing só manda no chat: saída de pista e incidente novo
    warningOf(t, incidents, now, lapInvalid) {
      const w = this.warn;
      const surf = num(t.PlayerTrackSurface, 3);
      const off = surf === 0 && !!t.IsOnTrack;
      if (off) w.offAt = now;
      if (w.incPrev === null || incidents < w.incPrev) w.incPrev = incidents;
      if (incidents > w.incPrev) {
        const d = incidents - w.incPrev;
        w.incDelta = d; w.incAt = now; w.incPrev = incidents;
        // o iRacing às vezes sobe 1x e logo depois "promove" pra 2x: junta o que vier em até 2,5 s num incidente só
        const last = this.incEvents[this.incEvents.length - 1];
        if (last && now - last.at < 2.5) { last.points += d; last.at = now; } else this.incEvents.push({ points: d, at: now });
      }
      // aviso rápido de incidente novo: aparece por 5 s e some (o contador continua no overlay de Incidentes)
      const last = this.incEvents[this.incEvents.length - 1];
      this.incWarn = last && now - last.at < INC_WARN_S
        ? { kind: { 1: 'offTrack', 2: 'lostControl', 4: 'contact' }[last.points] || 'incident', inc: last.points } : null;
      // volta inválida (treino/quali): aparece por 5 s quando a volta deixa de valer e some
      if (!lapInvalid) w.invAt = null;
      else if (w.invAt === null || w.invAt === undefined) w.invAt = now;
      if (lapInvalid && t.IsOnTrack && now - w.invAt < LAP_INVALID_S) return { kind: 'lapInvalid', inc: 0 };
      if (off || now - w.offAt < 2) return { kind: 'offTrackNow', inc: 0 };
      return null;
    }

    // resumo dos incidentes da sessão: quantas vezes cada tipo (1x saída de pista, 2x perda de controle, 4x contato)
    incBreakdown() {
      const kinds = { 1: 'offTrack', 2: 'lostControl', 4: 'contact' };
      const map = {};
      for (const e of this.incEvents) {
        const k = kinds[e.points] || 'incident';
        if (!map[k]) map[k] = { kind: k, times: 0, points: 0 };
        map[k].times += 1; map[k].points += e.points;
      }
      return Object.values(map).sort((a, b) => b.points - a.points);
    }

    // Grava a volta atual (fração da pista x tempo) e devolve o delta contra a referência.
    // Visto no log real: depois de cruzar a linha o iRacing ainda continua contando o relógio da volta
    // anterior por ~1,5 s (LapCurrentLapTime só zera depois). Nesse intervalo não grava nada e o delta
    // fica parado no valor com que você cruzou a linha (o resultado da volta).
    deltaTick(player, curTime, sessionTime, onPit, raceStart) {
      if (!player || player.pct < 0) { this.trace = null; this.prevPct = -1; this.lineCrossAt = undefined; return null; }
      const pct = player.pct;
      // largada: o grid costuma ficar DEPOIS da linha, então a 1ª volta não começa cruzando a linha.
      // Grava desde a bandeira verde: a 1ª volta vira referência e o delta já aparece na 2ª volta.
      if (!this.trace && raceStart && !onPit && pct < 0.1) this.trace = { pts: [], ok: true, hold: false, lineAt: sessionTime };
      if (this.prevPct >= 0 && pct < this.prevPct - 0.5) {
        // tempo da volta medido por nós (hora exata em que cruzou a linha). Serve pra volta inválida,
        // que o iRacing não publica (manda -1), continuar aparecendo no lap log (riscada).
        const span = (1 - this.prevPct) + pct;
        const tc = this.prevT !== undefined && span > 0 ? this.prevT + (sessionTime - this.prevT) * ((1 - this.prevPct) / span) : sessionTime;
        if (this.lineCrossAt !== undefined && this.trace && this.trace.pts.length > 20) this.measuredLap = { time: tc - this.lineCrossAt, at: sessionTime };
        this.lineCrossAt = tc;
        // cruzou a linha: a volta gravada vira candidata a referência
        if (this.trace && this.trace.ok && this.trace.pts.length > 50 && this.trace.pts[0][0] < 0.1) this.candidate = this.trace;
        this.trace = { pts: [], ok: true, hold: curTime > 5, lineAt: sessionTime }; // volta com box também grava (vira referência se não tiver outra)
        // o tempo oficial pode ter chegado antes da fração zerar
        const rp = this.refPending; this.refPending = null;
        if (rp && sessionTime - rp.at < 5) this.adoptReference(rp.time, rp.invalid, sessionTime);
      } else if (this.trace && (pct - this.prevPct > 0.25 || pct < this.prevPct - 0.01)) {
        this.trace.ok = false; // pulou (reset, reboque) ou andou bastante pra trás: essa volta não serve de referência
      }
      const tr = this.trace;
      if (tr && tr.hold && (curTime < 5 || sessionTime - tr.lineAt > 4)) tr.hold = false; // relógio da volta nova começou
      if (tr && !tr.hold && curTime >= 0) {
        const pts = tr.pts;
        if (!pts.length || pct > pts[pts.length - 1][0]) pts.push([pct, curTime]);
      }
      this.prevPct = pct; this.prevT = sessionTime;
      // o relógio da volta parou de andar: trata como travado
      if (curTime !== this.lastCur) { this.lastCur = curTime; this.lastCurAt = sessionTime; }
      if (sessionTime - (this.lastCurAt || 0) > 1) return null;
      // referência: a melhor volta válida (a mesma da classificação)
      const ref = this.ref;
      if (!ref || curTime < 0 || !tr || onPit) return null;
      this.refInUse = ref;
      if (tr.hold) return this.lastOwn !== undefined ? this.lastOwn : null; // resultado da volta que acabou
      const v = curTime - interpRef(ref.pts, pct, ref.time);
      this.lastOwn = v;
      return v;
    }

    adoptReference(lapTime, invalid, now) {
      const c = this.candidate; this.candidate = null;
      if (!c) { this.refPending = { time: lapTime, invalid, at: now }; return; }
      if (!(lapTime > 0)) return;
      const last = c.pts[c.pts.length - 1];
      if (!last || last[0] < 0.97) return;
      if (invalid) { if (!this.refAny || lapTime < this.refAny.time) this.refAny = { pts: c.pts, time: lapTime }; return; }
      if (this.ref && lapTime >= this.ref.time) return;
      this.ref = { pts: c.pts, time: lapTime };
    }

    // Rastreia a passagem de cada carro pelos pontos de setor pra calcular os tempos de setor de todos.
    trackCar(idx, pct, lapsDone, time, sectors, inPit, lastLap, nowMs) {
      let c = this.cars[idx];
      if (!c) {
        c = this.cars[idx] = {
          prevPct: pct, prevTime: time, prevLaps: lapsDone, prevLast: lastLap, crossTimes: [], valid: false,
          sectorsCur: [], sectorsLast: [], sectorsBest: [], lastLapAt: 0, secInfo: [], secLast: [], secLastAt: -1,
        };
        return c;
      }
      // o iRacing conta a volta um instante antes de publicar o tempo dela: só pisca quando o tempo novo chega
      if (lastLap > 0 && lastLap !== c.prevLast) c.lastLapAt = nowMs;
      // distância total percorrida (voltas + fração), sem pulos na linha de chegada
      if (pct >= 0 && lapsDone >= 0) {
        // perto da linha de chegada a fração da volta e a contagem de voltas não mudam no mesmo instante.
        // "adj" corrige só nesse intervalo e se desfaz sozinho (antes um salto de posição, como reboque
        // pro box, deixava o carro com uma volta a mais ou a menos pra sempre e bagunçava a classificação)
        if (c.adj === undefined) c.adj = 0;
        const pp = c.progPct; const pl = c.progLaps;
        if (pp !== undefined && pl !== undefined) {
          if (lapsDone !== pl) c.adj = (pct > 0.75 && lapsDone === pl + 1) ? -1 : 0; // contagem subiu antes da fração zerar?
          else if (pp > 0.75 && pct < 0.25) c.adj = c.adj === -1 ? 0 : 1; // fração zerou: espera a contagem (ou fecha o -1)
          else if (pct >= 0.25 && pct <= 0.75) c.adj = 0; // longe da linha: nunca tem correção
          else if (c.adj === 1 && pct > 0.75) c.adj = 0;
          // a contagem e a fração se acertam em menos de 1 s. Se não acertou, não foi a linha: foi reboque pro box
          // (ou sumiu dos dados e voltou). Sem isso o carro rebocado ganhava uma volta de graça.
          if (c.adj === 0) c.adjAt = undefined; else if (c.adjAt === undefined) c.adjAt = time;
          if (c.adj !== 0 && (time - c.adjAt > 2 || time < c.adjAt || (c.progT !== undefined && time - c.progT > 1.5))) { c.adj = 0; c.adjAt = undefined; }
        }
        c.progT = time; c.progPct = pct; c.progLaps = lapsDone;
        const prog = lapsDone + pct + c.adj;
        // tempo em que o carro passou por cada um dos 100 pontos da volta (pra calcular gap em segundos)
        const idx = Math.floor(prog * GAP_CP);
        if (c.cpIdx === undefined || idx < c.cpIdx - Math.max(3, GAP_CP * 0.05) || idx > c.cpIdx + GAP_CP) {
          // andou pra trás mais que 5% da volta = reboque: os tempos antigos não valem mais (mostrava +27 s pra quem estava lá atrás)
          c.cpJump = c.cpIdx !== undefined && idx < c.cpIdx;
          c.cpIdx = idx; c.cpt = new Map();
        } else if (idx > c.cpIdx && c.cpProg !== undefined) {
          for (let k = c.cpIdx + 1; k <= idx; k++) {
            const f = Math.min(1, Math.max(0, (k / GAP_CP - c.cpProg) / Math.max(1e-9, prog - c.cpProg)));
            c.cpt.set(k, c.prevTime + (time - c.prevTime) * f);
          }
          c.cpIdx = idx;
          if (c.cpt.size > GAP_CP * 3) for (const key of c.cpt.keys()) { if (key < idx - GAP_CP * 2.5) c.cpt.delete(key); else break; }
        }
        c.cpProg = prog;
        c.prog = prog;
      }
      c.prevLast = lastLap;
      c.prevLaps = lapsDone;
      if (pct < 0 || inPit) { c.valid = false; c.crossTimes = []; c.secInfo = []; c.prevPct = pct; c.prevTime = time; return c; }
      const prev = c.prevPct;
      const dt = time - c.prevTime;
      if (prev < 0 || dt <= 0 || dt > 2) { c.prevPct = pct; c.prevTime = time; c.valid = false; c.secInfo = []; return c; }
      let moved = pct - prev;
      const wrapped = moved < -0.5;
      if (wrapped) moved += 1;
      // online a posição dos carros "treme" um pouquinho pra trás: ignora a amostra em vez de perder a volta
      if (moved <= 0 && moved > -0.003) return c;
      if (moved < 0 || moved > 0.08) { c.prevPct = pct; c.prevTime = time; c.valid = false; c.secInfo = []; return c; }

      // fronteiras cruzadas nesse tick
      const crossings = [];
      for (let i = 0; i < sectors.length; i++) {
        const b = sectors[i];
        let hit = false; let frac = 0;
        if (!wrapped) { if (prev < b && pct >= b) { hit = true; frac = (b - prev) / moved; } }
        else {
          const b2 = b === 0 ? 1 : b;
          if (prev < b2 || pct >= b) {
            const target = (prev < b2) ? b2 : b + 1;
            if (target - prev <= moved + 1e-9) { hit = true; frac = (target - prev) / moved; }
          }
        }
        if (hit) crossings.push({ i, at: c.prevTime + dt * frac });
      }
      crossings.sort((a, b) => a.at - b.at);
      for (const x of crossings) {
        if (x.i === 0) {
          // linha de chegada: fecha a volta
          if (c.valid && c.lastCross && c.lastCross.i === sectors.length - 1) {
            const n = sectors.length - 1; const v = x.at - c.lastCross.at;
            c.sectorsCur[n] = v;
            c.secInfo[n] = { v, prevBest: c.sectorsBest[n] > 0 ? c.sectorsBest[n] : -1, at: x.at };
          }
          if (c.valid && c.sectorsCur.length === sectors.length && c.sectorsCur.every((v) => v > 0)) {
            c.sectorsLast = c.sectorsCur.slice();
            c.sectorsLastAt = x.at;
            c.secLast = c.secInfo.slice();
            c.secLastAt = x.at;
          }
          c.sectorsCur = [];
          c.secInfo = [];
          c.valid = true;
        } else if (c.lastCross && c.lastCross.i === x.i - 1 && c.valid) {
          const v = x.at - c.lastCross.at;
          c.sectorsCur[x.i - 1] = v;
          c.secInfo[x.i - 1] = { v, prevBest: c.sectorsBest[x.i - 1] > 0 ? c.sectorsBest[x.i - 1] : -1, at: x.at };
        }
        if (c.valid && x.i > 0 && c.sectorsCur[x.i - 1] > 0) {
          const v = c.sectorsCur[x.i - 1];
          if (!(c.sectorsBest[x.i - 1] > 0) || v < c.sectorsBest[x.i - 1]) c.sectorsBest[x.i - 1] = v;
        }
        if (x.i === 0 && c.sectorsLast.length) {
          const n = sectors.length - 1; const v = c.sectorsLast[n];
          if (v > 0 && (!(c.sectorsBest[n] > 0) || v < c.sectorsBest[n])) c.sectorsBest[n] = v;
        }
        c.lastCross = x;
      }
      // setores da volta atual aparecem assim que completados
      c.sectorsLive = c.sectorsCur.slice();
      c.prevPct = pct; c.prevTime = time;
      return c;
    }
  }

  const GAP_CP = 100;
  const LAP_SETTLE_S = 2.5;
  const LAP_INVALID_S = 5; // quanto tempo o aviso de volta inválida fica na tela
  const INC_WARN_S = 5; // segundos que o aviso de incidente fica na tela

  // estimativa de iRating (fórmula usada pela comunidade); positions = posição na classe (1 = primeiro)
  function iratingDeltas(list) {
    const n = list.length;
    if (n < 2) return list.map(() => null);
    const BR1 = 1600 / Math.LN2;
    const ir = list.map((d) => (d.irating > 0 ? d.irating : 1350));
    const e = ir.map((r) => Math.exp(-r / BR1));
    const chance = (a, b) => ((1 - e[a]) * e[b]) / ((1 - e[b]) * e[a] + (1 - e[a]) * e[b]);
    return list.map((d, i) => {
      let expected = -0.5;
      for (let j = 0; j < n; j++) expected += chance(i, j);
      const p = i + 1;
      const fudge = (n / 2 - p) / 100;
      return Math.round(((n - p - expected - fudge) * 200) / n);
    });
  }

  function slimDriver(d) {
    return {
      idx: d.idx, name: d.name, number: d.number, carName: d.carName, classColor: d.classColor,
      irating: d.irating, licClass: d.licClass, licSr: d.licSr, pos: d.displayPos,
      best: d.best, last: d.last, lastLapAt: d.lastLapAt,
      sectorsLast: d.sectorsLast.slice(), sectorsBest: d.sectorsBest.slice(),
      onPit: d.onPit, isPlayer: d.isPlayer, lapsDone: d.lapsDone, flair: d.flair, finished: !!d.finished,
      out: (d.raceOut ? !!d.retired : !d.inWorld) && !d.finished && !d.isPlayer, // corrida: só abandono de verdade; treino/quali: não está na pista
      tire: d.tire, tireName: d.tireName, p2p: d.p2p, fastRepairs: d.fastRepairs,
      gap: d.gap === undefined ? null : d.gap, gapLaps: d.gapLaps || 0, gapMe: d.gapMe === undefined ? null : d.gapMe, lapsMe: d.lapsMe || 0, irDelta: d.irDelta === undefined ? null : d.irDelta,
    };
  }

  return { StateBuilder, RadarLanes, FLAG, parseTrackLengthM, shortLicense, sofOf, profileKeyOf, tireProfileOf };
}));
