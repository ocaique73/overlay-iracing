'use strict';
// Segunda forma de ler o volante (a primeira é o joystick do Windows, no processo principal):
// a API de controles do Chromium. Manda os botões apertados e o direcional (setinhas do volante) pro main.
(function () {
  function start(send0, diag) {
    // 'wait' = quanto tempo o aperto ficou esperando até a gente ler; 'sent' = hora do envio (pra medir demora)
    let cur = null;
    const send = (e) => send0(Object.assign({ sent: Date.now(), wait: cur && cur.timestamp ? Math.round(performance.now() - cur.timestamp) : 0 }, e));
    if (!navigator.getGamepads || !send0) return;
    const prev = {}; let lastList = '';
    // direcional no formato "hat" (volantes como o G29): um eixo que vai de -1 (cima) andando de 2/7 no sentido horário;
    // solto ele fica acima de 1 (~1.28)
    const hatDir = (v) => {
      if (typeof v !== 'number' || v > 1.01 || v < -1.01) return null;
      const k = Math.round((v + 1) * 3.5) % 8;
      return ['up', 'up', 'right', 'down', 'down', 'down', 'left', 'up'][k] || null;
    };
    const dirOf = (g) => {
      if (g.mapping === 'standard') {
        const b = g.buttons;
        if (b[12] && b[12].pressed) return 'up'; if (b[13] && b[13].pressed) return 'down';
        if (b[14] && b[14].pressed) return 'left'; if (b[15] && b[15].pressed) return 'right';
        return null;
      }
      // eixo do direcional: o que estava parado acima de 1 (solto) quando a gente começou a ler
      const p = prev[g.index];
      return p && p.hatAxis >= 0 ? hatDir(g.axes[p.hatAxis]) : null;
    };
    setInterval(() => {
      let pads = [];
      try { pads = Array.from(navigator.getGamepads() || []).filter(Boolean); } catch (e) { return; }
      const list = pads.map((g) => `${g.index}:${g.id} (${g.buttons.length} botões, ${g.axes.length} eixos, ${g.mapping || 'sem padrão'})`).join(' | ');
      if (list !== lastList) { lastList = list; send({ type: 'devices', list }); }
      for (const g of pads) {
        cur = g;
        const p = prev[g.index] || { b: [], dir: null, hatAxis: -1 };
        // o direcional (hat) é o único eixo que sai de -1..1 quando está solto
        if (p.hatAxis < 0) { const i = g.axes.findIndex((v) => Math.abs(v) > 1.01); if (i >= 0) { p.hatAxis = i; send({ type: 'info', text: `direcional achado no eixo ${i} (solto = ${g.axes[i].toFixed(3)})` }); } }
        // diagnóstico (só no painel): eixos que mudam muito, pra achar o direcional se ele for diferente
        if (diag) {
          p.ax = p.ax || g.axes.slice(); p.axAt = p.axAt || [];
          g.axes.forEach((v, i) => {
            if (Math.abs(v - p.ax[i]) > 0.25 && !(p.axAt[i] > Date.now() - 1000)) { p.axAt[i] = Date.now(); send({ type: 'info', text: `eixo ${i}: ${p.ax[i].toFixed(3)} → ${v.toFixed(3)}` }); p.ax[i] = v; }
          });
        }
        g.buttons.forEach((b, i) => {
          const on = !!(b && b.pressed);
          if (on && !p.b[i]) send({ type: 'button', n: i + 1, id: 'gp' + g.index });
          p.b[i] = on;
        });
        prev[g.index] = p;
        const d = dirOf(g);
        if (d && d !== p.dir) send({ type: 'pov', dir: d, id: 'gp' + g.index });
        else if (d && d === p.dir) send({ type: 'povHold', dir: d, id: 'gp' + g.index });
        p.dir = d;
      }
    }, diag ? 33 : 16); // no painel 30x por segundo sobra; no menu de box lê a 60x, pra abrir na hora
  }
  window.PadReader = { start };
})();
