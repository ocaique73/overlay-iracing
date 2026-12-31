'use strict';
// O Windows 11 "economiza energia" (EcoQoS / modo de eficiência) nos programas que não estão em primeiro
// plano: com o jogo na frente, o overlay ficava rodando ~20 vezes por segundo e às vezes travava 1 a 8 s
// (visto no log de diagnóstico). Era isso que atrasava o spotter, a classificação e o delta.
// Aqui: prioridade acima do normal, sem economia de energia e relógio do Windows em 1 ms,
// pro processo principal e pra todas as janelas dos overlays.
const os = require('os');

let k32 = null; let winmm = null; let koffi = null;
function load() {
  if (process.platform !== 'win32' || k32) return !!k32;
  try {
    koffi = require('koffi');
    const k = koffi.load('kernel32.dll');
    k32 = {
      OpenProcess: k.func('uintptr_t __stdcall OpenProcess(uint32_t access, int inherit, uint32_t pid)'),
      CloseHandle: k.func('int __stdcall CloseHandle(uintptr_t h)'),
      SetProcessInformation: k.func('int __stdcall SetProcessInformation(uintptr_t h, int cls, _In_ uint8_t *info, uint32_t size)'),
    };
    try { const w = koffi.load('winmm.dll'); winmm = { timeBeginPeriod: w.func('uint32_t __stdcall timeBeginPeriod(uint32_t ms)') }; } catch (e) { winmm = null; }
  } catch (e) { k32 = null; }
  return !!k32;
}

const PROCESS_SET_INFORMATION = 0x0200;
const PROCESS_SET_LIMITED_INFORMATION = 0x2000;
const ProcessPowerThrottling = 4;
// PROCESS_POWER_THROTTLING_STATE { Version=1, ControlMask=EXECUTION_SPEED|IGNORE_TIMER_RESOLUTION, StateMask=0 (desligado) }
const THROTTLE_OFF = Buffer.from(new Uint32Array([1, 0x1 | 0x4, 0]).buffer);

function noThrottle(pid) {
  if (!load()) return false;
  const h = k32.OpenProcess(PROCESS_SET_INFORMATION | PROCESS_SET_LIMITED_INFORMATION, 0, pid);
  if (!h) return false;
  try { return !!k32.SetProcessInformation(h, ProcessPowerThrottling, THROTTLE_OFF, THROTTLE_OFF.length); } finally { k32.CloseHandle(h); }
}

const done = new Set();
function boost(pid) {
  if (done.has(pid)) return;
  done.add(pid);
  try { os.setPriority(pid, os.constants.priority.PRIORITY_ABOVE_NORMAL); } catch (e) { /* sem permissão: segue */ }
  try { noThrottle(pid); } catch (e) { /* idem */ }
}

function setupPerformance(app) {
  if (process.platform !== 'win32') return;
  boost(process.pid);
  if (load() && winmm) { try { winmm.timeBeginPeriod(1); } catch (e) { /* */ } }
  // janelas dos overlays (cada uma é um processo): aplica nas novas a cada 5 s
  const all = () => { try { for (const m of app.getAppMetrics()) boost(m.pid); } catch (e) { /* */ } };
  setTimeout(all, 1500);
  setInterval(all, 5000);
  app.on('web-contents-created', (e, wc) => wc.once('did-finish-load', all)); // janela nova já nasce sem economia de energia
}

// só segura o Windows acordado com o iRacing aberto (guardado na bandeja, o PC pode dormir normalmente)
let blockId = null;
function setGameActive(on) {
  try {
    const { powerSaveBlocker } = require('electron');
    if (on && blockId === null) blockId = powerSaveBlocker.start('prevent-app-suspension');
    else if (!on && blockId !== null) { powerSaveBlocker.stop(blockId); blockId = null; }
  } catch (e) { /* */ }
}

module.exports = { setupPerformance, setGameActive };
