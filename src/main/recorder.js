// Log de diagnóstico: grava a telemetria do iRacing (só o que o overlay usa) num arquivo .jsonl.gz.
// Com ele dá pra "repassar" a corrida fora do jogo e ver exatamente o que o overlay calculou em cada momento.
// Cada linha: {"t": ms, "v": {variáveis que mudaram}} ou {"t": ms, "s": sessão (YAML já lido)}.
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const KEEP = /^(CarIdx(PaceLine|PaceRow|LapDistPct|Lap|LapCompleted|Position|ClassPosition|LastLapTime|BestLapTime|OnPitRoad|TrackSurface|EstTime|TireCompound|P2P_Count|FastRepairsUsed|SessionFlags)|Lap[A-Za-z_]*|Session[A-Za-z]*|Player[A-Za-z]*|CarLeftRight|OnPitRoad|IsOnTrack|IsReplayPlaying|IsOnTrackCar|Fuel[A-Za-z]*|Track[A-Za-z]*|AirTemp|Speed|Gear|RPM|EngineWarnings|FrameRate|[LR][FR](temp|wear)[CLMR]+|PitSv[A-Za-z]*|Pit(Opt)?RepairLeft|dp[A-Za-z]*|dc[A-Za-z]*|Precipitation|WeatherDeclaredWet|Skies|Wind(Vel|Dir)|RelativeHumidity|FogLevel|AirDensity|PaceMode|CarIdxPaceLine|CarIdxPaceRow|SteeringWheel[A-Za-z_]*|SteeringWheelAngle)$/; // volante: força, clipping (limiter) pra medir o FFB
const MAX_FILES = 8;
const MAX_MS = 3 * 3600 * 1000;

function round(x) {
  if (typeof x !== 'number' || Number.isInteger(x)) return x;
  return Number(x.toPrecision(7));
}

class Recorder {
  constructor(dir, prefix) { this.dir = dir; this.prefix = prefix || 'log'; this.out = null; this.prev = {}; this.n = 0; }
  get active() { return !!this.out; }
  start() {
    fs.mkdirSync(this.dir, { recursive: true });
    // limpa só os do mesmo tipo: os automáticos de punição não podem apagar o log que você gravou
    const old = fs.readdirSync(this.dir).filter((f) => f.endsWith('.jsonl.gz') && f.startsWith(this.prefix + '-')).sort();
    while (old.length >= MAX_FILES) { try { fs.unlinkSync(path.join(this.dir, old.shift())); } catch (e) { /* */ } }
    const d = new Date(); const p = (n) => String(n).padStart(2, '0');
    this.file = path.join(this.dir, `${this.prefix}-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}.jsonl.gz`);
    const gz = zlib.createGzip({ level: 6 });
    gz.pipe(fs.createWriteStream(this.file));
    this.out = gz; this.prev = {}; this.n = 0; this.startedAt = Date.now(); this.wroteSession = false;
  }
  stop() { if (this.out) { try { this.out.end(); } catch (e) { /* */ } } this.out = null; }
  // extra: o que o overlay calculou nesse momento (ex.: o radar), pra comparar depois com o que o iRacing mandou
  write(nowMs, telemetry, session, sessionChanged, extra) {
    if (!this.out) this.start();
    if (nowMs - this.startedAt > MAX_MS) { this.stop(); this.start(); }
    if (sessionChanged || !this.wroteSession) { this.out.write(JSON.stringify({ t: nowMs, s: session }) + '\n'); this.wroteSession = true; }
    this.n += 1;
    if (this.n % 2) return; // 30 por segundo
    const drivers = (((session || {}).DriverInfo || {}).Drivers) || [];
    const nCars = Math.max(1, ...drivers.map((d) => Number(d.CarIdx) + 1 || 0));
    const v = {};
    for (const [k, raw] of Object.entries(telemetry)) {
      if (!KEEP.test(k)) continue;
      let x = Array.isArray(raw) ? raw.slice(0, k.startsWith('CarIdx') ? nCars : raw.length).map(round) : round(raw);
      const js = JSON.stringify(x);
      if (this.prev[k] === js) continue;
      this.prev[k] = js; v[k] = x;
    }
    const line = { t: nowMs, v };
    if (extra) line.o = extra;
    this.out.write(JSON.stringify(line) + '\n');
  }
}

// Gravador automático de punição: mesmo com "gravar log" desligado, guarda o último 1,5 min na memória
// e, quando aparece bandeira preta / reparo / DQ, salva tudo (o antes + até 1 min depois de acabar).
// Assim dá pra entender depois o que aconteceu sem a pessoa ter lembrado de gravar.
class PenaltyRecorder {
  constructor(dir) { this.rec = new Recorder(dir, 'punicao'); this.ring = []; this.lastSnap = 0; this.until = 0; }
  write(nowMs, telemetry, session, sessionChanged, extra, trigger) {
    if (trigger) this.until = nowMs + 60000;
    const r = this.rec;
    if (r.active) {
      r.write(nowMs, telemetry, session, sessionChanged, extra);
      if (nowMs > this.until) r.stop();
      return;
    }
    if (trigger) {
      r.start();
      r.out.write(JSON.stringify({ t: nowMs, s: session }) + '\n'); r.wroteSession = true;
      for (const l of this.ring) r.out.write(l);
      this.ring = []; r.prev = {};
      r.write(nowMs, telemetry, session, false, extra);
      return;
    }
    if (nowMs - this.lastSnap < 200) return; // memória: 5 fotos por segundo
    this.lastSnap = nowMs;
    const drivers = (((session || {}).DriverInfo || {}).Drivers) || [];
    const nCars = Math.max(1, ...drivers.map((d) => Number(d.CarIdx) + 1 || 0));
    const v = {};
    for (const [k, raw] of Object.entries(telemetry)) {
      if (!KEEP.test(k)) continue;
      v[k] = Array.isArray(raw) ? raw.slice(0, k.startsWith('CarIdx') ? nCars : raw.length).map(round) : round(raw);
    }
    this.ring.push(JSON.stringify({ t: nowMs, v }) + '\n');
    while (this.ring.length > 450) this.ring.shift();
  }
  stop() { this.rec.stop(); }
}

module.exports = { Recorder, PenaltyRecorder };
