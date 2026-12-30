/**
 * Chaveiro Timóteo — Busca nas tabelas das máquinas (tela "tabelas" da Central).
 *
 * Uma busca só para KD, VVDi, KM100 e Tank 2M2 (e o caderno técnico):
 * digita o carro, opcionalmente o ano, e mostra o arquivo de cada máquina.
 * Os dados (assets/tabelas-dados.js) são uma cópia das planilhas originais,
 * com os textos exatamente como estão lá. Nada é cortado ou reescrito:
 * o ano só serve para marcar quais linhas valem para o ano buscado; as
 * outras ficam em "Outros anos", nunca somem.
 */
(function () {
  'use strict';

  var D = window.TABELAS_DADOS;
  var C = window.Central;
  var $ = function (id) { return document.getElementById(id); };
  if (!D || !$('screen-tabelas')) return;

  var MAQ = [
    { id: 'kd', nome: 'KD', caderno: 'KD' },
    { id: 'vvdi', nome: 'VVDi', caderno: 'VVDi' },
    { id: 'km100', nome: 'KM100', caderno: 'KM100' },
    { id: 'tank', nome: 'Tank 2M2', caderno: 'Tank 2M2' },
    { id: 'abertura', nome: 'Abertura', caderno: 'Abertura veicular', semTabela: true },
  ];
  // Planilhas originais (para o link "ver na planilha" de cada linha).
  var PLANILHA = {
    kd: '1_1Wbm9siL9g04oC5ybOXvgGzFyti68ws', vvdi: '1yrdAXgRGkDWjwgzFInPf14Ic9mdZd1UTU0UlQIdFFaY',
    km100: '1pmc3nlsVn4nTWGkv3bNnnBRhP-HTzmaqEEj4zrtDFIg', tank: '1VYZ94MkP_39fgJiikO3o5IpuSB5T_u5sFEo5sJ4XcTQ',
  };
  var TABELA_MAQ = MAQ.filter(function (m) { return !m.semTabela; });
  // Nomes que o pessoal digita e que não estão escritos nas abas.
  var APELIDOS = {
    'VOLKS': 'volkswagen vw', 'VOLKSWAGEM': 'volkswagen vw', 'GM': 'chevrolet gm', 'GM CHEVROLET': 'chevrolet gm',
    'PEUG - CITRO': 'peugeot citroen', 'LAND ROVER': 'landrover', 'CHRYSLER': 'dodge', 'PRESENÇA': 'presenca keyless proximidade',
  };
  var MARCA_CADERNO = { 'VOLKS': 'Volkswagen', 'VOLKSWAGEM': 'Volkswagen', 'GM': 'Chevrolet', 'GM CHEVROLET': 'Chevrolet',
    'PEUG - CITRO': '', 'PRESENÇA': '' };
  var MAX = 60;

  var maq = '';          // '' = todas
  var mont = '';         // montadora escolhida (só com uma máquina)
  var pendenteMaq = '';
  var mostrarTudo = false;
  var aba = 'tabela';     // 'tabela' | 'caderno'

  function escapeHtml(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function normalize(s) {
    return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  }
  function compacto(s) { return s.replace(/[\s\-\/.()]/g, ''); }
  function loadJson(key, fallback) {
    try { var v = localStorage.getItem(key); return v ? JSON.parse(v) : fallback; } catch (e) { return fallback; }
  }

  // ---- Ano: 'sim' vale para o ano buscado, 'nao' não vale, 'neutro' a planilha não diz ----
  function estadoAno(r, ano) {
    if (!ano) return 'neutro';
    if (r.todos) return 'sim';
    if (!r.anos || !r.anos.length) return 'neutro';
    for (var i = 0; i < r.anos.length; i++) {
      var de = r.anos[i][0], ate = r.anos[i][1];
      if ((de == null || ano >= de) && (ate == null || ano <= ate)) return 'sim';
    }
    return 'nao';
  }

  // ---- Texto pesquisável de cada registro (montado uma vez) ----
  function indexar() {
    var lista = [];
    function add(m, r, partes) {
      var ap = APELIDOS[(r.mont || '').toUpperCase()] || '';
      var hay = normalize(partes.concat([r.mont, ap]).filter(Boolean).join(' ')).replace(/\s+/g, ' ');
      lista.push({ m: m, r: r, hay: hay, comp: compacto(hay) });
    }
    D.kd.forEach(function (r) { add('kd', r, [r.carro, r.arq, r.arqTxt, r.ano, r.trans, r.chip, r.freq, r.remoto]); });
    D.vvdi.forEach(function (r) { add('vvdi', r, [r.carro, r.arq, r.arqTxt, r.ano, r.trans, r.chip, r.freq, r.remoto]); });
    D.km100.forEach(function (r) { add('km100', r, [r.modelo, r.ano, r.sistema, r.chip, r.maquina, r.testado]); });
    D.tank.forEach(function (r) { add('tank', r, [r.modelo, r.codigo, r.tipo]); });
    return lista;
  }
  var INDICE = indexar();
  var OBS = D.km100obs.map(function (o) {
    var hay = normalize([o.mont, o.modelo, o.ano, o.tipo, o.obs, APELIDOS[o.mont.toUpperCase()] || ''].join(' ')).replace(/\s+/g, ' ');
    return { o: o, hay: hay, comp: compacto(hay) };
  });

  function casa(item, tokens) {
    return tokens.every(function (t) { return item.hay.indexOf(t) >= 0 || item.comp.indexOf(compacto(t)) >= 0; });
  }
  // Quem digita "cruze 2019" na caixa de busca quer o ano 2019: o ano sai das
  // palavras e vira filtro (o campo Ano, se preenchido, manda).
  var ANO_NO_TEXTO = /(?:^|\s)((?:19|20)\d\d)(?=\s|$)/;
  function tokensDe(q) {
    var t = normalize(q.trim());
    var m = t.match(ANO_NO_TEXTO);
    if (m) t = t.replace(ANO_NO_TEXTO, ' ');
    return t.split(/\s+/).filter(Boolean);
  }
  function anoDigitado() {
    var v = $('tb-ano').value.replace(/\D/g, '');
    if (v.length === 4) return Number(v);
    var m = normalize($('tb-busca').value).match(ANO_NO_TEXTO);
    return m ? Number(m[1]) : 0;
  }

  // ---- Planilha original de cada máquina (link vem do index.html) ----
  function linkOriginal(id) {
    var a = document.querySelector('a[data-orig="' + id + '"]');
    return a ? a.getAttribute('href') : '';
  }


  // ---- Fotos do arquivo e do carro (KD e VVDi) ----
  // As fotos moram numa pasta do Drive (copiadas pelo Apps Script) e chegam por aqui
  // pelo Apps Script. Cada foto baixada fica guardada no aparelho (IndexedDB): quem
  // já viu, ou baixou todas pelo botão, vê também sem internet.
  var KEY_IDX = 'tabelas-fotos-indice';
  var indiceFotos = loadJson(KEY_IDX, {});     // "kd|AUDI|3D" -> "hash.jpg"
  var fotosMem = {};                           // arquivo -> data URL
  var emFila = {};
  var bancoP = null;

  // Pede ao navegador para NÃO apagar as fotos guardadas quando faltar espaço.
  try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist(); } catch (e) { /* sem suporte */ }

  function banco() {
    if (bancoP) return bancoP;
    bancoP = new Promise(function (ok) {
      if (!window.indexedDB) return ok(null);
      var rq = indexedDB.open('central-fotos-tabelas', 1);
      rq.onupgradeneeded = function () { rq.result.createObjectStore('fotos'); };
      rq.onsuccess = function () { ok(rq.result); };
      rq.onerror = function () { ok(null); };
    });
    return bancoP;
  }
  function idbOp(modo, fn) {
    return banco().then(function (db) {
      if (!db) return null;
      return new Promise(function (ok) {
        var rq;
        try { rq = fn(db.transaction('fotos', modo).objectStore('fotos')); } catch (e) { return ok(null); }
        rq.onsuccess = function () { ok(rq.result); };
        rq.onerror = function () { ok(null); };
      });
    });
  }
  function fotoGuardada(nome) { return idbOp('readonly', function (st) { return st.get(nome); }); }
  function guardarFoto(nome, url) { return idbOp('readwrite', function (st) { return st.put(url, nome); }); }
  function nomesGuardados() { return idbOp('readonly', function (st) { return st.getAllKeys(); }).then(function (l) { return l || []; }); }

  function apiFotos(corpo) {
    return fetch(C.API_URL, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(corpo) })
      .then(function (r) { return r.json(); });
  }
  var indiceEm = 0;
  function atualizarIndiceFotos() {
    if (!navigator.onLine || Date.now() - indiceEm < 10 * 60 * 1000) { if (!estadoBaixa.fase) baixarTudo(); return; }
    indiceEm = Date.now();
    apiFotos({ action: 'fotosIndice' }).then(function (j) {
      if (!j.ok || !j.fotos) return;
      indiceFotos = j.fotos;
      try { localStorage.setItem(KEY_IDX, JSON.stringify(j.fotos)); } catch (e) { /* cheio */ }
      render();
      baixarTudo();
    }).catch(function () { indiceEm = 0; });
  }

  function chaveFoto(it, ref) { return it.m + '|' + (it.r.mont || '') + '|' + String(ref || '').split(',')[0]; }
  function fotoHtml(it, ref, rotulo) {
    var nome = ref ? indiceFotos[chaveFoto(it, ref)] : '';
    if (!nome) return '';
    var url = fotosMem[nome];
    return '<button type="button" class="tb-foto' + (url ? ' pronta' : '') + '" data-nome="' + nome + '" aria-label="Ampliar foto: ' + rotulo + '">' +
      (url ? '<img src="' + url + '" alt="' + rotulo + '">' : '<i>carregando…</i>') + '<span>' + rotulo + '</span></button>';
  }
  function fotosDoCartao(it) {
    var h = fotoHtml(it, it.r.fa, 'Arquivo') + fotoHtml(it, it.r.fc, 'Carro');
    if (h) return '<div class="tb-fotos">' + h + '</div>';
    return it.r.fa || it.r.fc ? '<div class="tb-semfoto">Tem foto na planilha original (toque em "Ver na planilha").</div>' : '';
  }

  // Busca as fotos que faltam (de 6 em 6) e vai preenchendo os cartões.
  function buscarFotos(nomes, aoProgredir) {
    var faltam = nomes.filter(function (n) { return !fotosMem[n]; });
    var lotes = [];
    for (var i = 0; i < faltam.length; i += 6) lotes.push(faltam.slice(i, i + 6));
    var feitas = 0;
    return lotes.reduce(function (p, lote) {
      return p.then(function () {
        return Promise.all(lote.map(function (n) { return fotoGuardada(n); })).then(function (guardadas) {
          var buscar = [];
          lote.forEach(function (n, k) { if (guardadas[k]) fotosMem[n] = guardadas[k]; else buscar.push(n); });
          if (!buscar.length || !navigator.onLine) return null;
          return apiFotos({ action: 'fotosLote', nomes: buscar }).then(function (j) {
            if (!j.ok) return;
            Object.keys(j.fotos || {}).forEach(function (n) { fotosMem[n] = j.fotos[n]; guardarFoto(n, j.fotos[n]); });
          });
        }).catch(function () { /* sem sinal: tenta de novo na próxima vez */ }).then(function () {
          feitas += lote.length;
          if (aoProgredir) aoProgredir(feitas, faltam.length);
          preencherFotos();
        });
      });
    }, Promise.resolve());
  }
  function preencherFotos() {
    document.querySelectorAll('#tb-res .tb-foto:not(.pronta)').forEach(function (b) {
      var url = fotosMem[b.dataset.nome];
      if (!url) return;
      b.classList.add('pronta');
      b.innerHTML = '<img src="' + url + '" alt="">' + b.innerHTML.replace(/<i>.*?<\/i>/, '');
    });
  }
  function hidratarFotos() {
    var nomes = [];
    document.querySelectorAll('#tb-res .tb-foto:not(.pronta)').forEach(function (b) {
      if (nomes.indexOf(b.dataset.nome) < 0) nomes.push(b.dataset.nome);
    });
    if (!nomes.length) return;
    nomes = nomes.filter(function (n) { return !emFila[n]; });
    nomes.forEach(function (n) { emFila[n] = true; });
    buscarFotos(nomes).then(function () { nomes.forEach(function (n) { delete emFila[n]; }); });
  }

  // Download único de todas as fotos, sozinho: assim que o app sabe quais fotos existem, baixa as que
  // faltam e guarda no aparelho. Depois disso não baixa mais nada (só fotos novas, se aparecerem).
  // Só não começa sozinho com "economia de dados" ligada ou em rede de celular: aí aparece o botão.
  var estadoBaixa = { fase: '', feitas: 0, total: 0 };
  function redeLimitada() {
    var cn = navigator.connection;
    return !!(cn && (cn.saveData || cn.type === 'cellular'));
  }
  function nomesDoIndice() {
    var todos = [];
    Object.keys(indiceFotos).forEach(function (k) { if (todos.indexOf(indiceFotos[k]) < 0) todos.push(indiceFotos[k]); });
    return todos;
  }
  function baixarTudo(manual) {
    if (estadoBaixa.fase === 'baixando' || !navigator.onLine) return;
    var todos = nomesDoIndice();
    if (!todos.length) return;
    nomesGuardados().then(function (g) {
      if (estadoBaixa.fase === 'baixando') return;
      var faltam = todos.filter(function (n) { return g.indexOf(n) < 0 && !fotosMem[n]; });
      if (!faltam.length) { estadoBaixa = { fase: 'completo', feitas: todos.length, total: todos.length }; renderBaixarFotos(); return; }
      if (!manual && redeLimitada()) { estadoBaixa = { fase: 'pausado', feitas: 0, total: faltam.length }; renderBaixarFotos(); return; }
      estadoBaixa = { fase: 'baixando', feitas: 0, total: faltam.length };
      renderBaixarFotos();
      buscarFotos(faltam, function (feitas, total) {
        estadoBaixa.feitas = feitas; estadoBaixa.total = total; renderBaixarFotos();
      }).then(function () { return nomesGuardados(); }).then(function (g2) {
        var sobrou = nomesDoIndice().filter(function (n) { return g2.indexOf(n) < 0; });
        estadoBaixa = sobrou.length ? { fase: 'erro', feitas: 0, total: sobrou.length } : { fase: 'completo', feitas: todos.length, total: todos.length };
        renderBaixarFotos();
      });
    });
  }
  // Aviso em qualquer tela enquanto baixa pela primeira vez.
  var avisoTimer = null;
  function avisoGlobal(txt, some) {
    var el = document.getElementById('tb-aviso');
    if (!txt) { if (el) el.remove(); return; }
    if (!el) { el = document.createElement('div'); el.id = 'tb-aviso'; el.className = 'tb-aviso'; document.body.appendChild(el); }
    el.textContent = txt;
    clearTimeout(avisoTimer);
    if (some) avisoTimer = setTimeout(function () { avisoGlobal(''); }, 4000);
  }
  function renderBaixarFotos() {
    var box = $('tb-baixar');
    if (estadoBaixa.fase === 'baixando') avisoGlobal('Baixando as fotos das tabelas, só desta vez: ' + estadoBaixa.feitas + ' de ' + estadoBaixa.total);
    else if (estadoBaixa.fase === 'completo' && document.getElementById('tb-aviso')) avisoGlobal('Fotos guardadas neste aparelho. Não precisa baixar de novo.', true);
    else if (estadoBaixa.fase !== 'baixando') avisoGlobal('');
    if (!box) return;
    var f = estadoBaixa.fase;
    if (!f || (maq && maq !== 'kd' && maq !== 'vvdi' && maq !== '')) { box.innerHTML = ''; return; }
    if (f === 'baixando') {
      box.innerHTML = '<p class="hint">Baixando as fotos, uma única vez: ' + estadoBaixa.feitas + ' de ' + estadoBaixa.total + '. Depois ficam neste aparelho (funcionam sem internet).</p>';
    } else if (f === 'completo') {
      box.innerHTML = '<p class="hint">Todas as ' + estadoBaixa.total + ' fotos estão guardadas neste aparelho (funcionam sem internet).</p>';
    } else {
      box.innerHTML = '<button type="button" class="btn secondary" id="tb-baixar-btn">' + (f === 'pausado' ? 'Baixar as ' + estadoBaixa.total + ' fotos agora (rede de celular)' : 'Faltaram ' + estadoBaixa.total + ' fotos: tentar de novo') + '</button>' +
        '<p class="hint">' + (f === 'pausado' ? 'Não baixei sozinho porque você está em rede de celular ou com economia de dados.' : 'A internet pode ter caído no meio.') + '</p>';
      $('tb-baixar-btn').onclick = function () { baixarTudo(true); };
    }
  }
  window.addEventListener('online', function () { baixarTudo(); });
  // Começa em segundo plano pouco depois de abrir o app, sem precisar entrar nesta tela.
  setTimeout(atualizarIndiceFotos, 3000);

  // Toque na foto: amplia.
  document.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('.tb-foto');
    if (b && b.querySelector('img')) {
      var ov = document.createElement('div');
      ov.className = 'tb-zoom';
      ov.innerHTML = '<img src="' + b.querySelector('img').src + '" alt=""><span>Toque para fechar</span>';
      ov.onclick = function () { ov.remove(); };
      document.body.appendChild(ov);
    }
  });

  // ---- Cartões ----
  function chip(rot, val) {
    return val ? '<span class="tb-tag"><i>' + escapeHtml(rot) + '</i> ' + escapeHtml(val) + '</span>' : '';
  }
  function seloAno(est, ano) {
    if (!ano) return '';
    if (est === 'sim') return '<span class="tb-sel sim">serve para ' + ano + '</span>';
    if (est === 'nao') return '<span class="tb-sel nao">não é de ' + ano + '</span>';
    return '<span class="tb-sel neutro">sem ano na planilha</span>';
  }

  function linkLinha(m, aba, lin) {
    var gid = D.abas && D.abas[m] && D.abas[m][aba];
    if (!PLANILHA[m] || gid == null || !lin) return '';
    return 'https://docs.google.com/spreadsheets/d/' + PLANILHA[m] + '/edit#gid=' + gid + '&range=A' + lin;
  }
  var registros = [];   // para o botão "Já fizemos este"
  function cartao(it, ano) {
    var r = it.r, est = estadoAno(r, ano), idx = registros.push(it) - 1;
    var corpo, titulo, sub = '';
    if (it.m === 'kd' || it.m === 'vvdi') {
      titulo = r.carro || r.arq || '(sem nome)';
      sub = (r.ano ? '<span class="tb-ano' + (est === 'sim' ? ' sim' : '') + '">' + escapeHtml(r.ano) + '</span>' : '') + seloAno(est, ano);
      corpo = (r.carro && r.arq ? '<div class="tb-arq"><span>Arquivo</span><b>' + escapeHtml(r.arq) + '</b>' +
          (r.arqTxt ? ' <em>' + escapeHtml(r.arqTxt) + '</em>' : '') + '</div>' :
        (r.arqTxt ? '<div class="tb-arq"><span>Arquivo</span><b>' + escapeHtml(r.arqTxt) + '</b></div>' : '')) +
        '<div class="tb-tags">' + chip('Transponder', r.trans) + chip('Chip clonagem', r.chip) + chip('Freq.', r.freq) + chip('Remoto', r.remoto) + '</div>' +
        fotosDoCartao(it);
    } else if (it.m === 'km100') {
      titulo = r.modelo || '(sem nome)';
      sub = (r.ano ? '<span class="tb-ano' + (est === 'sim' ? ' sim' : '') + '">' + escapeHtml(r.ano) + '</span>' : '') + seloAno(est, ano);
      corpo = '<div class="tb-tags">' + chip('Sistema', r.sistema) + chip('Chip', r.chip) + chip('Máquina', r.maquina) + '</div>' +
        '<div class="tb-km">' +
        [['Chaves perdidas', r.perdidas], ['Cópia de chave', r.copia], ['Leitura de senha', r.leitura], ['Telecomando', r.telecomando]].map(function (p) {
          if (!p[1]) return '';
          var v = p[1].toUpperCase();
          var c = v === 'SIM' ? 'sim' : (v === 'NÃO' || v === 'NAO' ? 'nao' : 'talvez');
          return '<span class="tb-km-i ' + c + '"><i>' + p[0] + '</i> ' + escapeHtml(p[1]) + '</span>';
        }).join('') + '</div>';
    } else {
      titulo = r.modelo;
      corpo = '<div class="tb-arq"><span>Lâmina</span><b>' + escapeHtml(r.codigo || '—') + '</b>' +
        (r.tipo === 'moto' ? ' <em>moto</em>' : '') + '</div>';
    }
    return '<div class="tb-item' + (est === 'nao' ? ' fora' : '') + '">' +
      '<div class="tb-l1"><span class="tb-carro">' + escapeHtml(titulo) + '</span>' +
      (it.m === 'tank' ? '' : '<span class="tb-mont">' + escapeHtml(r.mont) + '</span>') + '</div>' +
      (sub ? '<div class="tb-sub">' + sub + '</div>' : '') + corpo +
      '<div class="tb-acoes"><button type="button" class="tb-fiz" data-i="' + idx + '">Já fizemos este (anotar)</button>' +
      (linkLinha(it.m, r.aba || r.mont, r.l) ? '<a class="tb-plan" target="_blank" rel="noopener" href="' + escapeHtml(linkLinha(it.m, r.aba || r.mont, r.l)) + '">Ver na planilha ↗</a>' : '') + '</div>' +
      '</div>';
  }

  function cartaoObs(o, ano) {
    var est = estadoAno(o, ano);
    return '<div class="tb-obs' + (est === 'nao' ? ' fora' : '') + '">' +
      '<div class="tb-l1"><span class="tb-carro">' + escapeHtml([o.mont, o.modelo].filter(Boolean).join(' ')) + '</span>' +
      '<span class="tb-mont">Atenção</span></div>' +
      '<div class="tb-sub">' + (o.ano ? '<span class="tb-ano' + (est === 'sim' ? ' sim' : '') + '">' + escapeHtml(o.ano) + '</span>' : '') + seloAno(est, ano) + '</div>' +
      '<div class="tb-obs-txt">' + escapeHtml(o.obs) + '</div>' +
      '<div class="tb-tags">' + chip('Chave', o.tipo) + chip('Atualizado', o.data) + '</div></div>';
  }

  // ---- Caderno (o que a equipe já fez) ----
  function notasCaderno(tokens) {
    var cache = loadJson('caderno-cache', { itens: [] }).itens || [];
    var fila = loadJson('caderno-fila', []);
    var todos = fila.concat(cache);
    return todos.filter(function (i) {
      var hay = normalize([i.maquina, i.marca, i.modelo, i.ano, i.chip, i.arquivo, i.servico, i.resultado].join(' ')).replace(/\s+/g, ' ');
      var comp = compacto(hay);
      return tokens.every(function (t) { return hay.indexOf(t) >= 0 || comp.indexOf(compacto(t)) >= 0; });
    }).slice(0, 8);
  }
  function cartaoNota(i) {
    var carro = [i.marca, i.modelo, i.ano].filter(Boolean).join(' ') || '(carro não informado)';
    var det = [i.servico, i.chip ? 'Chip ' + i.chip : '', i.arquivo ? 'Arquivo ' + i.arquivo : ''].filter(Boolean).join(' · ');
    return '<div class="tb-item nota"><div class="tb-l1"><span class="tb-carro">' + escapeHtml(carro) + '</span>' +
      '<span class="tb-mont">' + escapeHtml(i.maquina || '') + '</span></div>' +
      (det ? '<div class="tb-sub">' + escapeHtml(det) + '</div>' : '') +
      (i.resultado ? '<div class="tb-sub"><span class="tb-sel ' + (i.resultado === 'Deu certo' ? 'sim' : i.resultado === 'Não deu' ? 'nao' : 'neutro') + '">' +
        escapeHtml(i.resultado) + '</span></div>' : '') + '</div>';
  }

  // ---- Tela ----
  function renderFiltros() {
    var ops = [{ id: '', nome: 'Todas' }].concat(MAQ);
    $('tb-filtros').innerHTML = ops.map(function (m) {
      return '<button type="button" data-value="' + m.id + '" class="' + (maq === m.id ? 'active' : '') + '">' + m.nome + '</button>';
    }).join('');
  }
  function renderMonts() {
    var box = $('tb-monts');
    if (!maq || maq === 'tank') { box.hidden = true; box.innerHTML = ''; return; }
    var vistos = [], conta = {};
    INDICE.forEach(function (it) {
      if (it.m !== maq) return;
      if (vistos.indexOf(it.r.mont) < 0) vistos.push(it.r.mont);
      conta[it.r.mont] = (conta[it.r.mont] || 0) + 1;
    });
    box.hidden = false;
    box.innerHTML = '<button type="button" data-value="" class="' + (mont === '' ? 'active' : '') + '">Todas as marcas</button>' +
      vistos.map(function (n) {
        return '<button type="button" data-value="' + escapeHtml(n) + '" class="' + (mont === n ? 'active' : '') + '">' + escapeHtml(n) + ' <small>' + conta[n] + '</small></button>';
      }).join('');
  }
  function renderOriginal() {
    var box = $('tb-orig');
    var m = MAQ.filter(function (x) { return x.id === maq; })[0];
    if (!m) { box.innerHTML = ''; return; }
    box.innerHTML = '<a class="btn secondary tb-orig-btn" href="' + escapeHtml(linkOriginal(m.id)) + '" target="_blank" rel="noopener">Abrir planilha original de ' + escapeHtml(m.nome) + '</a>';
  }

  function renderAbas() {
    var m = MAQ.filter(function (x) { return x.id === maq; })[0];
    if (m && m.semTabela) aba = 'caderno';
    $('tb-abas').hidden = !!(m && m.semTabela);
    $('tb-abas').querySelectorAll('button').forEach(function (b) { b.classList.toggle('active', b.dataset.aba === aba); });
    $('tb-painel-tabela').hidden = aba !== 'tabela';
    $('tb-painel-caderno').hidden = aba !== 'caderno';
    var titulo = m ? (m.semTabela ? 'Abertura veicular' : m.nome) : (aba === 'caderno' ? 'Caderno técnico' : 'Buscar nas tabelas');
    $('screen-title').textContent = titulo;
    $('tagline').textContent = aba === 'caderno' ? 'O que a equipe já fez' : 'Tabelas das máquinas';
    $('k-novo').textContent = m && m.semTabela ? '+ Anotar abertura' : '+ Anotar o que fizemos';
  }

  function render() {
    if (C.rota() !== 'tabelas') return;
    renderFiltros(); renderAbas();
    if (aba === 'caderno') {
      var mc = MAQ.filter(function (x) { return x.id === maq; })[0];
      if (window.Caderno) window.Caderno.mostrar(mc ? mc.caderno : '');
      return;
    }
    renderMonts(); renderOriginal();
    atualizarIndiceFotos();
    var tokens = tokensDe($('tb-busca').value);
    var ano = anoDigitado();
    registros = [];
    var res = $('tb-res');

    if (!tokens.length && !maq) {
      res.innerHTML = '<div class="empty">Digite o carro (ex.: <b>Cruze</b>, <b>Golf</b>, <b>A3</b>) e, se quiser, o ano.<br>' +
        'Ou escolha uma máquina acima para ver a tabela dela.</div>';
      return;
    }
    var grupos = TABELA_MAQ.filter(function (m) { return !maq || m.id === maq; });
    var html = '', total = 0;
    grupos.forEach(function (m) {
      var itens = INDICE.filter(function (it) {
        return it.m === m.id && (!mont || it.r.mont === mont) && (!tokens.length || casa(it, tokens));
      });
      var obs = m.id !== 'km100' ? [] : OBS.filter(function (o) { return (!mont || normalize(o.o.mont) === normalize(mont)) && (!tokens.length || casa(o, tokens)); });
      if (!itens.length && !obs.length) return;
      total += itens.length;
      var dentro = itens.filter(function (it) { return estadoAno(it.r, ano) !== 'nao'; });
      var fora = itens.filter(function (it) { return estadoAno(it.r, ano) === 'nao'; });
      // Primeiro as linhas em que o próprio carro é o buscado; depois as que só citam o nome
      // no arquivo. Em cada grupo, as que valem para o ano vêm antes das sem ano.
      if (tokens.length) {
        var rank = function (it) {
          var nome = normalize([it.r.carro, it.r.modelo, it.r.mont].join(' '));
          var nomeOk = tokens.every(function (t) { return nome.indexOf(t) >= 0 || compacto(nome).indexOf(compacto(t)) >= 0; });
          return (nomeOk ? 0 : 2) + (ano && estadoAno(it.r, ano) !== 'sim' ? 1 : 0);
        };
        dentro.sort(function (a, b) { return rank(a) - rank(b); });
      }
      var limite = mostrarTudo ? 1e9 : MAX;
      html += '<div class="tb-grupo"><div class="tb-grupo-t">' + m.nome + ' <small>' + itens.length + (itens.length === 1 ? ' linha' : ' linhas') + '</small></div>';
      html += obs.map(function (o) { return cartaoObs(o.o, ano); }).join('');
      html += dentro.slice(0, limite).map(function (it) { return cartao(it, ano); }).join('');
      if (dentro.length > limite) html += '<button type="button" class="btn secondary tb-mais">Mostrar as outras ' + (dentro.length - limite) + ' linhas</button>';
      if (fora.length) {
        html += '<details class="tb-outros"><summary>Outros anos (' + fora.length + ')</summary>' +
          fora.slice(0, limite).map(function (it) { return cartao(it, ano); }).join('') + '</details>';
      }
      html += '</div>';
    });

    if (tokens.length) {
      var notas = notasCaderno(tokens);
      if (notas.length) html += '<div class="tb-grupo"><div class="tb-grupo-t">Já fizemos (caderno) <small>' + notas.length + '</small></div>' + notas.map(cartaoNota).join('') + '</div>';
    }
    if (!html) {
      html = '<div class="empty">Nada encontrado nas tabelas' + (maq ? ' desta máquina' : '') + '.<br>Tente só o nome do carro. Se fizerem este carro, anotem no caderno!</div>';
    }
    res.innerHTML = html;
    hidratarFotos();
    renderBaixarFotos();
    var st = '';
    if (ano && total) st = 'Marcado o que vale para ' + ano + '. As linhas de outros anos ficam em "Outros anos".';
    $('tb-status').innerHTML = st ? '<div class="status info">' + escapeHtml(st) + '</div>' : '';
  }

  // ---- "Já fizemos este": abre o Anotar já preenchido ----
  function prefill(it) {
    var r = it.r;
    var m = MAQ.filter(function (x) { return x.id === it.m; })[0];
    var marca = it.m === 'tank' ? '' : (r.mont in MARCA_CADERNO ? MARCA_CADERNO[r.mont] :
      r.mont.charAt(0) + r.mont.slice(1).toLowerCase());
    var modelo = it.m === 'km100' ? r.modelo : (it.m === 'tank' ? r.modelo : (r.carro || ''));
    // "AUDI A-3 (3B)" na aba AUDI: marca e modelo separados no caderno.
    if (marca && normalize(modelo).indexOf(normalize(marca) + ' ') === 0) modelo = modelo.slice(marca.length + 1).trim();
    var rasc = {
      maquina: m.caderno, maquinaOutra: '',
      veiculo: { tipo: it.m === 'tank' && r.tipo === 'moto' ? 'Moto' : 'Carro', placa: '', marca: marca, modelo: modelo, ano: String(anoDigitado() || '') },
      servico: [], chip: '', arquivo: it.m === 'tank' ? (r.codigo || '') : (r.arq || ''), chave: '', resultado: '', procedimento: '',
      ferramenta: [], perfil: '', porOnde: '', tempo: '',
    };
    var atual = loadJson('caderno-rascunho', null);
    var tem = atual && (atual.maquina || atual.chip || atual.arquivo || atual.procedimento ||
      (atual.veiculo && (atual.veiculo.marca || atual.veiculo.modelo)));
    if (tem && !window.confirm('Você tem uma anotação começada. Trocar por este carro?')) return;
    try { localStorage.setItem('caderno-rascunho', JSON.stringify(rasc)); } catch (e) { /* modo privado */ }
    location.hash = 'anotar';
  }

  $('tb-res').addEventListener('click', function (e) {
    var b = e.target.closest('button');
    if (!b) return;
    if (b.classList.contains('tb-mais')) { mostrarTudo = true; render(); return; }
    if (b.classList.contains('tb-fiz')) prefill(registros[Number(b.dataset.i)]);
  });
  $('tb-filtros').addEventListener('click', function (e) {
    var b = e.target.closest('button');
    if (!b) return;
    var antes = MAQ.filter(function (x) { return x.id === maq; })[0];
    maq = b.dataset.value; mont = ''; mostrarTudo = false;
    if (antes && antes.semTabela && maq !== 'abertura') aba = 'tabela';   // saiu da Abertura: volta para a tabela
    render();
  });
  $('tb-abas').addEventListener('click', function (e) {
    var b = e.target.closest('button');
    if (!b) return;
    aba = b.dataset.aba;
    render();
  });
  $('tb-monts').addEventListener('click', function (e) {
    var b = e.target.closest('button');
    if (!b) return;
    mont = b.dataset.value; mostrarTudo = false;
    render();
  });
  $('tb-busca').addEventListener('input', function () { mostrarTudo = false; render(); });
  $('tb-ano').addEventListener('input', function () {
    var v = $('tb-ano').value.replace(/\D/g, '').slice(0, 4);
    if (v !== $('tb-ano').value) $('tb-ano').value = v;
    render();
  });

  // Os cartões das máquinas (tela Técnico) abrem a busca já filtrada.
  document.querySelectorAll('a[data-maq]').forEach(function (a) {
    a.addEventListener('click', function () { pendenteMaq = a.dataset.maq; });
  });

  window.addEventListener('central:tela', function (e) {
    if (e.detail !== 'tabelas') return;
    if (pendenteMaq !== '') {
      // Ícones do Técnico: máquina (abre a tabela dela), Abertura veicular e Caderno (abrem o caderno).
      maq = pendenteMaq === 'todas' || pendenteMaq === 'caderno' ? '' : pendenteMaq;
      aba = pendenteMaq === 'caderno' || pendenteMaq === 'abertura' ? 'caderno' : 'tabela';
      mont = ''; pendenteMaq = ''; mostrarTudo = false;
    }
    render();
  });
  if (C.rota() === 'tabelas') render();
})();
