'use strict';
// Atualização automática pelo GitHub Releases: o painel mostra "Atualizar" quando sai versão nova.
const { app, ipcMain } = require('electron');

let autoUpdater = null;
try { ({ autoUpdater } = require('electron-updater')); } catch (e) { autoUpdater = null; }

function setupUpdater(send) {
  const st = { state: 'idle', version: app.getVersion(), latest: null, percent: 0, error: null };
  const push = () => send({ ...st });
  ipcMain.handle('update:get', () => ({ ...st }));

  if (!autoUpdater || !app.isPackaged) {
    st.state = 'dev';
    ipcMain.on('update:check', () => {});
    ipcMain.on('update:install', () => {});
    return { checkSoon() {} };
  }

  autoUpdater.autoDownload = false;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.on('checking-for-update', () => { if (st.state !== 'downloading' && st.state !== 'available') { st.state = 'checking'; push(); } }); // o botão de cima não some enquanto confere
  autoUpdater.on('update-available', (i) => { st.latest = i.version; if (st.state !== 'downloading') st.state = 'available'; push(); });
  autoUpdater.on('update-not-available', () => { if (st.state !== 'downloading') { st.state = 'uptodate'; push(); } });
  autoUpdater.on('download-progress', (p) => { st.state = 'downloading'; st.percent = Math.round(p.percent || 0); push(); });
  autoUpdater.on('update-downloaded', () => {
    st.state = 'ready'; push();
    // instala sem perguntar nada e abre o app de novo
    setTimeout(() => autoUpdater.quitAndInstall(true, true), 1200);
  });
  autoUpdater.on('error', (e) => { st.state = 'error'; st.error = String((e && e.message) || e).slice(0, 160); push(); });

  let lastCheck = 0;
  const check = () => {
    if (st.state === 'downloading' || st.state === 'ready') return;
    lastCheck = Date.now();
    autoUpdater.checkForUpdates().catch(() => {});
  };
  // painel aberto/em foco: confere de novo (no máximo 1x por minuto) pro botão de cima já mostrar a versão mais nova
  const checkSoon = () => { if (Date.now() - lastCheck > 60 * 1000) check(); };
  ipcMain.on('update:check', check);
  ipcMain.on('update:install', () => {
    if (st.state !== 'available' && st.state !== 'error') return;
    // procura de novo na hora de instalar: se saiu outra versão depois do último aviso,
    // baixa direto a mais nova (pula as do meio) em vez da que foi encontrada lá atrás
    st.state = 'downloading'; st.percent = 0; push();
    autoUpdater.checkForUpdates()
      .then((r) => {
        if (r && r.updateInfo) st.latest = r.updateInfo.version;
        st.state = 'downloading'; push();
        return autoUpdater.downloadUpdate();
      })
      .catch((e) => { st.state = 'error'; st.error = String(e && e.message).slice(0, 160); push(); });
  });
  setTimeout(check, 5000);
  setInterval(check, 10 * 60 * 1000);
  return { checkSoon };
}

module.exports = { setupUpdater };
