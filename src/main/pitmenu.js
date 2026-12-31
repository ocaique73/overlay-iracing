'use strict';
// Menu de box pelo teclado: muda o pedido de pit (combustível, pneus, composto, reparo rápido, viseira)
// usando os comandos oficiais de pit do iRacing SDK (os mesmos que o chat "#fuel 20l" usa).
// Controle de tração NÃO tem comando no SDK: só dá pra mexer apertando as teclas que você ligou
// no iRacing (Opções → Controles). Por isso o TC usa as teclas configuradas no painel.
//
// Este arquivo é só a lógica (sem Windows), pra dar pra testar. Quem manda pro iRacing é o winsend.js.

const CMD = { clear: 0, ws: 1, fuel: 2, lf: 3, rf: 4, lr: 5, rr: 6, clearTires: 7, fr: 8, clearWS: 9, clearFR: 10, clearFuel: 11, tc: 12 };
const SV = { lf: 0x01, rf: 0x02, lr: 0x04, rr: 0x08, fuel: 0x10, ws: 0x20, fr: 0x40 };
// combinações de pneus que o menu oferece (máscara LF RF LR RR)
const TIRE_MODES = [
  ['none', 0], ['all', SV.lf | SV.rf | SV.lr | SV.rr], ['left', SV.lf | SV.lr], ['right', SV.rf | SV.rr],
  ['front', SV.lf | SV.rf], ['rear', SV.lr | SV.rr],
];
const TIRE_MASK = SV.lf | SV.rf | SV.lr | SV.rr;
const IDLE_CLOSE_MS = 12000; // fecha sozinho e devolve as setas pro jogo
const PEND_MS = 2500; // quanto tempo vale o que a gente mandou até o iRacing confirmar

function tireMode(flags) {
  const m = flags & TIRE_MASK;
  const f = TIRE_MODES.find((x) => x[1] === m);
  return f ? f[0] : 'custom';
}

class PitMenu {
  // send(cmd, value): manda comando de pit; key(name): aperta uma tecla no jogo (pro TC)
  constructor(send, key) {
    this.send = send || (() => {});
    this.key = key || (() => false);
    this.open = false; this.sel = 0; this.lastAt = 0;
    this.pend = {}; this.st = null; this.opts = {}; this.prevPitRoad = false; this.notice = null;
  }

  setOptions(o) { this.opts = o || {}; }

  // chamado a cada ciclo com o estado novo
  update(state, now) {
    this.now = now;
    this.st = state && state.pit && state.pit.service ? state : null;
    if (this.open && now - this.lastAt > IDLE_CLOSE_MS) this.open = false;
    if (this.open && !this.st) this.open = false; // saiu do jogo
    const sv = this.st ? this.st.pit.service : null;
    // descarta o que já foi confirmado (ou expirou)
    for (const k of Object.keys(this.pend)) {
      const p = this.pend[k];
      if (now - p.at > PEND_MS || (sv && this.actual(k) === p.v)) delete this.pend[k];
    }
  }

  // Pista molhada e você de pneu seco: ao entrar no pit lane, pede sozinho os 4 de chuva
  // (o iRacing NÃO troca o composto sozinho — se ninguém mudar, ele põe seco de novo).
  autoTyres(state, now) {
    const onPit = !!(state && state.pit && state.pit.onPitRoad);
    const entered = onPit && !this.prevPitRoad;
    this.prevPitRoad = onPit;
    if (!entered || !this.st || this.opts.autoWet === false) return false;
    if (state.flags && state.flags.penalty === 'black') return false; // cumprindo punição: pedir serviço aumenta o tempo parado
    const w = state.weather || {}; const sv = this.st.pit.service;
    const wet = (sv.tires || []).find((x) => /wet|rain/i.test(x.name));
    if (!wet || w.tireTip !== 'wantWet') return false;
    if (this.value('tires') === wet.idx) return false; // já está pedido
    this.send(CMD.tc, wet.idx);
    this.send(CMD.lf, 0); this.send(CMD.rf, 0); this.send(CMD.lr, 0); this.send(CMD.rr, 0);
    this.pend.tires = { v: wet.idx, at: now };
    this.notice = { key: 'autoWet', until: now + 8000 };
    return true;
  }

  // valor que o iRacing diz que está pedido agora
  actual(id) {
    const sv = this.st.pit.service;
    switch (id) {
      case 'fuel': return sv.flags & SV.fuel ? Math.round(sv.fuel) : 0;
      case 'tires': return sv.flags & TIRE_MASK ? sv.compound : 'none'; // sempre os 4: só escolhe o composto
      case 'fr': return !!(sv.flags & SV.fr);
      case 'ws': return !!(sv.flags & SV.ws);
      case 'tc': return sv.tc;
      default: return null;
    }
  }

  value(id) { return this.pend[id] ? this.pend[id].v : this.actual(id); }

  // linhas que fazem sentido pro carro atual
  rows() {
    if (!this.st) return [];
    const sv = this.st.pit.service; const f = this.st.fuel || {};
    // ordem: o que mais se mexe primeiro (pneu), combustível por último (normalmente já vem acertado da largada)
    // TC fica fora: o jeito certo é ligar a rodinha do volante direto no iRacing (TractionControlInc/Dec)
    const r = ['tires'];
    r.push('fr', 'repair'); // sempre aparecem: sem reparo rápido a linha explica o porquê (antes ela sumia)
    r.push('ws');
    if (f.max > 0) { r.push('fuel'); r.push('fuelNeed'); }
    return r;
  }

  // combustível que falta pra terminar + 1 volta de margem (litros, arredondado pra cima)
  fuelNeed() {
    const f = (this.st && this.st.fuel) || {};
    if (!(f.perLap > 0) || f.toFinish === null || f.toFinish === undefined) return null;
    const need = f.toFinish < 0 ? -f.toFinish + f.perLap : 0;
    return Math.min(this.maxAdd(), Math.ceil(need));
  }

  maxAdd() {
    const f = (this.st && this.st.fuel) || {};
    return f.max > 0 ? Math.max(0, Math.ceil(f.max - Math.max(0, f.level))) : 999;
  }

  toggle(now) {
    if (!this.open && !this.st) return false;
    this.open = !this.open; this.lastAt = now;
    if (this.open) { const n = this.rows().length; if (this.sel >= n) this.sel = 0; }
    return true;
  }

  close() { this.open = false; }

  move(dir, now) {
    if (!this.open) return;
    this.lastAt = now;
    const n = this.rows().length;
    if (n) this.sel = (this.sel + dir + n) % n;
  }

  // ← (−1) / → (+1) na linha selecionada
  change(dir, now) {
    if (!this.open || !this.st) return;
    this.lastAt = now;
    const rows = this.rows();
    const id = rows[Math.min(this.sel, rows.length - 1)];
    const sv = this.st.pit.service;
    const set = (k, v) => { this.pend[k] = { v, at: now }; };
    switch (id) {
      case 'fuel': {
        // segurando a tecla vai mais rápido (de 1 em 1 litro, depois de 5 em 5)
        const fast = this.lastFuel && now - this.lastFuel.at < 250 && this.lastFuel.dir === dir ? this.lastFuel.n + 1 : 0;
        this.lastFuel = { at: now, dir, n: fast };
        const step = fast >= 6 ? 5 : 1;
        const cur = this.value('fuel');
        const v = Math.max(0, Math.min(this.maxAdd(), cur + dir * step));
        if (v === cur) return;
        if (v === 0) this.send(CMD.clearFuel, 0); else this.send(CMD.fuel, v);
        set('fuel', v);
        break;
      }
      case 'fuelNeed': {
        const need = this.fuelNeed();
        if (need === null) return;
        if (need === 0) this.send(CMD.clearFuel, 0); else this.send(CMD.fuel, need);
        set('fuel', need);
        break;
      }
      case 'tires': {
        // opções: não trocar → os 4 com cada composto do carro (seco, chuva…)
        const list = (sv.tires && sv.tires.length ? sv.tires.map((x) => x.idx) : [sv.compound]);
        const opts = ['none', ...list];
        let i = opts.indexOf(this.value('tires'));
        if (i < 0) i = 0;
        const v = opts[(i + dir + opts.length) % opts.length];
        if (v === 'none') this.send(CMD.clearTires, 0);
        else {
          if (list.length > 1) this.send(CMD.tc, v);
          this.send(CMD.lf, 0); this.send(CMD.rf, 0); this.send(CMD.lr, 0); this.send(CMD.rr, 0); // 0 = mantém a pressão do ajuste
        }
        set('tires', v);
        break;
      }
      case 'repair': break; // só informação: o iRacing não tem comando, conserta sozinho enquanto você fica parado
      case 'fr': {
        if (sv.frAvail === 0) return; // não tem / acabou
        const v = !this.value('fr');
        this.send(v ? CMD.fr : CMD.clearFR, 0);
        set('fr', v);
        break;
      }
      case 'ws': {
        const v = !this.value('ws');
        this.send(v ? CMD.ws : CMD.clearWS, 0);
        set('ws', v);
        break;
      }
      case 'tc': {
        const k = dir > 0 ? this.opts.tcUp : this.opts.tcDown;
        if (k && k !== 'off') this.key(k);
        break;
      }
      default: break;
    }
  }

  // o que o overlay desenha
  view() {
    const notice = this.notice && this.now < this.notice.until ? this.notice.key : null;
    if (!this.st) return { open: false, rows: [], notice };
    const rows = this.rows();
    const vals = {};
    for (const id of rows) vals[id] = id === 'fuelNeed' ? this.fuelNeed() : this.value(id);
    return {
      notice, open: this.open, sel: Math.min(this.sel, Math.max(0, rows.length - 1)), rows, vals,
      pending: Object.keys(this.pend), tcKeys: !!(this.opts.tcUp && this.opts.tcUp !== 'off' && this.opts.tcDown && this.opts.tcDown !== 'off'),
    };
  }
}

module.exports = { PitMenu, CMD, SV, TIRE_MODES, tireMode };
