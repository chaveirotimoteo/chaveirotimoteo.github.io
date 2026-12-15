(function () {
  // ===== CONFIGURAÇÃO =====
  // Os dois valores abaixo são públicos por natureza (não são segredos):
  // quem autoriza de fato é o Apps Script, conferindo o login com o Google
  // e procurando o e-mail na aba "Usuarios" da planilha.
  const CONFIG = {
    API_URL: 'https://script.google.com/macros/s/AKfycbwlZUq4YClqfq9UeHXB8qPLe058FpEVZyD1yrZNpZ_ge937eo42yXoVOGZ4jBn9Bwvx/exec',
    // Client ID criado no Google Cloud Console (ver apps-script/README.md).
    // Precisa ser idêntico ao CLIENT_ID do Code.gs.
    GOOGLE_CLIENT_ID: '725408565457-tva4ijg1dvu1mdfb0tcvj0d87fml43k2.apps.googleusercontent.com',
  };

  // O mesmo app atende dois "livros": os socorros (fora do horário) e os
  // serviços do horário comercial (?livro=comercial). Mesma equipe, mesmo
  // login e mesma planilha, cada livro na sua aba.
  const LIVRO = new URLSearchParams(location.search).get('livro') === 'comercial' ? 'comercial' : 'socorro';
  const TEXTOS = {
    socorro: {
      titulo: 'Controle de Socorro',
      cabecalho: 'Socorros',
      tagline: 'Fora do horário comercial',
      pagina: 'Chaveiro Timóteo — Controle de Socorro',
      novo: 'Novo atendimento',
    },
    comercial: {
      titulo: 'Serviços',
      cabecalho: 'Serviços',
      tagline: 'Horário comercial',
      pagina: 'Chaveiro Timóteo — Serviços (horário comercial)',
      novo: 'Novo serviço',
    },
  }[LIVRO];
  document.title = TEXTOS.pagina;
  document.getElementById('login-title').textContent = TEXTOS.titulo;
  document.getElementById('tagline').textContent = TEXTOS.tagline;
  document.getElementById('app-title').textContent = TEXTOS.cabecalho;
  document.getElementById('new-title').textContent = TEXTOS.novo;
  document.getElementById('detail-title').textContent = LIVRO === 'comercial' ? 'Serviço' : 'Atendimento';
  document.getElementById('f-submit').textContent = LIVRO === 'comercial' ? 'Registrar serviço' : 'Registrar atendimento';

  const STATUS_LIST = ['Pendente', 'Devedor', 'Finalizado'];
  // Opções fechadas (iguais às do Code.gs): o registro sai sempre escrito
  // do mesmo jeito, o que permite somar por forma de pagamento depois.
  const FORMAS_PAGAMENTO = ['Pix', 'Dinheiro', 'Débito', 'Crédito 1x', 'Crédito 2x', 'Crédito 3x', 'Boleto'];
  const STATUS_CLASS = { Pendente: 'badge-pendente', Devedor: 'badge-devedor', Finalizado: 'badge-finalizado' };
  const money = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });

  const loginScreen = document.getElementById('login-screen');
  const loginStatus = document.getElementById('login-status');
  const gsiButton = document.getElementById('gsi-button');
  const appEl = document.getElementById('app');

  const mainEl = document.getElementById('main');
  const tabsEl = document.getElementById('tabs');
  const fabNew = document.getElementById('fab-new');
  const userChip = document.getElementById('user-chip');

  const modalNew = document.getElementById('modal-new');
  const modalDetail = document.getElementById('modal-detail');
  const modalAccount = document.getElementById('modal-account');
  const modalFinalizar = document.getElementById('modal-finalizar');
  const detailBody = document.getElementById('detail-body');
  const accountBody = document.getElementById('account-body');

  const fCategoria = document.getElementById('f-categoria');
  const fVeiculoEl = document.getElementById('f-veiculo');
  const fLocal = document.getElementById('f-local');
  const fCliente = document.getElementById('f-cliente');
  const fTelefone = document.getElementById('f-telefone');
  const fEndereco = document.getElementById('f-endereco');
  const fDescricao = document.getElementById('f-descricao');
  const fValor = document.getElementById('f-valor');
  const fPrevisao = document.getElementById('f-previsao');
  const fFotos = document.getElementById('f-fotos');
  const fFotosLabel = document.getElementById('f-fotos-label');
  const fSubmit = document.getElementById('f-submit');
  const newStatus = document.getElementById('new-status');

  let idToken = null;
  let currentUser = null;
  let items = [];
  // Quantos finalizados antigos o servidor deixou de fora, e se o usuário
  // pediu para ver o histórico completo.
  let ocultos = 0;
  let verHistorico = false;
  let activeTab = 'Todos';
  let categoriaValue = 'Automotivo';
  // Socorro costuma ser na rua; serviço do horário comercial, no balcão.
  const LOCAL_PADRAO = LIVRO === 'comercial' ? 'Interno' : 'Externo';
  let localValue = LOCAL_PADRAO;
  let veiculo = null;
  let lerPagamentoNovo = null;

  // ===== Utilidades =====
  function setStatusMsg(el, msg, kind) {
    if (!el) return;
    el.innerHTML = msg ? '<div class="status ' + kind + '">' + escapeHtml(msg) + '</div>' : '';
  }

  function escapeHtml(str) {
    return (str || '').toString().replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  function formatDateTime(v) {
    if (!v) return '';
    const d = new Date(v);
    if (isNaN(d.getTime())) return String(v);
    return d.toLocaleDateString('pt-BR') + ' às ' + d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  }

  // ===== Forma de pagamento e NF-e =====
  // O mesmo bloco aparece no cadastro, ao finalizar e na correção do admin.
  function pagamentoHtml(id, v) {
    v = v || {};
    return `
      <div class="field">
        <label>Forma de pagamento</label>
        <div class="chip-grid" id="${id}-forma">
          ${FORMAS_PAGAMENTO.map((f) => `<button type="button" data-value="${f}" class="${f === v.formaPagamento ? 'active' : ''}">${f}</button>`).join('')}
        </div>
      </div>
      <div class="field">
        <label>Nota fiscal (NF-e)</label>
        <div class="segmented" id="${id}-nfe">
          ${['Não', 'Sim'].map((o) => `<button type="button" data-value="${o}" class="${o === v.nfe ? 'active' : ''}">${o}</button>`).join('')}
        </div>
      </div>
      <div class="field" id="${id}-cnpj-wrap" ${v.nfe === 'Sim' ? '' : 'hidden'}>
        <label for="${id}-cnpj">CNPJ (ou CPF) para a nota</label>
        <input type="text" id="${id}-cnpj" inputmode="numeric" autocomplete="off" placeholder="00.000.000/0000-00" value="${escapeHtml(v.cnpjNfe || '')}">
        <p class="hint">Se não tiver agora, pode deixar em branco e completar depois.</p>
      </div>`;
  }

  function formatarDocumento(valor) {
    const d = String(valor || '').replace(/\D/g, '');
    if (d.length === 14) return d.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5');
    if (d.length === 11) return d.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, '$1.$2.$3-$4');
    return String(valor || '').trim();
  }

  // Liga os botões do bloco e devolve uma função que lê os valores.
  // Tocar de novo na opção marcada desmarca (fica "não informado").
  function bindPagamento(id) {
    const forma = document.getElementById(id + '-forma');
    const nfe = document.getElementById(id + '-nfe');
    const cnpjWrap = document.getElementById(id + '-cnpj-wrap');
    const cnpj = document.getElementById(id + '-cnpj');
    const ativo = (el) => { const b = el.querySelector('button.active'); return b ? b.dataset.value : ''; };
    function toggle(container, onChange) {
      container.addEventListener('click', (e) => {
        const btn = e.target.closest('button');
        if (!btn) return;
        const marcar = !btn.classList.contains('active');
        container.querySelectorAll('button').forEach((b) => b.classList.remove('active'));
        if (marcar) btn.classList.add('active');
        if (onChange) onChange();
      });
    }
    toggle(forma);
    toggle(nfe, () => { cnpjWrap.hidden = ativo(nfe) !== 'Sim'; });
    cnpj.addEventListener('blur', () => { cnpj.value = formatarDocumento(cnpj.value); });
    return () => ({
      formaPagamento: ativo(forma),
      nfe: ativo(nfe),
      cnpjNfe: ativo(nfe) === 'Sim' ? formatarDocumento(cnpj.value) : '',
    });
  }

  function textoNfe(item) {
    if (item.nfe === 'Sim') return 'Sim' + (item.cnpjNfe ? ' · ' + item.cnpjNfe : ' · CNPJ não informado');
    return item.nfe || '';
  }

  // ===== Login com Google =====
  // Login que fica no celular: no primeiro acesso a pessoa entra com o
  // Google; o Apps Script devolve uma SESSÃO longa, guardada aqui
  // (localStorage), que vale para Socorros e Serviços e dura enquanto o
  // celular for usado (vence após 1 ano parado). Tirar a pessoa da lista de
  // acesso corta na hora, e "Sair desta conta" apaga a sessão.
  //
  // Reserva para o Apps Script antigo (sem sessão): o crachá do Google
  // (~1 hora) fica só enquanto o app estiver aberto (sessionStorage).
  const CHAVE_LOGIN = 'socorro-sessao';
  const CHAVE_SESSAO = 'socorro-crachá';
  // Quem entrou e a última lista de cada livro: com isso o app abre direto
  // na lista, sem tela de "Verificando acesso", e confere por trás.
  const CHAVE_USUARIO = 'socorro-usuario';
  const CHAVE_LISTA = 'socorro-lista-' + LIVRO;
  const CHAVES_LISTAS = ['socorro-lista-socorro', 'socorro-lista-comercial'];
  let sessao = null;
  try { sessao = localStorage.getItem(CHAVE_LOGIN); } catch (e) { sessao = null; }

  function guardarSessao(valor) {
    sessao = valor;
    try { localStorage.setItem(CHAVE_LOGIN, valor); } catch (e) { /* modo privado: só na memória */ }
  }

  function guardarCracha(token) {
    try { sessionStorage.setItem(CHAVE_SESSAO, token); } catch (e) { /* modo privado: só na memória */ }
  }

  function lerGuardado(chave) {
    try { const v = localStorage.getItem(chave); return v ? JSON.parse(v) : null; } catch (e) { return null; }
  }
  function guardar(chave, valor) {
    try { localStorage.setItem(chave, JSON.stringify(valor)); } catch (e) { /* cheio ou modo privado */ }
  }

  // Ao sair (ou perder o acesso) apaga também o usuário e as listas
  // guardadas: os dados dos clientes não ficam no celular.
  function esquecerCracha() {
    sessao = null;
    try { localStorage.removeItem(CHAVE_LOGIN); } catch (e) { /* nada a fazer */ }
    try { localStorage.removeItem(CHAVE_USUARIO); } catch (e) { /* nada a fazer */ }
    CHAVES_LISTAS.forEach((k) => { try { localStorage.removeItem(k); } catch (e) { /* nada a fazer */ } });
    try { sessionStorage.removeItem(CHAVE_SESSAO); } catch (e) { /* nada a fazer */ }
  }

  // Lê o crachá guardado se ainda faltar pelo menos 1 minuto para expirar.
  function crachaGuardado() {
    let token = null;
    try { token = sessionStorage.getItem(CHAVE_SESSAO); } catch (e) { return null; }
    if (!token) return null;
    try {
      const b64 = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
      const dados = JSON.parse(atob(b64 + '==='.slice((b64.length + 3) % 4)));
      if (Number(dados.exp) * 1000 > Date.now() + 60000) return token;
    } catch (e) { /* token ilegível: descarta */ }
    try { sessionStorage.removeItem(CHAVE_SESSAO); } catch (e) { /* nada a fazer */ }
    return null;
  }

  function onCredential(response) {
    idToken = response.credential;
    guardarCracha(idToken);
    startSession();
  }

  function initGoogleLogin() {
    if (CONFIG.GOOGLE_CLIENT_ID.indexOf('COLE_AQUI') === 0) {
      setStatusMsg(loginStatus, 'O login com Google ainda não foi configurado. Veja apps-script/README.md.', 'err');
      return;
    }
    if (!window.google || !google.accounts || !google.accounts.id) {
      setStatusMsg(loginStatus, 'Não foi possível carregar o login do Google. Verifique sua conexão.', 'err');
      return;
    }
    google.accounts.id.initialize({
      client_id: CONFIG.GOOGLE_CLIENT_ID,
      callback: onCredential,
    });
    google.accounts.id.renderButton(gsiButton, {
      theme: 'filled_black',
      size: 'large',
      shape: 'pill',
      text: 'signin_with',
      locale: 'pt-BR',
      width: 260,
    });
    // Não usamos o "One Tap" (auto_select + prompt): em navegadores móveis
    // e com bloqueio de cookies de terceiros ele costuma falhar de forma
    // confusa (inclusive com erro de origem) mesmo com tudo configurado
    // certo. O botão explícito é mais lento em um toque, mas muito mais
    // confiável entre aparelhos.
  }

  function waitForGoogle(tries) {
    if (window.google && google.accounts && google.accounts.id) return initGoogleLogin();
    if (tries <= 0) {
      setStatusMsg(loginStatus, 'Não foi possível carregar o login do Google. Verifique sua conexão.', 'err');
      return;
    }
    setTimeout(() => waitForGoogle(tries - 1), 300);
  }

  // manterCracha: numa falha de rede o crachá continua guardado, para a
  // próxima tentativa não exigir login de novo.
  function showLogin(message, manterCracha) {
    idToken = manterCracha ? idToken : null;
    if (!manterCracha) esquecerCracha();
    currentUser = null;
    appEl.hidden = true;
    document.documentElement.classList.remove('ja-entrou');
    loginScreen.style.display = 'flex';
    if (message) setStatusMsg(loginStatus, message, 'err');
  }

  function logout() {
    // Avisa o Apps Script para apagar a sessão deste celular (sem esperar).
    if (sessao) api('logout', {}).catch(() => {});
    if (window.google && google.accounts && google.accounts.id) {
      google.accounts.id.disableAutoSelect();
    }
    closeModal(modalAccount);
    showLogin('Você saiu da sua conta.');
  }

  async function startSession() {
    setStatusMsg(loginStatus, 'Verificando acesso...', 'info');
    try {
      const res = await api('session', {});
      // Backend antigo não conhece o livro comercial e gravaria tudo na aba
      // dos socorros. Melhor parar aqui do que misturar os registros.
      if (LIVRO !== 'socorro' && !(res.livros || []).includes(LIVRO)) {
        throw new Error('O Apps Script ainda está na versão antiga, sem a aba de serviços do horário comercial. Atualize o Code.gs e publique uma nova versão (veja socorro/apps-script/README.md).');
      }
      currentUser = res.user;
      guardar(CHAVE_USUARIO, res.user);
      if (res.sessao) {
        // Daqui pra frente usa a sessão longa; o crachá do Google não é mais preciso.
        guardarSessao(res.sessao);
        idToken = null;
        try { sessionStorage.removeItem(CHAVE_SESSAO); } catch (e) { /* nada a fazer */ }
      }
      loginScreen.style.display = 'none';
      appEl.hidden = false;
      setStatusMsg(loginStatus, '', '');
      renderUserChip();
      await loadItems();
    } catch (err) {
      showLogin(err.message, !err.authFailed);
    }
  }

  // ===== API =====
  async function api(action, payload) {
    if (!CONFIG.API_URL || CONFIG.API_URL.indexOf('COLE_AQUI') === 0) {
      throw new Error('O app ainda não foi conectado à planilha.');
    }
    const credencial = sessao ? { sessao } : { idToken };
    const body = Object.assign({ action, livro: LIVRO }, credencial, payload);
    const res = await fetch(CONFIG.API_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(body),
    });
    const json = await res.json();
    if (!json.ok) {
      const err = new Error(json.error || 'Erro desconhecido.');
      err.authFailed = !!json.authFailed;
      throw err;
    }
    return json;
  }

  // Erro de sessão em qualquer ponto do app devolve a pessoa para o login.
  function handleApiError(err, el) {
    if (err.authFailed) {
      showLogin(err.message);
      return;
    }
    setStatusMsg(el, err.message, 'err');
  }

  function fileToBase64(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result.split(',')[1]);
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
  }

  async function filesToPayload(fileList) {
    const files = Array.from(fileList || []);
    return Promise.all(files.map(async (f) => ({ name: f.name, mimeType: f.type, base64: await fileToBase64(f) })));
  }

  // ===== Lista de atendimentos =====
  // temLista: já há uma lista na tela (a guardada no celular). Aí a
  // atualização acontece por trás, sem apagar o que está sendo visto.
  async function loadItems(temLista) {
    if (!temLista) {
      mainEl.innerHTML = '<div class="empty">' + (LIVRO === 'comercial' ? 'Carregando serviços...' : 'Carregando atendimentos...') + '</div>';
    }
    avisoConexao('');
    try {
      const historico = verHistorico;
      const res = await api('list', { historico });
      if (historico !== verHistorico) return; // trocou de lista no meio do caminho
      items = res.items || [];
      ocultos = res.ocultos || 0;
      if (res.user) {
        currentUser = res.user;
        guardar(CHAVE_USUARIO, res.user);
        renderUserChip();
      }
      if (!historico) guardar(CHAVE_LISTA, { items, ocultos, em: new Date().toISOString() });
      renderTabs();
      renderList();
    } catch (err) {
      if (err.authFailed) return showLogin(err.message);
      if (temLista) avisoConexao('Sem conexão com a planilha: mostrando a última lista guardada neste celular.');
      else mainEl.innerHTML = '<div class="empty">' + escapeHtml(err.message) + '</div>';
    }
  }

  function avisoConexao(msg) {
    let el = document.getElementById('aviso-conexao');
    if (!msg) { if (el) el.remove(); return; }
    if (!el) {
      el = document.createElement('div');
      el.id = 'aviso-conexao';
      el.className = 'aviso-conexao';
      mainEl.parentNode.insertBefore(el, mainEl);
    }
    el.innerHTML = '<span>' + escapeHtml(msg) + '</span>';
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn secondary';
    btn.textContent = 'Tentar de novo';
    btn.addEventListener('click', () => loadItems(true));
    el.appendChild(btn);
  }

  // Celular que já entrou: mostra na hora quem é e a última lista guardada,
  // e só depois confere com a planilha. A tela de login só volta se a
  // planilha recusar a sessão (pessoa removida da equipe, sessão vencida)
  // ou se a pessoa tocar em "Sair desta conta".
  function abrirDireto() {
    const usuario = lerGuardado(CHAVE_USUARIO);
    if (!sessao || !usuario || !usuario.email) return false;
    currentUser = usuario;
    loginScreen.style.display = 'none';
    appEl.hidden = false;
    renderUserChip();
    const guardada = lerGuardado(CHAVE_LISTA);
    if (guardada && Array.isArray(guardada.items)) {
      items = guardada.items;
      ocultos = guardada.ocultos || 0;
      renderTabs();
      renderList();
    }
    loadItems(!!(guardada && Array.isArray(guardada.items)));
    return true;
  }

  function renderUserChip() {
    if (!currentUser) return;
    const nome = currentUser.nome || currentUser.email;
    const iniciais = nome.trim().split(/\s+/).slice(0, 2).map((p) => p[0]).join('').toUpperCase();
    userChip.textContent = iniciais || '?';
    userChip.classList.toggle('is-admin', currentUser.perfil === 'Admin');
  }

  function renderTabs() {
    const tabs = [
      { key: 'Todos', label: 'Todos', count: items.length },
      ...STATUS_LIST.map((s) => ({ key: s, label: s, count: items.filter((i) => i.status === s).length })),
    ];
    tabsEl.innerHTML = '';
    tabs.forEach((t) => {
      const el = document.createElement('div');
      el.className = 'tab' + (t.key === activeTab ? ' active' : '');
      el.innerHTML = '<span>' + t.label + '</span><span class="n">' + t.count + '</span>';
      el.addEventListener('click', () => {
        activeTab = t.key;
        renderTabs();
        renderList();
      });
      tabsEl.appendChild(el);
    });
  }

  function renderList() {
    const list = activeTab === 'Todos' ? items : items.filter((i) => i.status === activeTab);
    mainEl.innerHTML = '';

    if (!list.length) {
      mainEl.innerHTML = '<div class="empty">' + (LIVRO === 'comercial' ? 'Nenhum serviço aqui ainda.' : 'Nenhum atendimento aqui ainda.') + '</div>';
    } else {
      list.forEach((item) => mainEl.appendChild(renderCard(item)));
    }

    mainEl.appendChild(renderHistoricoFooter());
  }

  // Rodapé explicando o recorte da lista. Pendentes e devedores estão
  // sempre todos aqui; só os finalizados antigos ficam de fora até que se
  // peça o histórico.
  function renderHistoricoFooter() {
    const wrap = document.createElement('div');
    wrap.className = 'historico-footer';

    if (verHistorico) {
      wrap.innerHTML = '<p class="hint">Mostrando o histórico completo.</p>';
      const btn = document.createElement('button');
      btn.className = 'btn secondary';
      btn.textContent = 'Voltar para os recentes';
      btn.addEventListener('click', () => {
        verHistorico = false;
        loadItems();
      });
      wrap.appendChild(btn);
      return wrap;
    }

    if (!ocultos) return wrap;

    wrap.innerHTML = '<p class="hint">' + ocultos + ' atendimento(s) finalizado(s) há mais de 90 dias não aparecem aqui. Pendentes e devedores são sempre mostrados, por mais antigos que sejam.</p>';
    const btn = document.createElement('button');
    btn.className = 'btn secondary';
    btn.textContent = 'Ver histórico completo';
    btn.addEventListener('click', () => {
      verHistorico = true;
      loadItems();
    });
    wrap.appendChild(btn);
    return wrap;
  }

  function renderCard(item) {
    const card = document.createElement('div');
    card.className = 'service-card';
    const valor = (item.status === 'Finalizado' || item.status === 'Devedor')
      ? (item.valorFinal || item.valorOrcado)
      : item.valorOrcado;
    card.innerHTML = `
      <div class="top-row">
        <div>
          <div class="cliente">${escapeHtml(item.clienteNome || 'Sem nome')}</div>
          <div class="meta">${item.local ? escapeHtml(nomeLocal(item.local)) + ' · ' : ''}${escapeHtml(item.categoria || '')}${item.tipo ? ' · ' + escapeHtml(item.tipo) : ''}${item.modelo || item.placa ? ' · ' + escapeHtml([item.modelo, window.Veiculo.formatarPlaca(item.placa)].filter(Boolean).join(' ')) : ''} · ${escapeHtml(item.tecnico || '')}</div>
        </div>
        <span class="badge ${STATUS_CLASS[item.status] || ''}">${escapeHtml(item.status || '')}</span>
      </div>
      ${item.descricao ? '<div class="desc">' + escapeHtml(item.descricao) + '</div>' : ''}
      <div class="bottom-row">
        <span class="meta">${escapeHtml(formatDateTime(item.criadoEm))}${item.formaPagamento ? ' · ' + escapeHtml(item.formaPagamento) : ''}${item.nfe === 'Sim' ? ' · NF-e' : ''}</span>
        <span class="valor">${valor ? money.format(valor) : ''}</span>
      </div>
    `;
    card.addEventListener('click', () => openDetail(item));
    return card;
  }

  // ===== Novo atendimento =====
  function setSegmented(container, value) {
    Array.from(container.children).forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.value === value);
    });
  }

  // "Na loja" (registros antigos) é o mesmo que "Interno".
  function nomeLocal(l) {
    return l === 'Na loja' ? 'Interno' : (l || '');
  }

  // Placa inteligente: primeiro nos registros já carregados na tela; se não
  // achar, pergunta à planilha (socorros + comercial).
  function buscarPlaca(placa) {
    const p = window.Veiculo.limparPlaca(placa);
    const local = items.find((it) => window.Veiculo.limparPlaca(it.placa) === p && (it.marca || it.modelo || it.ano));
    if (local) return Promise.resolve({ tipo: local.tipo, marca: local.marca, modelo: local.modelo, ano: local.ano, fonte: 'registro de ' + formatDateTime(local.criadoEm).split(' às ')[0] });
    return api('placa', { placa: p }).then((r) => r.veiculo).catch(() => null);
  }

  function resetNewForm() {
    categoriaValue = 'Automotivo';
    setSegmented(fCategoria, categoriaValue);
    veiculo = window.Veiculo.montar(fVeiculoEl, { comTipo: true, buscar: buscarPlaca });
    fVeiculoEl.hidden = false;
    localValue = LOCAL_PADRAO;
    setSegmented(fLocal, localValue);
    document.getElementById('f-pag-area').innerHTML = pagamentoHtml('f-pag', {});
    lerPagamentoNovo = bindPagamento('f-pag');
    [fCliente, fTelefone, fEndereco, fDescricao, fValor, fPrevisao].forEach((el) => { el.value = ''; });
    fFotos.value = '';
    fFotosLabel.textContent = 'Toque para adicionar fotos';
    newStatus.innerHTML = '';
  }

  fCategoria.addEventListener('click', (e) => {
    const btn = e.target.closest('button');
    if (!btn) return;
    categoriaValue = btn.dataset.value;
    setSegmented(fCategoria, categoriaValue);
    fVeiculoEl.hidden = categoriaValue !== 'Automotivo';
  });

  fLocal.addEventListener('click', (e) => {
    const btn = e.target.closest('button');
    if (!btn) return;
    localValue = btn.dataset.value;
    setSegmented(fLocal, localValue);
  });

  fFotos.addEventListener('change', () => {
    fFotosLabel.textContent = fFotos.files.length
      ? fFotos.files.length + ' foto(s) selecionada(s)'
      : 'Toque para adicionar fotos';
  });

  fabNew.addEventListener('click', () => {
    resetNewForm();
    modalNew.classList.add('open');
  });

  fSubmit.addEventListener('click', async () => {
    // No balcão da loja o endereço não faz sentido; no resto, é obrigatório.
    const precisaEndereco = localValue === 'Externo';
    if (!fCliente.value.trim() || (precisaEndereco && !fEndereco.value.trim())) {
      setStatusMsg(newStatus, precisaEndereco ? 'Preencha ao menos cliente e endereço.' : 'Preencha ao menos o nome do cliente.', 'err');
      return;
    }
    fSubmit.disabled = true;
    setStatusMsg(newStatus, 'Enviando fotos e registrando...', 'info');
    try {
      const fotos = await filesToPayload(fFotos.files);
      const v = categoriaValue === 'Automotivo' ? veiculo.ler() : {};
      await api('create', {
        data: {
          categoria: categoriaValue,
          tipo: v.tipo || '',
          marca: v.marca || '',
          modelo: v.modelo || '',
          ano: v.ano || '',
          placa: v.placa || '',
          local: localValue,
          ...lerPagamentoNovo(),
          clienteNome: fCliente.value.trim(),
          clienteTelefone: fTelefone.value.trim(),
          endereco: fEndereco.value.trim(),
          descricao: fDescricao.value.trim(),
          valorOrcado: fValor.value ? Number(fValor.value) : '',
          previsao: fPrevisao.value,
          fotos,
        },
      });
      setStatusMsg(newStatus, LIVRO === 'comercial' ? 'Serviço registrado!' : 'Atendimento registrado!', 'ok');
      await loadItems();
      setTimeout(() => closeModal(modalNew), 700);
    } catch (err) {
      handleApiError(err, newStatus);
    } finally {
      fSubmit.disabled = false;
    }
  });

  // ===== Detalhe do atendimento =====
  function openDetail(item) {
    renderDetail(item);
    modalDetail.classList.add('open');
    loadPhotos(item);
  }

  function renderDetail(item) {
    const isAdmin = currentUser && currentUser.perfil === 'Admin';
    const actions = [];
    if (item.status !== 'Finalizado') actions.push('<button class="btn" data-action="finalizar">Marcar como finalizado</button>');
    if (item.status === 'Pendente') actions.push('<button class="btn secondary" data-action="devedor">Marcar como devedor</button>');
    if (item.status !== 'Pendente') actions.push('<button class="btn secondary" data-action="reabrir">Reabrir (pendente)</button>');

    detailBody.innerHTML = `
      <span class="badge ${STATUS_CLASS[item.status] || ''}">${escapeHtml(item.status || '')}</span>
      <div class="detail-row" style="margin-top:12px">
        <div class="l">Cliente</div>
        <div class="v">${escapeHtml(item.clienteNome)} ${item.clienteTelefone ? '· ' + escapeHtml(item.clienteTelefone) : ''}</div>
      </div>
      ${item.local ? '<div class="detail-row"><div class="l">Local</div><div class="v">' + escapeHtml(nomeLocal(item.local)) + '</div></div>' : ''}
      <div class="detail-row"><div class="l">Endereço</div><div class="v">${escapeHtml(item.endereco) || '-'}</div></div>
      <div class="detail-row"><div class="l">Categoria</div><div class="v">${escapeHtml(item.categoria)}${item.tipo ? ' · ' + escapeHtml(item.tipo) : ''}</div></div>
      ${item.marca || item.modelo || item.ano || item.placa ? '<div class="detail-row"><div class="l">Veículo</div><div class="v">' + escapeHtml(window.Veiculo.descrever(item, false)) + '</div></div>' : ''}
      <div class="detail-row"><div class="l">Técnico</div><div class="v">${escapeHtml(item.tecnico)}</div></div>
      <div class="detail-row"><div class="l">Descrição</div><div class="v">${escapeHtml(item.descricao) || '-'}</div></div>
      <div class="detail-row"><div class="l">Valor orçado</div><div class="v">${item.valorOrcado ? money.format(item.valorOrcado) : '-'}</div></div>
      ${item.valorFinal ? '<div class="detail-row"><div class="l">Valor final</div><div class="v">' + money.format(item.valorFinal) + '</div></div>' : ''}
      <div class="detail-row"><div class="l">Forma de pagamento</div><div class="v">${escapeHtml(item.formaPagamento) || '-'}</div></div>
      ${item.material ? '<div class="detail-row"><div class="l">Material usado</div><div class="v">' + escapeHtml(item.material).replace(/\n/g, '<br>') + '</div></div>' : ''}
      <div class="detail-row"><div class="l">NF-e</div><div class="v">${escapeHtml(textoNfe(item)) || '-'}</div></div>
      <div class="detail-row"><div class="l">Aberto em</div><div class="v">${escapeHtml(formatDateTime(item.criadoEm))}</div></div>
      ${item.previsao ? '<div class="detail-row"><div class="l">Previsão</div><div class="v">' + escapeHtml(formatDateTime(item.previsao)) + '</div></div>' : ''}
      ${item.dataFinalizacao ? '<div class="detail-row"><div class="l">Finalizado em</div><div class="v">' + escapeHtml(formatDateTime(item.dataFinalizacao)) + '</div></div>' : ''}
      ${item.observacoes ? '<div class="detail-row"><div class="l">Observações</div><div class="v">' + escapeHtml(item.observacoes) + '</div></div>' : ''}
      ${item.atualizadoPor ? '<div class="detail-row"><div class="l">Última alteração</div><div class="v">' + escapeHtml(item.atualizadoPor) + ' · ' + escapeHtml(formatDateTime(item.atualizadoEm)) + '</div></div>' : ''}
      <div class="detail-row"><div class="l">Fotos</div><div class="photos-row" id="photos-row">${item.fotos.length ? '<span class="hint">Carregando fotos...</span>' : '<span class="hint">Sem fotos.</span>'}</div></div>

      <div class="btn-row">${actions.join('')}</div>
      <div id="detail-status"></div>

      ${isAdmin ? `
        <div class="section-title">Correção (administrador)</div>
        <p class="hint">Use apenas para corrigir um lançamento feito errado. A alteração fica registrada no seu nome.</p>
        <button class="btn secondary" data-action="editar">Corrigir dados</button>
        <div id="edit-area"></div>
      ` : ''}
    `;

    detailBody.querySelectorAll('button[data-action]').forEach((btn) => {
      btn.addEventListener('click', () => handleDetailAction(btn.dataset.action, item));
    });
  }

  // As fotos são privadas no Drive: o conteúdo vem pela API já autenticada,
  // e é exibido direto da memória, sem link público em lugar nenhum.
  async function loadPhotos(item) {
    const row = document.getElementById('photos-row');
    if (!row || !item.fotos.length) return;
    row.innerHTML = '';
    for (const fileId of item.fotos) {
      try {
        const res = await api('photo', { fileId });
        const img = document.createElement('img');
        img.src = 'data:' + res.photo.mimeType + ';base64,' + res.photo.base64;
        img.alt = 'Foto do atendimento';
        img.className = 'photo-thumb';
        img.addEventListener('click', () => img.classList.toggle('zoom'));
        row.appendChild(img);
      } catch (err) {
        if (err.authFailed) return showLogin(err.message);
        const span = document.createElement('span');
        span.className = 'hint';
        span.textContent = 'Uma foto não pôde ser carregada.';
        row.appendChild(span);
      }
    }
  }

  // Aceita "150", "150,50", "1.234,56" e "150.5".
  function parseMoney(v) {
    let t = String(v == null ? '' : v).replace(/[R$\s]/g, '');
    if (!t) return NaN;
    if (t.indexOf(',') >= 0) t = t.replace(/\./g, '').replace(',', '.');
    return Number(t);
  }

  async function handleDetailAction(action, item) {
    const statusEl = document.getElementById('detail-status');

    if (action === 'finalizar' || action === 'devedor') {
      openFinalizar(item, action === 'finalizar' ? 'Finalizado' : 'Devedor');
      return;
    }

    if (action === 'reabrir') {
      if (!confirm('Voltar este registro para pendente?')) return;
      setStatusMsg(statusEl, 'Atualizando...', 'info');
      try {
        await api('setStatus', { id: item.id, status: 'Pendente', data: {} });
        setStatusMsg(statusEl, 'Atualizado!', 'ok');
        await loadItems();
        setTimeout(() => closeModal(modalDetail), 500);
      } catch (err) {
        handleApiError(err, statusEl);
      }
      return;
    }

    if (action === 'editar') renderEditForm(item);
  }

  // Finalizar pede valor, forma de pagamento e NF-e. Para "finalizado" a
  // forma de pagamento e a NF-e são obrigatórias (é o registro do dinheiro
  // que entrou); para "devedor" são opcionais (o que foi combinado). O CNPJ
  // nunca trava: dá para completar depois na correção.
  function openFinalizar(item, novoStatus) {
    const finalizando = novoStatus === 'Finalizado';
    document.getElementById('fin-title').textContent = finalizando ? 'Finalizar' : 'Marcar como devedor';
    const body = document.getElementById('fin-body');
    const valorAtual = item.valorFinal || item.valorOrcado || '';
    body.innerHTML = `
      <div class="detail-row" style="margin-bottom:12px"><div class="l">Cliente</div><div class="v">${escapeHtml(item.clienteNome)}</div></div>
      <div class="field">
        <label for="fin-valor">${finalizando ? 'Valor recebido (R$)' : 'Valor devido (R$)'}</label>
        <input type="text" id="fin-valor" inputmode="decimal" placeholder="0,00" value="${valorAtual ? String(valorAtual).replace('.', ',') : ''}">
      </div>
      ${pagamentoHtml('fin-pag', item)}
      <div class="field">
        <label for="fin-material">Material usado</label>
        <textarea id="fin-material" rows="3" maxlength="1000" placeholder="Ex.: 1 chave canivete HU66, 1 bateria CR2032, 2 chaves Yale">${escapeHtml(item.material || '')}</textarea>
        <p class="hint">Peças, chaves, controles, baterias... o que saiu do estoque neste serviço.</p>
      </div>
      <div id="fin-status"></div>
      <button class="btn" id="fin-ok">${finalizando ? 'Confirmar finalização' : 'Confirmar devedor'}</button>
    `;
    const lerPagamento = bindPagamento('fin-pag');
    const statusEl = document.getElementById('fin-status');
    const okBtn = document.getElementById('fin-ok');

    okBtn.addEventListener('click', async () => {
      const textoValor = document.getElementById('fin-valor').value.trim();
      const valorFinal = textoValor ? parseMoney(textoValor) : undefined;
      if (textoValor && !(valorFinal >= 0)) return setStatusMsg(statusEl, 'Valor inválido. Use, por exemplo, 150 ou 150,50.', 'err');
      const pag = lerPagamento();
      if (finalizando && !pag.formaPagamento) return setStatusMsg(statusEl, 'Escolha a forma de pagamento.', 'err');
      if (finalizando && !pag.nfe) return setStatusMsg(statusEl, 'Informe se vai ter nota fiscal (NF-e): Sim ou Não.', 'err');

      okBtn.disabled = true;
      setStatusMsg(statusEl, 'Atualizando...', 'info');
      try {
        const material = document.getElementById('fin-material').value.trim();
        await api('setStatus', { id: item.id, status: novoStatus, data: Object.assign({ valorFinal, material }, pag) });
        setStatusMsg(statusEl, 'Atualizado!', 'ok');
        await loadItems();
        setTimeout(() => { closeModal(modalFinalizar); closeModal(modalDetail); }, 500);
      } catch (err) {
        if (err.authFailed) { closeModal(modalFinalizar); closeModal(modalDetail); }
        handleApiError(err, statusEl);
      } finally {
        okBtn.disabled = false;
      }
    });
    modalFinalizar.classList.add('open');
  }

  function renderEditForm(item) {
    const area = document.getElementById('edit-area');
    area.innerHTML = `
      <div class="field"><label>Cliente</label><input id="e-cliente" value="${escapeHtml(item.clienteNome)}"></div>
      <div class="field"><label>Telefone</label><input id="e-telefone" value="${escapeHtml(item.clienteTelefone)}"></div>
      <div class="field"><label>Local</label>
        <select id="e-local">
          ${['', 'Interno', 'Externo'].map((l) => `<option value="${l}" ${l === nomeLocal(item.local) ? 'selected' : ''}>${l || '—'}</option>`).join('')}
        </select>
      </div>
      ${item.categoria === 'Automotivo' ? '<div id="e-veiculo"></div>' : ''}
      <div class="field"><label>Endereço</label><input id="e-endereco" value="${escapeHtml(item.endereco)}"></div>
      <div class="field"><label>Descrição</label><textarea id="e-descricao" rows="3">${escapeHtml(item.descricao)}</textarea></div>
      <div class="field"><label>Valor orçado (R$)</label><input id="e-valor-orcado" type="number" step="0.01" value="${item.valorOrcado || ''}"></div>
      <div class="field"><label>Valor final (R$)</label><input id="e-valor-final" type="number" step="0.01" value="${item.valorFinal || ''}"></div>
      <div class="field"><label>Status</label>
        <select id="e-status">
          ${STATUS_LIST.map((s) => `<option value="${s}" ${s === item.status ? 'selected' : ''}>${s}</option>`).join('')}
        </select>
      </div>
      ${pagamentoHtml('e-pag', item)}
      <div class="field"><label>Material usado</label><textarea id="e-material" rows="2" maxlength="1000">${escapeHtml(item.material || '')}</textarea></div>
      <div class="field"><label>Observações</label><textarea id="e-obs" rows="2">${escapeHtml(item.observacoes)}</textarea></div>
      <button class="btn" id="e-save">Salvar correção</button>
      <div id="edit-status"></div>
    `;
    const lerPagamentoEdit = bindPagamento('e-pag');
    const eVeiculoEl = document.getElementById('e-veiculo');
    const eVeiculo = eVeiculoEl ? window.Veiculo.montar(eVeiculoEl, {
      comTipo: true, buscar: buscarPlaca,
      valor: { tipo: item.tipo || 'Carro', placa: item.placa, marca: item.marca, modelo: item.modelo, ano: item.ano },
    }) : null;
    document.getElementById('e-save').addEventListener('click', async () => {
      const editStatus = document.getElementById('edit-status');
      setStatusMsg(editStatus, 'Salvando...', 'info');
      try {
        await api('edit', {
          id: item.id,
          data: {
            clienteNome: document.getElementById('e-cliente').value.trim(),
            clienteTelefone: document.getElementById('e-telefone').value.trim(),
            endereco: document.getElementById('e-endereco').value.trim(),
            descricao: document.getElementById('e-descricao').value.trim(),
            valorOrcado: document.getElementById('e-valor-orcado').value ? Number(document.getElementById('e-valor-orcado').value) : '',
            valorFinal: document.getElementById('e-valor-final').value ? Number(document.getElementById('e-valor-final').value) : '',
            status: document.getElementById('e-status').value,
            observacoes: document.getElementById('e-obs').value.trim(),
            material: document.getElementById('e-material').value.trim(),
            local: document.getElementById('e-local').value || (item.local ? undefined : ''),
            ...(eVeiculo ? eVeiculo.ler() : {}),
            ...lerPagamentoEdit(),
          },
        });
        setStatusMsg(editStatus, 'Corrigido!', 'ok');
        await loadItems();
        setTimeout(() => closeModal(modalDetail), 600);
      } catch (err) {
        handleApiError(err, editStatus);
      }
    });
  }

  // ===== Conta e administração de usuários =====
  userChip.addEventListener('click', () => {
    renderAccount();
    modalAccount.classList.add('open');
  });

  function renderAccount() {
    const isAdmin = currentUser.perfil === 'Admin';
    accountBody.innerHTML = `
      <div class="detail-row"><div class="l">Conectado como</div><div class="v">${escapeHtml(currentUser.nome || '')}</div></div>
      <div class="detail-row"><div class="l">E-mail</div><div class="v">${escapeHtml(currentUser.email)}</div></div>
      <div class="detail-row"><div class="l">Perfil</div><div class="v">${escapeHtml(currentUser.perfil)}</div></div>
      <button class="btn secondary" id="btn-logout">Sair desta conta</button>
      ${isAdmin ? `
        <div class="section-title">Quem pode acessar</div>
        <p class="hint">Só estas contas Google conseguem entrar. Remover alguém tira o acesso imediatamente, em todos os aparelhos.</p>
        <div id="users-list"><span class="hint">Carregando...</span></div>
        <div class="section-title">Adicionar ou atualizar</div>
        <div class="field"><label for="u-email">E-mail (Gmail)</label><input type="email" id="u-email" placeholder="pessoa@gmail.com" autocomplete="off"></div>
        <div class="field"><label for="u-nome">Nome</label><input type="text" id="u-nome" placeholder="Como aparece nos lançamentos"></div>
        <div class="field">
          <label>Perfil</label>
          <div class="segmented" id="u-perfil">
            <button type="button" data-value="Técnico" class="active">Técnico</button>
            <button type="button" data-value="Admin">Admin</button>
          </div>
        </div>
        <button class="btn" id="u-save">Salvar acesso</button>
        <div id="users-status"></div>
      ` : ''}
    `;

    document.getElementById('btn-logout').addEventListener('click', logout);
    if (isAdmin) setupUserAdmin();
  }

  function setupUserAdmin() {
    let perfilValue = 'Técnico';
    const perfilEl = document.getElementById('u-perfil');
    perfilEl.addEventListener('click', (e) => {
      const btn = e.target.closest('button');
      if (!btn) return;
      perfilValue = btn.dataset.value;
      setSegmented(perfilEl, perfilValue);
    });

    document.getElementById('u-save').addEventListener('click', async () => {
      const statusEl = document.getElementById('users-status');
      const email = document.getElementById('u-email').value.trim();
      if (!email) return setStatusMsg(statusEl, 'Informe o e-mail.', 'err');
      setStatusMsg(statusEl, 'Salvando...', 'info');
      try {
        const res = await api('saveUser', {
          data: { email, nome: document.getElementById('u-nome').value.trim(), perfil: perfilValue, ativo: true },
        });
        setStatusMsg(statusEl, 'Acesso salvo!', 'ok');
        document.getElementById('u-email').value = '';
        document.getElementById('u-nome').value = '';
        renderUsersList(res.users);
      } catch (err) {
        handleApiError(err, statusEl);
      }
    });

    api('listUsers', {})
      .then((res) => renderUsersList(res.users))
      .catch((err) => handleApiError(err, document.getElementById('users-status')));
  }

  function renderUsersList(users) {
    const wrap = document.getElementById('users-list');
    if (!wrap) return;
    if (!users || !users.length) {
      wrap.innerHTML = '<span class="hint">Ninguém cadastrado ainda.</span>';
      return;
    }
    wrap.innerHTML = '';
    users.forEach((u) => {
      const row = document.createElement('div');
      row.className = 'user-row';
      row.innerHTML = `
        <div class="user-info">
          <div class="user-name">${escapeHtml(u.nome || u.email)} ${u.perfil === 'Admin' ? '<span class="tag-admin">Admin</span>' : ''}</div>
          <div class="user-email">${escapeHtml(u.email)}</div>
        </div>
      `;
      if (u.email !== currentUser.email) {
        const del = document.createElement('button');
        del.className = 'icon-btn danger';
        del.textContent = '×';
        del.title = 'Remover acesso';
        del.addEventListener('click', async () => {
          if (!confirm('Remover o acesso de ' + u.email + '?')) return;
          try {
            const res = await api('deleteUser', { email: u.email });
            renderUsersList(res.users);
          } catch (err) {
            handleApiError(err, document.getElementById('users-status'));
          }
        });
        row.appendChild(del);
      }
      wrap.appendChild(row);
    });
  }

  // ===== Modais =====
  function closeModal(modal) {
    modal.classList.remove('open');
  }
  document.querySelectorAll('[data-close]').forEach((btn) => {
    btn.addEventListener('click', () => closeModal(btn.closest('.modal-backdrop')));
  });
  [modalNew, modalDetail, modalAccount, modalFinalizar].forEach((modal) => {
    modal.addEventListener('click', (e) => {
      if (e.target === modal) closeModal(modal);
    });
  });

  // ===== Início =====
  waitForGoogle(20);

  // Celular que já entrou uma vez: vai direto para a lista, sem login.
  if (sessao) {
    if (!abrirDireto()) startSession();
  } else {
    const tokenSalvo = crachaGuardado();
    if (tokenSalvo) {
      idToken = tokenSalvo;
      startSession();
    }
  }

  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('sw.js').catch(() => {});
    });
  }
})();
