// Roda: npx electron tools/render/run.js  -> salva /tmp/render-check.png e mostra erros
const { app, BrowserWindow } = require('electron');
const path = require('path');
app.whenReady().then(async () => {
  const w = new BrowserWindow({ width: 1520, height: 1400, show: false, webPreferences: { contextIsolation: false } });
  const errs = [];
  w.webContents.on('console-message', (e, level, msg) => { if (level >= 2) errs.push(msg); });
  await w.loadFile(path.join(__dirname, 'index.html'));
  await new Promise((r) => setTimeout(r, 1500));
  const re = await w.webContents.executeJavaScript('JSON.stringify({e: window.__renderErrors, s: window.__summary, h: document.body.scrollHeight})');
  const info = JSON.parse(re);
  w.setContentSize(1520, Math.min(4000, info.h + 20));
  await new Promise((r) => setTimeout(r, 400));
  const img = await w.webContents.capturePage();
  require('fs').writeFileSync(process.env.OUT || '/tmp/render-check.png', img.toPNG());
  console.log(JSON.stringify({ errors: info.e.concat(errs), summary: info.s }, null, 1));
  app.quit();
});
