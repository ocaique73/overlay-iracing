// Textos do programa em português (padrão), inglês e espanhol.
(function (root) {
  'use strict';
  const T = {
    pt: {
      overlay: { pitmenu: 'Menu de box', standings: 'Classificação', relative: 'Relative', radar: 'Radar', flags: 'Bandeiras e punições', incidents: 'Incidentes', pitlimiter: 'Limitador do pit', sectors: 'Setores', fuel: 'Combustível', tires: 'Pneus', session: 'Sessão', delta: 'Delta', panel: 'Painel avançado', laplog: 'Log de voltas', fps: 'FPS' },
      pit: { limiter: 'LIMITADOR', turnOn: 'LIGUE O LIMITADOR' },
      sec: { best: 'Melhor', current: 'Atual', lap: 'VOLTA' },
      warnInc: 'INCIDENTE', warnSub: { lapInvalid: 'Essa volta não vai contar', offTrackNow: 'Volte pra pista com cuidado' },
      warn: { lapInvalid: 'VOLTA INVÁLIDA', offTrackNow: 'FORA DA PISTA', offTrack: 'Saída de pista', lostControl: 'Perda de controle', contact: 'Contato', incident: 'Incidente' }, lapShort: 'V',
      fuel: { title: 'COMBUSTÍVEL', perLap: 'POR VOLTA', laps: 'DÁ PRA', toFinish: 'PRO FIM' },
      flag: {
        green: ['PISTA LIVRE', 'Bandeira verde'], yellow: ['ACIDENTE À FRENTE', 'Bandeira amarela'],
        yellowWaving: ['PERIGO, REDUZA', 'Amarela agitada'], caution: ['NEUTRALIZAÇÃO', 'Safety car na pista'],
        cautionWaving: ['NEUTRALIZAÇÃO', 'Safety car acionado agora'], blue: ['DEIXE PASSAR', 'Bandeira azul'],
        white: ['ÚLTIMA VOLTA', 'Bandeira branca'], checkered: ['FIM DA SESSÃO', 'Bandeira quadriculada'],
        red: ['SESSÃO PARADA', 'Bandeira vermelha'], debris: ['DETRITOS NA PISTA', 'Bandeira de detritos'],
      },
      penalty: {
        black: ['PUNIÇÃO', 'Vá aos boxes cumprir a punição'], repair: ['CARRO DANIFICADO', 'Entre no box para reparar'],
        furled: ['ADVERTÊNCIA', 'Cuidado com a pilotagem'], disqualify: ['DESCLASSIFICADO', 'Você foi desclassificado'],
      },
      incidents: 'Incidentes', noLimit: 'sem limite',
      penStage: { go: 'Vá aos boxes em até 3 voltas. O chat do iRacing diz se é só passar ou PARAR no box', pitRoad: 'Drive-through: só passe. Stop-and-go: PARE no seu box', inStall: 'Fique parado até a bandeira sair (sem pedir serviço)', notServed: 'NÃO CUMPRIDA! Era de parar: volte e PARE no seu box' }, served: ['PUNIÇÃO CUMPRIDA', 'Pode seguir'],
      phase: { grid: 'largada em', checkered: 'p/ terminar', over: 'encerrada' },
      tt: { titleAttack: 'CONTRA O TEMPO', goalAttack: 'Missão: sua melhor volta limpa', bestLap: 'Melhor volta', lastLap: 'Última', title: 'CONTRA O RELÓGIO', goal: 'Missão: {n} voltas limpas seguidas', goalUnknown: 'Missão: voltas limpas seguidas', setHint: '(defina o número no painel)', clean: 'Volta atual: limpa', bad: 'Volta atual: teve incidente', outLap: 'Volta de saída do box (não conta)', reset: 'Incidente! Sequência zerada', badLap: 'Incidente! Essa volta não vale', done: 'MISSÃO CUMPRIDA — tempo válido', avg: 'Média', best: 'Melhor' },
      cars: 'carros', total: 'Total', reasonLbl: 'Provável:', reason: { pitSpeeding: 'velocidade no pit', jumpStart: 'largada queimada', incidentLimit: 'limite de incidentes', cutting: 'cortou a pista' },
      sessionType: { practice: 'Treino', qualify: 'Classificação', race: 'Corrida', warmup: 'Aquecimento', timetrial: 'Contra o relógio', timeattack: 'Contra o tempo', testing: 'Teste' },
      lap: 'Volta', laps: 'Voltas', remaining: 'restante',
      delta: { title: 'DELTA', sessionOptimal: 'Melhor otimizada da sessão', sessionBest: 'Melhor volta da sessão', predicted: 'Volta prevista', personalBest: 'Recorde pessoal' },
      panel: { pitLimiter: 'LIMITADOR DO PIT', kmh: 'KM/H', rpm: 'RPM', best: 'Melhor', track: 'Pista', air: 'Ar' },
      laplog: { title: 'LOG DE VOLTAS', sessionBest: 'MELHOR DA SESSÃO', lap: 'VOLTA', time: 'TEMPO', toBest: '+/- MELHOR', temp: 'PISTA' },
      pm: { title: 'BOX', hint: '↑↓ escolhe · ←→ muda', close: 'fecha', psBtn: 'botão redondo', btn: 'botão', fuel: 'Combustível', fuelNeed: 'P/ terminar', tires: 'Pneus', compound: 'Composto', fr: 'Reparo rápido', ws: 'Viseira (tear-off)', tc: 'Controle de tração', yes: 'Sim', no: 'Não', none: 'Não trocar', all: 'os 4', left: 'Esquerdos', right: 'Direitos', front: 'Dianteiros', rear: 'Traseiros', custom: 'Personalizado', perLap: '/volta', laps: 'voltas', noFuelData: 'complete 1 volta pra calcular', enough: 'já dá pra terminar', margin: '+1 volta de margem', tcKeys: 'escolha as teclas no painel', avail: 'restam', dry: 'Seco', wet: 'Chuva', sent: 'enviando…' },
      wx: { rain: 'Chuva', dry: 'Sem chuva', wet: ['?', 'Seca', 'Quase seca', 'Pouco úmida', 'Úmida', 'Molhada', 'Muito molhada', 'Encharcada'], air: 'Ar', track: 'Pista', declared: 'PISTA MOLHADA DECLARADA', wantWet: 'Pista molhando — hora do pneu de chuva?', wantDry: 'Pista secando — hora do pneu seco?', start: 'chance', up: 'piorando', down: 'melhorando' },
      cols: { best: 'Melhor', last: 'Última', s: 'S' },
      edit: 'Arraste pra mover · cantos: tamanho · laterais: linhas/colunas · setas: ajuste fino',
      waiting: 'Aguardando o iRacing…', row: 'linha', rowsWord: 'linhas',
    },
    en: {
      overlay: { pitmenu: 'Pit menu', standings: 'Standings', relative: 'Relative', radar: 'Radar', flags: 'Flags & penalties', incidents: 'Incidents', pitlimiter: 'Pit limiter', sectors: 'Sectors', fuel: 'Fuel', tires: 'Tires', session: 'Session', delta: 'Delta', panel: 'Advanced panel', laplog: 'Lap log', fps: 'FPS' },
      pit: { limiter: 'PIT LIMITER', turnOn: 'TURN ON LIMITER' },
      sec: { best: 'Best', current: 'Current', lap: 'LAP' },
      warnInc: 'INCIDENT', warnSub: { lapInvalid: 'This lap will not count', offTrackNow: 'Rejoin the track carefully' },
      warn: { lapInvalid: 'LAP INVALID', offTrackNow: 'OFF TRACK', offTrack: 'Off track', lostControl: 'Loss of control', contact: 'Contact', incident: 'Incident' }, lapShort: 'L',
      fuel: { title: 'FUEL', perLap: 'PER LAP', laps: 'LAPS LEFT', toFinish: 'TO FINISH' },
      flag: {
        green: ['RESUME RACING', 'Green flag'], yellow: ['ACCIDENT AHEAD', 'Yellow flag'],
        yellowWaving: ['DANGER, SLOW DOWN', 'Waving yellow'], caution: ['FULL COURSE CAUTION', 'Safety car on track'],
        cautionWaving: ['FULL COURSE CAUTION', 'Safety car just called'], blue: ['LET FASTER CAR BY', 'Blue flag'],
        white: ['ONE MORE LAP', 'White flag'], checkered: ['SESSION IS OVER', 'Checkered flag'],
        red: ['SESSION STOPPED', 'Red flag'], debris: ['DEBRIS ON TRACK', 'Debris flag'],
      },
      penalty: {
        black: ['PENALTY', 'Pit to serve your penalty'], repair: ['CAR DAMAGED', 'Pit for repairs'],
        furled: ['WARNING', 'Watch your driving'], disqualify: ['DISQUALIFIED', 'You have been disqualified'],
      },
      incidents: 'Incidents', noLimit: 'no limit',
      penStage: { go: 'Pit within 3 laps. The iRacing chat says if it is a drive-through or a STOP in your box', pitRoad: 'Drive-through: just drive through. Stop-and-go: STOP in your box', inStall: 'Stay stopped until the flag clears (no pit service)', notServed: 'NOT SERVED! It was a stop: go back and STOP in your box' }, served: ['PENALTY SERVED', 'You can go'],
      phase: { grid: 'start in', checkered: 'to finish', over: 'over' },
      tt: { titleAttack: 'TIME ATTACK', goalAttack: 'Goal: your best clean lap', bestLap: 'Best lap', lastLap: 'Last', title: 'TIME TRIAL', goal: 'Goal: {n} clean laps in a row', goalUnknown: 'Goal: clean laps in a row', setHint: '(set the number in the panel)', clean: 'Current lap: clean', bad: 'Current lap: had an incident', outLap: 'Out lap from the pits (does not count)', reset: 'Incident! Sequence reset', badLap: 'Incident! This lap does not count', done: 'GOAL DONE — time counts', avg: 'Average', best: 'Best' },
      cars: 'cars', total: 'Total', reasonLbl: 'Likely:', reason: { pitSpeeding: 'pit lane speeding', jumpStart: 'jump start', incidentLimit: 'incident limit', cutting: 'track cutting' },
      sessionType: { practice: 'Practice', qualify: 'Qualify', race: 'Race', warmup: 'Warmup', timetrial: 'Time trial', timeattack: 'Time attack', testing: 'Testing' },
      lap: 'Lap', laps: 'Laps', remaining: 'remaining',
      delta: { title: 'DELTA', sessionOptimal: 'Session optimal', sessionBest: 'Session best', predicted: 'Predicted lap', personalBest: 'Personal best' },
      panel: { pitLimiter: 'PIT LIMITER', kmh: 'KPH', rpm: 'RPM', best: 'Best', track: 'Track', air: 'Air' },
      laplog: { title: 'LAPTIME LOG', sessionBest: 'SESSION BEST', lap: 'LAP', time: 'TIME', toBest: '+/- TO BEST', temp: 'TRACK' },
      pm: { title: 'PIT', hint: '↑↓ select · ←→ change', close: 'closes', psBtn: 'round button', btn: 'button', fuel: 'Fuel', fuelNeed: 'To finish', tires: 'Tires', compound: 'Compound', fr: 'Fast repair', ws: 'Tear-off', tc: 'Traction control', yes: 'Yes', no: 'No', none: 'No change', all: 'all 4', left: 'Left', right: 'Right', front: 'Front', rear: 'Rear', custom: 'Custom', perLap: '/lap', laps: 'laps', noFuelData: 'complete 1 lap to calculate', enough: 'enough to finish', margin: '+1 lap margin', tcKeys: 'pick the keys in the panel', avail: 'left:', dry: 'Dry', wet: 'Wet', sent: 'sending…' },
      wx: { rain: 'Rain', dry: 'No rain', wet: ['?', 'Dry', 'Mostly dry', 'Damp', 'Lightly wet', 'Wet', 'Very wet', 'Soaked'], air: 'Air', track: 'Track', declared: 'WET TRACK DECLARED', wantWet: 'Track getting wet — time for wets?', wantDry: 'Track drying — time for slicks?', start: 'chance', up: 'worsening', down: 'improving' },
      cols: { best: 'Best', last: 'Last', s: 'S' },
      edit: 'Drag to move · corners: size · sides: rows/columns · arrows: fine tune',
      waiting: 'Waiting for iRacing…', row: 'row', rowsWord: 'rows',
    },
    es: {
      overlay: { pitmenu: 'Menú de boxes', standings: 'Clasificación', relative: 'Relativo', radar: 'Radar', flags: 'Banderas y sanciones', incidents: 'Incidentes', pitlimiter: 'Limitador de boxes', sectors: 'Sectores', fuel: 'Combustible', tires: 'Neumáticos', session: 'Sesión', delta: 'Delta', panel: 'Panel avanzado', laplog: 'Registro de vueltas', fps: 'FPS' },
      pit: { limiter: 'LIMITADOR', turnOn: 'ACTIVA EL LIMITADOR' },
      sec: { best: 'Mejor', current: 'Actual', lap: 'VUELTA' },
      warnInc: 'INCIDENTE', warnSub: { lapInvalid: 'Esta vuelta no va a contar', offTrackNow: 'Vuelve a la pista con cuidado' },
      warn: { lapInvalid: 'VUELTA INVÁLIDA', offTrackNow: 'FUERA DE PISTA', offTrack: 'Salida de pista', lostControl: 'Pérdida de control', contact: 'Contacto', incident: 'Incidente' }, lapShort: 'V',
      fuel: { title: 'COMBUSTIBLE', perLap: 'POR VUELTA', laps: 'ALCANZA', toFinish: 'AL FINAL' },
      flag: {
        green: ['PISTA LIBRE', 'Bandera verde'], yellow: ['ACCIDENTE ADELANTE', 'Bandera amarilla'],
        yellowWaving: ['PELIGRO, REDUCE', 'Amarilla agitada'], caution: ['NEUTRALIZACIÓN', 'Safety car en pista'],
        cautionWaving: ['NEUTRALIZACIÓN', 'Safety car recién activado'], blue: ['DEJA PASAR', 'Bandera azul'],
        white: ['ÚLTIMA VUELTA', 'Bandera blanca'], checkered: ['FIN DE LA SESIÓN', 'Bandera a cuadros'],
        red: ['SESIÓN DETENIDA', 'Bandera roja'], debris: ['RESTOS EN PISTA', 'Bandera de restos'],
      },
      penalty: {
        black: ['SANCIÓN', 'Entra a boxes a cumplir la sanción'], repair: ['COCHE DAÑADO', 'Entra a boxes para reparar'],
        furled: ['ADVERTENCIA', 'Cuidado con tu conducción'], disqualify: ['DESCALIFICADO', 'Has sido descalificado'],
      },
      incidents: 'Incidentes', noLimit: 'sin límite',
      penStage: { go: 'Entra a boxes en 3 vueltas. El chat de iRacing dice si es pasar o PARAR en tu box', pitRoad: 'Drive-through: solo pasa. Stop-and-go: PARA en tu box', inStall: 'Quédate parado hasta que se quite la bandera (sin servicio)', notServed: '¡NO CUMPLIDA! Era de parar: vuelve y PARA en tu box' }, served: ['SANCIÓN CUMPLIDA', 'Puedes seguir'],
      phase: { grid: 'salida en', checkered: 'p/ terminar', over: 'terminada' },
      tt: { titleAttack: 'TIME ATTACK', goalAttack: 'Misión: tu mejor vuelta limpia', bestLap: 'Mejor vuelta', lastLap: 'Última', title: 'CONTRARRELOJ', goal: 'Misión: {n} vueltas limpias seguidas', goalUnknown: 'Misión: vueltas limpias seguidas', setHint: '(define el número en el panel)', clean: 'Vuelta actual: limpia', bad: 'Vuelta actual: hubo incidente', outLap: 'Vuelta de salida de boxes (no cuenta)', reset: '¡Incidente! Secuencia reiniciada', badLap: '¡Incidente! Esta vuelta no cuenta', done: 'MISIÓN CUMPLIDA — tiempo válido', avg: 'Media', best: 'Mejor' },
      cars: 'coches', total: 'Total', reasonLbl: 'Probable:', reason: { pitSpeeding: 'velocidad en boxes', jumpStart: 'salida anticipada', incidentLimit: 'límite de incidentes', cutting: 'recorte de pista' },
      sessionType: { practice: 'Práctica', qualify: 'Clasificación', race: 'Carrera', warmup: 'Calentamiento', timetrial: 'Contrarreloj', timeattack: 'Time attack', testing: 'Prueba' },
      lap: 'Vuelta', laps: 'Vueltas', remaining: 'restante',
      delta: { title: 'DELTA', sessionOptimal: 'Óptima de la sesión', sessionBest: 'Mejor vuelta de la sesión', predicted: 'Vuelta prevista', personalBest: 'Récord personal' },
      panel: { pitLimiter: 'LIMITADOR DE BOXES', kmh: 'KM/H', rpm: 'RPM', best: 'Mejor', track: 'Pista', air: 'Aire' },
      laplog: { title: 'REGISTRO DE VUELTAS', sessionBest: 'MEJOR DE LA SESIÓN', lap: 'VUELTA', time: 'TIEMPO', toBest: '+/- MEJOR', temp: 'PISTA' },
      pm: { title: 'BOXES', hint: '↑↓ elegir · ←→ cambiar', close: 'cierra', psBtn: 'botón redondo', btn: 'botón', fuel: 'Combustible', fuelNeed: 'Para terminar', tires: 'Neumáticos', compound: 'Compuesto', fr: 'Reparación rápida', ws: 'Tear-off', tc: 'Control de tracción', yes: 'Sí', no: 'No', none: 'No cambiar', all: 'los 4', left: 'Izquierdos', right: 'Derechos', front: 'Delanteros', rear: 'Traseros', custom: 'Personalizado', perLap: '/vuelta', laps: 'vueltas', noFuelData: 'completa 1 vuelta para calcular', enough: 'ya alcanza para terminar', margin: '+1 vuelta de margen', tcKeys: 'elige las teclas en el panel', avail: 'quedan', dry: 'Seco', wet: 'Lluvia', sent: 'enviando…' },
      wx: { rain: 'Lluvia', dry: 'Sin lluvia', wet: ['?', 'Seca', 'Casi seca', 'Algo húmeda', 'Húmeda', 'Mojada', 'Muy mojada', 'Empapada'], air: 'Aire', track: 'Pista', declared: 'PISTA MOJADA DECLARADA', wantWet: 'Pista mojándose — ¿neumático de lluvia?', wantDry: 'Pista secándose — ¿neumático seco?', start: 'prob.', up: 'empeorando', down: 'mejorando' },
      cols: { best: 'Mejor', last: 'Última', s: 'S' },
      edit: 'Arrastra para mover · esquinas: tamaño · lados: filas/columnas · flechas: ajuste fino',
      waiting: 'Esperando iRacing…', row: 'fila', rowsWord: 'filas',
    },
  };

  function sessionTypeKey(type) {
    const s = String(type || '').toLowerCase();
    if (s.includes('race')) return 'race';
    if (s.includes('qual')) return 'qualify';
    if (s.includes('warm')) return 'warmup';
    if (s.includes('time trial')) return 'timetrial';
    if (s.includes('time attack')) return 'timeattack';
    if (s.includes('test')) return 'testing';
    return 'practice';
  }

  root.I18N = { T, get: (lang) => T[lang] || T.pt, sessionTypeKey };
}(typeof self !== 'undefined' ? self : this));
