/**
 * Chaveiro Timóteo — Caderno técnico (tela Técnico da Central).
 *
 * O que a equipe já fez em cada máquina (KD, VVDi, KM100, Tank 2M2...):
 * carro, serviço, chip, arquivo, chave, resultado e como foi feito. Serve
 * para consultar depois: "já fizemos Audi A3 com a KM100?".
 * Categoria "Abertura veicular": em vez de chip e arquivo, anota a
 * ferramenta (Lishi, cunha, haste...), a lâmina, por onde abriu e o tempo.
 *
 * - Anotar: grava na aba "Caderno tecnico" da planilha (Apps Script, ação
 *   "caderno"). Sem internet, fica numa fila no aparelho e sobe sozinho; a
 *   planilha não duplica.
 * - Consultar: baixa todas as anotações (ação "cadernoLista"), guarda no
 *   aparelho e pesquisa aqui mesmo, também sem internet.
 */
(function () {
  'use strict';

  var C = window.Central;
  var $ = function (id) { return document.getElementById(id); };

  var KEY_FILA = 'caderno-fila';
  var KEY_ERRO = 'caderno-fila-erro';
  var KEY_CACHE = 'caderno-cache';
  var KEY_RASCUNHO = 'caderno-rascunho';

  var ABERTURA = 'Abertura veicular';
  var MAQUINAS = ['KD', 'VVDi', 'KM100', 'Tank 2M2', ABERTURA, 'Outra'];
  var FERRAMENTAS = ['Lishi', 'Cunha / bolsa de ar', 'Haste', 'Gazua', 'Decodificador', 'Outra'];
  var POR_ONDE = ['Porta do motorista', 'Porta do passageiro', 'Porta-malas', 'Outro'];
  var SERVICOS = ['Cópia de chave', 'Todas perdidas', 'Programar controle', 'Leitura de PIN', 'Acesso remoto', 'Outro'];
  var CHAVES = ['Original', 'Paralela', 'Universal', 'Do cliente'];
  var RESULTADOS = ['Deu certo', 'Deu com ressalva', 'Não deu'];
  var CHIPS = ['ID33', 'ID44', 'ID46', 'ID47', 'ID48', 'ID49', 'ID4A', 'ID4C', 'ID4D', 'ID4E', 'ID8A', 'ID8C', 'ID13',
    'PCF7936', 'PCF7939', 'PCF7945', 'PCF7953', 'Hitag 2', 'Hitag 3', 'Hitag Pro', 'Hitag AES', 'Megamos AES',
    'Megamos 48', 'T5', 'TP12', 'TP19', 'TP24'];

  function escapeHtml(str) {
    return String(str == null ? '' : str).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function normalize(str) {
    return String(str || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  }
  function loadJson(key, fallback) {
    try { var v = localStorage.getItem(key); return v ? JSON.parse(v) : fallback; } catch (e) { return fallback; }
  }
  function saveJson(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) { /* cheio ou modo privado */ }
  }
  function setStatus(el, msg, kind) {
    el.innerHTML = msg ? '<div class="status ' + (kind || 'info') + '">' + escapeHtml(msg) + '</div>' : '';
  }
  function dataCurta(iso) {
    var d = new Date(iso);
    return isNaN(d.getTime()) ? '' : d.toLocaleDateString('pt-BR');
  }
  function sessao() {
    try { return localStorage.getItem('socorro-sessao') || ''; } catch (e) { return ''; }
  }
  function novoId() {
    if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
    return 'k' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
  }

  // Chamada ao Apps Script com prazo de 25 s.
  function api(corpo) {
    var ctrl = window.AbortController ? new AbortController() : null;
    var prazo = setTimeout(function () { if (ctrl) ctrl.abort(); }, 25000);
    return fetch(C.API_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(corpo),
      signal: ctrl ? ctrl.signal : undefined,
    }).then(function (r) { return r.json(); }).then(function (j) {
      clearTimeout(prazo);
      return j;
    }, function (e) { clearTimeout(prazo); throw e; });
  }

  // ===================== Anotar =====================
  var anot = null;
  var veiculoForm = null;

  function novaAnotacao() {
    return {
      maquina: '', maquinaOutra: '',
      veiculo: { tipo: 'Carro', placa: '', marca: '', modelo: '', ano: '' },
      servico: [], chip: '', arquivo: '', chave: '', resultado: '', procedimento: '',
      ferramenta: [], perfil: '', porOnde: '', tempo: '',
    };
  }
  function salvarRascunho() { saveJson(KEY_RASCUNHO, anot); }

  function chips(id, opcoes, ativo) {
    $(id).innerHTML = opcoes.map(function (o) {
      var on = Array.isArray(ativo) ? ativo.indexOf(o) >= 0 : ativo === o;
      return '<button type="button" data-value="' + escapeHtml(o) + '" class="' + (on ? 'active' : '') + '">' + escapeHtml(o) + '</button>';
    }).join('');
  }

  function pintarAnotacao() {
    chips('k-maquina', MAQUINAS, anot.maquina);
    $('k-maquina-outra-campo').hidden = anot.maquina !== 'Outra';
    // Abertura veicular troca os campos de máquina pelos de abertura.
    var abertura = anot.maquina === ABERTURA;
    $('k-feito').hidden = abertura;
    $('k-abertura').hidden = !abertura;
    chips('k-ferramenta', FERRAMENTAS, anot.ferramenta);
    chips('k-por-onde', POR_ONDE, anot.porOnde);
    $('k-perfil').value = anot.perfil;
    $('k-tempo').value = anot.tempo;
    $('k-maquina-outra').value = anot.maquinaOutra || '';
    chips('k-servico', SERVICOS, anot.servico);
    chips('k-chave', CHAVES, anot.chave);
    chips('k-resultado', RESULTADOS, anot.resultado);
    $('k-chip').value = anot.chip;
    $('k-arquivo').value = anot.arquivo;
    $('k-proc').value = anot.procedimento;
    $('k-quem').value = C.quemUsa();
  }

  function abrirAnotar() {
    anot = Object.assign(novaAnotacao(), loadJson(KEY_RASCUNHO, null) || {});
    if (!Array.isArray(anot.servico)) anot.servico = [];
    if (!Array.isArray(anot.ferramenta)) anot.ferramenta = [];
    // Veio do filtro de uma máquina (ou do cartão Abertura): já marca.
    if (!anot.maquina && maquinaSugerida) anot.maquina = maquinaSugerida;
    maquinaSugerida = '';
    var meu = anot;
    veiculoForm = window.Veiculo.montar($('k-veiculo'), {
      valor: anot.veiculo,
      semPlaca: true,
      aoMudar: function (v) { if (meu !== anot) return; anot.veiculo = v; salvarRascunho(); },
    });
    pintarAnotacao();
    setStatus($('k-salvar-status'), '', '');
  }

  // Máquina, chave, resultado e por onde abriu: um só. Serviço e ferramenta: vários.
  [['k-maquina', 'maquina'], ['k-chave', 'chave'], ['k-resultado', 'resultado'], ['k-por-onde', 'porOnde']].forEach(function (par) {
    $(par[0]).addEventListener('click', function (e) {
      var b = e.target.closest('button');
      if (!b) return;
      // Tocar de novo no que está marcado desmarca (campos opcionais).
      var opcional = par[1] === 'chave' || par[1] === 'porOnde';
      anot[par[1]] = opcional && anot[par[1]] === b.dataset.value ? '' : b.dataset.value;
      pintarAnotacao();
      salvarRascunho();
      if (par[1] === 'maquina' && anot.maquina === 'Outra') $('k-maquina-outra').focus();
    });
  });
  [['k-servico', 'servico', SERVICOS], ['k-ferramenta', 'ferramenta', FERRAMENTAS]].forEach(function (par) {
    $(par[0]).addEventListener('click', function (e) {
      var b = e.target.closest('button');
      if (!b) return;
      var lista = anot[par[1]];
      var i = lista.indexOf(b.dataset.value);
      if (i >= 0) lista.splice(i, 1); else lista.push(b.dataset.value);
      lista.sort(function (a, c) { return par[2].indexOf(a) - par[2].indexOf(c); });
      b.classList.toggle('active', i < 0);
      salvarRascunho();
    });
  });
  var CAMPOS = { 'k-maquina-outra': 'maquinaOutra', 'k-chip': 'chip', 'k-arquivo': 'arquivo', 'k-proc': 'procedimento',
    'k-perfil': 'perfil', 'k-tempo': 'tempo' };
  Object.keys(CAMPOS).forEach(function (id) {
    $(id).addEventListener('input', function () { anot[CAMPOS[id]] = $(id).value; salvarRascunho(); });
  });
  // Tempo: só números (minutos).
  $('k-tempo').addEventListener('input', function () {
    var v = $('k-tempo').value.replace(/\D/g, '');
    if (v !== $('k-tempo').value) { $('k-tempo').value = v; anot.tempo = v; salvarRascunho(); }
  });
  $('k-quem').addEventListener('input', function () {
    try { localStorage.setItem('reportar.nome', $('k-quem').value.trim()); } catch (e) { /* modo privado */ }
  });
  $('k-chips').innerHTML = CHIPS.map(function (c) { return '<option value="' + c + '">'; }).join('');

  function validar(a) {
    if (!a.maquina) return 'Escolha a máquina (ou Abertura veicular).';
    if (a.maquina === 'Outra' && !String(a.maquinaOutra || '').trim()) return 'Escreva qual foi a máquina.';
    var v = a.veiculo || {};
    if (!String(v.marca || '').trim() && !String(v.modelo || '').trim()) return 'Informe o carro: marca e modelo.';
    if (!a.resultado) return 'Marque o resultado: deu certo, com ressalva ou não deu.';
    return '';
  }

  $('k-salvar').addEventListener('click', function () {
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
    anot.veiculo = veiculoForm.ler();
    var erro = validar(anot);
    if (erro) { setStatus($('k-salvar-status'), erro, 'err'); return; }
    var v = anot.veiculo;
    var abertura = anot.maquina === ABERTURA;
    var registro = {
      id: novoId(),
      criadoEm: new Date().toISOString(),
      maquina: anot.maquina === 'Outra' ? anot.maquinaOutra.trim() : anot.maquina,
      veiculo: { tipo: v.tipo, marca: v.marca, modelo: v.modelo, ano: v.ano },
      // Cada categoria grava só os próprios campos.
      servico: abertura ? ['Abertura'] : anot.servico.slice(),
      chip: abertura ? '' : anot.chip.trim(), arquivo: abertura ? '' : anot.arquivo.trim(), chave: abertura ? '' : anot.chave,
      ferramenta: abertura ? anot.ferramenta.slice() : [], perfil: abertura ? anot.perfil.trim() : '',
      porOnde: abertura ? anot.porOnde : '', tempo: abertura ? String(anot.tempo).replace(/\D/g, '').slice(0, 4) : '',
      resultado: anot.resultado, procedimento: anot.procedimento.trim(),
      quem: $('k-quem').value.trim(),
      aparelho: (navigator.userAgent || '').slice(0, 160),
    };
    var fila = loadJson(KEY_FILA, []);
    fila.push(registro);
    saveJson(KEY_FILA, fila.slice(-300));
    try { localStorage.removeItem(KEY_RASCUNHO); } catch (e) { /* modo privado */ }
    anot = novaAnotacao();
    enviarFila();
    C.voltar('tecnico');
  });

  // ===================== Fila (sem internet) =====================
  var enviando = false;

  function anotarErro(msg) {
    try { if (msg) localStorage.setItem(KEY_ERRO, msg); else localStorage.removeItem(KEY_ERRO); } catch (e) { /* modo privado */ }
  }

  function enviarFila() {
    if (enviando) return;
    var fila = loadJson(KEY_FILA, []);
    if (!fila.length) { anotarErro(''); renderLista(); return; }
    if (!navigator.onLine) { anotarErro('Sem internet agora.'); renderLista(); return; }
    enviando = true;
    renderLista();
    var a = fila[0];
    api({ action: 'caderno', sessao: sessao(), anotacao: a }).then(function (j) {
      var resto = loadJson(KEY_FILA, []).filter(function (x) { return x.id !== a.id; });
      if (j.ok) {
        saveJson(KEY_FILA, resto);
        anotarErro('');
        // Já entra na lista guardada, sem esperar a próxima atualização.
        var cache = loadJson(KEY_CACHE, { itens: [] });
        if (!cache.itens.some(function (x) { return x.id === a.id; })) {
          cache.itens.unshift(paraItem(a));
          saveJson(KEY_CACHE, cache);
        }
      } else if (/^Anotação sem/.test(j.error || '')) {
        saveJson(KEY_FILA, resto); // dado inválido: não trava os outros
      } else {
        anotarErro(j.authFailed ? 'A planilha ainda não foi atualizada para receber o caderno.' : (j.error || 'A planilha recusou.'));
      }
      return j.ok && resto.length;
    }).catch(function () {
      anotarErro('Não foi possível falar com a planilha agora.');
      return false;
    }).then(function (continuar) {
      enviando = false;
      renderLista();
      if (continuar) enviarFila();
    });
  }

  // Mesmo formato que a planilha devolve.
  function paraItem(a) {
    var v = a.veiculo || {};
    return {
      id: a.id, data: a.criadoEm, maquina: a.maquina, tipo: v.tipo || '', marca: v.marca || '', modelo: v.modelo || '',
      ano: v.ano || '', servico: (a.servico || []).join(', '), chip: a.chip || '', arquivo: a.arquivo || '',
      chave: a.chave || '', resultado: a.resultado || '', procedimento: a.procedimento || '', quem: a.quem || '',
      ferramenta: (a.ferramenta || []).join(', '), perfil: a.perfil || '', porOnde: a.porOnde || '', tempo: a.tempo || '',
    };
  }

  window.addEventListener('online', enviarFila);
  setTimeout(enviarFila, 3500);
  setInterval(enviarFila, 120000);
  document.addEventListener('visibilitychange', function () { if (!document.hidden) enviarFila(); });

  // ===================== Consultar =====================
  var filtroMaquina = '';
  var baixando = false;
  var erroLista = '';

  function atualizarDaPlanilha() {
    if (baixando || !navigator.onLine) { renderLista(); return; }
    baixando = true;
    erroLista = '';
    renderLista();
    api({ action: 'cadernoLista', sessao: sessao() }).then(function (j) {
      if (j.ok) saveJson(KEY_CACHE, { itens: j.itens || [], em: new Date().toISOString() });
      else erroLista = j.authFailed ? 'A planilha ainda não foi atualizada para o caderno técnico.' : (j.error || 'A planilha recusou.');
    }).catch(function () {
      erroLista = 'Sem conexão com a planilha: mostrando o que está guardado neste aparelho.';
    }).then(function () {
      baixando = false;
      renderLista();
    });
  }

  function todosItens() {
    var fila = loadJson(KEY_FILA, []).map(function (a) { var i = paraItem(a); i.pendente = true; return i; });
    var ids = {};
    fila.forEach(function (i) { ids[i.id] = true; });
    return fila.reverse().concat((loadJson(KEY_CACHE, { itens: [] }).itens || []).filter(function (i) { return !ids[i.id]; }));
  }

  function maquinaDe(i) {
    var m = normalize(i.maquina).replace(/\s+/g, '');
    if (/^kd/.test(m)) return 'KD';
    if (/vvdi/.test(m)) return 'VVDi';
    if (/km100/.test(m)) return 'KM100';
    if (/tank/.test(m)) return 'Tank 2M2';
    if (/abertura/.test(m)) return ABERTURA;
    return 'Outra';
  }

  function renderFiltros() {
    var ops = [''].concat(MAQUINAS);
    $('k-filtros').innerHTML = ops.map(function (m) {
      var rotulo = m === ABERTURA ? 'Abertura' : (m || 'Todas');
      return '<button type="button" data-value="' + escapeHtml(m) + '" class="' + (filtroMaquina === m ? 'active' : '') + '">' + rotulo + '</button>';
    }).join('');
  }
  $('k-filtros').addEventListener('click', function (e) {
    var b = e.target.closest('button');
    if (!b) return;
    filtroMaquina = b.dataset.value;
    renderFiltros();
    renderLista();
  });

  function classeResultado(r) {
    if (r === 'Deu certo') return 'ok';
    if (r === 'Não deu') return 'nao';
    return r ? 'meio' : '';
  }

  function renderAvisoFila() {
    var box = $('k-fila');
    var n = loadJson(KEY_FILA, []).length;
    if (!n) { box.hidden = true; box.innerHTML = ''; return; }
    var erro = '';
    try { erro = localStorage.getItem(KEY_ERRO) || ''; } catch (e) { erro = ''; }
    box.hidden = false;
    box.innerHTML = '<div><b>' + n + (n === 1 ? ' anotação ainda não chegou' : ' anotações ainda não chegaram') + ' na planilha.</b> ' +
      'Ficam guardadas neste aparelho e sobem sozinhas.' + (erro ? '<br><span class="fila-erro">' + escapeHtml(erro) + '</span>' : '') + '</div>' +
      '<button type="button" class="btn secondary" id="k-fila-enviar"' + (enviando ? ' disabled' : '') + '>' + (enviando ? 'Enviando...' : 'Tentar agora') + '</button>';
    $('k-fila-enviar').onclick = enviarFila;
  }

  function renderLista() {
    if (C.rota() !== 'tecnico') return;
    renderAvisoFila();
    var todos = todosItens();
    var tokens = normalize($('k-busca').value.trim()).split(/\s+/).filter(Boolean);
    var lista = todos.filter(function (i) {
      if (filtroMaquina && maquinaDe(i) !== filtroMaquina) return false;
      if (!tokens.length) return true;
      var hay = normalize([i.maquina, i.tipo, i.marca, i.modelo, i.ano, i.servico, i.chip, i.arquivo, i.chave,
        i.ferramenta, i.perfil, i.porOnde, i.resultado, i.procedimento, i.quem].join(' ')).replace(/\s+/g, ' ');
      var compacto = hay.replace(/[\s\-\/.]/g, '');
      return tokens.every(function (t) { return hay.indexOf(t) >= 0 || compacto.indexOf(t.replace(/[\-\/.]/g, '')) >= 0; });
    });

    var cache = loadJson(KEY_CACHE, null);
    var msg = baixando ? 'Atualizando da planilha...' : erroLista;
    setStatus($('k-status'), msg, erroLista ? 'err' : 'info');

    var wrap = $('k-lista');
    if (!lista.length) {
      var vazio = todos.length ? 'Nada encontrado.' + (tokens.length ? ' Se fizerem este carro, anotem aqui!' : '')
        : (cache || !navigator.onLine ? 'Nenhuma anotação ainda. Toque em "Anotar o que fizemos".' : '');
      wrap.innerHTML = vazio ? '<div class="empty">' + escapeHtml(vazio) + '</div>' : '';
      return;
    }
    var MAX = 80;
    wrap.innerHTML = lista.slice(0, MAX).map(function (i) {
      var carro = [i.marca, i.modelo, i.ano].filter(Boolean).join(' ') || '(carro não informado)';
      var detalhes = (maquinaDe(i) === ABERTURA ? [
        i.ferramenta,
        i.perfil ? 'Lâmina ' + i.perfil : '',
        i.porOnde,
        i.tempo ? i.tempo + ' min' : '',
      ] : [
        i.servico,
        i.chip ? 'Chip ' + i.chip : '',
        i.arquivo ? 'Arquivo ' + i.arquivo : '',
        i.chave ? 'Chave ' + i.chave.toLowerCase() : '',
      ]).filter(Boolean).join(' · ');
      return '<details class="k-item' + (i.pendente ? ' pendente' : '') + '">' +
        '<summary>' +
          '<div class="k-linha1"><span class="k-carro">' + escapeHtml(carro) + '</span>' +
          '<span class="k-maq' + (maquinaDe(i) === ABERTURA ? ' abertura' : '') + '">' + escapeHtml(maquinaDe(i) === ABERTURA ? 'Abertura' : i.maquina) + '</span></div>' +
          (detalhes ? '<div class="k-det">' + escapeHtml(detalhes) + '</div>' : '') +
          '<div class="k-rodape">' +
            (i.resultado ? '<span class="k-res ' + classeResultado(i.resultado) + '">' + escapeHtml(i.resultado) + '</span>' : '') +
            '<span>' + escapeHtml([i.quem, dataCurta(i.data)].filter(Boolean).join(' · ')) + (i.pendente ? ' · aguardando envio' : '') + '</span>' +
          '</div>' +
        '</summary>' +
        (i.procedimento ? '<div class="k-proc-texto">' + escapeHtml(i.procedimento) + '</div>' : '<div class="k-proc-texto vazio">Sem passo a passo anotado.</div>') +
      '</details>';
    }).join('') + (lista.length > MAX ? '<p class="hint center">Mostrando ' + MAX + ' de ' + lista.length + '. Refine a busca.</p>' : '');
  }

  $('k-busca').addEventListener('input', renderLista);
  var maquinaSugerida = '';
  $('k-novo').addEventListener('click', function () {
    maquinaSugerida = filtroMaquina && filtroMaquina !== 'Outra' ? filtroMaquina : '';
    location.hash = 'anotar';
  });
  // Cartão "Abertura veicular" junto das máquinas: mostra o que já abrimos.
  $('k-cartao-abertura').addEventListener('click', function (e) {
    e.preventDefault();
    filtroMaquina = ABERTURA;
    $('k-busca').value = '';
    renderFiltros();
    renderLista();
    $('screen-tecnico').scrollIntoView({ behavior: 'smooth', block: 'start' });
  });

  // A Central avisa quando a tela muda.
  window.addEventListener('central:tela', function (e) {
    if (e.detail === 'tecnico') { renderFiltros(); renderLista(); atualizarDaPlanilha(); }
    if (e.detail === 'anotar') abrirAnotar();
  });
  if (C.rota() === 'tecnico') { renderFiltros(); renderLista(); atualizarDaPlanilha(); }
  if (C.rota() === 'anotar') abrirAnotar();
})();
