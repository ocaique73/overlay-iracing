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
        black: ['PUNIÇÃO', 'Entre nos boxes'], repair: ['CARRO DANIFICADO', 'Entre no box para reparar'],
        furled: ['ADVERTÊNCIA', 'Cuidado com a pilotagem'], disqualify: ['DESCLASSIFICADO', 'Você foi desclassificado'],
      },
      incidents: 'Incidentes', noLimit: 'sem limite',
      pen2: { go: { pass: ['ENTRE NOS BOXES', 'Só PASSAR, sem parar. Até 3 voltas'], stop: ['ENTRE NOS BOXES', 'Vai ter que PARAR na sua vaga. Até 3 voltas'], any: ['ENTRE NOS BOXES', 'Você tem até 3 voltas'] }, pitRoad: { pass: ['NÃO PARE!', 'Só passe reto, dentro do limite de velocidade'], stop: ['PARE NA SUA VAGA!', 'Sem trocar pneu nem abastecer. Espere a bandeira sair'], any: ['LEIA O AVISO DO IRACING', 'Stop = PARE na vaga. Drive-through = NÃO PARE'] }, inStall: { pass: ['PODE SAIR!', 'Era só passar, não precisava parar'], stop: ['FIQUE PARADO!', 'Só saia quando esta bandeira sumir'], any: ['FIQUE PARADO!', 'Só saia quando esta bandeira sumir'] }, notServed: { pass: ['ENTRE DE NOVO NOS BOXES', 'Ainda não valeu. Passe SEM parar'], stop: ['ERA PRA PARAR!', 'Entre de novo nos boxes e PARE na sua vaga'], any: ['ENTRE DE NOVO NOS BOXES', 'Ainda não valeu. Siga o aviso do iRacing'] } }, repStage: { go: 'Entre no box pro reparo obrigatório', pitRoad: 'PARE no seu box pro reparo', inStall: 'Reparando: {t}. Não saia!', optional: 'Obrigatório pronto. Opcional {t} (já pode sair)', done: 'Reparo pronto, pode sair', notServed: 'Saiu antes do reparo terminar! Volte e PARE no box' }, badPark: ['FORA DA VAGA', 'Ajeite o carro dentro do box, senão não conta', 'muito pra esquerda', 'muito pra direita', 'passou da vaga', 'antes da vaga', 'torto'], served: ['PUNIÇÃO CUMPRIDA', 'Pode seguir'], servedRepair: ['REPARO FEITO', 'Pode seguir'],
      phase: { grid: 'largada em', checkered: 'p/ terminar', over: 'encerrada' },
      tt: { titleAttack: 'CONTRA O TEMPO', goalAttack: 'Missão: sua melhor volta limpa', bestLap: 'Melhor volta', lastLap: 'Última', title: 'CONTRA O RELÓGIO', goal: 'Missão: {n} voltas limpas seguidas', goalUnknown: 'Missão: voltas limpas seguidas', setHint: '(defina o número no painel)', clean: 'Volta atual: limpa', bad: 'Volta atual: teve incidente', outLap: 'Volta de saída do box (não conta)', reset: 'Incidente! Sequência zerada', badLap: 'Incidente! Essa volta não vale', done: 'MISSÃO CUMPRIDA — tempo válido', avg: 'Média', best: 'Melhor' },
      cars: 'carros', total: 'Total', onTrack: 'na pista', reasonLbl: 'Provável:', reason: { pitSpeeding: 'velocidade no pit', jumpStart: 'largada queimada', incidentLimit: 'limite de incidentes', cutting: 'cortou a pista' },
      sessionType: { practice: 'Treino', qualify: 'Classificação', race: 'Corrida', warmup: 'Aquecimento', timetrial: 'Contra o relógio', timeattack: 'Contra o tempo', testing: 'Teste' },
      lap: 'Volta', laps: 'Voltas', remaining: 'restante',
      delta: { title: 'DELTA', sessionOptimal: 'Melhor otimizada da sessão', sessionBest: 'Melhor volta da sessão', predicted: 'Volta prevista', personalBest: 'Recorde pessoal' },
      panel: { pitLimiter: 'LIMITADOR DO PIT', kmh: 'KM/H', rpm: 'RPM', best: 'Melhor', track: 'Pista', air: 'Ar' },
      laplog: { title: 'LOG DE VOLTAS', sessionBest: 'MELHOR DA SESSÃO', lap: 'VOLTA', time: 'TEMPO', toBest: '+/- MELHOR', temp: 'PISTA' },
      fix: { must: 'CONSERTANDO {t}', mustSub: 'Obrigatório, não saia. Carro completo em {t}', full: 'REPARO COMPLETO {t}', fullSub: 'Fique parado até zerar. Sair agora = carro ainda torto', done: 'CARRO 100% CONSERTADO', doneSub: 'Pode sair' },
      pm: { frNone: 'Não tem', frNoRace: 'esta corrida não dá reparo rápido', frUsed: 'você já usou', frSub: 'conserta tudo em segundos', repair: 'Reparo completo', repAuto: 'Automático', repSub: 'fique parado no box até o tempo zerar', autoWet: 'Pista molhada: pedi os 4 pneus de CHUVA pro box', title: 'BOX', hint: 'setinhas do volante ↑↓ ←→', close: 'fecha', psBtn: 'botão redondo', btn: 'botão', fuel: 'Combustível', fuelNeed: 'P/ terminar', tires: 'Pneus', compound: 'Composto', fr: 'Reparo rápido', ws: 'Limpar para-brisa', tc: 'Controle de tração', yes: 'Sim', no: 'Não', none: 'Não trocar', all: 'os 4', left: 'Esquerdos', right: 'Direitos', front: 'Dianteiros', rear: 'Traseiros', custom: 'Personalizado', perLap: '/volta', laps: 'voltas', noFuelData: 'complete 1 volta pra calcular', enough: 'já dá pra terminar', margin: '+1 volta de margem', tcKeys: 'escolha as teclas no painel', avail: 'restam', dry: 'Seco', wet: 'Chuva', sent: 'enviando…' },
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
        black: ['PENALTY', 'Enter the pits'], repair: ['CAR DAMAGED', 'Pit for repairs'],
        furled: ['WARNING', 'Watch your driving'], disqualify: ['DISQUALIFIED', 'You have been disqualified'],
      },
      incidents: 'Incidents', noLimit: 'no limit',
      pen2: { go: { pass: ['ENTER THE PITS', 'Just DRIVE THROUGH, no stop. Within 3 laps'], stop: ['ENTER THE PITS', 'You will have to STOP in your box. Within 3 laps'], any: ['ENTER THE PITS', 'You have 3 laps'] }, pitRoad: { pass: ['DO NOT STOP!', 'Drive straight through at the speed limit'], stop: ['STOP IN YOUR BOX!', 'No tires, no fuel. Wait for the flag to clear'], any: ['READ THE IRACING MESSAGE', 'Stop = STOP in your box. Drive-through = DO NOT STOP'] }, inStall: { pass: ['GO!', 'It was a drive-through, no stop needed'], stop: ['STAY STOPPED!', 'Leave only when this flag clears'], any: ['STAY STOPPED!', 'Leave only when this flag clears'] }, notServed: { pass: ['PIT AGAIN', 'Not served yet. Drive through WITHOUT stopping'], stop: ['YOU HAD TO STOP!', 'Pit again and STOP in your box'], any: ['PIT AGAIN', 'Not served yet. Follow the iRacing message'] } }, repStage: { go: 'Pit for mandatory repairs', pitRoad: 'STOP in your box for repairs', inStall: 'Repairing: {t}. Do not leave!', optional: 'Mandatory done. Optional {t} (you can go)', done: 'Repairs done, you can go', notServed: 'You left before repairs finished! Go back and STOP' }, badPark: ['OUTSIDE THE BOX', 'Park inside your box or it does not count', 'too far left', 'too far right', 'too far forward', 'too far back', 'crooked'], served: ['PENALTY SERVED', 'You can go'], servedRepair: ['REPAIRS DONE', 'You can go'],
      phase: { grid: 'start in', checkered: 'to finish', over: 'over' },
      tt: { titleAttack: 'TIME ATTACK', goalAttack: 'Goal: your best clean lap', bestLap: 'Best lap', lastLap: 'Last', title: 'TIME TRIAL', goal: 'Goal: {n} clean laps in a row', goalUnknown: 'Goal: clean laps in a row', setHint: '(set the number in the panel)', clean: 'Current lap: clean', bad: 'Current lap: had an incident', outLap: 'Out lap from the pits (does not count)', reset: 'Incident! Sequence reset', badLap: 'Incident! This lap does not count', done: 'GOAL DONE — time counts', avg: 'Average', best: 'Best' },
      cars: 'cars', total: 'Total', onTrack: 'on track', reasonLbl: 'Likely:', reason: { pitSpeeding: 'pit lane speeding', jumpStart: 'jump start', incidentLimit: 'incident limit', cutting: 'track cutting' },
      sessionType: { practice: 'Practice', qualify: 'Qualify', race: 'Race', warmup: 'Warmup', timetrial: 'Time trial', timeattack: 'Time attack', testing: 'Testing' },
      lap: 'Lap', laps: 'Laps', remaining: 'remaining',
      delta: { title: 'DELTA', sessionOptimal: 'Session optimal', sessionBest: 'Session best', predicted: 'Predicted lap', personalBest: 'Personal best' },
      panel: { pitLimiter: 'PIT LIMITER', kmh: 'KPH', rpm: 'RPM', best: 'Best', track: 'Track', air: 'Air' },
      laplog: { title: 'LAPTIME LOG', sessionBest: 'SESSION BEST', lap: 'LAP', time: 'TIME', toBest: '+/- TO BEST', temp: 'TRACK' },
      fix: { must: 'REPAIRING {t}', mustSub: 'Mandatory, do not leave. Fully fixed in {t}', full: 'FULL REPAIR {t}', fullSub: 'Stay until zero. Leaving now = car still bent', done: 'CAR 100% FIXED', doneSub: 'You can go' },
      pm: { frNone: 'None', frNoRace: 'this race has no fast repairs', frUsed: 'already used', frSub: 'fixes everything in seconds', repair: 'Full repair', repAuto: 'Automatic', repSub: 'stay in your box until the timer hits zero', autoWet: 'Wet track: requested 4 WET tires for this stop', title: 'PIT', hint: 'wheel d-pad ↑↓ ←→', close: 'closes', psBtn: 'round button', btn: 'button', fuel: 'Fuel', fuelNeed: 'To finish', tires: 'Tires', compound: 'Compound', fr: 'Fast repair', ws: 'Windshield tear-off', tc: 'Traction control', yes: 'Yes', no: 'No', none: 'No change', all: 'all 4', left: 'Left', right: 'Right', front: 'Front', rear: 'Rear', custom: 'Custom', perLap: '/lap', laps: 'laps', noFuelData: 'complete 1 lap to calculate', enough: 'enough to finish', margin: '+1 lap margin', tcKeys: 'pick the keys in the panel', avail: 'left:', dry: 'Dry', wet: 'Wet', sent: 'sending…' },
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
        black: ['SANCIÓN', 'Entra a boxes'], repair: ['COCHE DAÑADO', 'Entra a boxes para reparar'],
        furled: ['ADVERTENCIA', 'Cuidado con tu conducción'], disqualify: ['DESCALIFICADO', 'Has sido descalificado'],
      },
      incidents: 'Incidentes', noLimit: 'sin límite',
      pen2: { go: { pass: ['ENTRA A BOXES', 'Solo PASAR, sin parar. Hasta 3 vueltas'], stop: ['ENTRA A BOXES', 'Tendrás que PARAR en tu box. Hasta 3 vueltas'], any: ['ENTRA A BOXES', 'Tienes hasta 3 vueltas'] }, pitRoad: { pass: ['¡NO PARES!', 'Pasa de largo, dentro del límite de velocidad'], stop: ['¡PARA EN TU BOX!', 'Sin neumáticos ni combustible. Espera a que se quite la bandera'], any: ['LEE EL AVISO DE IRACING', 'Stop = PARA en tu box. Drive-through = NO PARES'] }, inStall: { pass: ['¡SAL!', 'Era solo pasar, no hacía falta parar'], stop: ['¡QUÉDATE PARADO!', 'Sal solo cuando se quite esta bandera'], any: ['¡QUÉDATE PARADO!', 'Sal solo cuando se quite esta bandera'] }, notServed: { pass: ['ENTRA OTRA VEZ A BOXES', 'Aún no vale. Pasa SIN parar'], stop: ['¡HABÍA QUE PARAR!', 'Entra otra vez y PARA en tu box'], any: ['ENTRA OTRA VEZ A BOXES', 'Aún no vale. Sigue el aviso de iRacing'] } }, repStage: { go: 'Entra a boxes para la reparación obligatoria', pitRoad: 'PARA en tu box para reparar', inStall: 'Reparando: {t}. ¡No salgas!', optional: 'Obligatoria lista. Opcional {t} (ya puedes salir)', done: 'Reparación lista, puedes salir', notServed: '¡Saliste antes de terminar la reparación! Vuelve y PARA' }, badPark: ['FUERA DEL BOX', 'Pon el coche dentro de tu box o no cuenta', 'muy a la izquierda', 'muy a la derecha', 'pasaste del box', 'antes del box', 'torcido'], served: ['SANCIÓN CUMPLIDA', 'Puedes seguir'], servedRepair: ['REPARACIÓN LISTA', 'Puedes seguir'],
      phase: { grid: 'salida en', checkered: 'p/ terminar', over: 'terminada' },
      tt: { titleAttack: 'TIME ATTACK', goalAttack: 'Misión: tu mejor vuelta limpia', bestLap: 'Mejor vuelta', lastLap: 'Última', title: 'CONTRARRELOJ', goal: 'Misión: {n} vueltas limpias seguidas', goalUnknown: 'Misión: vueltas limpias seguidas', setHint: '(define el número en el panel)', clean: 'Vuelta actual: limpia', bad: 'Vuelta actual: hubo incidente', outLap: 'Vuelta de salida de boxes (no cuenta)', reset: '¡Incidente! Secuencia reiniciada', badLap: '¡Incidente! Esta vuelta no cuenta', done: 'MISIÓN CUMPLIDA — tiempo válido', avg: 'Media', best: 'Mejor' },
      cars: 'coches', total: 'Total', onTrack: 'en pista', reasonLbl: 'Probable:', reason: { pitSpeeding: 'velocidad en boxes', jumpStart: 'salida anticipada', incidentLimit: 'límite de incidentes', cutting: 'recorte de pista' },
      sessionType: { practice: 'Práctica', qualify: 'Clasificación', race: 'Carrera', warmup: 'Calentamiento', timetrial: 'Contrarreloj', timeattack: 'Time attack', testing: 'Prueba' },
      lap: 'Vuelta', laps: 'Vueltas', remaining: 'restante',
      delta: { title: 'DELTA', sessionOptimal: 'Óptima de la sesión', sessionBest: 'Mejor vuelta de la sesión', predicted: 'Vuelta prevista', personalBest: 'Récord personal' },
      panel: { pitLimiter: 'LIMITADOR DE BOXES', kmh: 'KM/H', rpm: 'RPM', best: 'Mejor', track: 'Pista', air: 'Aire' },
      laplog: { title: 'REGISTRO DE VUELTAS', sessionBest: 'MEJOR DE LA SESIÓN', lap: 'VUELTA', time: 'TIEMPO', toBest: '+/- MEJOR', temp: 'PISTA' },
      fix: { must: 'REPARANDO {t}', mustSub: 'Obligatorio, no salgas. Coche completo en {t}', full: 'REPARACIÓN COMPLETA {t}', fullSub: 'Quédate hasta cero. Salir ahora = coche aún torcido', done: 'COCHE 100% REPARADO', doneSub: 'Puedes salir' },
      pm: { frNone: 'No hay', frNoRace: 'esta carrera no da reparación rápida', frUsed: 'ya la usaste', frSub: 'repara todo en segundos', repair: 'Reparación completa', repAuto: 'Automática', repSub: 'quédate en tu box hasta que el tiempo llegue a cero', autoWet: 'Pista mojada: pedí los 4 neumáticos de LLUVIA', title: 'BOXES', hint: 'cruceta del volante ↑↓ ←→', close: 'cierra', psBtn: 'botón redondo', btn: 'botón', fuel: 'Combustible', fuelNeed: 'Para terminar', tires: 'Neumáticos', compound: 'Compuesto', fr: 'Reparación rápida', ws: 'Limpiar parabrisas', tc: 'Control de tracción', yes: 'Sí', no: 'No', none: 'No cambiar', all: 'los 4', left: 'Izquierdos', right: 'Derechos', front: 'Delanteros', rear: 'Traseros', custom: 'Personalizado', perLap: '/vuelta', laps: 'vueltas', noFuelData: 'completa 1 vuelta para calcular', enough: 'ya alcanza para terminar', margin: '+1 vuelta de margen', tcKeys: 'elige las teclas en el panel', avail: 'quedan', dry: 'Seco', wet: 'Lluvia', sent: 'enviando…' },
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
