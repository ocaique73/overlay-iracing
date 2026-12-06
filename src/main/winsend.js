'use strict';
// Fala com o iRacing pelo Windows:
// - comandos de pit: mensagem "IRSDK_BROADCASTMSG" (o jeito oficial do SDK, igual ao chat #fuel/#ws/#clear)
// - teclas: aperta uma tecla como se fosse no teclado (só pro TC, que não tem comando no SDK)
let u32 = null; let msgId = 0;

function load() {
  if (process.platform !== 'win32') return false;
  if (u32) return true;
  try {
    const koffi = require('koffi');
    const u = koffi.load('user32.dll');
    u32 = {
      RegisterWindowMessageA: u.func('uint32_t __stdcall RegisterWindowMessageA(const char *name)'),
      SendNotifyMessageA: u.func('int __stdcall SendNotifyMessageA(uintptr_t hwnd, uint32_t msg, uintptr_t wParam, intptr_t lParam)'),
      keybd_event: u.func('void __stdcall keybd_event(uint8_t vk, uint8_t scan, uint32_t flags, uintptr_t extra)'),
      MapVirtualKeyA: u.func('uint32_t __stdcall MapVirtualKeyA(uint32_t code, uint32_t type)'),
    };
    msgId = u32.RegisterWindowMessageA('IRSDK_BROADCASTMSG');
  } catch (e) { u32 = null; }
  return !!u32;
}

const HWND_BROADCAST = 0xffff;
const BROADCAST_PIT_COMMAND = 7; // irsdk_BroadcastPitCommand

function pitCommand(cmd, value) {
  if (!load() || !msgId) return false;
  const wParam = (BROADCAST_PIT_COMMAND & 0xffff) | ((cmd & 0xffff) << 16);
  return !!u32.SendNotifyMessageA(HWND_BROADCAST, msgId, wParam, Math.round(value || 0));
}

// teclas que dá pra escolher pro TC (as mesmas precisam estar ligadas no iRacing)
const VK = {
  '[': 0xdb, ']': 0xdd, ';': 0xba, "'": 0xde, ',': 0xbc, '.': 0xbe, '-': 0xbd, '=': 0xbb,
  'num-': 0x6d, 'num+': 0x6b, 'num/': 0x6f, 'num*': 0x6a,
  F13: 0x7c, F14: 0x7d, F15: 0x7e, F16: 0x7f,
};
const EXTENDED = new Set([0x6f]); // num/ é tecla estendida

function pressKey(name) {
  if (!load()) return false;
  const vk = VK[name];
  if (!vk) return false;
  const scan = u32.MapVirtualKeyA(vk, 0) & 0xff; // MAPVK_VK_TO_VSC: o jogo lê o código de varredura
  const ext = EXTENDED.has(vk) ? 0x1 : 0;
  u32.keybd_event(vk, scan, 0x8 | ext, 0); // KEYEVENTF_SCANCODE
  setTimeout(() => { try { u32.keybd_event(vk, scan, 0x8 | 0x2 | ext, 0); } catch (e) { /* */ } }, 40); // solta depois de 40 ms (o jogo precisa ver a tecla apertada)
  return true;
}

module.exports = { pitCommand, pressKey, TC_KEYS: Object.keys(VK) };
