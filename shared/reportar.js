/**
 * Chaveiro Timóteo — botão "Reportar", discreto, no fim de toda tela.
 *
 * A pessoa escolhe a função (Tabela de preços, Socorros, Orçamento...) e
 * escreve o que faltou ou o que deu errado ("não achei o valor da cópia do
 * canivete do Onix 2020", "erro ao registrar: ..."). O relato vai para a aba
 * "Reportes" da planilha dos socorros (mesmo Apps Script), com data, página
 * e quem mandou. Sem internet ou se a planilha falhar, oferece mandar o
 * mesmo texto pelo WhatsApp da loja.
 *
 * Basta incluir em qualquer página:
 *   <script src="../shared/reportar.js" data-funcao="Tabela de preços"></script>
 * Atributos opcionais: data-funcao (função já marcada), data-depois
 * (seletor: o botão entra logo depois desse elemento), data-espaco="1"
 * (deixa espaço embaixo para a barra fixa do app da moto).
 */
(function () {
  'use strict';

  var API_URL = 'https://script.google.com/macros/s/AKfycbwlZUq4YClqfq9UeHXB8qPLe058FpEVZyD1yrZNpZ_ge937eo42yXoVOGZ4jBn9Bwvx/exec';
  var WHATS_LOJA = '5519981262585';
  var FUNCOES = ['Orçamento', 'Tabela de preços', 'Serviços', 'Socorros', 'Frota (moto)', 'Técnico', 'Recibo', 'Outro'];

  var script = document.currentScript;
  var cfg = {
    funcao: script && script.getAttribute('data-funcao') || '',
    depois: script && script.getAttribute('data-depois') || '',
    espaco: script && script.getAttribute('data-espaco') === '1',
  };

  function el(tag, attrs, html) {
    var e = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) { e.setAttribute(k, attrs[k]); });
    if (html != null) e.innerHTML = html;
    return e;
  }

  // Função já marcada conforme a página aberta.
  function funcaoDaPagina() {
    if (typeof cfg.funcao === 'function') return cfg.funcao();
    var p = location.pathname, h = location.hash;
    if (/\/socorro\//.test(p)) return /livro=comercial/.test(location.search) ? 'Serviços' : 'Socorros';
    if (/\/moto\//.test(p)) return 'Frota (moto)';
    if (/\/tabelachaveirotimoteo\//.test(p)) return 'Tabela de preços';
    if (/orcamento/.test(h)) return 'Orçamento';
    if (/tecnico/.test(h)) return 'Técnico';
    if (/recibo/.test(h)) return 'Recibo';
    return cfg.funcao || '';
  }

  // Quem está usando, quando o aparelho já sabe (sem pedir nada a mais).
  function quem() {
    try {
      return localStorage.getItem('reportar.nome') || localStorage.getItem('moto.tecnico') || '';
    } catch (e) { return ''; }
  }
  function sessao() {
    try { return localStorage.getItem('socorro-sessao') || ''; } catch (e) { return ''; }
  }

  function montar() {
    if (document.getElementById('rep-backdrop')) return;

    var rodape = el('div', { class: 'reportar-rodape' + (cfg.espaco ? ' com-espaco' : '') },
      '<button type="button" class="reportar-link" id="rep-abrir">' +
        '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 21V4"/><path d="M4 4h12l-2 4 2 4H4"/></svg>' +
        'Reportar' +
      '</button>');
    var alvo = cfg.depois && document.querySelector(cfg.depois);
    if (alvo && alvo.parentNode) alvo.parentNode.insertBefore(rodape, alvo.nextSibling);
    else document.body.appendChild(rodape);

    var modal = el('div', { class: 'rep-backdrop', id: 'rep-backdrop', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'rep-titulo' },
      '<div class="rep-modal">' +
        '<div class="rep-head"><h2 id="rep-titulo">Reportar</h2><button type="button" class="rep-fechar" aria-label="Fechar">&times;</button></div>' +
        '<div class="rep-body">' +
          '<p class="rep-dica">Faltou alguma informação ou deu algum erro? Conte aqui: chega direto para o responsável.</p>' +
          '<div class="rep-rotulo">Em qual função?</div>' +
          '<div class="rep-funcoes">' + FUNCOES.map(function (f) { return '<button type="button" data-f="' + f + '">' + f + '</button>'; }).join('') + '</div>' +
          '<label class="rep-rotulo" for="rep-texto">O que aconteceu?</label>' +
          '<textarea id="rep-texto" rows="4" maxlength="2000" placeholder="Ex.: não achei o valor da cópia do canivete do Onix 2020"></textarea>' +
          '<label class="rep-rotulo" for="rep-nome">Seu nome</label>' +
          '<input id="rep-nome" type="text" maxlength="60" autocomplete="name" autocapitalize="words" placeholder="Para saber com quem falar">' +
          '<div id="rep-status"></div>' +
          '<button type="button" class="btn" id="rep-enviar">Enviar relato</button>' +
        '</div>' +
      '</div>');
    document.body.appendChild(modal);

    var funcao = '';
    var funcoesEl = modal.querySelector('.rep-funcoes');
    var texto = modal.querySelector('#rep-texto');
    var nome = modal.querySelector('#rep-nome');
    var status = modal.querySelector('#rep-status');
    var enviar = modal.querySelector('#rep-enviar');

    function marcar(f) {
      funcao = f;
      Array.prototype.forEach.call(funcoesEl.children, function (b) { b.classList.toggle('active', b.dataset.f === f); });
    }
    function msg(t, tipo, html) {
      status.innerHTML = t ? '<div class="status ' + tipo + '">' + (html ? t : t.replace(/</g, '&lt;')) + '</div>' : '';
    }
    function abrir() {
      marcar(funcaoDaPagina());
      nome.value = quem();
      msg('');
      enviar.disabled = false;
      modal.classList.add('open');
      setTimeout(function () { texto.focus(); }, 60);
    }
    function fechar() { modal.classList.remove('open'); }

    rodape.querySelector('#rep-abrir').addEventListener('click', abrir);
    modal.querySelector('.rep-fechar').addEventListener('click', fechar);
    modal.addEventListener('click', function (e) { if (e.target === modal) fechar(); });
    funcoesEl.addEventListener('click', function (e) {
      var b = e.target.closest('button');
      if (b) marcar(b.dataset.f);
    });

    enviar.addEventListener('click', function () {
      var relato = texto.value.trim();
      if (!funcao) return msg('Escolha em qual função foi.', 'err');
      if (relato.length < 4) return msg('Escreva o que aconteceu.', 'err');
      try { if (nome.value.trim()) localStorage.setItem('reportar.nome', nome.value.trim()); } catch (e) { /* modo privado */ }

      var dados = {
        action: 'reportar',
        sessao: sessao() || undefined,
        reporte: {
          funcao: funcao,
          relato: relato,
          nome: nome.value.trim(),
          pagina: location.pathname + location.search + location.hash,
          aparelho: navigator.userAgent.slice(0, 160),
        },
      };
      enviar.disabled = true;
      msg('Enviando...', 'info');
      fetch(API_URL, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(dados) })
        .then(function (r) { return r.json(); })
        .then(function (j) {
          if (!j.ok) throw new Error(j.error || 'erro');
          texto.value = '';
          msg('Recebido, obrigado! Vamos verificar.', 'ok');
          setTimeout(fechar, 1400);
        })
        .catch(function () {
          // Plano B: o mesmo relato pelo WhatsApp da loja.
          var t = 'Reportar — ' + funcao + '\n' + relato + (nome.value.trim() ? '\n(' + nome.value.trim() + ')' : '');
          var link = 'https://wa.me/' + WHATS_LOJA + '?text=' + encodeURIComponent(t);
          msg('Não consegui enviar para a planilha (sem internet?). <a href="' + link + '" target="_blank" rel="noopener" style="color:inherit;font-weight:800">Mandar pelo WhatsApp</a>', 'err', true);
        })
        .then(function () { enviar.disabled = false; });
    });
  }

  window.Reportar = {
    // Permite ao app trocar a função marcada (ex.: Central muda de tela).
    definirFuncao: function (f) { cfg.funcao = f; },
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', montar);
  else montar();
})();
