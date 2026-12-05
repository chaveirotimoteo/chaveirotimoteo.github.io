/**
 * Chaveiro Timóteo — Central da equipe.
 *
 * A tela inicial reúne todos os apps da empresa. Os que já existiam
 * (tabela, socorro, moto) continuam nas próprias pastas e são abertos daqui;
 * o orçamento rápido mora neste arquivo.
 *
 * O orçamento funciona 100% no aparelho, sem internet e sem login: é feito
 * na rua, olhando o carro. O PDF é gerado no próprio celular (assets/pdf.js)
 * e o registro para o cliente é o arquivo enviado na conversa do WhatsApp.
 * Uma cópia dos dados fica no histórico deste aparelho, para reenviar ou
 * reaproveitar depois.
 */
(function () {
  'use strict';

  var KEY_HIST = 'orcamentos';
  var KEY_DRAFT = 'orcamento-rascunho';
  var MAX_HIST = 300;
  // Backend dos Serviços/Socorros: usado só para a "placa inteligente".
  var SOCORRO_API_URL = 'https://script.google.com/macros/s/AKfycbwlZUq4YClqfq9UeHXB8qPLe058FpEVZyD1yrZNpZ_ge937eo42yXoVOGZ4jBn9Bwvx/exec';

  // Mesmas opções do registro de serviços/socorros (socorro/assets/app.js).
  var FORMAS_PAGAMENTO = ['Pix', 'Dinheiro', 'Débito', 'Crédito 1x', 'Crédito 2x', 'Crédito 3x', 'Boleto'];

  var money = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
  var $ = function (id) { return document.getElementById(id); };

  // ===== Utilidades =====
  function escapeHtml(str) {
    return (str == null ? '' : String(str)).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function normalize(str) {
    return (str || '').toString().normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  }

  // Aceita "150", "150,50", "1.234,56", "R$ 80" e também "150.5".
  function parseMoney(v) {
    if (typeof v === 'number') return isFinite(v) ? v : 0;
    var s = String(v || '').replace(/[R$\s]/g, '');
    if (!s) return 0;
    if (s.indexOf(',') >= 0) s = s.replace(/\./g, '').replace(',', '.');
    var n = parseFloat(s);
    return isFinite(n) ? n : 0;
  }

  function moneyInput(n) {
    return n ? n.toFixed(2).replace('.', ',') : '';
  }

  function setStatus(el, msg, kind) {
    el.innerHTML = msg ? '<div class="status ' + kind + '">' + escapeHtml(msg) + '</div>' : '';
  }

  function formatDate(d) {
    return new Date(d).toLocaleDateString('pt-BR');
  }

  function formatDateTime(d) {
    var x = new Date(d);
    return x.toLocaleDateString('pt-BR') + ' às ' + x.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  }

  function addDays(d, n) {
    var x = new Date(d);
    x.setDate(x.getDate() + n);
    return x;
  }

  function loadJson(key, fallback) {
    try {
      var v = JSON.parse(localStorage.getItem(key));
      return v == null ? fallback : v;
    } catch (e) {
      return fallback;
    }
  }

  function saveJson(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
      return true;
    } catch (e) {
      return false;
    }
  }

  // Número de WhatsApp no formato internacional, só dígitos (55 + DDD + número).
  function whatsNumber(raw) {
    var d = String(raw || '').replace(/\D/g, '').replace(/^0+/, '');
    if (d.length === 10 || d.length === 11) d = '55' + d;
    if ((d.length === 12 || d.length === 13) && d.indexOf('55') === 0) return d;
    return '';
  }

  function formatPhone(raw) {
    var d = String(raw || '').replace(/\D/g, '');
    if (d.indexOf('55') === 0 && d.length > 11) d = d.slice(2);
    if (d.length === 11) return '(' + d.slice(0, 2) + ') ' + d.slice(2, 7) + '-' + d.slice(7);
    if (d.length === 10) return '(' + d.slice(0, 2) + ') ' + d.slice(2, 6) + '-' + d.slice(6);
    return raw || '';
  }

  // Orçamentos antigos têm o pagamento como texto; os novos, como lista.
  function textoPagamento(p) {
    if (Array.isArray(p)) {
      if (p.length <= 1) return p.join('');
      return p.slice(0, -1).join(', ') + ' ou ' + p[p.length - 1];
    }
    return p || '';
  }

  function slug(str) {
    return normalize(str).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 30) || 'cliente';
  }

  function firstName(nome) {
    return String(nome || '').trim().split(/\s+/)[0] || '';
  }

  // Dados fixos da empresa (assets/empresa.js). A antiga tela "Dados da
  // empresa no PDF" foi retirada: apaga o que ela tenha deixado salvo.
  try { localStorage.removeItem('empresa'); } catch (e) { /* modo privado */ }
  function empresa() {
    return Object.assign({}, window.EMPRESA_PADRAO || {});
  }

  // Interno = na loja; Externo = no local do cliente.
  function textoLocal(l) {
    return l === 'Interno' ? 'Na loja' : l === 'Externo' ? 'No local do cliente' : '';
  }

  function textoVeiculo(o) {
    return o.categoria === 'Automotivo' && o.veiculo ? window.Veiculo.descrever(o.veiculo) : '';
  }

  // "10%" ou "12,5%" do desconto sobre o subtotal.
  function percentualDesconto(o) {
    var sub = subtotal(o), d = Number(o.desconto) || 0;
    if (!(sub > 0) || !(d > 0)) return '';
    var pct = Math.round(d / sub * 1000) / 10;
    return String(pct).replace('.', ',') + '%';
  }

  // ===== Navegação entre telas =====
  var SCREENS = {
    '': { el: 'screen-home', titulo: 'Central', tagline: 'Central da equipe' },
    orcamento: { el: 'screen-orcamento', titulo: 'Orçamento', tagline: 'Novo orçamento' },
    orcamentos: { el: 'screen-orcamentos', titulo: 'Orçamentos', tagline: 'Enviados deste aparelho' },
  };
  var veioDoInicio = false;
  var rotaAtual = null;

  function route() {
    var name = location.hash.replace(/^#\/?/, '');
    if (!SCREENS[name]) name = '';
    if (rotaAtual === '' && name !== '') veioDoInicio = true;
    if (name === '') veioDoInicio = false;
    rotaAtual = name;

    Object.keys(SCREENS).forEach(function (k) {
      $(SCREENS[k].el).hidden = k !== name;
    });
    $('tagline').textContent = SCREENS[name].tagline;
    $('screen-title').textContent = SCREENS[name].titulo;
    document.body.classList.toggle('is-home', name === '');
    $('back-btn').hidden = name === '';
    document.querySelectorAll('.modal-backdrop.open').forEach(closeModal);
    window.scrollTo(0, 0);

    if (name === '') renderHome(); else pausarCanivete();
    if (name === 'orcamento') openOrcamento();
    if (name === 'orcamentos') renderHistorico();
  }

  $('back-btn').addEventListener('click', function () {
    if (veioDoInicio) history.back();
    else location.hash = '';
  });

  // ===== Início =====
  function renderHome() {
    var h = new Date().getHours();
    var saudacao = h < 12 ? 'Bom dia' : h < 18 ? 'Boa tarde' : 'Boa noite';
    var dia = new Date().toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' });
    $('hello').textContent = saudacao + ' · ' + dia;
    atualizarRelogio();
    abrirCanivete();

    var n = loadJson(KEY_HIST, []).length;
    $('tile-orc-count').textContent = n ? n + ' neste aparelho' : 'Histórico deste aparelho';
  }

  // Canivete 3D: carrega depois da página (script com defer), gira e abre.
  // Pausa fora da tela inicial e com o app em segundo plano, para poupar bateria.
  var canivete = null;
  function abrirCanivete() {
    if (canivete) { canivete.reiniciar(); canivete.continuar(); return; }
    if (!window.Canivete3D || abrirCanivete.tentou) return;
    abrirCanivete.tentou = true;
    var el = $('canivete3d');
    try {
      canivete = window.Canivete3D.montar(el, { aoFalhar: function () {} });
    } catch (e) { canivete = null; }
    if (canivete) el.classList.add('pronto');
  }
  function pausarCanivete() { if (canivete) canivete.pausar(); }
  $('canivete3d').addEventListener('click', abrirCanivete);
  window.addEventListener('load', function () { if (rotaAtual === '') abrirCanivete(); });
  document.addEventListener('visibilitychange', function () {
    if (document.hidden) pausarCanivete();
    else if (rotaAtual === '' && canivete) canivete.continuar();
  });

  function atualizarRelogio() {
    $('clock').textContent = new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  }
  setInterval(function () { if (rotaAtual === '') atualizarRelogio(); }, 15000);

  // ===== Orçamento: formulário =====
  var orc = null; // rascunho em edição

  function novoRascunho() {
    var emp = empresa();
    return {
      local: '',       // 'Interno' | 'Externo'
      categoria: '',   // 'Automotivo' | 'Residencial' | 'Variáveis'
      veiculo: { tipo: 'Carro', placa: '', marca: '', modelo: '', ano: '' },
      nome: '', whats: '', endereco: '', referencia: '',
      itens: [],
      desconto: 0,
      validadeDias: Number(emp.validadeDias) || 7,
      pagamento: [],   // formas aceitas (várias)
      prazo: '',
      obs: '',
    };
  }

  function openOrcamento() {
    orc = Object.assign(novoRascunho(), loadJson(KEY_DRAFT, null) || {});
    // Rascunhos antigos guardavam o pagamento como texto livre.
    if (!Array.isArray(orc.pagamento)) orc.pagamento = [];
    if (!orc.veiculo) orc.veiculo = novoRascunho().veiculo;
    // A NF-e saiu do orçamento (fica só em Serviços e Socorros).
    delete orc.nfe;
    delete orc.cnpj;
    fillForm();
  }

  var veiculoForm = null;

  // Placa inteligente no orçamento: procura nos orçamentos deste aparelho e,
  // se o aparelho tiver entrado nos Serviços/Socorros, também na planilha.
  function buscarPlaca(placa) {
    var p = window.Veiculo.limparPlaca(placa);
    var achado = null;
    loadJson(KEY_HIST, []).some(function (o) {
      var v = o.veiculo;
      if (v && window.Veiculo.limparPlaca(v.placa) === p && (v.marca || v.modelo || v.ano)) {
        achado = { tipo: v.tipo, marca: v.marca, modelo: v.modelo, ano: v.ano, fonte: 'orçamento ' + o.numero };
        return true;
      }
      return false;
    });
    if (achado) return Promise.resolve(achado);
    var sessao = '';
    try { sessao = localStorage.getItem('socorro-sessao') || ''; } catch (e) { sessao = ''; }
    if (!sessao || !navigator.onLine) return Promise.resolve(null);
    return fetch(SOCORRO_API_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ action: 'placa', sessao: sessao, placa: p }),
    }).then(function (r) { return r.json(); }).then(function (j) { return j.ok ? j.veiculo : null; }).catch(function () { return null; });
  }

  function marcarSegmentado(id, valor) {
    Array.prototype.forEach.call($(id).children, function (b) {
      b.classList.toggle('active', b.dataset.value === valor);
    });
  }

  function marcarAtendimento() {
    marcarSegmentado('o-local', orc.local);
    marcarSegmentado('o-categoria', orc.categoria);
    $('o-veiculo').hidden = orc.categoria !== 'Automotivo';
    $('o-ref').placeholder = orc.categoria === 'Automotivo'
      ? 'Ex.: estacionado na rua de trás...'
      : 'Ex.: porta da cozinha, portão da garagem...';
  }

  function fillForm() {
    marcarAtendimento();
    veiculoForm = window.Veiculo.montar($('o-veiculo'), {
      valor: orc.veiculo,
      buscar: buscarPlaca,
      aoMudar: function (v) { orc.veiculo = v; salvarRascunho(); },
    });
    $('o-nome').value = orc.nome;
    $('o-whats').value = orc.whats;
    $('o-endereco').value = orc.endereco;
    $('o-ref').value = orc.referencia;
    $('o-desconto').value = moneyInput(orc.desconto);
    $('o-validade').value = orc.validadeDias;
    renderPagamento();
    $('o-prazo').value = orc.prazo;
    $('o-obs').value = orc.obs;
    setStatus($('o-status'), '', '');
    renderItens();
  }

  function salvarRascunho() {
    saveJson(KEY_DRAFT, orc);
  }

  var CAMPOS = {
    'o-nome': 'nome', 'o-whats': 'whats', 'o-endereco': 'endereco', 'o-ref': 'referencia',
    'o-prazo': 'prazo', 'o-obs': 'obs',
  };
  Object.keys(CAMPOS).forEach(function (id) {
    $(id).addEventListener('input', function () {
      orc[CAMPOS[id]] = $(id).value;
      salvarRascunho();
    });
  });
  function renderPagamento() {
    $('o-pagamento').innerHTML = FORMAS_PAGAMENTO.map(function (f) {
      return '<button type="button" data-value="' + f + '" class="' + (orc.pagamento.indexOf(f) >= 0 ? 'active' : '') + '">' + f + '</button>';
    }).join('');
  }
  $('o-pagamento').addEventListener('click', function (e) {
    var btn = e.target.closest('button');
    if (!btn) return;
    var f = btn.dataset.value;
    var i = orc.pagamento.indexOf(f);
    if (i >= 0) orc.pagamento.splice(i, 1);
    else orc.pagamento.push(f);
    // Mantém a ordem da lista, não a ordem dos toques.
    orc.pagamento.sort(function (a, b) { return FORMAS_PAGAMENTO.indexOf(a) - FORMAS_PAGAMENTO.indexOf(b); });
    btn.classList.toggle('active', i < 0);
    salvarRascunho();
  });

  ['o-local', 'o-categoria'].forEach(function (id) {
    $(id).addEventListener('click', function (e) {
      var btn = e.target.closest('button');
      if (!btn) return;
      orc[id === 'o-local' ? 'local' : 'categoria'] = btn.dataset.value;
      marcarAtendimento();
      salvarRascunho();
    });
  });

  $('o-desconto').addEventListener('input', function () {
    orc.desconto = parseMoney($('o-desconto').value);
    atualizarTotal();
    salvarRascunho();
  });
  $('o-validade').addEventListener('input', function () {
    orc.validadeDias = Math.max(1, parseInt($('o-validade').value, 10) || 1);
    salvarRascunho();
  });
  $('o-whats').addEventListener('blur', function () {
    if (whatsNumber($('o-whats').value)) {
      $('o-whats').value = formatPhone($('o-whats').value);
      orc.whats = $('o-whats').value;
      salvarRascunho();
    }
  });

  function subtotal(o) {
    return o.itens.reduce(function (s, it) { return s + (Number(it.qtd) || 0) * (Number(it.valor) || 0); }, 0);
  }

  function total(o) {
    return Math.max(0, subtotal(o) - (Number(o.desconto) || 0));
  }

  function atualizarTotal() {
    $('o-total').textContent = money.format(total(orc));
    var pct = percentualDesconto(orc);
    $('o-desconto-pct').textContent = pct ? '= ' + pct + ' de desconto' : '';
  }

  function renderItens() {
    var wrap = $('o-itens');
    wrap.innerHTML = '';
    if (!orc.itens.length) {
      wrap.innerHTML = '<p class="hint">Nenhum item ainda. Busque na tabela de valores ou adicione um item avulso.</p>';
    }
    orc.itens.forEach(function (it, idx) {
      var row = document.createElement('div');
      row.className = 'item-row';
      row.innerHTML =
        '<div class="item-head">' +
          '<textarea rows="1" placeholder="Descrição do serviço ou peça">' + escapeHtml(it.desc) + '</textarea>' +
          '<button class="icon-btn danger" type="button" title="Remover item">&times;</button>' +
        '</div>' +
        '<div class="item-nums">' +
          '<div><label>Qtd</label><input type="number" inputmode="numeric" min="1" step="1" value="' + (it.qtd || 1) + '"></div>' +
          '<div><label>Valor (R$)</label><input type="text" inputmode="decimal" placeholder="0,00" value="' + moneyInput(it.valor) + '"></div>' +
          '<div class="item-total"></div>' +
        '</div>' +
        (it.nota ? '<div class="item-note">Tabela: ' + escapeHtml(it.nota) + '</div>' : '');

      var desc = row.querySelector('textarea');
      var inputs = row.querySelectorAll('input');
      var totalEl = row.querySelector('.item-total');
      function refresh() {
        totalEl.textContent = money.format((Number(it.qtd) || 0) * (Number(it.valor) || 0));
        atualizarTotal();
      }
      function autosize() {
        desc.style.height = 'auto';
        desc.style.height = desc.scrollHeight + 2 + 'px';
      }
      desc.addEventListener('input', function () { it.desc = desc.value; autosize(); salvarRascunho(); });
      inputs[0].addEventListener('input', function () { it.qtd = Math.max(0, parseInt(inputs[0].value, 10) || 0); refresh(); salvarRascunho(); });
      inputs[1].addEventListener('input', function () { it.valor = parseMoney(inputs[1].value); refresh(); salvarRascunho(); });
      row.querySelector('.icon-btn').addEventListener('click', function () {
        orc.itens.splice(idx, 1);
        salvarRascunho();
        renderItens();
      });
      wrap.appendChild(row);
      refresh();
      setTimeout(autosize, 0);
    });
    atualizarTotal();
  }

  function addItem(item) {
    orc.itens.push(Object.assign({ desc: '', qtd: 1, valor: 0, nota: '' }, item));
    salvarRascunho();
    renderItens();
  }

  $('o-add-item').addEventListener('click', function () {
    addItem({});
    var areas = $('o-itens').querySelectorAll('textarea');
    if (areas.length) areas[areas.length - 1].focus();
  });

  // ===== Busca na tabela de valores =====
  var tabela = null; // lista achatada dos serviços

  function sentenceCase(str) {
    var s = String(str || '').toLowerCase();
    return s.charAt(0).toUpperCase() + s.slice(1);
  }

  function carregarTabela() {
    if (tabela) return Promise.resolve(tabela);
    return window.TabelaFonte.carregar().then(function (res) {
      var data = res.dados;
      var lista = [];
      (data.categories || []).forEach(function (cat) {
        (cat.groups || []).forEach(function (g) {
          (g.services || []).forEach(function (s) {
            var fields = s.fields || [];
            var ano = (fields.find(function (f) { return normalize(f.label) === 'ano'; }) || {}).value || '';
            var nome = s.name + (s.sub ? ' - ' + s.sub : '');
            // Itens por veículo ("Ka", "Gol") ganham marca, categoria e ano
            // para a descrição fazer sentido sozinha no PDF do cliente.
            var desc = nome;
            // Marca em caixa alta ("FORD") vira "Ford" no PDF do cliente.
            var marca = g.name && g.name === g.name.toUpperCase() && g.name.length <= 15
              ? g.name.toLowerCase().replace(/(^|[\s-])\S/g, function (m) { return m.toUpperCase(); })
              : g.name;
            if (s.name.length <= 22 && g.name) {
              desc = sentenceCase(cat.name) + ' — ' + marca + ' ' + nome + (ano ? ' (' + ano + ')' : '');
            }
            var hay = [cat.name, g.name, s.name, s.sub, s.note].concat(fields.map(function (f) { return f.label + ' ' + f.value; }));
            lista.push({
              desc: desc,
              titulo: (g.name && s.name.length <= 22 ? g.name + ' ' : '') + nome,
              cat: cat.name + (g.name ? ' · ' + g.name : ''),
              ano: ano,
              preco: typeof s.price === 'number' ? s.price : 0,
              precoTexto: typeof s.price === 'number' && s.price > 0 ? money.format(s.price) : (s.price || 'Consultar'),
              nota: s.note || '',
              hay: normalize(hay.filter(Boolean).join(' ')),
            });
          });
        });
      });
      tabela = lista;
      return lista;
    });
  }

  function anoCasa(token, item) {
    var nums = (item.ano || '').match(/\d{4}/g);
    if (!nums) return false;
    var y = parseInt(token, 10);
    var vals = nums.map(Number);
    var max = /atual/i.test(item.ano) ? 9999 : Math.max.apply(null, vals);
    return y >= Math.min.apply(null, vals) && y <= max;
  }

  function renderBuscaTabela() {
    var lista = $('t-lista');
    if (!tabela) return;
    var tokens = normalize($('t-busca').value.trim()).split(/\s+/).filter(Boolean);
    var res = tabela.filter(function (it) {
      return tokens.every(function (t) {
        return it.hay.indexOf(t) >= 0 || (/^\d{4}$/.test(t) && anoCasa(t, it));
      });
    });
    if (!tokens.length) res = res.slice(0, 40);
    if (!res.length) {
      lista.innerHTML = '<div class="empty">Nada encontrado. Use "+ Item avulso" para digitar.</div>';
      return;
    }
    var extra = res.length > 80 ? '<p class="hint">Mostrando 80 de ' + res.length + '. Digite mais para filtrar.</p>' : '';
    lista.innerHTML = extra;
    res.slice(0, 80).forEach(function (it) {
      var el = document.createElement('div');
      el.className = 't-item';
      el.innerHTML =
        '<div><div class="t-nome">' + escapeHtml(it.titulo) + (it.ano ? ' <span class="t-cat">(' + escapeHtml(it.ano) + ')</span>' : '') + '</div>' +
        '<div class="t-cat">' + escapeHtml(it.cat) + '</div>' +
        (it.nota ? '<div class="t-note">' + escapeHtml(it.nota) + '</div>' : '') + '</div>' +
        '<div class="t-preco">' + escapeHtml(it.precoTexto) + '</div>';
      el.addEventListener('click', function () {
        addItem({ desc: it.desc, qtd: 1, valor: it.preco, nota: it.nota });
        closeModal($('modal-tabela'));
      });
      lista.appendChild(el);
    });
  }

  $('o-add-tabela').addEventListener('click', function () {
    openModal($('modal-tabela'));
    $('t-busca').value = '';
    $('t-lista').innerHTML = '<div class="empty">Carregando a tabela...</div>';
    carregarTabela().then(function () {
      renderBuscaTabela();
      $('t-busca').focus();
    }).catch(function () {
      $('t-lista').innerHTML = '<div class="empty">Não foi possível carregar a tabela (sem internet?). Use "+ Item avulso".</div>';
    });
  });
  $('t-busca').addEventListener('input', renderBuscaTabela);

  // ===== Gerar o orçamento =====
  function novoNumero(d) {
    var p = function (n) { return ('0' + n).slice(-2); };
    var base = String(d.getFullYear()).slice(2) + p(d.getMonth() + 1) + p(d.getDate()) + '-' + p(d.getHours()) + p(d.getMinutes());
    // Dois orçamentos no mesmo minuto ganham um sufixo para não repetir o número.
    var usados = loadJson(KEY_HIST, []).map(function (o) { return o.numero; });
    var numero = base, n = 2;
    while (usados.indexOf(numero) >= 0) numero = base + '-' + n++;
    return numero;
  }

  function validar(o) {
    if (!o.local) return 'Escolha onde é o serviço: Interno ou Externo.';
    if (!o.categoria) return 'Escolha o tipo: Automotivo, Residencial ou Variáveis.';
    if (!o.nome.trim()) return 'Informe o nome do cliente.';
    if (!whatsNumber(o.whats)) return 'Informe o WhatsApp com DDD, ex.: (19) 99999-9999.';
    var validos = o.itens.filter(function (it) { return it.desc.trim(); });
    if (!validos.length) return 'Adicione ao menos um serviço ou peça.';
    if (o.itens.some(function (it) { return it.desc.trim() && !(Number(it.valor) > 0); })) {
      return 'Há item sem valor. Preencha o valor ou remova o item.';
    }
    return '';
  }

  $('o-gerar').addEventListener('click', function () {
    var erro = validar(orc);
    if (erro) return setStatus($('o-status'), erro, 'err');

    var agora = new Date();
    var registro = JSON.parse(JSON.stringify(orc));
    registro.itens = registro.itens.filter(function (it) { return it.desc.trim(); });
    if (registro.categoria !== 'Automotivo') delete registro.veiculo;
    registro.id = String(Date.now()) + Math.random().toString(36).slice(2, 6);
    registro.numero = novoNumero(agora);
    registro.criadoEm = agora.toISOString();
    registro.total = total(registro);

    $('o-gerar').disabled = true;
    setStatus($('o-status'), 'Gerando o PDF...', 'info');
    gerarPdf(registro).then(function (blob) {
      var hist = loadJson(KEY_HIST, []);
      hist.unshift(registro);
      saveJson(KEY_HIST, hist.slice(0, MAX_HIST));
      localStorage.removeItem(KEY_DRAFT);
      orc = novoRascunho();
      fillForm();
      abrirEnvio(registro, blob);
    }).catch(function (err) {
      setStatus($('o-status'), 'Não foi possível gerar o PDF: ' + (err && err.message ? err.message : err), 'err');
    }).then(function () {
      $('o-gerar').disabled = false;
    });
  });

  // ===== Enviar =====
  // Mensagem curta: só a apresentação. Os detalhes estão no PDF.
  function mensagemWhats(o) {
    var emp = empresa();
    var validade = formatDate(addDays(o.criadoEm, Number(o.validadeDias) || 7));
    return 'Olá, ' + firstName(o.nome) + '! Aqui é da ' + (emp.nome || 'Chaveiro Timóteo') + '.\n' +
      'Segue o orçamento nº ' + o.numero + ', válido até ' + validade + '.\n' +
      'Qualquer dúvida, é só chamar!';
  }

  function nomeArquivo(o) {
    return 'Orcamento-' + o.numero + '-' + slug(o.nome) + '.pdf';
  }

  var urlAtual = null;

  function abrirEnvio(o, blob) {
    var nome = nomeArquivo(o);
    var file = null;
    try { file = new File([blob], nome, { type: 'application/pdf' }); } catch (e) { file = null; }
    var podeCompartilhar = !!(file && navigator.canShare && navigator.canShare({ files: [file] }));
    var texto = mensagemWhats(o);

    if (urlAtual) URL.revokeObjectURL(urlAtual);
    urlAtual = URL.createObjectURL(blob);

    var wa = 'https://wa.me/' + whatsNumber(o.whats) + '?text=' + encodeURIComponent(texto);
    var body = $('enviar-body');
    body.innerHTML =
      '<div class="pdf-preview"><div class="pdf-ico">PDF</div><div>' +
        '<div class="pdf-name">' + escapeHtml(nome) + '</div>' +
        '<div class="pdf-meta">' + escapeHtml(o.nome) + ' · ' + escapeHtml(formatPhone(o.whats)) + ' · <b>' + money.format(o.total) + '</b></div>' +
      '</div></div>' +
      '<div class="msg-previa">' + escapeHtml(texto).replace(/\n/g, '<br>') + '</div>' +
      (podeCompartilhar
        ? '<button class="btn whats" id="env-share" type="button">Enviar PDF no WhatsApp</button>' +
          '<p class="hint">Escolha o WhatsApp e a conversa do cliente: o PDF vai junto com a mensagem acima.</p>' +
          '<p class="hint">O cliente não aparece na lista (número novo)? Toque em <b>Abrir conversa</b> primeiro e depois em <b>Enviar PDF</b>: a conversa dele fica no topo.</p>' +
          '<a class="btn secondary" id="env-wa" href="' + wa + '" target="_blank" rel="noopener">Abrir conversa com o cliente</a>'
        : '<a class="btn whats" id="env-wa" href="' + wa + '" target="_blank" rel="noopener">Abrir conversa no WhatsApp</a>' +
          '<p class="hint">Neste aparelho o PDF não vai direto pelo WhatsApp: baixe abaixo e anexe na conversa (clipe › Documento).</p>') +
      '<div class="btn-row two">' +
        '<a class="btn secondary" href="' + urlAtual + '" target="_blank" rel="noopener">Ver PDF</a>' +
        '<a class="btn secondary" href="' + urlAtual + '" download="' + escapeHtml(nome) + '">Baixar PDF</a>' +
      '</div>' +
      '<div id="env-status"></div>';

    if (podeCompartilhar) {
      $('env-share').addEventListener('click', function () {
        navigator.share({ files: [file], text: texto, title: 'Orçamento ' + o.numero }).catch(function (err) {
          if (err && err.name === 'AbortError') return;
          // Alguns aparelhos recusam arquivo + texto juntos: tenta só o PDF.
          return navigator.share({ files: [file] }).catch(function (err2) {
            if (err2 && err2.name === 'AbortError') return;
            setStatus($('env-status'), 'Não deu para compartilhar daqui. Use "Baixar PDF" e anexe na conversa.', 'err');
          });
        });
      });
    }
    openModal($('modal-enviar'));
  }

  // ===== PDF =====
  var logoCache = null;

  function binaryFromDataUrl(dataUrl) {
    return atob(dataUrl.split(',')[1]);
  }

  function carregarImagem(src) {
    return new Promise(function (resolve, reject) {
      var img = new Image();
      img.onload = function () { resolve(img); };
      img.onerror = reject;
      img.src = src;
    });
  }

  // O logo vai para o PDF como JPEG sobre fundo preto, igual à faixa do
  // cabeçalho. O oficial é ../shared/logo.png (já traz o nome da empresa);
  // se faltar, usa a chave do logo.svg e escreve o nome ao lado.
  function carregarLogo() {
    if (logoCache) return Promise.resolve(logoCache);
    function desenhar(img, completo) {
      var escala = Math.max(1, 800 / (img.naturalWidth || 400));
      var w = Math.round((img.naturalWidth || 360) * escala);
      var h = Math.round((img.naturalHeight || 360) * escala);
      var c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      var ctx = c.getContext('2d');
      ctx.fillStyle = '#0a0a0b';
      ctx.fillRect(0, 0, w, h);
      ctx.drawImage(img, 0, 0, w, h);
      logoCache = { data: binaryFromDataUrl(c.toDataURL('image/jpeg', 0.92)), w: w, h: h, completo: completo };
      return logoCache;
    }
    return carregarImagem('../shared/logo.png?v=1').then(function (img) { return desenhar(img, true); }).catch(function () {
      return fetch('assets/logo.svg').then(function (r) { return r.text(); }).then(function (svg) {
        // Tamanho explícito: sem ele alguns navegadores desenham o SVG pequeno.
        svg = svg.replace('<svg ', '<svg width="360" height="360" ');
        return carregarImagem('data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg));
      }).then(function (img) { return desenhar(img, false); });
    }).catch(function () { return null; });
  }

  function gerarPdf(o) {
    return carregarLogo().then(function (logo) {
      return montarPdf(o, empresa(), logo);
    });
  }

  function montarPdf(o, emp, logo) {
    var P = window.MiniPDF;
    var doc = new P.Doc();
    var W = doc.width, H = doc.height;
    var M = 40;               // margem
    var R = W - M;            // borda direita
    var GOLD = '#d4af37', GOLD_DARK = '#9c7c1c', INK = '#1a1a1a', GRAY = '#666666', LIGHT = '#f5f3ec';
    var FOOT = 72;            // espaço reservado ao rodapé
    var emissao = new Date(o.criadoEm);
    var validade = addDays(emissao, Number(o.validadeDias) || 7);

    // --- Cabeçalho ---
    doc.rect(0, 0, W, 122, '#0a0a0b');
    doc.rect(0, 122, W, 4, GOLD);
    var contatos = [
      [emp.telefone ? 'WhatsApp ' + emp.telefone : '', emp.instagram].filter(Boolean).join('   ·   '),
      emp.endereco || '',
      [emp.razaoSocial, emp.cnpj ? 'CNPJ ' + emp.cnpj : ''].filter(Boolean).join('   ·   '),
    ].filter(Boolean);
    var tx = M, cy;
    if (logo && logo.completo) {
      // Logo oficial, com o nome escrito: ocupa a esquerda e os dados vão ao lado.
      var lh = 100, lw = lh * logo.w / logo.h;
      doc.image(logo.data, logo.w, logo.h, M - 8, 11, lw, lh);
      tx = M - 8 + lw + 10;
      if (emp.slogan) doc.text(emp.slogan, tx, 54, { size: 9.5, color: '#c9c9c0' });
      cy = emp.slogan ? 71 : 58;
    } else {
      if (logo) {
        doc.image(logo.data, logo.w, logo.h, M - 6, 22, 80, 80);
        tx = M + 86;
      }
      doc.text(emp.nome || 'Chaveiro Timóteo', tx, 56, { size: 20, bold: true, color: GOLD });
      if (emp.slogan) doc.text(emp.slogan, tx, 72, { size: 9.5, color: '#c9c9c0' });
      cy = 87;
    }
    // Não pode invadir o bloco "ORÇAMENTO / datas" da direita.
    var maxW = R - 100 - tx;
    var linhasContato = [];
    contatos.forEach(function (c) { linhasContato = linhasContato.concat(P.wrap(c, 8.5, false, maxW)); });
    linhasContato.slice(0, 5).forEach(function (c, i) {
      doc.text(c, tx, cy + i * 11, { size: 8.5, color: '#a5a59d' });
    });

    doc.text('ORÇAMENTO', R, 50, { size: 17, bold: true, color: '#ffffff', align: 'right' });
    doc.text('Nº ' + o.numero, R, 66, { size: 10, bold: true, color: GOLD, align: 'right' });
    doc.text('Emitido em ' + formatDate(emissao), R, 82, { size: 8.5, color: '#c9c9c0', align: 'right' });
    doc.text('Válido até ' + formatDate(validade), R, 95, { size: 8.5, color: '#c9c9c0', align: 'right' });

    var y = 150;

    function sectionTitle(t) {
      doc.text(t, M, y, { size: 8, bold: true, color: GOLD_DARK });
      y += 8;
    }

    // --- Cliente ---
    // Campos em duas colunas; os que faltam não aparecem.
    sectionTitle('CLIENTE');
    var colW = (R - M - 28) / 2;
    var x1 = M + 12, x2 = M + 12 + colW + 4;
    var atendimento = [o.categoria, textoLocal(o.local)].filter(Boolean).join(' · ');
    var pares = [
      ['Nome', o.nome, 'Nome'],
      ['WhatsApp', formatPhone(o.whats)],
      ['Endereço', o.endereco || '—'],
      ['Atendimento', atendimento || '—'],
    ];
    if (textoVeiculo(o)) pares.push(['Veículo', textoVeiculo(o)]);
    if (o.referencia) pares.push(['Referência', o.referencia]);
    var linhasCli = [];
    for (var pi = 0; pi < pares.length; pi += 2) {
      var a = pares[pi], b = pares[pi + 1];
      var la = P.wrap(a[1], a[2] ? 12 : 10, !!a[2], colW - 4).slice(0, a[2] ? 1 : 3);
      var lb = b ? P.wrap(b[1], 10, false, colW - 4).slice(0, 3) : [];
      linhasCli.push({ a: a, b: b, la: la, lb: lb, n: Math.max(la.length, lb.length, 1) });
    }
    var boxH = 14 + linhasCli.reduce(function (h, l) { return h + 14 + l.n * 13 + 8; }, 0);
    doc.rect(M, y, R - M, boxH, LIGHT);
    doc.rect(M, y, 3, boxH, GOLD);
    var by = y + 18;
    linhasCli.forEach(function (l) {
      doc.text(l.a[0], x1, by, { size: 7.5, color: GRAY });
      if (l.b) doc.text(l.b[0], x2, by, { size: 7.5, color: GRAY });
      by += 14;
      l.la.forEach(function (t, k) { doc.text(t, x1, by + k * 13, l.a[2] ? { size: 12, bold: true, color: INK } : { size: 10, color: INK }); });
      l.lb.forEach(function (t, k) { doc.text(t, x2, by + k * 13, { size: 10, color: INK }); });
      by += l.n * 13 + 8;
    });
    y += boxH + 26;

    // --- Itens ---
    var cDesc = M + 10, cQtd = 372, cUnit = 470, cTot = R - 10;
    var descW = cQtd - 22 - cDesc;

    function tableHead() {
      doc.rect(M, y, R - M, 24, '#0a0a0b');
      doc.text('DESCRIÇÃO', cDesc, y + 15.5, { size: 8, bold: true, color: GOLD });
      doc.text('QTD', cQtd, y + 15.5, { size: 8, bold: true, color: GOLD, align: 'center' });
      doc.text('VALOR UNIT.', cUnit, y + 15.5, { size: 8, bold: true, color: GOLD, align: 'right' });
      doc.text('TOTAL', cTot, y + 15.5, { size: 8, bold: true, color: GOLD, align: 'right' });
      y += 24;
    }

    function novaPagina() {
      doc.addPage();
      y = M;
    }

    function garantir(h) {
      if (y + h > H - FOOT) {
        novaPagina();
        return true;
      }
      return false;
    }

    sectionTitle('SERVIÇOS E PEÇAS');
    tableHead();
    o.itens.forEach(function (it, idx) {
      var lines = P.wrap(it.desc, 10, false, descW);
      var rowH = 10 + lines.length * 13 + 4;
      if (garantir(rowH)) tableHead();
      if (idx % 2 === 1) doc.rect(M, y, R - M, rowH, '#f7f7f5');
      lines.forEach(function (ln, li) {
        doc.text(ln, cDesc, y + 17 + li * 13, { size: 10, color: INK });
      });
      var q = Number(it.qtd) || 0, v = Number(it.valor) || 0;
      doc.text(String(q), cQtd, y + 17, { size: 10, color: INK, align: 'center' });
      doc.text(money.format(v), cUnit, y + 17, { size: 10, color: INK, align: 'right' });
      doc.text(money.format(q * v), cTot, y + 17, { size: 10, bold: true, color: INK, align: 'right' });
      y += rowH;
      doc.line(M, y, R, y, '#e2e0d8', 0.6);
    });

    // --- Totais ---
    var temDesconto = Number(o.desconto) > 0;
    garantir((temDesconto ? 52 : 18) + 44);
    y += 18;
    var lx = 350;
    if (temDesconto) {
      doc.text('Subtotal', lx, y, { size: 9.5, color: GRAY });
      doc.text(money.format(subtotal(o)), cTot, y, { size: 9.5, color: INK, align: 'right' });
      y += 15;
      doc.text('Desconto', lx, y, { size: 9.5, color: GRAY });
      doc.text('- ' + money.format(o.desconto), cTot, y, { size: 9.5, color: '#b23b3b', align: 'right' });
      // A porcentagem logo abaixo do valor em reais.
      if (percentualDesconto(o)) {
        y += 12;
        doc.text('(' + percentualDesconto(o) + ' de desconto)', cTot, y, { size: 8, color: '#b23b3b', align: 'right' });
      }
      y += 10;
    }
    doc.rect(lx - 12, y, R - lx + 12, 32, '#0a0a0b');
    doc.text('TOTAL', lx, y + 20.5, { size: 10, bold: true, color: GOLD });
    doc.text(money.format(o.total), cTot, y + 21, { size: 15, bold: true, color: '#ffffff', align: 'right' });
    y += 32 + 30;

    // --- Condições ---
    var cond = [];
    cond.push(['Validade', 'Até ' + formatDate(validade) + ' (' + (Number(o.validadeDias) || 7) + ' dias)']);
    if (textoPagamento(o.pagamento)) cond.push(['Pagamento', textoPagamento(o.pagamento)]);
    if (o.prazo) cond.push(['Prazo de execução', o.prazo]);
    if (emp.pix) cond.push(['Chave Pix', emp.pix]);
    var condW = R - M - 120;
    garantir(20 + 16);
    sectionTitle('CONDIÇÕES');
    y += 8;
    cond.forEach(function (c) {
      var lines = P.wrap(c[1], 10, false, condW);
      garantir(lines.length * 13 + 4);
      doc.text(c[0], M, y, { size: 9, bold: true, color: GRAY });
      lines.forEach(function (ln, li) { doc.text(ln, M + 120, y + li * 13, { size: 10, color: INK }); });
      y += lines.length * 13 + 5;
    });

    if (o.obs && o.obs.trim()) {
      y += 14;
      garantir(36);
      sectionTitle('OBSERVAÇÕES');
      y += 8;
      P.wrap(o.obs, 10, false, R - M).forEach(function (ln) {
        garantir(13);
        doc.text(ln, M, y, { size: 10, color: INK });
        y += 13;
      });
    }

    // --- Rodapé em todas as páginas ---
    var n = doc.pageCount();
    for (var p = 0; p < n; p++) {
      doc.ops = doc.pages[p];
      var fy = H - 46;
      doc.line(M, fy, R, fy, GOLD, 1);
      if (emp.rodape) {
        P.wrap(emp.rodape, 8, false, R - M).slice(0, 2).forEach(function (ln, li) {
          doc.text(ln, W / 2, fy + 14 + li * 10, { size: 8, color: GRAY, align: 'center' });
        });
      }
      var pe = [emp.nome, emp.telefone].filter(Boolean).join(' · ');
      doc.text(pe, M, H - 14, { size: 7.5, color: '#999999' });
      doc.text('Orçamento ' + o.numero + (n > 1 ? '  ·  página ' + (p + 1) + ' de ' + n : ''), R, H - 14, { size: 7.5, color: '#999999', align: 'right' });
    }

    return doc.output();
  }

  // ===== Histórico =====
  function renderHistorico() {
    var hist = loadJson(KEY_HIST, []);
    var tokens = normalize($('h-busca').value.trim()).split(/\s+/).filter(Boolean);
    var lista = hist.filter(function (o) {
      if (!tokens.length) return true;
      var v = o.veiculo || {};
      var hay = normalize([o.nome, o.whats, String(o.whats).replace(/\D/g, ''), o.numero, o.endereco, o.referencia,
        v.placa, String(v.placa || '').replace(/\W/g, ''), v.marca, v.modelo, v.ano]
        .concat(o.itens.map(function (i) { return i.desc; })).join(' '));
      return tokens.every(function (t) { return hay.indexOf(t) >= 0; });
    });
    var wrap = $('h-lista');
    wrap.innerHTML = '';
    if (!lista.length) {
      wrap.innerHTML = '<div class="empty">' + (hist.length ? 'Nenhum orçamento encontrado.' : 'Nenhum orçamento feito neste aparelho ainda.') + '</div>';
      return;
    }
    lista.forEach(function (o) {
      var el = document.createElement('div');
      el.className = 'orc-card';
      el.innerHTML =
        '<div class="top"><span class="nome">' + escapeHtml(o.nome) + '</span><span class="valor">' + money.format(o.total) + '</span></div>' +
        '<div class="meta">Nº ' + escapeHtml(o.numero) + ' · ' + escapeHtml(formatDateTime(o.criadoEm)) + ' · ' + escapeHtml(formatPhone(o.whats)) + '</div>' +
        (textoVeiculo(o) ? '<div class="meta">' + escapeHtml(textoVeiculo(o)) + '</div>' : '') +
        '<div class="resumo">' + escapeHtml(o.itens.map(function (i) { return i.desc; }).join(' · ')) + '</div>';
      el.addEventListener('click', function () { abrirDoHistorico(o); });
      wrap.appendChild(el);
    });
  }

  $('h-busca').addEventListener('input', renderHistorico);

  function abrirDoHistorico(o) {
    var body = $('enviar-body');
    $('modal-enviar').querySelector('h2').textContent = 'Orçamento ' + o.numero;
    body.innerHTML =
      '<div class="pdf-preview"><div class="pdf-ico">PDF</div><div>' +
        '<div class="pdf-name">' + escapeHtml(o.nome) + '</div>' +
        '<div class="pdf-meta">' + escapeHtml(formatPhone(o.whats)) + ' · ' + escapeHtml(formatDateTime(o.criadoEm)) + ' · <b>' + money.format(o.total) + '</b></div>' +
      '</div></div>' +
      '<div class="btn-row">' +
        '<button class="btn" id="h-reenviar" type="button">Reenviar (gerar o PDF de novo)</button>' +
        '<button class="btn secondary" id="h-duplicar" type="button">Usar como base para um novo</button>' +
        '<button class="btn secondary" id="h-excluir" type="button" style="color:var(--danger)">Excluir do histórico</button>' +
      '</div><div id="env-status"></div>';
    $('h-reenviar').addEventListener('click', function () {
      setStatus($('env-status'), 'Gerando o PDF...', 'info');
      gerarPdf(o).then(function (blob) {
        $('modal-enviar').querySelector('h2').textContent = 'Orçamento pronto';
        abrirEnvio(o, blob);
      }).catch(function (err) {
        setStatus($('env-status'), 'Erro ao gerar o PDF: ' + err.message, 'err');
      });
    });
    $('h-duplicar').addEventListener('click', function () {
      var base = novoRascunho();
      ['local', 'categoria', 'veiculo', 'nome', 'whats', 'endereco', 'referencia', 'itens', 'desconto', 'pagamento', 'prazo', 'obs'].forEach(function (k) {
        base[k] = JSON.parse(JSON.stringify(o[k] == null ? base[k] : o[k]));
      });
      var emEdicao = loadJson(KEY_DRAFT, null);
      var temConteudo = emEdicao && (String(emEdicao.nome || '').trim() || (emEdicao.itens || []).length);
      if (temConteudo && !confirm('Isto substitui o orçamento que está em edição. Continuar?')) return;
      saveJson(KEY_DRAFT, base);
      closeModal($('modal-enviar'));
      location.hash = 'orcamento';
    });
    $('h-excluir').addEventListener('click', function () {
      if (!confirm('Excluir o orçamento de ' + o.nome + ' do histórico deste aparelho?')) return;
      saveJson(KEY_HIST, loadJson(KEY_HIST, []).filter(function (x) { return x.id !== o.id; }));
      closeModal($('modal-enviar'));
      renderHistorico();
    });
    openModal($('modal-enviar'));
  }

  // ===== Modais =====
  function openModal(m) { m.classList.add('open'); }
  function closeModal(m) {
    m.classList.remove('open');
    if (m.id === 'modal-enviar') m.querySelector('h2').textContent = 'Orçamento pronto';
  }
  document.querySelectorAll('[data-close]').forEach(function (btn) {
    btn.addEventListener('click', function () { closeModal(btn.closest('.modal-backdrop')); });
  });
  document.querySelectorAll('.modal-backdrop').forEach(function (m) {
    m.addEventListener('click', function (e) { if (e.target === m) closeModal(m); });
  });

  // ===== Início =====
  window.addEventListener('hashchange', route);
  route();

  if ('serviceWorker' in navigator) {
    window.addEventListener('load', function () {
      navigator.serviceWorker.register('sw.js').catch(function () {});
    });
  }
})();
