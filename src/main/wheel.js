'use strict';
// Lê os botões do volante (G29 e qualquer outro) pelo joystick do Windows (winmm), mesmo com o jogo na frente.
// Só LÊ: não dá pra impedir o iRacing de ver o mesmo botão.
let winmm = null; let koffi = null; let INFO = null; let failed = false; let loadError = '';

function load() {
  if (process.platform !== 'win32') return false;
  if (winmm) return true;
  if (failed) return false;
  try {
    koffi = require('koffi');
    INFO = koffi.struct('JOYINFOEX', {
      dwSize: 'uint32_t', dwFlags: 'uint32_t', dwXpos: 'uint32_t', dwYpos: 'uint32_t', dwZpos: 'uint32_t', dwRpos: 'uint32_t',
      dwUpos: 'uint32_t', dwVpos: 'uint32_t', dwButtons: 'uint32_t', dwButtonNumber: 'uint32_t', dwPOV: 'uint32_t', dwReserved1: 'uint32_t', dwReserved2: 'uint32_t',
    });
    koffi.struct('JOYCAPSA', {
      wMid: 'uint16_t', wPid: 'uint16_t', szPname: koffi.array('char', 32, 'String'),
      wXmin: 'uint32_t', wXmax: 'uint32_t', wYmin: 'uint32_t', wYmax: 'uint32_t', wZmin: 'uint32_t', wZmax: 'uint32_t',
      wNumButtons: 'uint32_t', wPeriodMin: 'uint32_t', wPeriodMax: 'uint32_t', wRmin: 'uint32_t', wRmax: 'uint32_t',
      wUmin: 'uint32_t', wUmax: 'uint32_t', wVmin: 'uint32_t', wVmax: 'uint32_t', wCaps: 'uint32_t', wMaxAxes: 'uint32_t',
      wNumAxes: 'uint32_t', wMaxButtons: 'uint32_t', szRegKey: koffi.array('char', 32, 'String'), szOEMVxD: koffi.array('char', 260, 'String'),
    });
    const w = koffi.load('winmm.dll');
    winmm = {
      joyGetPosEx: w.func('uint32_t __stdcall joyGetPosEx(uint32_t id, _Inout_ JOYINFOEX *info)'),
      joyGetDevCapsA: w.func('uint32_t __stdcall joyGetDevCapsA(uintptr_t id, _Out_ JOYCAPSA *caps, uint32_t size)'),
    };
  } catch (e) { winmm = null; failed = true; loadError = String((e && e.message) || e); }
  return !!winmm;
}

const JOY_RETURNBUTTONS = 0x80; const JOY_RETURNPOV = 0x40;
const MAX_IDS = 16;

class Wheel {
  // onEvent({ type: 'button', n }) ou ({ type: 'pov', dir: 'up'|'down'|'left'|'right' }) — só na hora que aperta
  constructor(onEvent, reader) {
    this.onEvent = onEvent; this.reader = reader || null; // reader: só pros testes
    this.ids = []; this.names = []; this.scanAt = 0; this.prev = {}; this.onChange = null;
  }

  poll(now) {
    if (!this.reader && !load()) return;
    // procura volantes ligados a cada 3 s (ler um ID vazio é lento, então só lê os que existem)
    if (now - this.scanAt > 3000) {
      this.scanAt = now; const ids = [];
      for (let id = 0; id < MAX_IDS; id++) if (this.read(id)) ids.push(id);
      if (ids.join() !== this.ids.join()) { this.ids = ids; this.names = ids.map((id) => this.caps(id)); if (this.onChange) this.onChange(); }
    }
    for (const id of this.ids) {
      if (!this.reader && this.names.some((d) => d.id === id && !d.buttons)) continue; // aparelho sem botão: não perde tempo lendo
      const r = this.read(id);
      if (!r) continue;
      const p = this.prev[id] || { b: r.b, pov: r.pov };
      const down = (r.b >>> 0) & ~(p.b >>> 0);
      for (let i = 0; i < 32; i++) if (down & (1 << i)) this.onEvent({ type: 'button', n: i + 1, id });
      const d = povDir(r.pov);
      if (d && d !== povDir(p.pov)) this.onEvent({ type: 'pov', dir: d, id });
      else if (d && d === povDir(p.pov)) this.onEvent({ type: 'povHold', dir: d, id });
      this.prev[id] = r;
    }
  }

  caps(id) {
    if (this.reader || !winmm) return { id, name: 'teste', buttons: 0 };
    try {
      const c = {};
      const r = winmm.joyGetDevCapsA(id, c, 404);
      return r === 0 ? { id, name: String(c.szPname || '').trim(), buttons: c.wNumButtons } : { id, name: `erro ${r}`, buttons: 0 };
    } catch (e) { return { id, name: 'erro: ' + e.message, buttons: 0 }; }
  }

  status() {
    return { platform: process.platform, loaded: !!winmm || !!this.reader, error: loadError, devices: this.names || [] };
  }

  read(id) {
    if (this.reader) return this.reader(id);
    const info = { dwSize: 52, dwFlags: JOY_RETURNBUTTONS | JOY_RETURNPOV, dwXpos: 0, dwYpos: 0, dwZpos: 0, dwRpos: 0, dwUpos: 0, dwVpos: 0, dwButtons: 0, dwButtonNumber: 0, dwPOV: 0xffff, dwReserved1: 0, dwReserved2: 0 };
    try { if (winmm.joyGetPosEx(id, info) !== 0) return null; } catch (e) { return null; }
    return { b: info.dwButtons, pov: info.dwPOV };
  }
}

// direcional (POV) em centésimos de grau: 0 cima, 9000 direita, 18000 baixo, 27000 esquerda, 65535 solto
function povDir(v) {
  if (v === undefined || v === null || v > 36000) return null;
  const a = ((v % 36000) + 36000) % 36000;
  if (a >= 31500 || a <= 4500) return 'up';
  if (a < 13500) return 'right';
  if (a <= 22500) return 'down';
  return 'left';
}

module.exports = { Wheel, povDir };
