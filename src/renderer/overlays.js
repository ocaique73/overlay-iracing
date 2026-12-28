// Desenho de cada overlay. Cada um recebe (elemento, estado, ctx) e monta o HTML.
(function (root) {
  'use strict';
  const C = root.Common;
  const { esc, fmtLap, fmtSector, fmtDelta, fmtClock, brandBadge, licBadge, shortName } = C;
  const FLASH_MS = 5000;

  // ======================= CLASSIFICAÇÃO =======================
  function pickMine(list) {
    const me = list.findIndex((d) => d.isPlayer);
    if (me < 0) return list.slice(0, 6);
    const want = new Set([0, me - 2, me - 1, me, me + 1, me + 2].filter((i) => i >= 0 && i < list.length));
    // mínimo 4 linhas: completa com os próximos (ou anteriores) até ter 4
    let k = me + 3;
    while (want.size < 4 && k < list.length) want.add(k++);
    k = me - 3;
    while (want.size < 4 && k > 0) want.add(k--);
    return [...want].sort((a, b) => a - b).slice(0, 6).map((i) => list[i]);
  }

  // Prioridade: quem está em volta de mim. Os líderes só com as linhas que sobram:
  // até 3 linhas → ninguém da frente; 4–6 → só o 1º; 7–9 → 1º e 2º; 10+ → os 3 primeiros.
  // Ex.: 10 linhas = 3 primeiros + 3 na minha frente + eu + 3 atrás.
  function leadersFor(rows) { return rows < 4 ? 0 : rows <= 6 ? 1 : rows <= 9 ? 2 : 3; }
  function pickSingle(list, rows) {
    if (rows >= list.length) return list.slice();
    const me = list.findIndex((d) => d.isPlayer);
    if (me < 0) return list.slice(0, rows);
    const lead = leadersFor(rows);
    const around = rows - lead;
    const ahead = Math.floor((around - 1) / 2);
    let start = me - ahead;
    start = Math.max(0, Math.min(start, list.length - around)); // no fim da fila mostra mais gente da frente
    if (start <= lead) return list.slice(0, rows); // perto do topo: uma lista só, sem buraco
    return list.slice(0, lead).concat(list.slice(start, start + around));
  }

  function timeCell(d, cls, now) {
    const flashing = d.last > 0 && d.lastLapAt && now - d.lastLapAt < FLASH_MS;
    if (flashing) {
      let color = '';
      if (cls.sessionBest > 0 && Math.abs(d.last - cls.sessionBest) < 0.0005) color = 'purple';
      else if (d.best > 0 && Math.abs(d.last - d.best) < 0.0005) color = 'green';
      return `<div class="time tnum flash ${color}">${fmtLap(d.last)}</div>`;
    }
    const purple = cls.sessionBest > 0 && d.best > 0 && Math.abs(d.best - cls.sessionBest) < 0.0005;
    return `<div class="time tnum ${purple ? 'purple' : ''}">${fmtLap(d.best)}</div>`;
  }

  // pneu em uso: letra do composto (S seco, M médio, H duro, W chuva…), azul quando é de chuva
  // cor da categoria um pouco mais viva (as do iRacing vêm meio pastel), sem virar "colorido demais"
  const vividCache = {};
  function vivid(hex) {
    if (vividCache[hex]) return vividCache[hex];
    const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || ''));
    if (!m) return hex;
    const n = parseInt(m[1], 16); let r = (n >> 16 & 255) / 255; let g = (n >> 8 & 255) / 255; let b = (n & 255) / 255;
    const mx = Math.max(r, g, b); const mn = Math.min(r, g, b); let h = 0; let sat = 0; let l = (mx + mn) / 2;
    if (mx !== mn) {
      const d = mx - mn; sat = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
      h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; h /= 6;
    }
    if (sat > 0.05) sat = Math.min(1, sat * 1.25 + 0.08); // só satura o que já é colorido (branco/cinza ficam)
    l = Math.min(0.62, Math.max(0.42, l));
    const q = l < 0.5 ? l * (1 + sat) : l + sat - l * sat; const pp = 2 * l - q;
    const f = (tt) => { if (tt < 0) tt += 1; if (tt > 1) tt -= 1; return tt < 1 / 6 ? pp + (q - pp) * 6 * tt : tt < 1 / 2 ? q : tt < 2 / 3 ? pp + (q - pp) * (2 / 3 - tt) * 6 : pp; };
    const out = sat > 0.05 ? '#' + [f(h + 1 / 3), f(h), f(h - 1 / 3)].map((x) => Math.round(x * 255).toString(16).padStart(2, '0')).join('') : hex;
    vividCache[hex] = out; return out;
  }

  function tireCell(d) {
    if (d.tire < 0) return '<span></span>';
    const n = (d.tireName || '').toLowerCase();
    const wet = /wet|rain|chuva|inter/.test(n);
    // pneu de chuva = W azul; seco = letra do composto (S macio, M médio, H duro) ou D (seco)
    const letter = wet ? 'W' : /soft/.test(n) ? 'S' : /med/.test(n) ? 'M' : /hard/.test(n) ? 'H' : n ? 'D' : String(d.tire);
    return `<span class="tcmp ${wet ? 'wet' : ''}" title="${esc(d.tireName || '')}">${esc(letter)}</span>`;
  }

  function gapText(d, t) {
    if (d.pos === 1) return '';
    if (d.gapLaps > 0) return `+${d.gapLaps} ${t.lapShort}`;
    if (d.gap === null || d.gap === undefined) return '';
    return `+${d.gap < 100 ? d.gap.toFixed(1) : Math.round(d.gap)}`;
  }

  // diferença pra MIM: negativa = está na minha frente, positiva = atrás (corrida: tempo na pista; treino/quali: melhor volta)
  function intervalText(d, me, t, s) {
    if (!me || d.isPlayer) return '';
    // medido direto entre você e o carro (state.js): funciona mesmo com vocês uma volta atrás do líder
    if (d.lapsMe) return `${d.lapsMe > 0 ? '−' : '+'}${Math.abs(d.lapsMe)} ${t.lapShort}`;
    if (d.gapMe !== null && d.gapMe !== undefined) {
      const a = Math.abs(d.gapMe);
      return `${d.gapMe > 0 ? '+' : d.gapMe < 0 ? '−' : ''}${a < 100 ? a.toFixed(1) : Math.round(a)}`;
    }
    const lapDiff = (d.gapLaps || 0) - (me.gapLaps || 0);
    if (lapDiff) return `${lapDiff > 0 ? '+' : '−'}${Math.abs(lapDiff)} ${t.lapShort}`;
    // o líder tem gap 0 (o iRacing não manda gap pra ele)
    const g = (x) => (x.pos === 1 && s.isRace !== false ? 0 : x.gap);
    const gd = g(d); const gm = g(me);
    const v = gd !== null && gd !== undefined && gm !== null && gm !== undefined ? gd - gm : null;
    if (v === null) return '';
    return `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v) < 100 ? Math.abs(v).toFixed(1) : Math.round(Math.abs(v))}`;
  }

  // carros que estão NA PISTA entre mim e o carro da minha frente/de trás na classificação
  // (retardatários, outras categorias): aparecem no meio, apagadinhos, com a posição deles
  // Anti "entra e sai": quem saiu dos 30 s só volta se ficar 3 s seguidos abaixo de 30 s.
  // A menos de 20 s aparece na hora. Primeira vez que chega a 30 s: aparece na hora.
  const TRK_IN_S = 30; const TRK_NOW_S = 20; const TRK_WAIT_MS = 3000;
  const trkMem = new Map();
  function trkVisible(idx, gap, now) {
    const g = gap === null || gap === undefined ? 0 : Math.abs(gap);
    let m = trkMem.get(idx);
    if (!m) { m = { shown: false, leftAt: null, below: null }; trkMem.set(idx, m); }
    m.seen = now;
    if (m.shown) {
      if (g > TRK_IN_S) { m.shown = false; m.leftAt = now; m.below = null; }
      return m.shown;
    }
    if (g > TRK_IN_S) { m.below = null; return false; }
    if (g < TRK_NOW_S || m.leftAt === null) { m.shown = true; return true; }
    if (m.below === null) m.below = now;
    if (now - m.below >= TRK_WAIT_MS) { m.shown = true; m.below = null; }
    return m.shown;
  }
  function trkForget(now) { for (const [k, m] of trkMem) if (now - m.seen > 1000) { m.shown = false; m.below = null; if (now - m.seen > 120000) trkMem.delete(k); } }

  function onTrackBetween(list, s, now) {
    trkForget(now);
    const out = { ahead: [], behind: [] };
    const rel = s.relative || [];
    const me = list.findIndex((d) => d.isPlayer);
    if (me < 0 || !rel.length || s.isRace === false) return out;
    const relOf = (d) => { const r = d && rel.find((x) => x.idx === d.idx); return r ? r.rel : null; };
    const ra = me > 0 ? relOf(list[me - 1]) : null; // carro da frente na classificação
    const rb = me < list.length - 1 ? relOf(list[me + 1]) : null; // carro de trás
    for (const r of rel) {
      if (r.isPlayer || r.onPit) continue;
      // só quem está perto: até 30 s (na frente ou atrás), sem ficar piscando (ver trkVisible). No máximo 3 de cada lado.
      if (!trkVisible(r.idx, r.gap, now)) continue;
      const neighbour = (me > 0 && r.idx === list[me - 1].idx) || (me < list.length - 1 && r.idx === list[me + 1].idx);
      if (neighbour) continue;
      if (r.rel > 0 && r.rel < (ra !== null && ra > 0 ? ra : 0.08)) out.ahead.push(r);
      else if (r.rel < 0 && r.rel > (rb !== null && rb < 0 ? rb : -0.08)) out.behind.push(r);
    }
    out.ahead.sort((a, b) => b.rel - a.rel); out.behind.sort((a, b) => b.rel - a.rel);
    out.ahead = out.ahead.slice(-3); out.behind = out.behind.slice(0, 3); // no máximo 3 de cada lado, os mais perto de mim
    return out;
  }
  function insertOnTrack(rows, trk) {
    if (!trk.ahead.length && !trk.behind.length) return rows;
    const i = rows.findIndex((d) => d.isPlayer);
    if (i < 0) return rows;
    const mk = (r) => Object.assign({ onTrack: true }, r);
    return rows.slice(0, i).concat(trk.ahead.map(mk), [rows[i]], trk.behind.map(mk), rows.slice(i + 1));
  }
  function trackRow(r, grid, o, ctx) {
    const g = r.gap; const txt = g === null || g === undefined ? '' : `${g > 0 ? '−' : '+'}${Math.abs(g).toFixed(1)}`;
    // pela VOLTA, não pela posição na pista: azul = você está dando volta nele (bandeira azul pra ele),
    // vermelho = ele está te dando volta. Mesma volta (outra categoria): sem cor.
    const lap = r.lapState === 1 ? ' up' : r.lapState === -1 ? ' down' : '';
    return `<div class="st-row trk${lap}" style="${grid}">
      <span class="pos${lap}">${r.pos || ''}</span>
      <span class="stripe" style="background:${vivid(r.classColor)}"></span>
      <div class="name"><span class="n">${esc(shortName(r.name, 20))}</span></div>
      ${o.brand !== false ? `<div>${brandBadge(r.carName)}</div>` : ''}
      ${o.license ? '<div></div>' : ''}${o.irating ? '<div></div>' : ''}${o.irGain ? '<span></span>' : ''}${o.tireCmp ? '<span></span>' : ''}
      ${o.p2p ? '<span></span>' : ''}${o.fastRepairs ? '<span></span>' : ''}${o.gap ? '<span></span>' : ''}
      ${o.interval ? `<span class="gapc intc tnum">${txt}</span>` : ''}
      <span></span>
    </div>`;
  }

  const standings = {
    animated: true,
    rows: (ctx) => Math.max(1, Math.floor((ctx.h - 22) / 25)),
    render(el, s, ctx) {
      // corrida acabou E você saiu do carro (segurou ESC): some e deixa o resultado oficial do iRacing aparecer.
      // Antes disso (volta de desaceleração, ainda no carro) continua na tela.
      if (ctx.opts.hideAfterFinish !== false && s.raceFinished && s.inCar === false && !ctx.edit) { el.innerHTML = ''; return; }
      // uma coluna só: gap pro líder OU diferença pra mim (opções antigas gap/interval ainda valem)
      const gm = ctx.opts.gapMode || (ctx.opts.interval ? 'me' : ctx.opts.gap ? 'leader' : 'off');
      const o = Object.assign({}, ctx.opts, { gap: gm === 'leader', interval: gm === 'me' });
      const showTrk = gm === 'me' && ctx.opts.onTrack !== false;
      const nSec = s.sectorsCount || 3;
      const cols = ['28px', '3px', 'minmax(90px,1fr)'];
      if (o.brand !== false) cols.push('28px');
      if (o.license) cols.push('46px');
      if (o.irating) cols.push('38px');
      if (o.irGain) cols.push('34px');
      if (o.tireCmp) cols.push('22px');
      if (o.p2p) cols.push('30px');
      if (o.fastRepairs) cols.push('30px');
      if (o.gap) cols.push('54px');
      if (o.interval) cols.push('54px');
      cols.push('72px');
      const base = 28 + 3 + 150 + (o.brand !== false ? 34 : 0) + (o.license ? 52 : 0) + (o.irating ? 44 : 0)
        + (o.irGain ? 40 : 0) + (o.gap ? 60 : 0) + (o.interval ? 60 : 0) + (o.tireCmp ? 28 : 0) + (o.p2p ? 36 : 0) + (o.fastRepairs ? 36 : 0) + 78 + 12;
      const showSectors = ctx.w >= base + nSec * 52;
      if (showSectors) for (let i = 0; i < nSec; i++) cols.push('46px');
      const grid = `grid-template-columns:${cols.join(' ')}`;

      const blocks = [];
      if (s.multiclass) {
        for (const cls of s.classes) {
          const mine = cls.id === s.playerClassId;
          const trk = mine && showTrk ? onTrackBetween(cls.drivers, s, ctx.now) : { ahead: [], behind: [] };
          blocks.push({ cls, rows: mine ? insertOnTrack(pickMine(cls.drivers), trk) : cls.drivers.slice(0, 3) });
        }
      } else if (s.classes.length) {
        const rows = Math.max(1, Math.floor((ctx.h - 22) / 25));
        const list = s.classes[0].drivers;
        const trk = showTrk ? onTrackBetween(list, s, ctx.now) : { ahead: [], behind: [] };
        const picked = pickSingle(list, Math.max(1, rows - trk.ahead.length - trk.behind.length));
        blocks.push({ cls: s.classes[0], rows: insertOnTrack(picked, trk) });
      }

      // topo: total de carros de cada categoria
      const totals = o.classTotals !== false && s.classes.length > 1
        ? `<div class="st-totals">${s.classes.map((c) => `<span class="tt-c"><i style="background:${vivid(c.color)}"></i>${esc(c.name || '')} <b>${c.drivers.length}</b></span>`).join('')}<span class="tt-all">${esc(ctx.t.total || 'Total')} <b>${s.classes.reduce((a, c) => a + c.drivers.length, 0)}</b></span></div>` : '';
      const op = (typeof ctx.opts.opacity === 'number' ? ctx.opts.opacity : 70) / 100;
      const groupGap = Number(ctx.opts.groupGap === undefined ? 8 : ctx.opts.groupGap) || 0; // espaço entre o bloco dos primeiros e o seu
      el.innerHTML = `<div class="st" style="--st-a:${op.toFixed(2)}">${totals}${blocks.map(({ cls, rows }) => {
        const cc = vivid(cls.color);
        const head = `<div class="st-chead"><span class="tag" style="background:${cc}">${esc(cls.name || '')}</span>
          <span class="cnt">${cls.drivers.length} ${esc(ctx.t.cars || 'carros')}</span>
          <span class="sof">SoF ${cls.sof ? (cls.sof / 1000).toFixed(1) + 'k' : '-'}</span></div>`;
        let prevPos = 0;
        const meD = cls.drivers.find((x) => x.isPlayer);
        const body = rows.map((d) => {
          // pulo de posição: fecha o bloco atual e abre outro (os primeiros num bloco, você e quem está em volta noutro)
          if (d.onTrack) return trackRow(d, grid, o, ctx);
          const sep = prevPos && d.pos !== prevPos + 1 ? (groupGap > 0 ? '' : ' gap-sep') : '';
          const split = prevPos && d.pos !== prevPos + 1 && groupGap > 0 ? `</div><div class="st-class st-grp" style="margin-top:${groupGap - 4}px">` : '';
          prevPos = d.pos;
          const secs = showSectors ? Array.from({ length: nSec }, (_, i) => {
            const v = o.sectorsMode === 'last' ? d.sectorsLast[i] : d.sectorsBest[i];
            const sb = cls.sessionBestSectors[i];
            const purple = v > 0 && sb > 0 && Math.abs(v - sb) < 0.0005;
            return `<div class="sec tnum ${purple ? 'purple' : ''}">${fmtSector(v)}</div>`;
          }).join('') : '';
          return `${split}<div class="st-row${d.isPlayer ? ' me' : ''}${d.out ? ' out' : ''}${sep}" style="${grid}">
            <span class="pos">${d.pos}</span>
            <span class="stripe" style="background:${cc}"></span>
            <div class="name">${o.flag !== false ? flagImg(d.flair) : ''}<span class="n">${esc(shortName(d.name, 20))}</span>${d.onPit ? '<span class="pit">PIT</span>' : ''}${d.finished && s.isRace !== false ? '<span class="chk" title="terminou"></span>' : ''}</div>
            ${o.brand !== false ? `<div>${brandBadge(d.carName)}</div>` : ''}
            ${o.license ? `<div>${licBadge(d.licClass, d.licSr)}</div>` : ''}
            ${o.irating ? `<div><span class="ir">${d.irating ? (d.irating / 1000).toFixed(1) + 'k' : '-'}</span></div>` : ''}
            ${o.irGain ? `<span class="irg tnum ${d.irDelta > 0 ? 'up' : d.irDelta < 0 ? 'down' : ''}">${d.irDelta === null || d.irDelta === undefined ? '' : (d.irDelta > 0 ? '+' : '') + d.irDelta}</span>` : ''}
            ${o.tireCmp ? tireCell(d) : ''}
            ${o.p2p ? `<span class="xcol tnum" title="Push-to-pass">${d.p2p >= 0 ? d.p2p : ''}</span>` : ''}
            ${o.fastRepairs ? `<span class="xcol tnum">${d.fastRepairs > 0 ? `${d.fastRepairs}<small>R</small>` : ''}</span>` : ''}
            ${o.gap ? `<span class="gapc tnum">${cls.id === s.playerClassId ? gapText(d, ctx.t) : ''}</span>` : ''}
            ${o.interval ? `<span class="gapc intc tnum">${cls.id === s.playerClassId ? intervalText(d, meD, ctx.t, s) : ''}</span>` : ''}
            ${timeCell(d, cls, ctx.now)}
            ${secs}
          </div>`;
        }).join('');
        return `<div class="st-class">${head}${body}</div>`;
      }).join('')}</div>`;
    },
  };

  // bandeira do país do piloto (a que ele escolheu no perfil do iRacing)
  function flagImg(flair) {
    const code = root.Flair ? root.Flair.flagCode(flair) : null;
    return code ? `<img class="flag-c" src="flags/${code}.svg" alt="">` : '<span class="flag-c none"></span>';
  }

  // ======================= RELATIVE =======================
  // no máximo 3 carros acima e 3 abaixo de você (7 linhas)
  function relativeRows(h) {
    let n = Math.max(3, Math.floor(h / 27));
    if (n % 2 === 0) n -= 1;
    return Math.min(7, n);
  }
  const relative = {
    rows: (ctx) => relativeRows(ctx.h),
    render(el, s, ctx) {
      const o = ctx.opts;
      const n = relativeRows(ctx.h);
      const list = s.relative || [];
      const me = list.findIndex((r) => r.isPlayer);
      if (me < 0) { el.innerHTML = ''; return; }
      const half = (n - 1) / 2;
      const rows = list.slice(Math.max(0, me - half), me + half + 1);
      const cols = `grid-template-columns:28px 1fr ${o.brand !== false ? '28px' : ''} ${o.license ? '46px' : ''} 52px`;
      el.innerHTML = `<div class="rel">${rows.map((r) => {
        const cls = [r.isPlayer ? 'me' : '', r.lapState > 0 ? 'ahead-lap' : '', r.lapState < 0 ? 'behind-lap' : '', r.onPit ? 'pit' : ''].join(' ');
        return `<div class="rel-row ${cls}" style="${cols}">
          <span class="pos">${r.pos || '-'}</span>
          <div class="name">${o.flag !== false ? flagImg(r.flair) : ''}<span class="n">${esc(shortName(r.name, 22))}</span></div>
          ${o.brand !== false ? `<div>${brandBadge(r.carName)}</div>` : ''}
          ${o.license ? `<div>${licBadge(r.licClass, r.licSr)}</div>` : ''}
          <div class="gap tnum">${r.isPlayer ? '0.0' : Math.abs(r.gap).toFixed(1)}</div>
        </div>`;
      }).join('')}</div>`;
    },
  };

  // ======================= RADAR =======================
  // Visual no estilo do RaceLab: cruz pontilhada fina, carro branco, faixas vermelhas borradas nas laterais
  // e brilho amarelo em meia-lua na frente/atrás. Transparência configurável (padrão 50%).
  // ======================= SPOTTER DE BARRAS =======================
  // Uma barra fina de cada lado = o comprimento do SEU carro (em cima = frente).
  // O pedaço aceso é onde o carro do lado está te sobrepondo: enche quando ele chega e vai sumindo
  // pra cima (ele passando) ou pra baixo (você passando). Some na hora que ele não encosta mais.
  const BAR_COLORS = { red: '#ff3b30', orange: '#ff8a00', yellow: '#ffd60a', white: '#ffffff', blue: '#2d8cff', green: '#30d158' };
  const spotbar = {
    render(el, s, ctx) {
      const sp = s.spot || {}; const o = ctx.opts;
      if (o.hideInQualify !== false && s.radar && s.radar.qualify && !ctx.edit) { el.innerHTML = ''; return; }
      const L = sp.carM || 4.7; const H = ctx.h - 8; const bw = Math.max(2, Number(o.barW) || 6);
      const sample = ctx.edit && !((sp.left || []).length || (sp.right || []).length);
      // antecipação extra escolhida no painel (o state.js já antecipa sp.lead segundos)
      const extra = Math.max(0, (Number(o.lead) || 0) / 1000 - (sp.lead || 0));
      const adj = (ms, vs) => ms.map((m, i) => m + Math.max(-2.5, Math.min(2.5, ((vs || [])[i] || 0) * extra))).filter((m) => Math.abs(m) < L);
      const left = sample ? [1.6] : adj(sp.left || [], sp.leftV); const right = sample ? [-3.2] : adj(sp.right || [], sp.rightV);
      const unk = sample ? [] : (sp.unknown || []);
      // pedaço do seu carro coberto por um carro a m metros (+ = na frente)
      const seg = (m, color) => {
        const top = Math.min(L / 2, m + L / 2); const bot = Math.max(-L / 2, m - L / 2);
        if (top <= bot) return '';
        const y1 = (L / 2 - top) / L * H; const y2 = (L / 2 - bot) / L * H;
        return `<div class="sb-fill" style="top:${(4 + y1).toFixed(1)}px;height:${(y2 - y1).toFixed(1)}px;background:${color};box-shadow:0 0 6px ${color}"></div>`;
      };
      const bar = (cars, x) => {
        const fills = cars.map((m) => seg(m, BAR_COLORS[o.barColor] || BAR_COLORS.red)).join('') + unk.map((m) => seg(m, o.barColor === 'yellow' ? '#ffffff' : '#ffd60a')).join(''); // lado incerto (largada)
        return `<div class="sb-bar${ctx.edit ? ' edit' : ''}" style="left:${x}px;width:${bw}px;height:${H}px">${fills}</div>`;
      };
      el.innerHTML = `<div class="sb">${bar(left, 0)}${bar(right, ctx.w - bw)}</div>`;
    },
  };

  const radar = {
    render(el, s, ctx) {
      if (ctx.opts.look === 'bars') return spotbar.render(el, s, ctx); // estilo barras (escolha no painel)
      const r = s.radar || {};
      const o = ctx.opts;
      const W = ctx.w; const H = ctx.h; const cx = W / 2; const cy = H / 2;
      // Escala única: o desenho de cada carro tem o comprimento de um carro de verdade (~4,7 m).
      // Antes o carro desenhado valia ~7 m: um carro que já tinha passado ainda aparecia "do lado".
      const carW = Math.max(10, W * 0.07); const carH = carW * 2.3;
      const CAR_M = 4.7;
      const pxm = carH / CAR_M; // pixels por metro
      // no quali o radar não aparece (opção, ligada por padrão)
      if (o.hideInQualify !== false && r.qualify && !ctx.edit) { el.innerHTML = ''; return; }
      const sample = ctx.edit && s.sample;
      const hide = o.hideWhenClear !== false && !r.near && !ctx.edit;
      const alpha = (typeof o.opacity === 'number' ? o.opacity : 50) / 100;
      // carros do lado: cada lado segue o SEU carro (m > 0 = mais pra frente = sobe; m < 0 = ficando pra trás = desce)
      const clampM = (m) => Math.max(-8, Math.min(8, m || 0));
      const leftM = Array.isArray(r.leftM) && r.leftM.length ? r.leftM : (r.left ? [r.sideOffset || 0] : (sample ? [1.6] : []));
      const rightM = Array.isArray(r.rightM) && r.rightM.length ? r.rightM : (r.right ? [r.sideOffset || 0] : (sample ? [-2.2] : []));
      const left = r.left || (sample ? 1 : 0); const right = r.right || (sample ? 1 : 0);
      const bar = (dir, count, m) => {
        if (!count) return '';
        const len = W * (count > 1 ? 0.32 : 0.25);
        const x = dir < 0 ? cx - carW / 2 - 3 - len : cx + carW / 2 + 3;
        const id = r.unsure ? (dir < 0 ? 'ul' : 'ur') : (dir < 0 ? 'rl' : 'rr'); // amarelo = largada, lado incerto
        const yOff = clampM(m) * pxm;
        return `<rect x="${x}" y="${cy - carH * 0.5 - yOff}" width="${len}" height="${carH}" rx="${carH * 0.14}" fill="url(#${id})" filter="url(#blurS)"/>`;
      };
      // na frente e atrás: a mancha amarela (não é um carrinho). Mais forte quanto mais perto.
      const ahead = r.ahead !== null && r.ahead !== undefined ? r.ahead : (sample ? 12 : null);
      const behind = r.behind !== null && r.behind !== undefined ? r.behind : (sample ? -8 : null);
      const half = (m, front) => {
        if (m === null || m === undefined) return '';
        const k = Math.max(0.35, 1 - Math.abs(m) / 20);
        const rx = W * 0.25; const ry = H * 0.2;
        const y0 = front ? cy - carH / 2 - 3 : cy + carH / 2 + 3;
        const sweep = front ? 1 : 0;
        return `<path d="M ${cx - rx} ${y0} A ${rx} ${ry} 0 0 ${sweep} ${cx + rx} ${y0} Z" fill="url(#${front ? 'yf' : 'yb'})" opacity="${k}" filter="url(#blurL)"/>`;
      };
      const html = `<svg class="radar ${hide ? 'off' : ''}" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" style="opacity:${hide ? 0 : alpha}">
        <defs>
          <filter id="blurS" x="-30%" y="-60%" width="160%" height="220%"><feGaussianBlur stdDeviation="${Math.max(1.2, carW * 0.13)}"/></filter>
          <filter id="blurL" x="-30%" y="-60%" width="160%" height="220%"><feGaussianBlur stdDeviation="${Math.max(2.5, carW * 0.3)}"/></filter>
          <radialGradient id="yb" cx="0.5" cy="0" r="1"><stop offset="0" stop-color="#ffd400" stop-opacity="1"/><stop offset="0.6" stop-color="#f0b400" stop-opacity="0.7"/><stop offset="1" stop-color="#e0a800" stop-opacity="0"/></radialGradient>
          <radialGradient id="yf" cx="0.5" cy="1" r="1"><stop offset="0" stop-color="#ffd400" stop-opacity="1"/><stop offset="0.6" stop-color="#f0b400" stop-opacity="0.7"/><stop offset="1" stop-color="#e0a800" stop-opacity="0"/></radialGradient>
          <linearGradient id="rl" x1="1" x2="0"><stop offset="0" stop-color="#ff1e1e"/><stop offset="0.55" stop-color="#e60000" stop-opacity="0.85"/><stop offset="1" stop-color="#e60000" stop-opacity="0"/></linearGradient>
          <linearGradient id="rr" x1="0" x2="1"><stop offset="0" stop-color="#ff1e1e"/><stop offset="0.55" stop-color="#e60000" stop-opacity="0.85"/><stop offset="1" stop-color="#e60000" stop-opacity="0"/></linearGradient>
          <linearGradient id="ul" x1="1" x2="0"><stop offset="0" stop-color="#ffd60a"/><stop offset="0.55" stop-color="#f0b400" stop-opacity="0.85"/><stop offset="1" stop-color="#f0b400" stop-opacity="0"/></linearGradient>
          <linearGradient id="ur" x1="0" x2="1"><stop offset="0" stop-color="#ffd60a"/><stop offset="0.55" stop-color="#f0b400" stop-opacity="0.85"/><stop offset="1" stop-color="#f0b400" stop-opacity="0"/></linearGradient>
          <linearGradient id="fadeV" gradientUnits="userSpaceOnUse" x1="0" y1="${H * 0.14}" x2="0" y2="${H * 0.86}">
            <stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset="0.3" stop-color="#fff" stop-opacity="0.9"/>
            <stop offset="0.7" stop-color="#fff" stop-opacity="0.9"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient>
          <linearGradient id="fadeH" gradientUnits="userSpaceOnUse" x1="${W * 0.2}" y1="0" x2="${W * 0.8}" y2="0">
            <stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset="0.3" stop-color="#fff" stop-opacity="0.75"/>
            <stop offset="0.7" stop-color="#fff" stop-opacity="0.75"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient>
        </defs>
        <line x1="${cx}" y1="${H * 0.14}" x2="${cx}" y2="${H * 0.86}" stroke="url(#fadeV)" stroke-width="1" stroke-dasharray="2 3"/>
        <line x1="${W * 0.2}" y1="${cy}" x2="${W * 0.8}" y2="${cy}" stroke="url(#fadeH)" stroke-width="1" stroke-dasharray="2 3"/>
        ${half(ahead, true)}${half(behind, false)}
        ${bar(-1, left, leftM[0])}${bar(1, right, rightM[0])}
        <rect x="${cx - carW / 2}" y="${cy - carH / 2}" width="${carW}" height="${carH}" rx="${carW * 0.22}" fill="#fff" stroke="rgba(0,0,0,0.55)" stroke-width="1"/>
      </svg>`;
      if (el.__html !== html) { el.innerHTML = html; el.__html = html; } // só redesenha quando muda
    },
  };

  // ======================= BANDEIRAS =======================
  const FLAG_COLORS = {
    green: ['#1fbf4a', '#1fbf4a'], yellow: ['#ffd200', '#ffd200'], yellowWaving: ['#ffd200', '#ffd200'],
    caution: ['#ffd200', '#ffd200'], cautionWaving: ['#ffd200', '#ffd200'], blue: ['#2d8cff', '#2d8cff'],
    white: ['#ffffff', '#ffffff'], checkered: ['#ffffff', 'repeating-conic-gradient(#fff 0 25%, #222 0 50%) 0 0/12px 12px'],
    red: ['#ff3b30', '#ff3b30'], debris: ['#ffd200', 'repeating-linear-gradient(90deg,#ffd200 0 12px,#e10600 12px 24px)'],
    black: ['#ffffff', '#000000'], repair: ['#ff7a00', '#ff7a00'], furled: ['#ffffff', 'linear-gradient(135deg,#000 50%,#fff 50%)'],
    disqualify: ['#ff3b30', '#000000'],
  };
  const FLAG_ICON = '<svg viewBox="0 0 24 16"><path d="M2 14 L11 3 M22 14 L13 3" stroke="currentColor" stroke-width="1.6"/><path d="M11 3 l-6 -1 l-2 5 l6 1z M13 3 l6 -1 l2 5 l-6 1z" fill="currentColor"/></svg>';
  let greenSince = 0; let lastPrimary = null;

  // ---------- bandeira desenhada (estilo "ao lado") ----------
  // SVG pequeno e leve: mastro + pano ondulado, com o desenho de cada bandeira
  let flagUid = 0;
  const CLOTH = 'M7 5 C17 1 27 9 37 5 S51 2 55 4 L55 29 C51 27 47 27 37 30 S17 25 7 29 Z';
  function flagArt(kind, id) {
    const solid = (c) => `<rect x="0" y="0" width="60" height="36" fill="${c}"/>`;
    switch (kind) {
      case 'green': return solid('#1fbf4a');
      case 'yellow': case 'yellowWaving': case 'caution': case 'cautionWaving': return solid('#ffd200');
      case 'blue': return solid('#1f6fe5') + '<path d="M2 34 L40 0 L50 0 L12 36 Z" fill="#ffd200"/>';
      case 'white': return solid('#f4f5f7');
      case 'red': return solid('#e10600');
      case 'black': return solid('#0b0b0c');
      // o X acompanha a ondulação do pano (senão parece que está na frente da bandeira)
      case 'disqualify': return solid('#0b0b0c') + '<path d="M14 9 C23 15 33 19 49 24 M49 7 C38 12 28 17 14 25" fill="none" stroke="#f4f5f7" stroke-width="3.6" stroke-linecap="round"/>';
      case 'repair': return solid('#0b0b0c') + '<circle cx="31" cy="17" r="8.5" fill="#ff7a00"/>';
      case 'furled': return '<path d="M0 0 H60 L0 36 Z" fill="#0b0b0c"/><path d="M60 0 V36 H0 Z" fill="#f4f5f7"/>';
      case 'debris': return Array.from({ length: 6 }, (_, i) => `<rect x="${i * 10}" y="0" width="10" height="36" fill="${i % 2 ? '#e10600' : '#ffd200'}"/>`).join('');
      case 'checkered': {
        let r = solid('#f4f5f7');
        for (let y = 0; y < 5; y++) for (let x = 0; x < 8; x++) if ((x + y) % 2) r += `<rect x="${x * 7.5}" y="${y * 7.2}" width="7.5" height="7.2" fill="#111"/>`;
        return r;
      }
      default: return solid('#888');
    }
  }
  // ids fixos por tipo (o HTML não muda a cada quadro e a animação da bandeira agitada não reinicia)
  const WAVING = new Set(['yellowWaving', 'cautionWaving']);
  function oneFlag(kind, id, extra) {
    const wv = WAVING.has(kind) ? ' class="wv"' : '';
    return `<g${extra || ''}><rect x="3" y="2" width="2.6" height="37" rx="1.3" fill="#c9ced6"/>
      <g${wv}><g clip-path="url(#${id})">${flagArt(kind, id)}<rect width="60" height="40" fill="url(#${id}g)"/></g>
      <path d="${CLOTH}" fill="none" stroke="rgba(255,255,255,.35)" stroke-width=".8"/></g></g>`;
  }
  function flagSvg(kind) {
    const id = `fc-${kind}`;
    const defs = `<defs><clipPath id="${id}"><path d="${CLOTH}"/></clipPath>
        <linearGradient id="${id}g" x1="0" x2="1"><stop offset="0" stop-color="#fff" stop-opacity=".18"/><stop offset=".35" stop-color="#000" stop-opacity=".12"/><stop offset=".65" stop-color="#fff" stop-opacity=".14"/><stop offset="1" stop-color="#000" stop-opacity=".14"/></linearGradient></defs>`;
    // neutralização (safety car): duas amarelas cruzadas
    if (kind === 'caution' || kind === 'cautionWaving') {
      return `<svg class="fsvg" viewBox="0 0 64 44" aria-hidden="true">${defs}
        ${oneFlag(kind, id, ' transform="translate(30 3) scale(.72) rotate(14 4 39)"')}
        ${oneFlag(kind, id, ' transform="translate(2 7) scale(.72) rotate(-14 4 39)"')}</svg>`;
    }
    // amarela agitada: uma bandeira só, inclinada como as da neutralização (e o pano balança)
    if (kind === 'yellowWaving') {
      // pode passar um pouco do topo do cartão pra bandeira inclinada não ser cortada
      return `<svg class="fsvg over" viewBox="0 0 64 44" aria-hidden="true">${defs}
        ${oneFlag(kind, id, ' transform="translate(9 1) scale(.96) rotate(-14 4 39)"')}</svg>`;
    }
    return `<svg class="fsvg" viewBox="0 0 60 40" aria-hidden="true">${defs}${oneFlag(kind, id)}</svg>`;
  }
  const FLAG_TITLE_SIDE = {
    yellow: '#ffd200', yellowWaving: '#ffd200', caution: '#ffd200', cautionWaving: '#ffd200', green: '#3ddc6e',
    blue: '#4c9dff', white: '#ffffff', checkered: '#ffffff', red: '#ff4d42', debris: '#ffd200',
    black: '#ffffff', repair: '#ff8c1a', furled: '#ffffff', disqualify: '#ff4d42',
  };
  // visual "bandeira ao lado": o cartão normal (título + faixa colorida) e, num quadrado
  // transparente separado à esquerda ou à direita, o desenho da bandeira
  function flagCardSide(kind, texts, reason, side) {
    return `<div class="fside ${side === 'right' ? 'right' : ''}">
      <div class="fbox">${flagSvg(kind)}</div><div class="fcard">${flagCard(kind, texts, reason, true)}</div></div>`;
  }

  // bandeiras com desenho (quadriculada, detritos, advertência) não ficam atrás do texto:
  // o desenho vai num quadradinho à esquerda e a faixa fica escura, com texto branco
  const PATTERNED = new Set(['checkered', 'debris', 'furled']);
  function flagCard(kind, texts, reason, noIcon) {
    const [title, sub] = texts;
    const icon = noIcon ? '' : FLAG_ICON; // no visual "bandeira ao lado" o desenho já está fora
    const why = reason ? `<div class="reason">${esc(reason)}</div>` : '';
    const [tc, bg] = FLAG_COLORS[kind] || ['#fff', '#444'];
    // detritos e quadriculada: a faixa de baixo é só a bandeira (o título já diz o que é)
    if (kind === 'debris' || kind === 'checkered') {
      return `<div class="flag"><div class="title" style="color:${tc}">${esc(title)}</div>
        <div class="bar pattern" style="background:${bg}"></div>${why}</div>`;
    }
    if (PATTERNED.has(kind)) {
      return `<div class="flag"><div class="title" style="color:${tc}">${esc(title)}</div>
        <div class="bar" style="background:#0c0d10;color:#fff">${noIcon ? '' : `<span class="swatch" style="background:${bg}"></span>`}<span>${esc(sub)}</span></div>${why}</div>`;
    }
    const barText = (kind === 'black' || kind === 'disqualify') ? '#fff' : '#111';
    return `<div class="flag"><div class="title" style="color:${tc}">${esc(title)}</div>
      <div class="bar" style="background:${bg};color:${barText}">${icon}<span>${esc(sub)}</span></div>${why}</div>`;
  }

  // avisos no mesmo padrão das bandeiras: título em cima, faixa colorida com a explicação embaixo
  // e, no visual "ao lado", um ícone de alerta no quadrado transparente
  function warnIcon(color) {
    return `<svg class="fsvg" viewBox="0 0 60 40" aria-hidden="true"><path d="M30 4 L51 37 H9 Z" fill="${color}" stroke="${color}" stroke-width="3" stroke-linejoin="round"/>
      <rect x="28.2" y="15" width="3.6" height="12" rx="1.8" fill="#111"/><circle cx="30" cy="31.5" r="2.2" fill="#111"/></svg>`;
  }
  function warnCard(w, t, side, flagSide) {
    // incidente: só o número e o tipo, numa linha compacta (como era antes, sem a linha do lado)
    if (w.inc) return `<div class="inccard"><b class="tnum">+${w.inc}x</b><span>${esc(t.warn[w.kind])}</span></div>`;
    const red = w.kind === 'lapInvalid' || w.kind === 'offTrackNow';
    const title = w.inc ? `+${w.inc}x ${t.warnInc}` : t.warn[w.kind];
    const sub = w.inc ? t.warn[w.kind] : (t.warnSub[w.kind] || '');
    const tc = red ? '#ff4d42' : '#ff9f1a';
    const bar = red ? 'background:#8f0d08;color:#fff' : 'background:#ff9f1a;color:#111';
    const card = `<div class="flag"><div class="title" style="color:${tc}">${esc(title)}</div><div class="bar" style="${bar}"><span>${esc(sub)}</span></div></div>`;
    if (!side) return card;
    return `<div class="fside ${flagSide === 'right' ? 'right' : ''}"><div class="fbox">${warnIcon(red ? '#ff3b30' : '#ff9f1a')}</div><div class="fcard">${card}</div></div>`;
  }

  const flags = {
    animated: true,
    render(el, s, ctx) {
      const t = ctx.t; const f = s.flags || {};
      let primary = f.primary;
      if (primary !== lastPrimary) { if (primary === 'green') greenSince = ctx.now; lastPrimary = primary; }
      if (primary === 'green' && ctx.now - greenSince > 5000 && !ctx.edit) primary = null; // verde só aparece por 5 s
      let penalty = f.penalty;
      // editando: sempre tem uma bandeira na tela pra dar pra posicionar
      let reason = f.reason;
      if (ctx.edit) { primary = primary || 'yellow'; if (s.sample && !penalty) { penalty = 'black'; reason = 'pitSpeeding'; } }
      const parts = [];
      const side = ctx.opts.flagStyle === 'side';
      const card = (k, tx, why, pen) => (side ? flagCardSide(k, tx, why, ctx.opts.flagSide, pen) : flagCard(k, tx, why));
      if (primary && t.flag[primary]) parts.push(card(primary, t.flag[primary]));
      if (penalty === 'repair') reason = null; // carro danificado não precisa de motivo
      let penTx = penalty && t.penalty[penalty];
      // bandeira preta: o texto da faixa diz o que fazer agora (indo pro box / no pit lane / parado / saiu sem cumprir)
      const st = f.stage || 'go'; const stall = f.stall || {};
      const mmss = (x) => `${Math.floor(x / 60)}:${String(Math.floor(x % 60)).padStart(2, '0')}`;
      if (penalty === 'black' && t.penStage) penTx = [penTx[0], t.penStage[st] || penTx[1]];
      if (penalty === 'repair' && t.repStage) {
        let line = t.repStage[st] || penTx[1];
        if (st === 'inStall') line = stall.repairLeft > 0 ? t.repStage.inStall.replace('{t}', mmss(stall.repairLeft)) : stall.optRepairLeft > 0 ? t.repStage.optional.replace('{t}', mmss(stall.optRepairLeft)) : t.repStage.done;
        penTx = [penTx[0], line];
      }
      // carro parado fora da vaga: o iRacing não conta a parada, então isso vem antes de tudo
      if ((penalty === 'black' || penalty === 'repair') && stall.badPark && t.badPark) {
        parts.push(card('black', [t.badPark[0] + ' · ' + (t.badPark[stall.badPark - 98] || ''), t.badPark[1]], null, true));
      } else if (penTx) parts.push(card(penalty, penTx, penalty === 'black' && reason && t.reason[reason] ? `${t.reasonLbl} ${t.reason[reason]}` : null, true));
      else if (f.served && t.served) parts.push(card('green', f.servedKind === 'repair' && t.servedRepair ? t.servedRepair : t.served));
      // aviso de saída de pista / incidente embaixo das bandeiras
      let w = s.warning;
      if (!w && ctx.edit && s.sample) w = { kind: 'lapInvalid', inc: 0 };
      // volta inválida fica até cruzar a linha; o aviso de incidente aparece por 5 s e some
      if (w && w.kind === 'lapInvalid' && ctx.opts.warnings !== false) parts.push(warnCard(w, t, side, ctx.opts.flagSide));
      const iw = s.incWarning || (ctx.edit && s.sample ? { kind: 'lostControl', inc: 2 } : null);
      if (iw && ctx.opts.incWarnings !== false) parts.push(warnCard(iw, t, side, ctx.opts.flagSide));
      const html = `<div class="flags">${parts.join('')}</div>`;
      if (el.__html !== html) { el.innerHTML = html; el.__html = html; } // só troca quando muda
    },
  };

  // ======================= INCIDENTES =======================
  const incidents = {
    render(el, s, ctx) {
      const t = ctx.t; const inc = s.incidents || { count: 0, limit: 0 };
      const lim = ctx.opts.limit !== false && inc.limit ? `<span class="tnum lim">/ ${inc.limit}</span>` : '';
      const warn = inc.limit && inc.count >= inc.limit * 0.75 ? ' warn' : '';
      // correndo: só o número. No box, fora do carro ou depois da corrida: o resumo de cada tipo embaixo
      let list = inc.breakdown || [];
      if (ctx.edit && s.sample && !list.length) list = [{ kind: 'lostControl', times: 2, points: 4 }, { kind: 'offTrack', times: 1, points: 1 }];
      const showList = (!inc.driving || ctx.edit) && list.length;
      const rows = showList ? `<div class="inclist">${list.map((r) =>
        `<div class="incrow"><b class="tnum">${r.times}×</b><span>${esc(t.warn[r.kind] || t.warn.incident)}</span><i class="tnum">${r.points}x</i></div>`).join('')}</div>` : '';
      el.innerHTML = `<div class="incwrap${rows ? ' open' : ''}"><div class="inc${warn}"><span>${esc(t.incidents)}</span><div><b class="tnum">${inc.count}x</b>${lim}</div></div>${rows}</div>`;
    },
  };

  // ======================= LIMITADOR DO PIT =======================
  // limitador ligado: azul com a velocidade e o limite; no pit sem limitador: vermelho piscando
  const pitlimiter = {
    animated: true,
    render(el, s, ctx) {
      const t = ctx.t; const p = s.pit || {};
      let mode = p.limiter ? 'on' : (p.onPitRoad ? 'off' : null);
      if (!mode && ctx.edit) mode = 'on';
      if (!mode) { el.innerHTML = ''; return; }
      const spd = Math.round(p.speedKmh || 0);
      const over = p.limitKmh > 0 && spd > p.limitKmh + 0.5;
      const sp = ctx.opts.speed !== false
        ? `<span class="spd tnum${over ? ' over' : ''}">${spd}${p.limitKmh ? ` / ${Math.round(p.limitKmh)}` : ''} <small>${t.panel.kmh}</small></span>` : '';
      el.innerHTML = `<div class="pitlim ${mode}"><span class="lbl">${esc(mode === 'on' ? t.pit.limiter : t.pit.turnOn)}</span>${sp}</div>`;
    },
  };

  // ======================= SETORES (estilo LMU) =======================
  // roxo = melhor setor da classe na sessão, verde = seu melhor, amarelo = mais lento que o seu melhor
  const SECTOR_SHOW_S = 5;
  const sectors = {
    render(el, s, ctx) {
      const o = ctx.opts; const t = ctx.t; const sec = s.sectors || {};
      let x = sec.latest && sec.now - sec.latest.at < SECTOR_SHOW_S ? sec.latest : null;

      if (o.secStyle !== 'single') {
        // completo: melhor volta, volta atual, barra com os setores coloridos e, embaixo,
        // a diferença pra sua melhor volta que aparece só quando fecha um setor
        const n = sec.count || 3;
        let list = sec.list || [];
        if (ctx.edit && s.sample && !list.some(Boolean)) list = [{ status: 'purple' }, { status: 'green' }];
        if (!x && ctx.edit) x = { k: 1, split: -0.003 };
        const segs = Array.from({ length: n }, (_, i) => `<i class="${(list[i] && list[i].status) || ''}"></i>`).join('');
        const sp = x && x.split !== null && x.split !== undefined
          ? `<div class="ssplit tnum ${x.split <= 0 ? 'neg' : 'pos'}">${fmtDelta(x.split)}</div>` : '<div class="ssplit"></div>';
        const best = (s.panel && s.panel.bestLap) || -1;
        // volta completa: por alguns segundos a linha de baixo mostra o tempo da volta e a diferença pra melhor
        const ld = sec.lapDone && (!x || sec.lapDone.at >= (x.at || 0)) ? sec.lapDone : null;
        const lapRow = ld
          ? `<div class="r"><span>${esc(t.sec.lap)}</span><b class="tnum lapc ${ld.status}">${fmtLap(ld.time)}</b></div>`
          : `<div class="r"><span>${esc(t.sec.current)}</span><b class="tnum">${fmtLap(sec.currentLap)}</b></div>`;
        const sp2 = ld ? (ld.diff !== null ? `<div class="ssplit tnum ${ld.diff <= 0 ? 'neg' : 'pos'}">${fmtDelta(ld.diff)}</div>` : '<div class="ssplit"></div>') : sp;
        el.innerHTML = `<div class="secfull">
          <div class="r"><span>${esc(t.sec.best)}</span><b class="tnum">${fmtLap(best)}</b></div>
          ${lapRow}
          <div class="segs">${segs}</div>${sp2}</div>`;
        return;
      }

      // só o setor: mostra o setor que acabou de completar (S1, depois S2...) por alguns segundos e some
      if (!x && ctx.edit) x = { k: 1, v: 36.981, status: 'green', diff: -0.164 };
      // fechou a volta: depois do último setor aparece o tempo da volta (com a diferença pra sua melhor)
      const ld = sec.lapDone && (!x || sec.lapDone.at >= (x.at || 0)) ? sec.lapDone : null;
      if (ld) {
        const dd = o.diff !== false && ld.diff !== null ? `<span class="sd tnum">${fmtDelta(ld.diff)}</span>` : '';
        el.innerHTML = `<div class="sectors"><div class="sbox ${ld.status === 'invalid' ? 'invalid' : ld.status}"><span class="sl">${esc(t.sec.lap)}</span>
          <span class="sv tnum">${fmtLap(ld.time)}</span>${dd}</div></div>`;
        return;
      }
      if (!x) { el.innerHTML = ''; return; }
      const d = o.diff !== false && x.diff !== null && x.diff !== undefined ? `<span class="sd tnum">${fmtDelta(x.diff)}</span>` : '';
      el.innerHTML = `<div class="sectors"><div class="sbox ${x.status || ''}"><span class="sl">S${x.k + 1}</span>
        <span class="sv tnum">${x.v >= 60 ? fmtLap(x.v) : x.v.toFixed(3)}</span>${d}</div></div>`;
    },
  };

  // ======================= COMBUSTÍVEL =======================
  const fuel = {
    render(el, s, ctx) {
      const t = ctx.t; const f = s.fuel || {};
      const v = (x, d = 1) => (x === null || x === undefined || x < 0 || !isFinite(x)) ? '-' : x.toFixed(d);
      let fin = '-'; let finCls = '';
      if (f.toFinish !== null && f.toFinish !== undefined) {
        fin = `${f.toFinish >= 0 ? '+' : '−'}${Math.abs(f.toFinish).toFixed(1)} L`;
        finCls = f.toFinish >= 0 ? 'ok' : 'bad';
      }
      el.innerHTML = `<div class="fuel">
        <div><span class="k">${esc(t.fuel.title)}</span><span class="v tnum">${v(f.level)} <small>L</small></span></div>
        <div><span class="k">${esc(t.fuel.perLap)}</span><span class="v tnum">${v(f.perLap, 2)}</span></div>
        <div><span class="k">${esc(t.fuel.laps)}</span><span class="v tnum">${v(f.lapsLeft)}</span></div>
        <div><span class="k">${esc(t.fuel.toFinish)}</span><span class="v tnum ${finCls}">${fin}</span></div>
      </div>`;
    },
  };

  // ======================= PNEUS (separado) =======================
  const tires = {
    render(el, s, ctx) {
      const p = s.panel || {};
      el.innerHTML = `<div class="tires-solo">${tiresHtml(p.tires, ctx.opts.tireNumbers, profileFor(ctx.opts, p))}</div>`;
    },
  };

  // ======================= SESSÃO =======================
  const session = {
    render(el, s, ctx) {
      const t = ctx.t; const o = ctx.opts; const ss = s.session || {};
      const typeName = t.sessionType[I18N.sessionTypeKey(ss.type)] || ss.name;
      const timed = ss.timeTotal > 0 && ss.timeRemain >= 0 && ss.timeRemain < 360000;
      const frac = timed ? Math.min(1, Math.max(0, 1 - ss.timeRemain / ss.timeTotal)) : (ss.lapsTotal ? Math.min(1, ss.lap / ss.lapsTotal) : 0);
      const lapsTxt = ss.lapsTotal ? `${t.lap} ${ss.lap} / ${ss.lapsTotal}` : `${t.lap} ${ss.lap}`;
      // antes da largada / depois da bandeirada: mostra a contagem daquele momento, com o nome dela
      const ph = (ss.phase === 'grid' || ss.phase === 'checkered') && ss.phaseClock !== null && ss.phaseClock !== undefined ? ss.phase : (ss.phase === 'over' ? 'over' : null);
      const phLbl = ph && t.phase ? t.phase[ph] : '';
      const clockTxt = ph === 'over' ? '' : ph ? fmtClock(ss.phaseClock) : (timed ? fmtClock(ss.timeRemain) : '');
      el.innerHTML = `<div class="session">
        <div class="row1">${o.name !== false ? `<span class="sname">${esc(typeName)}${phLbl ? ` <em class="sphase ${ph}">· ${esc(phLbl)}</em>` : ''}</span>` : '<span></span>'}
          ${o.time !== false ? `<span class="clock tnum${ph ? ' ' + ph : ''}">${clockTxt}</span>` : ''}</div>
        <div class="bar"><i style="width:${(frac * 100).toFixed(1)}%"></i></div>
        ${o.laps !== false ? `<div class="laps tnum">${esc(lapsTxt)}</div>` : ''}
      </div>`;
    },
  };

  // ======================= DELTA =======================
  const DELTA_GRAPH = 4.99; // a barra/círculo enche em ±4,99 s
  const DELTA_MAX = 9.99; // o número vai até ±9,99 s; passou disso mostra +9+ / −9+
  function deltaText(v) {
    if (v === null || v === undefined || !isFinite(v)) return '-.---';
    if (Math.abs(v) > DELTA_MAX) return v > 0 ? '+9+' : '−9+';
    return fmtDelta(v);
  }
  const delta = {
    render(el, s, ctx) {
      const t = ctx.t; const o = ctx.opts; const d = s.delta || {};
      // referência escolhida: sua melhor volta (padrão), melhor da sessão ou sua volta otimizada
      const ref = { refPB: 'best', refSB: 'sessionBest', refOpt: 'optimal' }[o.deltaRef] || 'best';
      const raw = ref === 'best' ? d.value : (d.byRef ? d.byRef[ref] : null);
      const has = raw !== null && raw !== undefined && isFinite(raw);
      // sem volta de referência ainda: o delta inteiro some (no modo edição continua visível pra posicionar)
      if (!has && !ctx.edit) { el.innerHTML = ''; return; }
      const v = has ? raw : null;
      const color = !has ? '#8f96a3' : v <= 0 ? '#22d36b' : '#ff3b30';
      const frac = !has ? 0 : Math.min(1, Math.abs(v) / DELTA_GRAPH);
      const items = [
        ['sessionOptimal', d.sessionOptimal, '#ffb020'], ['sessionBest', d.sessionBest, '#c04dff'],
        ['predicted', d.predicted, null], ['personalBest', d.personalBest, '#22d36b'],
      ].filter(([k]) => o[k] !== false);
      const predColor = d.predicted > 0 && d.personalBest > 0 ? (d.predicted <= d.personalBest ? '#22d36b' : '#ff3b30') : '#fff';
      const itemsHtml = (colsN) => items.length ? `<div class="items" style="grid-template-columns:repeat(${colsN},1fr)">${items.map(([k, val, top]) => `
          <div class="item" style="${top ? `border-top-color:${top}` : ''}">
            <div class="v tnum" style="${k === 'predicted' ? `color:${predColor}` : ''}">${fmtLap(val)}</div>
            <div class="k">${esc(t.delta[k])}</div></div>`).join('')}</div>` : '';

      if (o.style === 'bar') {
        // barra horizontal: cresce do centro; vermelho pra esquerda = acima do tempo (mais lento),
        // verde pra direita = abaixo do tempo (mais rápido)
        const half = frac > 0.004 ? 50 * frac : 0;
        const left = !has ? 50 : v > 0 ? 50 - half : 50;
        const colsN = Math.max(1, Math.min(items.length, Math.floor(ctx.w / 150)));
        el.innerHTML = `<div class="delta bar-mode">
          <div class="dbar"><div class="fill" style="left:${left}%;width:${half}%;background:${color}"></div>
            <div class="dval tnum" style="color:${has ? '#fff' : '#8f96a3'}">${deltaText(v)}</div></div>
          ${itemsHtml(colsN)}</div>`;
        return;
      }

      const size = Math.max(90, Math.min(ctx.h, 170));
      const R = size / 2 - 7; const cx = size / 2; const cy = size / 2;
      const a0 = -Math.PI / 2; const a1 = a0 + (v <= 0 ? -1 : 1) * frac * Math.PI * 2 * 0.999;
      const large = frac > 0.5 ? 1 : 0; const sweep = v <= 0 ? 0 : 1;
      const arc = frac > 0.004 ? `<path d="M ${cx + R * Math.cos(a0)} ${cy + R * Math.sin(a0)} A ${R} ${R} 0 ${large} ${sweep} ${cx + R * Math.cos(a1)} ${cy + R * Math.sin(a1)}" stroke="${color}" stroke-width="7" fill="none" stroke-linecap="round"/>` : '';
      const colsN = Math.max(1, Math.min(items.length, Math.floor((ctx.w - size - 8) / 150)));
      el.innerHTML = `<div class="delta">
        <div class="dial" style="width:${size}px;height:${size}px">
          <svg viewBox="0 0 ${size} ${size}"><circle cx="${cx}" cy="${cy}" r="${R}" stroke="rgba(255,255,255,0.12)" stroke-width="7" fill="none"/>${arc}</svg>
          <div class="lbl">${t.delta.title}</div>
          <div class="val tnum" style="color:${color}">${deltaText(v)}</div>
        </div>
        ${itemsHtml(colsN)}
      </div>`;
    },
  };

  // ======================= PAINEL AVANÇADO =======================
  const panel = {
    render(el, s, ctx) {
      const t = ctx.t; const o = ctx.opts; const p = s.panel || {}; const ss = s.session || {};
      const sh = p.shift || {};
      const first = sh.first || (sh.redline ? sh.redline * 0.75 : 6000);
      const last = sh.blink || sh.last || sh.redline || 8000;
      const nLights = 15;
      const lit = Math.max(0, Math.min(nLights, Math.round(((p.rpm - first) / Math.max(1, last - first)) * nLights)));
      const blink = p.rpm >= last && Math.floor(ctx.now / 120) % 2 === 0;
      const lights = Array.from({ length: nLights }, (_, i) => {
        let c = '#444';
        if (i < lit) c = i < 5 ? '#22d36b' : i < 10 ? '#ffd200' : '#ff3b30';
        if (blink) c = '#2d8cff';
        return `<i style="background:${c}"></i>`;
      }).join('');
      const rpmFrac = Math.min(1, p.rpm / Math.max(1, sh.redline || last));
      const g = p.gear === -1 ? 'R' : p.gear === 0 ? 'N' : p.gear;
      const R = 27; const len = 2 * Math.PI * R;
      el.innerHTML = `<div class="panel">
        <div class="main">
          <div class="gear"><svg viewBox="0 0 62 62"><circle cx="31" cy="31" r="${R}" stroke="#2a2d33" stroke-width="5" fill="none"/>
            <circle cx="31" cy="31" r="${R}" stroke="#22d36b" stroke-width="5" fill="none" stroke-dasharray="${len * rpmFrac} ${len}" transform="rotate(-90 31 31)"/></svg>${g}</div>
          <div><div class="lights">${lights}</div>
            <div class="nums"><div><div class="k">${t.panel.kmh}</div><div class="v tnum">${Math.round(p.speedKmh || 0)}</div></div>
            <div><div class="k">${t.panel.rpm}</div><div class="v tnum">${Math.round(p.rpm || 0)}</div></div></div></div>
          ${o.position !== false ? `<div class="ppos">P${p.position || '-'}</div>` : ''}
          ${o.tires !== false ? tiresHtml(p.tires, o.tireNumbers, profileFor(o, p)) : ''}
        </div>
        ${(o.temps !== false || o.bestLap !== false) ? `<div class="sub tnum">
          ${o.temps !== false ? `<span>${t.panel.track} ${ss.trackTemp ? ss.trackTemp.toFixed(0) : '-'}°C</span><span>${t.panel.air} ${ss.airTemp ? ss.airTemp.toFixed(0) : '-'}°C</span>` : ''}
          ${o.bestLap !== false ? `<span>${t.panel.best} ${fmtLap(p.bestLap)}</span>` : ''}</div>` : ''}
      </div>`;
    },
  };

  // faixas de temperatura (carcaça, °C) por tipo de carro: [frio abaixo de, quente acima de, muito quente acima de]
  const TIRE_RANGES = {
    gt: [70, 100, 110], proto: [75, 105, 115], formula: [80, 110, 120], formulaLow: [55, 85, 95],
    touring: [65, 95, 105], street: [50, 85, 95], stock: [70, 110, 125],
  };
  function profileFor(o, p) {
    const k = o.tireProfile && o.tireProfile !== 'auto' ? o.tireProfile : (p.tireProfile || 'gt');
    return TIRE_RANGES[k] || TIRE_RANGES.gt;
  }
  // cor do pneu: azul frio, verde ok, laranja quente, vermelho muito quente
  function tireColor(c, r) {
    if (c === null || c === undefined) return '#3a3f48';
    if (c < r[0]) return '#2d8cff';
    if (c < r[1]) return '#22d36b';
    if (c < r[2]) return '#ff9f1a';
    return '#ff3b30';
  }
  function tiresHtml(tires, numbers, range) {
    const t = tires || []; const r = range || TIRE_RANGES.gt;
    // pneus sempre compridos na vertical; os números ficam do lado de fora de cada pneu
    const tire = (c) => `<div class="tire" style="background:${tireColor(c, r)}"></div>`;
    const num = (c, side) => numbers ? `<span class="tnum-${side}">${c ? Math.round(c) : '-'}</span>` : '';
    return `<div class="tires${numbers ? ' nums' : ''}">
      ${num(t[0], 'l')}${tire(t[0])}${tire(t[1])}${num(t[1], 'r')}
      ${num(t[2], 'l')}${tire(t[2])}${tire(t[3])}${num(t[3], 'r')}</div>`;
  }

  // ======================= LOG DE VOLTAS =======================
  // Esticar pro lado mostra os setores de cada volta logo depois do tempo da volta.
  // ---- clima resumido (fica no topo do log de voltas) ----
  const WX_ICON = {
    sun: '<svg viewBox="0 0 16 16"><circle cx="8" cy="8" r="3.2" fill="#ffc83d"/><g stroke="#ffc83d" stroke-width="1.5" stroke-linecap="round"><path d="M8 1.2v1.8M8 13v1.8M1.2 8H3M13 8h1.8M3.2 3.2l1.2 1.2M11.6 11.6l1.2 1.2M3.2 12.8l1.2-1.2M11.6 4.4l1.2-1.2"/></g></svg>',
    part: '<svg viewBox="0 0 16 16"><circle cx="6" cy="6" r="2.8" fill="#ffc83d"/><path d="M5 13.5h7.2a2.6 2.6 0 0 0 .2-5.2A3.6 3.6 0 0 0 5.6 9.2 2.2 2.2 0 0 0 5 13.5z" fill="#cfd5de"/></svg>',
    cloud: '<svg viewBox="0 0 16 16"><path d="M4.2 12.5h8a3 3 0 0 0 .3-6A4.2 4.2 0 0 0 4.6 7.6a2.5 2.5 0 0 0-.4 4.9z" fill="#aeb6c2"/></svg>',
    rain: '<svg viewBox="0 0 16 16"><path d="M4.2 9.5h8a3 3 0 0 0 .3-6A4.2 4.2 0 0 0 4.6 4.6a2.5 2.5 0 0 0-.4 4.9z" fill="#9aa3b0"/><g stroke="#4aa3ff" stroke-width="1.5" stroke-linecap="round"><path d="M5.5 11.2l-.8 2.2M8.5 11.2l-.8 2.2M11.5 11.2l-.8 2.2"/></g></svg>',
    drop: '<svg viewBox="0 0 16 16"><path d="M8 1.8C6 5 4.2 7.2 4.2 9.7a3.8 3.8 0 0 0 7.6 0C11.8 7.2 10 5 8 1.8z" fill="FILL"/></svg>',
    temp: '<svg viewBox="0 0 16 16"><path d="M6.6 9.6V3a1.4 1.4 0 0 1 2.8 0v6.6a3 3 0 1 1-2.8 0z" fill="none" stroke="#cfd5de" stroke-width="1.3"/><circle cx="8" cy="12.2" r="1.6" fill="#ff7a59"/></svg>',
  };
  function weatherStrip(w, t) {
    if (!w) return '';
    const tx = t.wx || {};
    const raining = w.precip >= 0.02;
    const sky = raining ? 'rain' : w.skies <= 0 ? 'sun' : w.skies === 1 ? 'part' : 'cloud';
    const arrow = w.trend > 0 ? `<b class="wx-up" title="${esc(tx.up || '')}">▲</b>` : w.trend < 0 ? `<b class="wx-dn" title="${esc(tx.down || '')}">▼</b>` : '';
    const rainTxt = raining ? `${tx.rain || 'Chuva'} ${Math.round(w.precip * 100)}%` : (tx.dry || 'Sem chuva');
    const wl = Math.max(0, Math.min(7, w.wetness | 0));
    const dropFill = wl <= 1 ? '#6b7380' : wl <= 3 ? '#7fb8ff' : wl <= 5 ? '#3d93ff' : '#1f6fff';
    const wetTxt = (tx.wet || [])[wl] || '';
    const temps = `${w.air ? Math.round(w.air) + '°' : '-'}<small>/</small>${w.track ? Math.round(w.track) + '°' : '-'}`;
    let extra = '';
    if (w.tireTip) extra = `<div class="wx-tip ${w.tireTip}">${esc(tx[w.tireTip] || '')}</div>`;
    else if (w.declaredWet) extra = `<div class="wx-tip decl">${esc(tx.declared || '')}</div>`;
    return `<div class="wx">
      <span class="wx-i">${WX_ICON[sky]}${esc(rainTxt)}${arrow}</span>
      <span class="wx-i${wl >= 4 ? ' wet' : ''}">${WX_ICON.drop.replace('FILL', dropFill)}${esc(wetTxt)}</span>
      <span class="wx-i wx-t" title="${esc((tx.air || '') + ' / ' + (tx.track || ''))}">${WX_ICON.temp}${temps}</span>
    </div>${extra}`;
  }

  const laplog = {
    rows: (ctx) => Math.max(1, Math.floor((ctx.h - 24 - (ctx.opts && ctx.opts.weather !== false ? 24 : 0)) / 25)),
    render(el, s, ctx) {
      const t = ctx.t; const L = s.laps || { list: [], best: -1 };
      const wxOn = ctx.opts.weather !== false && s.weather;
      const wxH = wxOn ? 24 + (s.weather.tireTip || s.weather.declaredWet ? 20 : 0) : 0;
      const n = Math.max(1, Math.floor((ctx.h - 24 - wxH) / 25));
      const rows = L.list.slice(-n).reverse(); // a última volta fica em cima
      const nSec = s.sectorsCount || 3;
      const showSec = ctx.w >= (ctx.opts.trackTemp !== false ? 280 : 230) + nSec * 56;
      const bestSec = [];
      if (showSec) for (const l of L.list) (l.sectors || []).forEach((v, i) => { if (!l.invalid && v > 0 && (!(bestSec[i] > 0) || v < bestSec[i])) bestSec[i] = v; });
      const showTemp = ctx.opts.trackTemp !== false;
      // mesmas cores da classificação: roxo só se for o melhor da classe na sessão; verde = o seu melhor
      const myCls = (s.classes || []).find((c) => c.id === s.playerClassId) || {};
      const clsBest = myCls.sessionBest > 0 ? myCls.sessionBest : -1;
      const clsSec = myCls.sessionBestSectors || [];
      const cols = `grid-template-columns:40px 78px ${showSec ? `repeat(${nSec}, 52px) ` : ''}1fr${showTemp ? ' 46px' : ''}`;
      const secHead = showSec ? Array.from({ length: nSec }, (_, i) => `<span>S${i + 1}</span>`).join('') : '';
      el.innerHTML = `<div class="log">${wxOn ? weatherStrip(s.weather, t) : ''}
        <div class="head" style="${cols}"><span>${t.laplog.lap}</span><span>${t.laplog.time}</span>${secHead}<span>${t.laplog.toBest}</span>${showTemp ? `<span>${t.laplog.temp}</span>` : ''}</div>
        ${rows.map((l) => {
          const dlt = L.best > 0 && l.time > 0 ? l.time - L.best : null;
          const isBest = dlt !== null && Math.abs(dlt) < 0.0005 && !l.invalid;
          const secs = showSec ? Array.from({ length: nSec }, (_, i) => {
            const v = (l.sectors || [])[i];
            const best = v > 0 && bestSec[i] > 0 && Math.abs(v - bestSec[i]) < 0.0005;
            const top = best && clsSec[i] > 0 && v <= clsSec[i] + 0.0005;
            return `<span class="sec${best ? (top ? ' best' : ' pb') : ''}">${fmtSector(v)}</span>`;
          }).join('') : '';
          return `<div class="lrow tnum${l.invalid || l.offTrack ? ' invalid' : ''}" style="${cols}"><span>${l.lap}</span><span${isBest ? ` class="${clsBest > 0 && l.time <= clsBest + 0.0005 ? 'best' : 'pb'}"` : ''}>${fmtLap(l.time)}${l.pit ? '<i class="lpit">PIT</i>' : ''}</span>
            ${secs}<span class="dl">${isBest ? '—' : fmtDelta(dlt)}</span>${showTemp ? `<span class="tmp">${l.trackTemp ? l.trackTemp.toFixed(0) + '°C' : '-'}</span>` : ''}</div>`;
        }).join('')}
      </div>`;
    },
  };

  // ======================= FPS =======================
  const fps = {
    render(el, s) {
      const v = (s.session && s.session.fps) || 0;
      el.innerHTML = `<div class="fps tnum">${Math.round(v)} <small>FPS</small></div>`;
    },
  };

  // ======================= CONTRA O RELÓGIO =======================
  // Missão: N voltas seguidas sem incidente. Cada volta limpa vira um ✓; incidente zera tudo.
  const timetrial = {
    render(el, s, ctx) {
      const t = ctx.t; const o = ctx.opts; const tx = t.tt;
      let tt = s.timetrial;
      if (!tt && ctx.edit) tt = { active: true, need: 4, streak: [81.42, 81.37], curClean: true, curOut: false, resetAgo: 99, done: false, bestAvg: -1, timeLeft: 1471 };
      if (!tt) { el.innerHTML = ''; return; }
      if (tt.mode === 'attack') {
        // contra o tempo (Time Attack): vale a sua melhor volta limpa
        const st = tt.curOut ? 'out' : tt.curClean ? 'clean' : 'bad';
        const last = tt.lastLap > 0 || tt.lastLap === -1 ? fmtLap(tt.lastLap) : '';
        el.innerHTML = `<div class="tt">
          <div class="tthead"><span>${esc(tx.titleAttack)}</span><b class="tnum">${tt.timeLeft >= 0 ? fmtClock(tt.timeLeft) : ''}</b></div>
          <div class="ttgoal">${esc(tx.goalAttack)}</div>
          ${tt.resetAgo < 5 ? `<div class="ttreset">✗ ${esc(tx.badLap)}</div>` : `<div class="ttcur ${st}">${esc(tt.curOut ? tx.outLap : tt.curClean ? tx.clean : tx.bad)}</div>`}
          <div class="ttavg"><span>${esc(tx.bestLap)}</span><b class="tnum best">${fmtLap(tt.bestLap)}</b><span>${esc(tx.lastLap)}</span><b class="tnum${tt.lastInvalid ? ' inv' : ''}">${last}</b></div></div>`;
        return;
      }
      const need = o.ttLaps && o.ttLaps !== 'auto' ? parseInt(o.ttLaps, 10) : (tt.need || 0);
      const n = tt.streak.length;
      const total = need || Math.max(n + 1, 4);
      const boxes = [];
      for (let i = 0; i < total; i++) {
        if (i < n) boxes.push('<i class="ok">✓</i>');
        else if (i === n && !tt.done) boxes.push(`<i class="cur ${tt.curOut ? 'out' : tt.curClean ? 'clean' : 'bad'}">${tt.curOut ? '' : tt.curClean ? '•' : '✗'}</i>`);
        else boxes.push('<i></i>');
      }
      const goal = need ? tx.goal.replace('{n}', need) : tx.goalUnknown;
      const status = tt.done && need && n >= need ? `<div class="ttdone">✓ ${esc(tx.done)}</div>`
        : tt.resetAgo < 5 ? `<div class="ttreset">✗ ${esc(tx.reset)}</div>`
          : `<div class="ttcur ${tt.curOut ? 'out' : tt.curClean ? 'clean' : 'bad'}">${esc(tt.curOut ? tx.outLap : tt.curClean ? tx.clean : tx.bad)}</div>`;
      const times = tt.streak.filter((x) => x > 0);
      const avg = times.length ? times.reduce((a, b) => a + b, 0) / times.length : -1;
      const avgRow = o.average !== false && (avg > 0 || tt.bestAvg > 0)
        ? `<div class="ttavg"><span>${esc(tx.avg)}</span><b class="tnum">${fmtLap(avg)}</b>${tt.bestAvg > 0 ? `<span>${esc(tx.best)}</span><b class="tnum best">${fmtLap(tt.bestAvg)}</b>` : ''}</div>` : '';
      el.innerHTML = `<div class="tt">
        <div class="tthead"><span>${esc(tx.title)}</span><b class="tnum">${tt.timeLeft >= 0 ? fmtClock(tt.timeLeft) : ''}</b></div>
        <div class="ttgoal">${esc(goal)}${!need ? ` <em>${esc(tx.setHint)}</em>` : ''}</div>
        <div class="ttboxes">${boxes.join('')}</div>
        ${status}${avgRow}</div>`;
    },
  };

  // ======================= MENU DE BOX =======================
  // Abre com a tecla escolhida no painel; ↑↓ escolhe a linha, ←→ muda. Some sozinho depois de 12 s parado.
  const SAMPLE_PM = { open: true, sel: 0, rows: ['tires', 'fr', 'ws', 'fuel', 'fuelNeed'], vals: { fuel: 24, fuelNeed: 31, tires: 0, fr: false, ws: true, tc: 4 }, pending: [], tcKeys: true };
  const pitmenu = {
    render(el, s, ctx) {
      const pm = s.pitMenu && s.pitMenu.open ? s.pitMenu : (ctx.edit ? SAMPLE_PM : null);
      if (!pm) {
        const n = s.pitMenu && s.pitMenu.notice;
        el.innerHTML = n ? `<div class="pm pm-notice">${esc((ctx.t.pm || {})[n] || n)}</div>` : '';
        return;
      }
      const t = ctx.t.pm || {}; const f = s.fuel || {}; const sv = (s.pit && s.pit.service) || {};
      const tires = sv.tires && sv.tires.length ? sv.tires : [{ idx: 0, name: 'Dry' }, { idx: 1, name: 'Wet' }];
      const cmpName = (idx) => { const x = tires.find((y) => y.idx === idx); const n = x ? x.name : String(idx); return /wet|rain/i.test(n) ? (t.wet || 'Chuva') : /^(dry|allpurpose)$/i.test(n) ? (t.dry || 'Seco') : n; };
      const yn = (v) => (v ? `<b class="on">${esc(t.yes || 'Sim')}</b>` : `<b class="off">${esc(t.no || 'Não')}</b>`);
      const L1 = (v) => (v === null || v === undefined || v < 0 ? '-' : v.toFixed(1));
      const row = (id) => {
        const v = pm.vals[id];
        let val = ''; let sub = '';
        switch (id) {
          case 'fuel':
            val = v > 0 ? `+${v} L` : `<b class="off">0 L</b>`;
            sub = f.perLap > 0 ? `${L1(f.level)} L · ${L1(f.perLap)} L${esc(t.perLap || '/volta')} · ${f.lapsLeft >= 0 ? f.lapsLeft.toFixed(1) : '-'} ${esc(t.laps || 'voltas')}` : `${L1(f.level)} L`;
            break;
          case 'fuelNeed':
            val = v === null || v === undefined ? '-' : v > 0 ? `+${v} L` : '✓';
            sub = v === null || v === undefined ? esc(t.noFuelData || '') : v > 0 ? `${f.lapsToGo >= 0 ? f.lapsToGo.toFixed(1) + ' ' + esc(t.laps || 'voltas') + ' · ' : ''}${esc(t.margin || '')}` : esc(t.enough || '');
            break;
          case 'tires': val = v === 'none' || v === undefined ? `<b class="off">${esc(t.none || 'Não trocar')}</b>` : `${esc(cmpName(v))} <small>(${esc(t.all || 'os 4')})</small>`; break;
          case 'fr': val = yn(v); if (sv.frAvail > 0) sub = `${esc(t.avail || '')} ${sv.frAvail}`; break;
          case 'ws': val = yn(v); break;
          case 'tc': val = typeof v === 'number' ? String(Math.round(v)) : '-'; if (!pm.tcKeys) sub = esc(t.tcKeys || ''); break;
          default: break;
        }
        const i = pm.rows.indexOf(id);
        const pend = (pm.pending || []).includes(id === 'fuelNeed' ? 'fuel' : id);
        return `<div class="pm-row${i === pm.sel ? ' sel' : ''}${id === 'tc' && !pm.tcKeys ? ' ro' : ''}">
          <span class="pm-l">${esc(t[id] || id)}</span>
          <span class="pm-v"><i>‹</i><span class="${pend ? 'pend' : ''}">${val}</span><i>›</i></span>
          ${sub ? `<span class="pm-s">${sub}</span>` : ''}
        </div>`;
      };
      const pb = ctx.opts.padBtn || 'auto';
      const key = pb === 'off' ? (ctx.opts.hotkey || 'Ctrl+Shift+P') : (pb === 'auto' ? (t.psBtn || 'botão PS') : `${t.btn || 'botão'} ${pb}`);
      el.innerHTML = `<div class="pm">
        <div class="pm-h"><b>${esc(t.title || 'BOX')}</b><span>${esc(t.hint || '')} · ${esc(key)} ${esc(t.close || '')}</span></div>
        ${pm.rows.map(row).join('')}
      </div>`;
    },
  };

  root.Overlays = { pitmenu, standings, relative, radar, flags, incidents, pitlimiter, sectors, fuel, tires, session, delta, panel, laplog, fps, timetrial, TIRE_RANGES };
}(typeof self !== 'undefined' ? self : this));
