'use strict';
const { app, BrowserWindow, ipcMain, screen, globalShortcut, shell, Tray, Menu, nativeImage } = require('electron');
const path = require('path');
const fs = require('fs');
const { Config, OVERLAYS, PROFILE_KEYS } = require('./config');
const { setupUpdater } = require('./updater');
const { setupPerformance, setGameActive } = require('./perf');

// O Windows "pausa" janelas que acha que estão cobertas (o jogo em tela cheia por baixo),
// e isso atrasava o radar. Desliga essas otimizações pras janelas do overlay.
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');
app.commandLine.appendSwitch('disable-renderer-backgrounding');
app.commandLine.appendSwitch('disable-background-timer-throttling');
app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');
const { IRacingReader, foregroundTitle } = require('./irsdk');
const { StateBuilder } = require('../shared/state');
const { Demo } = require('../shared/demo');
const { Recorder, PenaltyRecorder } = require('./recorder');
const { PitMenu } = require('./pitmenu');
const winsend = require('./winsend');
const { Wheel } = require('./wheel');
let recorder = null; let penRecorder = null;
const logsDir = () => path.join(app.getPath('documents'), 'Overlay iRacing', 'logs');

const ANCHORS = ['top-left', 'top-center', 'top-right', 'center-left', 'center', 'center-right', 'bottom-left', 'bottom-center', 'bottom-right'];
const TICK_MS = 16; // ~60 Hz, mesma taxa da telemetria do iRacing

let config;
let panelWin = null;
const windows = {}; // id -> BrowserWindow
const reader = new IRacingReader();
let builder;
let demoBuilder;
const demo = new Demo();
let lastState = { connected: false };
let lastStatus = '';

function pbStore() {
  return {
    getPB: (k) => config.data.personalBests[k],
    setPB: (k, v) => { config.data.personalBests[k] = v; config.save(); },
  };
}

// ---------------- posição e tamanho ----------------

function windowSize(o) {
  return { width: Math.max(20, Math.round(o.w * o.scale)), height: Math.max(20, Math.round(o.h * o.scale)) };
}

function anchorPosition(anchor, area, size, margin) {
  const [v, hz] = anchor === 'center' ? ['center', 'center'] : anchor.split('-');
  let x; let y;
  if (hz === 'left') x = area.x + margin;
  else if (hz === 'right') x = area.x + area.width - size.width - margin;
  else x = area.x + Math.round((area.width - size.width) / 2);
  if (v === 'top') y = area.y + margin;
  else if (v === 'bottom') y = area.y + area.height - size.height - margin;
  else y = area.y + Math.round((area.height - size.height) / 2);
  return { x, y };
}

function defaultPosition(id, ov) {
  const o = ov || config.overlay(id);
  const def = OVERLAYS[id].pos || {};
  const area = screen.getPrimaryDisplay().bounds;
  const size = windowSize(o);
  let p;
  if (def.anchor) p = anchorPosition(def.anchor, area, size, config.data.margin);
  else p = { x: area.x + Math.round(area.width * def.cx - size.width / 2), y: area.y + Math.round(area.height * def.cy - size.height / 2) };
  return { x: p.x + (def.dx || 0), y: p.y + (def.dy || 0) };
}

function applyBounds(id) {
  const win = windows[id]; const o = config.overlay(id);
  if (!win || win.isDestroyed()) return;
  const size = windowSize(o);
  win.setBounds({ x: Math.round(o.x), y: Math.round(o.y), ...size });
  win.webContents.setZoomFactor(o.scale);
}

let drag = null;
function stopDrag() { if (drag) { clearInterval(drag.timer); drag = null; } }

// Cantos mudam a escala (proporcional, canto oposto parado); laterais mudam largura/altura (colunas/linhas).
function geometryFor(mode, g, dx, dy) {
  const wpx = g.w * g.scale; const hpx = g.h * g.scale;
  if (mode === 'move') return { x: g.x + dx, y: g.y + dy };
  if (mode.length === 2) {
    const sx = mode.includes('e') ? dx : -dx; const sy = mode.includes('s') ? dy : -dy;
    const grow = Math.abs(sx) > Math.abs(sy) ? sx / wpx : sy / hpx;
    const scale = Math.min(3, Math.max(0.4, g.scale * (1 + grow)));
    const nw = g.w * scale; const nh = g.h * scale;
    return { scale, x: mode.includes('w') ? g.x + (wpx - nw) : g.x, y: mode.includes('n') ? g.y + (hpx - nh) : g.y };
  }
  if (mode === 'e') return { w: g.w + dx / g.scale };
  if (mode === 'w') { const w = Math.max(40, g.w - dx / g.scale); return { w, x: g.x + (g.w - w) * g.scale }; }
  if (mode === 's') return { h: g.h + dy / g.scale };
  if (mode === 'n') { const h = Math.max(24, g.h - dy / g.scale); return { h, y: g.y + (g.h - h) * g.scale }; }
  return {};
}

// ---------------- janelas ----------------

function createOverlay(id) {
  if (windows[id] && !windows[id].isDestroyed()) return;
  const o = config.overlay(id);
  if (o.x === undefined || o.y === undefined) Object.assign(o, defaultPosition(id));
  const size = windowSize(o);
  const locked = config.data.locked;
  const win = new BrowserWindow({
    x: Math.round(o.x), y: Math.round(o.y), ...size,
    transparent: true, frame: false, resizable: false, movable: false, skipTaskbar: true,
    alwaysOnTop: true, hasShadow: false, focusable: !locked, fullscreenable: false, show: false,
    backgroundColor: '#00000000',
    webPreferences: {
      preload: path.join(__dirname, '..', 'preload.js'),
      contextIsolation: true, nodeIntegration: false, backgroundThrottling: false,
    },
  });
  win.setAlwaysOnTop(true, 'screen-saver');
  win.setIgnoreMouseEvents(locked);
  win.loadFile(path.join(__dirname, '..', 'renderer', 'overlay.html'), { query: { id } });
  win.webContents.on('did-finish-load', () => {
    win.webContents.setZoomFactor(o.scale);
    sendConfig(id);
    delete lastVis[id]; // manda o estado de novo pra janela que acabou de abrir
    win.showInactive();
  });
  windows[id] = win;
  win.on('closed', () => { delete windows[id]; });
}

function destroyOverlay(id) {
  delete lastVis[id];
  const win = windows[id];
  if (win && !win.isDestroyed()) win.close();
  delete windows[id];
}

function overlayConfigPayload(id) {
  return {
    id, overlay: config.overlay(id), language: config.data.language,
    locked: config.data.locked, demo: config.data.demo,
    dragMode: drag && drag.id === id ? drag.mode : null,
  };
}

function sendConfig(id) {
  const win = windows[id];
  if (win && !win.isDestroyed()) win.webContents.send('config', overlayConfigPayload(id));
}

function broadcastConfig() {
  for (const id of Object.keys(windows)) sendConfig(id);
  if (panelWin && !panelWin.isDestroyed()) panelWin.webContents.send('panel:config', panelPayload());
}

// ---------------- layouts por sessão ----------------

function editOverlay(id) { return config.set(config.data.editProfile)[id]; }

// destravado: mostra o layout escolhido no painel; travado: o da sessão atual (ou o padrão)
function desiredProfile() {
  if (!config.data.locked) return config.data.editProfile;
  const k = lastState && lastState.connected && !lastState.sample ? lastState.profileKey : null;
  if (k && config.data.profiles[k]) return k;
  return 'default';
}

function syncWindows() {
  const set = config.set(config.active);
  for (const id of Object.keys(OVERLAYS)) {
    if (set[id].enabled && wantWindows()) {
      if (!windows[id] || windows[id].isDestroyed()) createOverlay(id);
      else { applyBounds(id); sendConfig(id); }
    } else destroyOverlay(id);
  }
}

function updateProfile() {
  const want = desiredProfile();
  if (want === config.active) return;
  config.active = want;
  syncWindows();
  if (panelWin && !panelWin.isDestroyed()) panelWin.webContents.send('panel:config', panelPayload());
}

function setLocked(locked) {
  config.data.locked = locked;
  // destravou no meio de uma sessão: já abre pra editar o layout dessa sessão (se existir)
  if (!locked && config.active !== 'default' && config.data.profiles[config.active]) config.data.editProfile = config.active;
  for (const win of Object.values(windows)) {
    if (win.isDestroyed()) continue;
    win.setIgnoreMouseEvents(locked);
    win.setFocusable(!locked);
  }
  config.save();
  updateProfile();
  broadcastConfig();
}

// ---------------- bandeja do Windows ----------------

let tray = null; let quitting = false; let upd = null;
const TRAY_TEXT = {
  pt: { open: 'Abrir painel', quit: 'Fechar o Overlay', hint: 'O overlay continua ligado aqui na bandeja. Clique no ícone pra abrir o painel; botão direito pra fechar de vez.' },
  en: { open: 'Open panel', quit: 'Quit Overlay', hint: 'The overlay keeps running here in the tray. Click the icon to open the panel; right-click to quit.' },
  es: { open: 'Abrir panel', quit: 'Cerrar Overlay', hint: 'El overlay sigue activo aquí en la bandeja. Haz clic en el icono para abrir el panel; clic derecho para cerrarlo.' },
};
function trayText() { return TRAY_TEXT[config.data.language] || TRAY_TEXT.pt; }
function showPanel() {
  if (!panelWin || panelWin.isDestroyed()) { createPanel(); return; }
  if (panelWin.isMinimized()) panelWin.restore();
  panelWin.show(); panelWin.focus();
}
function trayMenu() {
  if (!tray) return;
  const t = trayText();
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: t.open, click: showPanel }, { type: 'separator' }, { label: t.quit, click: () => { quitting = true; app.quit(); } },
  ]));
}
function createTray() {
  try {
    const img = nativeImage.createFromPath(path.join(__dirname, '..', 'renderer', 'icon.png')).resize({ width: 16, height: 16 });
    tray = new Tray(img);
    tray.setToolTip('Overlay iRacing');
    tray.on('click', showPanel);
    trayMenu();
  } catch (e) { tray = null; }
}

function createPanel() {
  panelWin = new BrowserWindow({
    width: 1180, height: 820, minWidth: 940, minHeight: 600, title: 'Overlay iRacing',
    icon: path.join(__dirname, '..', 'renderer', 'icon.png'),
    backgroundColor: '#14161a', autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, '..', 'preload.js'), contextIsolation: true, nodeIntegration: false },
  });
  panelWin.loadFile(path.join(__dirname, '..', 'renderer', 'panel.html'));
  // X = só fecha o painel; o app continua na bandeja (setinha ao lado do relógio) e é por lá que se fecha de vez
  panelWin.on('closed', () => {
    panelWin = null;
    if (quitting) return;
    // nada fica largado na tela: trava as posições e desliga a demonstração
    if (config.data.demo) config.data.demo = false;
    if (!config.data.locked) setLocked(true); else config.save();
    if (tray && !config.data.trayHint) {
      config.data.trayHint = true; config.save();
      try { tray.displayBalloon({ title: 'Overlay iRacing', content: trayText().hint, iconType: 'info' }); } catch (e) { /* só Windows */ }
    }
  });
  if (upd) { panelWin.on('focus', () => upd.checkSoon()); panelWin.on('show', () => upd.checkSoon()); }
}

function panelPayload() {
  return {
    language: config.data.language, locked: config.data.locked, demo: config.data.demo,
    margin: config.data.margin, onlyInCar: config.data.onlyInCar !== false, debugLog: !!config.data.debugLog, status: lastStatus,
    overlays: config.set(config.data.editProfile), editProfile: config.data.editProfile,
    profiles: Object.fromEntries(PROFILE_KEYS.map((k) => [k, !!config.data.profiles[k]])),
    activeProfile: config.active,
  };
}

// ---------------- telemetria ----------------

let lastTick = Date.now();
let wasConnected = false;
let tickN = 0;
const FAST = new Set(['delta', 'panel', 'pitmenu']);
// só estes usam a lista de carros (80% do tamanho do estado); os outros recebem sem ela
const NEEDS_CARS = new Set(['standings', 'relative', 'laplog']);
const lastVis = {}; // janela → último 'está visível?' mandado
let radarIdle = 0;

// ---------- menu de box ----------
// Comandos só vão pro iRacing de verdade (nunca no modo demonstração).
let realConnected = false;
const pitMenu = new PitMenu(
  (cmd, v) => (realConnected && !config.data.demo ? winsend.pitCommand(cmd, v) : false),
  (k) => (realConnected && !config.data.demo ? winsend.pressKey(k) : false),
);
let pmHotkey = null; let pmNavOn = false; let pmSig = '';
const NAV = { arrows: ['Up', 'Down', 'Left', 'Right'], numpad: ['num8', 'num2', 'num4', 'num6'] };
function pitMenuPush() {
  const w = windows.pitmenu;
  if (w && !w.isDestroyed() && lastState) w.webContents.send('state', { ...lastState, pitMenu: pitMenu.view() });
}
function pitMenuNav(on, keysName) {
  const keys = NAV[keysName] || NAV.arrows;
  if (on === pmNavOn) return;
  pmNavOn = on;
  if (on) {
    const now = () => Date.now();
    const acts = [() => pitMenu.move(-1, now()), () => pitMenu.move(1, now()), () => pitMenu.change(-1, now()), () => pitMenu.change(1, now())];
    keys.forEach((k, i) => { try { globalShortcut.register(k, () => { acts[i](); pitMenuPush(); }); } catch (e) { /* tecla ocupada */ } });
    pmNavKeys = keys;
  } else {
    for (const k of pmNavKeys) { try { globalShortcut.unregister(k); } catch (e) { /* */ } }
    pmNavKeys = [];
  }
}
let pmNavKeys = [];
// ---------- volante: botão abre/fecha, direcional controla ----------
const G29_PS_BUTTON = 25; // botão redondo (PS) do G29 no Windows
let padLearnUntil = 0; let padLearnPrev = null; let povHoldFrom = 0; let povLast = 0;
function setPadBtnAll(v) {
  // vale pra todos os layouts (treino, quali, corrida): é o mesmo volante
  const sets = [config.data.overlays, ...Object.values(config.data.profiles || {})];
  for (const set of sets) if (set && set.pitmenu) { set.pitmenu.options = set.pitmenu.options || {}; set.pitmenu.options.padBtn = v; }
  config.save(); broadcastConfig();
}
// diagnóstico do volante: mostra no painel e salva em logs\volante.txt (pra dar pra ver o que o Windows enxerga)
const padDiag = { gp: '', events: [], last: '' };
// no máximo 1x por segundo: antes gravava o arquivo a cada troca de marcha
let padPushT = null; let padOpenAt = null;
function padInfoPush() {
  if (!padPushT) padPushT = setTimeout(() => { padPushT = null; padInfoPushNow(); }, padLearnUntil ? 50 : 1000);
}
function padInfoPushNow() {
  const st = wheel.status();
  const devs = st.devices.map((d) => `${d.name || '?'} (${d.buttons} botões)`);
  if (!devs.length && padDiag.gp) devs.push(padDiag.gp.replace(/^\d+:/, ''));
  const info = { devices: devs, none: 'nenhum volante encontrado', last: padDiag.last, lastLbl: 'último:' };
  if (panelWin && !panelWin.isDestroyed()) panelWin.webContents.send('panel:pad', info);
  try {
    const txt = [`Overlay iRacing ${app.getVersion()} · ${new Date().toLocaleString()}`,
      `joystick do Windows (winmm): ${st.loaded ? 'ok' : 'não carregou'} ${st.error || ''}`,
      `volantes pelo winmm: ${st.devices.map((d) => `#${d.id} ${d.name} (${d.buttons} botões)`).join(' | ') || 'nenhum'}`,
      `volantes pelo Chromium: ${padDiag.gp || 'nenhum'}`,
      `botão configurado: ${((config.overlay('pitmenu') || {}).options || {}).padBtn || 'auto'}`,
      'menu de box:', ...(padMenu.length ? padMenu : ['nenhuma vez ainda']),
      'últimos eventos:', ...padDiag.events.slice(-30)].join('\r\n');
    fs.mkdirSync(logsDir(), { recursive: true });
    fs.writeFile(path.join(logsDir(), 'volante.txt'), txt, () => {}); // sem travar o app
  } catch (e) { /* */ }
}
// aberturas do menu ficam numa lista só delas (as trocas de marcha empurravam pra fora)
const padMenu = [];
function padMenuNote(txt) { padMenu.push(`${new Date().toLocaleTimeString()} ${txt}`); if (padMenu.length > 20) padMenu.shift(); padInfoPush(); }
const padSeen = {};
function onPadEvent(ev) {
  const now = Date.now();
  if (ev.type === 'drawn') { // o menu acabou de aparecer na tela: anota quanto demorou desde o aperto
    if (padOpenAt) { padMenuNote(`menu apareceu em ${now - padOpenAt.press} ms (leitura ${padOpenAt.wait}, envio ${padOpenAt.ipc}, desenho ${now - padOpenAt.at})`); padOpenAt = null; padInfoPush(); }
    return;
  }
  if (ev.type === 'devices') { padDiag.gp = ev.list || ''; padInfoPush(); return; }
  if (ev.type === 'info') { padDiag.events.push(`${new Date(now).toLocaleTimeString()} ${ev.src || ''} ${String(ev.text || '').slice(0, 120)}`); if (padDiag.events.length > 60) padDiag.events.shift(); padInfoPush(); return; }
  // o mesmo aperto pode chegar pelos dois caminhos (Windows e Chromium): conta só uma vez
  const key = ev.type === 'button' ? 'b' + ev.n : ev.type + ev.dir;
  if (ev.type !== 'povHold') {
    if (padSeen[key] && now - padSeen[key].at < 250 && padSeen[key].src !== (ev.src || 'winmm')) return;
    padSeen[key] = { at: now, src: ev.src || 'winmm' };
    padDiag.events.push(`${new Date(now).toLocaleTimeString()} ${ev.src || 'winmm'} ${ev.type === 'button' ? 'botão ' + ev.n : 'direcional ' + ev.dir}`);
    if (padDiag.events.length > 60) padDiag.events.shift();
    padDiag.last = ev.type === 'button' ? String(ev.n) : 'direcional ' + ev.dir;
    padInfoPush();
  } else if (ev.src && padSeen.holdSrc && padSeen.holdSrc !== ev.src && now - padSeen.holdAt < 100) return;
  if (ev.type === 'povHold') { padSeen.holdSrc = ev.src || 'winmm'; padSeen.holdAt = now; }
  handlePad(ev);
}
const wheel = new Wheel(onPadEvent);
wheel.onChange = () => padInfoPush();
function handlePad(ev) {
  const now = Date.now();
  if (padLearnUntil) {
    if (ev.type === 'button') { padLearnUntil = 0; setPadBtnAll(String(ev.n)); }
    return;
  }
  const opts = (config.overlay('pitmenu') || {}).options || {};
  const pb = opts.padBtn || 'auto';
  if (ev.type === 'button') {
    const want = pb === 'auto' ? G29_PS_BUTTON : Number(pb);
    if (pb !== 'off' && ev.n === want && pmActive) {
      const sent = ev.sent || now; const wait = Math.min(5000, Math.max(0, ev.wait || 0));
      if (pitMenu.toggle(now) && pitMenu.open) padOpenAt = { at: now, press: sent - wait, wait, ipc: now - sent };
      pitMenuPush();
    } else if (pb !== 'off' && ev.n === want) padMenuNote('apertou, mas o menu só abre com você no carro');
    return;
  }
  if (!pitMenu.open) return;
  if (ev.type === 'pov') {
    povHoldFrom = now; povLast = now;
    if (ev.dir === 'up') pitMenu.move(-1, now); else if (ev.dir === 'down') pitMenu.move(1, now);
    else pitMenu.change(ev.dir === 'left' ? -1 : 1, now);
    pitMenuPush();
  } else if (ev.type === 'povHold' && (ev.dir === 'left' || ev.dir === 'right')) {
    // segurando pro lado: repete (combustível sobe/desce rápido)
    if (now - povHoldFrom > 400 && now - povLast > 90) { povLast = now; pitMenu.change(ev.dir === 'left' ? -1 : 1, now); pitMenuPush(); }
  }
}
let pmActive = false;
// liga/desliga as teclas conforme o painel e se o jogo está aberto (não segura a tecla à toa no Windows)
function pitMenuKeys(active) {
  const o = config.overlay('pitmenu') || {};
  const opts = o.options || {};
  pitMenu.setOptions(opts);
  const want = active && o.enabled ? (opts.hotkey || 'Ctrl+Shift+P') : null;
  const sig = `${want}|${opts.keys}`;
  if (sig !== pmSig) {
    pmSig = sig;
    if (pmHotkey) { try { globalShortcut.unregister(pmHotkey); } catch (e) { /* */ } pmHotkey = null; }
    pitMenuNav(false);
    pitMenu.close();
    if (want) {
      try {
        if (globalShortcut.register(want, () => { pitMenu.toggle(Date.now()); pitMenuPush(); })) pmHotkey = want;
      } catch (e) { pmHotkey = null; }
    }
  }
  // as setas só ficam presas enquanto o menu está aberto
  pitMenuNav(!!(pmHotkey && pitMenu.open), opts.keys);
}
let fgCheckedAt = 0; let gameInFront = true;
function isGameInFront() {
  const title = foregroundTitle();
  if (title === null) return true; // não deu pra checar: não esconde
  if (/iRacing\.com Simulator/i.test(title)) return true;
  return false;
}
// prévia do painel: 10x por segundo, com os dados do jogo se ele estiver aberto, senão com dados de exemplo
const previewDemo = new Demo();
let previewBuilder = null; let lastPreviewAt = 0;
function sendPreview(state, now) {
  if (!panelWin || panelWin.isDestroyed() || !panelWin.isVisible() || panelWin.isMinimized()) return;
  if (now - lastPreviewAt < 100) return;
  const dt = Math.min(0.5, (now - (lastPreviewAt || now)) / 1000);
  lastPreviewAt = now;
  let st = state;
  if (!(state && (state.connected || state.sample))) {
    if (!previewBuilder) previewBuilder = new StateBuilder({ store: null });
    previewDemo.step(dt);
    st = previewBuilder.build(previewDemo.telemetry(), previewDemo.session(), { nowMs: now });
    st.sample = true;
  }
  panelWin.webContents.send('panel:preview', st);
}

// Sem o iRacing aberto (e sem estar posicionando/demonstração) não precisa de janela nem de 60 Hz:
// fecha as janelas dos overlays e só confere o jogo 2x por segundo. Quando ele abre, volta tudo sozinho.
let resting = false; let restSince = 0; let gameSeen = false;
function wantWindows() { return !resting; }
function updateResting(now) {
  const idle = !gameSeen && config.data.locked && !config.data.demo;
  if (!idle) { restSince = 0; if (resting) { resting = false; syncWindows(); } return; }
  if (!restSince) restSince = now;
  if (!resting && now - restSince > 15000) { resting = true; syncWindows(); }
}
let lastRestPoll = 0;
function tick() {
  const now = Date.now();
  if (resting && config.data.locked && !config.data.demo && !padLearnUntil && now - lastRestPoll < 500) return;
  lastRestPoll = now;
  const dt = Math.min(0.2, (now - lastTick) / 1000);
  lastTick = now;
  let state = null;
  let status = 'waiting';
  if (config.data.demo) {
    demo.step(dt);
    state = demoBuilder.build(demo.telemetry(), demo.session(), { nowMs: now });
    status = 'demo';
  } else {
    let res = null;
    try { res = reader.poll(); } catch (e) { console.error(e); res = null; }
    if (!(res && res.connected)) wasConnected = false;
    if (res && res.connected) {
      if (!wasConnected) builder.reset(); // iRacing reaberto: começa do zero
      wasConnected = true;
      state = builder.build(res.telemetry, res.session, { nowMs: now });
      if (config.data.debugLog) {
        if (!recorder) recorder = new Recorder(logsDir());
        // grava também o que o NOSSO radar mostrou (lados, distância de cada barra, frente/atrás)
        const rd = state.radar || {};
        const rnd = (x) => (typeof x === 'number' ? Math.round(x * 100) / 100 : x);
        const radarOut = { l: rd.left, r: rd.right, lm: (rd.leftM || []).map(rnd), rm: (rd.rightM || []).map(rnd), a: rnd(rd.ahead), b: rnd(rd.behind), f: rd.formation ? 1 : 0 };
        const sp = state.spot || {};
        const spotOut = { l: sp.left, r: sp.right, u: sp.unknown };
        try { recorder.write(now, res.telemetry, res.session, res.sessionChanged, { radar: radarOut, spot: spotOut }); } catch (e) { console.error(e); }
      } else {
        if (recorder && recorder.active) recorder.stop();
        // sem "gravar log": grava sozinho só quando tem punição/reparo (com o minuto e meio de antes)
        if (!penRecorder) penRecorder = new PenaltyRecorder(logsDir());
        const fl = state.flags || {};
        try { penRecorder.write(now, res.telemetry, res.session, res.sessionChanged, null, !!(fl.penalty && fl.penalty !== 'furled')); } catch (e) { console.error(e); }
      }
      status = 'connected';
      // só aparece dentro do carro e com o jogo na frente (não no menu do iRacing nem com outro programa aberto)
      if (config.data.locked && config.data.onlyInCar !== false) {
        const inCar = !!res.telemetry.IsOnTrack;
        if (now - fgCheckedAt > 300) { fgCheckedAt = now; gameInFront = isGameInFront(); }
        // fora do jogo (menu do iRacing, outro programa): tudo some.
        // fora do carro (box, garagem): só aparecem os overlays com "Mostrar fora do carro" ligado
        state.hidden = !gameInFront;
        state.outOfCar = !inCar;
      }
    } else if (!config.data.locked) {
      // destravado e sem jogo: mostra dados de exemplo pra dar pra posicionar
      demo.step(dt);
      state = demoBuilder.build(demo.telemetry(), demo.session(), { nowMs: now });
      state.sample = true;
      status = 'waiting';
    } else {
      state = { connected: false };
    }
  }
  state.editMode = !config.data.locked;
  realConnected = status === 'connected';
  if (gameSeen !== realConnected) { gameSeen = realConnected; setGameActive(gameSeen); }
  updateResting(now);
  // fora do jogo (outro programa na frente) o menu fecha e as teclas voltam pro Windows
  const pmOk = state.connected !== false && !state.sample && !state.hidden && !state.outOfCar;
  pitMenu.update(pmOk ? state : null, now);
  if (pmOk && (status === 'connected' || status === 'demo')) pitMenu.autoTyres(state, now);
  pmActive = pmOk && (status === 'connected' || status === 'demo');
  pitMenuKeys(pmActive);
  if (padLearnUntil && now > padLearnUntil) { padLearnUntil = 0; setPadBtnAll(padLearnPrev || 'auto'); }
  if (pmActive || padLearnUntil || (panelWin && !panelWin.isDestroyed() && panelWin.isVisible())) { if (tickN % 2 === 0) try { wheel.poll(now); } catch (e) { padDiag.events.push('erro lendo volante: ' + e.message); } }
  state.pitMenu = pitMenu.view();
  lastState = state;
  sendPreview(state, now);
  updateProfile();
  // Mandar o estado inteiro pra todas as janelas 60x por segundo pesava e atrasava o radar.
  // Agora: radar em todo ciclo, só com o que ele usa; delta/painel/limitador/setores a ~30 Hz; o resto a ~10 Hz.
  tickN += 1;
  const base = { connected: state.connected, sample: state.sample, hidden: state.hidden, outOfCar: state.outOfCar, editMode: state.editMode, nowMs: state.nowMs };
  let light = null;
  for (const [id, win] of Object.entries(windows)) {
    if (win.isDestroyed()) continue;
    // escondido (fora do jogo, na garagem…): avisa uma vez e não manda mais nada até voltar
    const o = config.overlay(id);
    const vis = !!((state.connected || state.sample) && !state.hidden && (!state.outOfCar || (o && o.options && o.options.outOfCar === true)));
    const sig = `${vis}|${state.editMode}`;
    if (lastVis[id] !== sig) { lastVis[id] = sig; win.webContents.send('state', vis ? { ...state } : base); continue; }
    if (!vis) continue;
    if (id === 'radar') {
      // ninguém perto: não precisa redesenhar 60x por segundo
      const sp = state.spot || {};
      const busy = (state.radar && state.radar.near) || (sp.left && sp.left.length) || (sp.right && sp.right.length);
      radarIdle = busy ? 0 : radarIdle + 1;
      if (radarIdle <= 2 || radarIdle % 30 === 0) win.webContents.send('state', { ...base, radar: state.radar, spot: state.spot });
      continue;
    }
    if (tickN % (FAST.has(id) ? 2 : 6) !== 0) continue;
    if (NEEDS_CARS.has(id)) { win.webContents.send('state', state); continue; }
    if (!light) { light = { ...state }; delete light.classes; delete light.relative; }
    win.webContents.send('state', light);
  }
  if (status !== lastStatus) {
    lastStatus = status;
    if (panelWin && !panelWin.isDestroyed()) panelWin.webContents.send('panel:status', status);
  }
}

// ---------------- IPC ----------------

function registerIpc() {
  ipcMain.handle('overlay:get-config', (e, id) => overlayConfigPayload(id));

  ipcMain.on('overlay:set-geometry', (e, { id, x, y, w, h, scale }) => {
    const o = config.overlay(id); if (!o) return;
    if (typeof x === 'number') o.x = x;
    if (typeof y === 'number') o.y = y;
    if (typeof w === 'number') o.w = Math.max(40, w);
    if (typeof h === 'number') o.h = Math.max(24, h);
    if (typeof scale === 'number') o.scale = Math.min(3, Math.max(0.4, scale));
    applyBounds(id);
    config.save();
    sendConfig(id);
  });

  ipcMain.on('overlay:drag-start', (e, { id, mode }) => {
    const o = config.overlay(id); if (!o) return;
    stopDrag();
    const start = screen.getCursorScreenPoint();
    const g = { x: o.x, y: o.y, w: o.w, h: o.h, scale: o.scale };
    drag = { id, mode, timer: setInterval(() => {
      const p = screen.getCursorScreenPoint();
      const next = geometryFor(mode, g, p.x - start.x, p.y - start.y);
      Object.assign(o, next);
      o.w = Math.max(40, o.w); o.h = Math.max(24, o.h);
      applyBounds(id);
      sendConfig(id);
    }, 16) };
  });
  ipcMain.on('overlay:drag-end', (e, { id }) => { stopDrag(); config.save(); sendConfig(id); });

  ipcMain.on('overlay:nudge', (e, { id, dx, dy }) => {
    const o = config.overlay(id); if (!o) return;
    o.x += dx; o.y += dy;
    applyBounds(id); config.save();
  });

  ipcMain.on('overlay:anchor', (e, { id, anchor }) => {
    if (!ANCHORS.includes(anchor)) return;
    const o = config.overlay(id); const win = windows[id];
    if (!o || !win || win.isDestroyed()) return;
    // sempre na tela onde o overlay está agora
    const display = screen.getDisplayMatching(win.getBounds());
    const p = anchorPosition(anchor, display.bounds, windowSize(o), config.data.margin);
    o.x = p.x; o.y = p.y;
    applyBounds(id); config.save();
  });

  ipcMain.handle('panel:get', () => panelPayload());

  ipcMain.on('panel:set-enabled', (e, { id, enabled }) => {
    const o = editOverlay(id); if (!o) return;
    o.enabled = enabled;
    syncWindows(); config.save(); broadcastConfig();
  });

  ipcMain.on('pad:event', (e, ev) => { if (ev && typeof ev === 'object') onPadEvent(ev); });

  ipcMain.on('panel:pad-learn', () => {
    const cur = ((config.overlay('pitmenu') || {}).options || {}).padBtn;
    padLearnPrev = cur && cur !== 'learning' ? cur : 'auto';
    padLearnUntil = Date.now() + 10000; wheel.prev = {}; wheel.scanAt = 0;
    setPadBtnAll('learning');
  });

  ipcMain.on('panel:set-option', (e, { id, key, value }) => {
    if (id === 'pitmenu' && key === 'padBtn') { padLearnUntil = 0; setPadBtnAll(value); return; }
    const o = editOverlay(id); if (!o) return;
    o.options[key] = value;
    config.save(); broadcastConfig();
  });

  ipcMain.on('panel:set-scale', (e, { id, scale }) => {
    const o = editOverlay(id); if (!o) return;
    o.scale = Math.min(3, Math.max(0.4, scale));
    syncWindows(); config.save(); broadcastConfig();
  });

  ipcMain.on('panel:reset-overlay', (e, { id }) => {
    const o = editOverlay(id); if (!o) return;
    const def = OVERLAYS[id];
    o.w = def.w; o.h = def.h; o.scale = 1; o.options = { ...def.options };
    Object.assign(o, defaultPosition(id, o));
    syncWindows(); config.save(); broadcastConfig();
  });

  // escolher qual layout editar: cria a partir do padrão se ainda não existir
  ipcMain.on('panel:set-edit-profile', (e, k) => {
    if (k !== 'default' && !PROFILE_KEYS.includes(k)) return;
    if (k !== 'default') config.createProfile(k);
    config.data.editProfile = k;
    config.save(); updateProfile(); broadcastConfig();
  });
  ipcMain.on('panel:copy-profile', (e, { from, to }) => {
    const ok = (k) => k === 'default' || PROFILE_KEYS.includes(k);
    if (!ok(from) || !ok(to)) return;
    config.copyProfile(from, to);
    config.save(); syncWindows(); broadcastConfig();
  });
  ipcMain.on('panel:copy-overlay', (e, { id, to }) => {
    if (to !== 'default' && !PROFILE_KEYS.includes(to)) return;
    config.copyOverlay(id, config.data.editProfile, to);
    config.save(); syncWindows(); broadcastConfig();
  });
  ipcMain.on('panel:delete-profile', (e, k) => {
    if (!PROFILE_KEYS.includes(k)) return;
    config.deleteProfile(k);
    if (config.data.editProfile === k) config.data.editProfile = 'default';
    config.save(); updateProfile(); broadcastConfig();
  });

  ipcMain.on('panel:set-locked', (e, locked) => setLocked(!!locked));
  ipcMain.on('panel:set-language', (e, lang) => { config.data.language = lang; trayMenu(); config.save(); broadcastConfig(); });
  ipcMain.on('panel:set-demo', (e, on) => { config.data.demo = !!on; config.save(); broadcastConfig(); });
  ipcMain.on('panel:set-only-in-car', (e, v) => { config.data.onlyInCar = !!v; config.save(); broadcastConfig(); });
  ipcMain.on('panel:set-debug-log', (e, v) => { config.data.debugLog = !!v; config.save(); if (!v && recorder) recorder.stop(); broadcastConfig(); });
  ipcMain.on('panel:open-logs', () => { require('fs').mkdirSync(logsDir(), { recursive: true }); shell.openPath(logsDir()); });
  ipcMain.on('panel:set-margin', (e, m) => { config.data.margin = Math.max(0, Math.min(200, Number(m) || 0)); config.save(); broadcastConfig(); });
  ipcMain.on('panel:open-logos', () => {
    const dir = path.join(app.getPath('userData'), 'logos');
    require('fs').mkdirSync(dir, { recursive: true });
    shell.openPath(dir);
  });
  ipcMain.handle('app:logos-dir', () => path.join(app.getPath('userData'), 'logos'));
}

// ---------------- início ----------------

app.on('will-quit', () => { if (recorder) recorder.stop(); if (penRecorder) penRecorder.stop(); });
// abrir o atalho de novo com o app na bandeja só mostra o painel (não abre dois)
const onlyOne = app.requestSingleInstanceLock();
if (!onlyOne) app.quit();
else app.whenReady().then(() => {
  setupPerformance(app);
  config = new Config(app.getPath('userData'));
  builder = new StateBuilder({ store: pbStore() });
  demoBuilder = new StateBuilder({ store: null });
  registerIpc();
  createPanel();
  createTray();
  upd = setupUpdater((u) => { if (panelWin && !panelWin.isDestroyed()) panelWin.webContents.send('update:state', u); });
  if (panelWin) { panelWin.on('focus', () => upd.checkSoon()); panelWin.on('show', () => upd.checkSoon()); }
  config.active = desiredProfile();
  syncWindows();
  globalShortcut.register('CommandOrControl+Shift+L', () => setLocked(!config.data.locked));
  setInterval(tick, TICK_MS);
  // Teste automático: OVERLAY_TEST_SHOT=<pasta> tira print de todas as janelas e fecha.
  if (process.env.OVERLAY_TEST_SHOT) {
    setTimeout(async () => {
      const fs = require('fs'); const dir = process.env.OVERLAY_TEST_SHOT;
      const all = { controle: panelWin, ...windows };
      for (const [name, w] of Object.entries(all)) {
        if (!w || w.isDestroyed()) continue;
        const img = await w.webContents.capturePage();
        fs.writeFileSync(path.join(dir, `${name}.png`), img.toPNG());
      }
      app.quit();
    }, Number(process.env.OVERLAY_TEST_DELAY || 5000));
  }
});

app.on('will-quit', () => { globalShortcut.unregisterAll(); if (config) config.saveNow(); reader.disconnect(); });
app.on('window-all-closed', () => { if (!tray || quitting) app.quit(); }); // com a bandeja, o app segue vivo sem janelas
app.on('before-quit', () => { quitting = true; });
app.on('second-instance', () => { if (config) showPanel(); });
