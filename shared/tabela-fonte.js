/**
 * Chaveiro Timóteo — de onde vem a tabela de preços.
 *
 * Usado pelo app da Tabela e pela busca do orçamento na Central.
 *
 * Ordem:
 *  1. A PLANILHA, ao vivo (PLANILHA_URL, um Apps Script ligado à planilha de
 *     preços: ver tabelachaveirotimoteo/apps-script/README.md). Mudou um
 *     valor na planilha, o app mostra na próxima abertura, sem publicar nada.
 *  2. O arquivo data.json do site (o que o admin.html publica). É o
 *     caminho de sempre e fica como reserva se a planilha não responder.
 *  3. A última tabela que este aparelho recebeu (sem internet).
 *
 *   TabelaFonte.carregar().then(function (r) { r.dados; r.origem; })
 *   origem: 'planilha' | 'site' | 'aparelho'
 */
(function () {
  'use strict';

  // Cole aqui a URL /exec da implantação do Apps Script da planilha de
  // preços. Vazio = usa só o data.json do site, como antes.
  var PLANILHA_URL = 'https://script.google.com/macros/s/AKfycbwd5r1RRPL_UT0Nz9Q2l93Ln3Kw7zcQdBSbwEdxLhmoYXe0IM7fKwqWTn32N53L5gEZ/exec';

  var CHAVE_CACHE = 'tabela-precos-cache';
  var base = (document.currentScript && document.currentScript.src) || location.href;
  var DATA_JSON = new URL('../tabelachaveirotimoteo/data.json', base).href;

  function valida(d) {
    return d && Array.isArray(d.categories) && d.categories.length > 0;
  }

  function guardar(dados, origem) {
    try { localStorage.setItem(CHAVE_CACHE, JSON.stringify({ dados: dados, origem: origem, em: Date.now() })); } catch (e) { /* cheio ou modo privado */ }
  }

  function comTempo(promessa, ms) {
    return new Promise(function (ok, falha) {
      var t = setTimeout(function () { falha(new Error('tempo esgotado')); }, ms);
      promessa.then(function (v) { clearTimeout(t); ok(v); }, function (e) { clearTimeout(t); falha(e); });
    });
  }

  function daPlanilha() {
    if (!PLANILHA_URL) return Promise.reject(new Error('sem planilha'));
    return comTempo(fetch(PLANILHA_URL + (PLANILHA_URL.indexOf('?') < 0 ? '?' : '&') + 't=' + Date.now(), { cache: 'no-store' }), 15000)
      .then(function (r) { return r.json(); })
      .then(function (j) {
        var d = j && j.ok ? j.data : null;
        if (!valida(d)) throw new Error((j && j.error) || 'planilha vazia');
        return d;
      });
  }

  function doSite() {
    return comTempo(fetch(DATA_JSON + '?ts=' + Date.now(), { cache: 'no-store' }), 15000)
      .then(function (r) {
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return r.json();
      })
      .then(function (d) {
        if (!valida(d)) throw new Error('data.json vazio');
        return d;
      });
  }

  var emAndamento = null;

  function carregar() {
    if (emAndamento) return emAndamento;
    emAndamento = daPlanilha()
      .then(function (d) { guardar(d, 'planilha'); return { dados: d, origem: 'planilha' }; })
      .catch(function () {
        return doSite().then(function (d) { guardar(d, 'site'); return { dados: d, origem: 'site' }; });
      })
      .catch(function (err) {
        var salvo = ultimaSalva();
        if (salvo) return { dados: salvo.dados, origem: 'aparelho', em: salvo.em };
        throw err;
      })
      .then(function (r) { emAndamento = null; return r; }, function (e) { emAndamento = null; throw e; });
    return emAndamento;
  }

  function ultimaSalva() {
    try {
      var s = JSON.parse(localStorage.getItem(CHAVE_CACHE));
      return s && valida(s.dados) ? s : null;
    } catch (e) { return null; }
  }

  window.TabelaFonte = {
    carregar: carregar,
    ultimaSalva: ultimaSalva,
    usaPlanilha: function () { return !!PLANILHA_URL; },
  };
})();
