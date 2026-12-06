/**
 * Central — tela Técnico: tabelas e guias técnicos das máquinas
 * (KD, VVDi, Tank 2M2, KM100 Autel, Guias...).
 *
 * Os dados vêm da planilha "Técnico" por um Apps Script
 * (ver tecnico/apps-script/README.md). Cada aba da planilha vira uma aba
 * aqui; a 1ª linha é o cabeçalho. Sem internet, mostra a última versão
 * salva no aparelho.
 *
 *   Tecnico.abrir()  — chamado pela navegação ao entrar em #tecnico
 */
(function () {
  'use strict';

  // Cole aqui a URL /exec da implantação do Apps Script da planilha Técnico.
  var TECNICO_URL = '';

  var CHAVE_CACHE = 'tecnico-cache';
  var LIMITE = 200; // cartões por vez, para não pesar no celular

  var $ = function (id) { return document.getElementById(id); };
  var dados = null;      // { abas: [...], em: timestamp, origem }
  var abaAtual = 0;
  var carregando = false;

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function norm(s) {
    return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  }
  function hora(ts) {
    var d = new Date(ts);
    return d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' }) + ' ' +
      d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  }

  function valida(abas) { return Array.isArray(abas); }

  function lerCache() {
    try {
      var c = JSON.parse(localStorage.getItem(CHAVE_CACHE) || 'null');
      return c && valida(c.abas) ? c : null;
    } catch (e) { return null; }
  }
  function salvarCache(abas) {
    try { localStorage.setItem(CHAVE_CACHE, JSON.stringify({ abas: abas, em: Date.now() })); } catch (e) { /* cheio */ }
  }

  function buscarPlanilha() {
    return new Promise(function (ok, falha) {
      var t = setTimeout(function () { falha(new Error('tempo esgotado')); }, 15000);
      fetch(TECNICO_URL + (TECNICO_URL.indexOf('?') < 0 ? '?' : '&') + 't=' + Date.now(), { cache: 'no-store' })
        .then(function (r) { return r.json(); })
        .then(function (j) {
          clearTimeout(t);
          if (!j || !j.ok || !valida(j.abas)) throw new Error((j && j.error) || 'resposta inválida');
          ok(j.abas);
        })
        .catch(function (e) { clearTimeout(t); falha(e); });
    });
  }

  function status(txt, erro) {
    var el = $('tec-status');
    el.textContent = txt;
    el.classList.toggle('erro', !!erro);
  }

  function carregar() {
    if (!TECNICO_URL) {
      dados = null;
      render();
      status('');
      return;
    }
    var cache = lerCache();
    if (cache && !dados) { dados = { abas: cache.abas, em: cache.em, origem: 'aparelho' }; render(); }
    if (carregando) return;
    carregando = true;
    status(dados ? 'Atualizando…' : 'Carregando da planilha…');
    buscarPlanilha().then(function (abas) {
      salvarCache(abas);
      dados = { abas: abas, em: Date.now(), origem: 'planilha' };
      if (abaAtual >= abas.length) abaAtual = 0;
      render();
      status('Direto da planilha · ' + new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }));
    }).catch(function () {
      if (dados) status('Sem conexão com a planilha · versão salva em ' + hora(dados.em), true);
      else { render(); status('Não foi possível carregar a planilha. Confira a internet e tente de novo.', true); }
    }).then(function () { carregando = false; });
  }

  function linkOuTexto(v) {
    if (/^https?:\/\/\S+$/i.test(v)) {
      return '<a class="tec-link" href="' + esc(v) + '" target="_blank" rel="noopener">Abrir ›</a>';
    }
    return esc(v).replace(/\n/g, '<br>');
  }

  function cartao(aba, linha, mostrarAba) {
    var titulo = '';
    var tituloIdx = -1;
    for (var i = 0; i < linha.length; i++) {
      if (linha[i] && !/^https?:\/\//i.test(linha[i])) { titulo = linha[i]; tituloIdx = i; break; }
    }
    var campos = '';
    aba.colunas.forEach(function (col, i) {
      if (i === tituloIdx || !linha[i]) return;
      campos += '<div class="tec-campo"><dt>' + esc(col || '—') + '</dt><dd>' + linkOuTexto(linha[i]) + '</dd></div>';
    });
    return '<article class="tec-card">' +
      (mostrarAba ? '<span class="tec-tag">' + esc(aba.nome) + '</span>' : '') +
      '<h3 class="tec-titulo">' + esc(titulo || '(sem título)') + '</h3>' +
      (campos ? '<dl class="tec-campos">' + campos + '</dl>' : '') +
      '</article>';
  }

  function render() {
    var abasEl = $('tec-abas'), lista = $('tec-lista');
    if (!TECNICO_URL || !dados) {
      abasEl.innerHTML = '';
      lista.innerHTML = !TECNICO_URL
        ? '<div class="tec-vazio"><strong>Planilha ainda não ligada.</strong><br>Crie a planilha "Técnico" com o Apps Script (passo a passo em <code>tecnico/apps-script/README.md</code>) e mande a URL para ligar aqui.</div>'
        : '<div class="tec-vazio">Carregando…</div>';
      return;
    }
    var abas = dados.abas;
    if (!abas.length) {
      abasEl.innerHTML = '';
      lista.innerHTML = '<div class="tec-vazio">A planilha não tem abas visíveis ainda.</div>';
      return;
    }
    var q = norm($('tec-busca').value.trim());
    abasEl.innerHTML = abas.map(function (a, i) {
      return '<button type="button" role="tab" class="tec-aba' + (i === abaAtual && !q ? ' active' : '') + '" data-i="' + i + '">' +
        esc(a.nome) + '<small>' + a.linhas.length + '</small></button>';
    }).join('');

    var html = '', total = 0, mostrados = 0;
    if (q) {
      // Buscando: procura em todas as abas, com o nome da aba no cartão.
      var termos = q.split(/\s+/);
      abas.forEach(function (a) {
        a.linhas.forEach(function (l) {
          var alvo = norm(l.join(' ') + ' ' + a.nome);
          for (var k = 0; k < termos.length; k++) if (alvo.indexOf(termos[k]) < 0) return;
          total++;
          if (mostrados < LIMITE) { html += cartao(a, l, true); mostrados++; }
        });
      });
      lista.innerHTML = total
        ? '<p class="tec-conta">' + total + ' resultado' + (total > 1 ? 's' : '') + (total > LIMITE ? ' · mostrando ' + LIMITE + ', refine a busca' : '') + '</p>' + html
        : '<div class="tec-vazio">Nada encontrado para “' + esc($('tec-busca').value.trim()) + '”.</div>';
      return;
    }
    var aba = abas[abaAtual];
    aba.linhas.forEach(function (l) { total++; if (mostrados < LIMITE) { html += cartao(aba, l, false); mostrados++; } });
    lista.innerHTML = total
      ? (total > LIMITE ? '<p class="tec-conta">' + total + ' linhas · mostrando ' + LIMITE + ', use a busca</p>' : '') + html
      : '<div class="tec-vazio">Nenhuma linha em “' + esc(aba.nome) + '” ainda. Preencha na planilha.</div>';
  }

  document.addEventListener('DOMContentLoaded', function () {
    $('tec-abas').addEventListener('click', function (e) {
      var b = e.target.closest('.tec-aba');
      if (!b) return;
      abaAtual = Number(b.dataset.i) || 0;
      $('tec-busca').value = '';
      render();
      window.scrollTo(0, 0);
    });
    var timer;
    $('tec-busca').addEventListener('input', function () {
      clearTimeout(timer);
      timer = setTimeout(render, 120);
    });
  });

  window.Tecnico = { abrir: carregar };
})();
