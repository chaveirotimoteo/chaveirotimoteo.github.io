// Teste ponta a ponta do socorro/serviços: roda o Code.gs de verdade num
// simulador de planilha/Drive/login e usa o app no navegador (Playwright).
// Como rodar, na raiz do repositório:
//   python3 -m http.server 8765   (em outro terminal)
//   node testes/socorro-e2e.js
const { chromium, devices } = require('playwright');
const vm = require('vm');
const fs = require('fs');
const crypto = require('crypto');
const ROOT = require('path').resolve(__dirname, '..');
const OUT = require('os').tmpdir() + '/socorro-e2e-';
const BASE = process.env.BASE || 'http://localhost:8765';

// ---------- Planilha simulada ----------
function cellIn(v) {
  // Imita o Sheets: "'texto" vira texto; só dígitos vira número.
  if (typeof v === 'string') {
    if (v.startsWith("'")) return v.slice(1);
    if (/^[=+@]/.test(v)) return '#FÓRMULA';
    if (/^-?\d+(\.\d+)?$/.test(v)) return Number(v);
  }
  return v;
}
class Sheet {
  constructor(name) { this.name = name; this.d = []; }
  getLastRow() { return this.d.length; }
  getLastColumn() { return this.d.reduce((m, r) => Math.max(m, r.length), 0); }
  appendRow(a) { this.d.push(a.map(cellIn)); }
  setFrozenRows() {}
  deleteRow(r) { this.d.splice(r - 1, 1); }
  getDataRange() { return this.getRange(1, 1, Math.max(1, this.getLastRow()), Math.max(1, this.getLastColumn())); }
  getRange(r, c, nr = 1, nc = 1) {
    const sh = this;
    const ensure = () => { while (sh.d.length < r + nr - 1) sh.d.push([]); };
    return {
      getValues() { const out = []; for (let i = 0; i < nr; i++) { const row = sh.d[r - 1 + i] || []; const o = []; for (let j = 0; j < nc; j++) o.push(row[c - 1 + j] === undefined ? '' : row[c - 1 + j]); out.push(o); } return out; },
      getValue() { return this.getValues()[0][0]; },
      setValues(v) { ensure(); for (let i = 0; i < nr; i++) for (let j = 0; j < nc; j++) { const row = sh.d[r - 1 + i]; while (row.length < c - 1 + j) row.push(''); row[c - 1 + j] = cellIn(v[i][j]); } return this; },
      setValue(v) { if (c < 1) throw new Error('coluna inválida (' + c + ')'); return this.setValues([[v]]); },
    };
  }
}
const sheets = {};
// Aba de socorros "antiga", sem as colunas novas, com um registro.
const OLD_COLS = ['ID', 'Criado em', 'Técnico', 'Categoria', 'Tipo', 'Cliente', 'Telefone', 'Endereço', 'Descrição', 'Valor orçado', 'Valor final', 'Status', 'Previsão de finalização', 'Data de finalização', 'Fotos', 'Observações', 'Atualizado em', 'Atualizado por'];
sheets.Socorros = new Sheet('Socorros');
sheets.Socorros.d.push(OLD_COLS.slice());
sheets.Socorros.d.push(['old-1', new Date(), 'Fulano', 'Automotivo', 'Carro', 'Cliente Antigo', '(19) 90000-0000', 'Rua A', 'Abertura', 150, '', 'Pendente', '', '', '', '', new Date(), 'Fulano']);

const ss = {
  getSheetByName: (n) => sheets[n] || null,
  insertSheet: (n) => (sheets[n] = new Sheet(n)),
  getName: () => 'Planilha teste',
  getSheets: () => Object.values(sheets).map((sh) => ({ getName: () => sh.name })),
};
const files = {};
const props = {};
const cache = {};
const ctx = {
  SpreadsheetApp: { getActiveSpreadsheet: () => ss },
  UrlFetchApp: {
    fetch(url) {
      const tok = decodeURIComponent(url.split('id_token=')[1] || '');
      let email = '';
      try { if (tok.startsWith('tok.')) email = JSON.parse(Buffer.from(tok.split('.')[1], 'base64').toString()).email; } catch (e) { email = ''; }
      const ok = !!email;
      return {
        getResponseCode: () => (ok ? 200 : 400),
        getContentText: () => JSON.stringify({ aud: ctx.CLIENT_ID, email_verified: 'true', exp: String(Math.floor(Date.now() / 1000) + 3600), email, name: 'Teste' }),
      };
    },
  },
  ContentService: { MimeType: { JSON: 'json', TEXT: 'text' }, createTextOutput: (s) => ({ s, setMimeType() { return this; } }) },
  Utilities: {
    getUuid: () => crypto.randomUUID(),
    base64Decode: (b) => Array.from(Buffer.from(b, 'base64')),
    base64Encode: (a) => Buffer.from(a).toString('base64'),
    newBlob: (bytes, mime, name) => ({ bytes, mime, name }),
    DigestAlgorithm: { SHA_256: 'sha256' },
    Charset: { UTF_8: 'utf8' },
    computeDigest: (alg, str) => Array.from(crypto.createHash('sha256').update(str).digest()),
    base64EncodeWebSafe: (a) => Buffer.from(a).toString('base64url'),
    formatDate: (d) => d.toLocaleDateString('pt-BR'),
  },
  Session: { getScriptTimeZone: () => 'America/Sao_Paulo' },
  CacheService: { getScriptCache: () => ({ get: (k) => cache[k] || null, put: (k, v) => { cache[k] = v; } }) },
  LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
  DriveApp: {
    getFoldersByName: () => ({ hasNext: () => false }),
    createFolder: (n) => ({ createFile: (blob) => { const id = 'f' + crypto.randomBytes(14).toString('hex'); files[id] = blob; return { getId: () => id }; } }),
    getFileById: (id) => ({ getBlob: () => ({ getContentType: () => files[id].mime, getBytes: () => files[id].bytes }) }),
    getRootFolder: () => ({}),
  },
  Logger: { log: () => {} },
  PropertiesService: { getScriptProperties: () => ({
    getProperty: (k) => (k in props ? props[k] : null),
    setProperty: (k, v) => { props[k] = String(v); },
    deleteProperty: (k) => { delete props[k]; },
    getProperties: () => Object.assign({}, props),
  }) },
  console,
};
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(ROOT + '/socorro/apps-script/Code.gs', 'utf8'), ctx);
ctx.CLIENT_ID = vm.runInContext('CLIENT_ID', ctx);

let simularBackendAntigo = false;
const TOK = (email) => 'tok.' + Buffer.from(JSON.stringify({ email, exp: Math.floor(Date.now() / 1000) + 3600 })).toString('base64').replace(/=+$/, '') + '.sig';
function gas(body) {
  const out = ctx.doPost({ postData: { contents: body } });
  if (simularBackendAntigo) {
    const j = JSON.parse(out.s); delete j.livros; delete j.sessao; return JSON.stringify(j);
  }
  return out.s;
}

// ---------- Login do Google simulado ----------
const GSI = `window.google={accounts:{id:{
  initialize(o){this.cb=o.callback;},
  renderButton(el){const b=document.createElement('button');b.id='fake-login';b.textContent='Entrar (teste)';b.onclick=()=>this.cb({credential:'tok.'+btoa(JSON.stringify({email:'willliantimoteo@gmail.com',exp:Math.floor(Date.now()/1000)+3600})).replace(/=+$/,'')+'.sig'});el.appendChild(b);},
  disableAutoSelect(){}}}};`;

const results = [];
function check(name, cond, extra) { results.push((cond ? 'OK   ' : 'FALHA') + ' ' + name + (extra ? '  → ' + extra : '')); }
function rows(name) {
  const s = sheets[name]; if (!s) return [];
  const h = s.d[0];
  return s.d.slice(1).map((r) => Object.fromEntries(h.map((k, i) => [k, r[i]])));
}

(async () => {
  const b = await chromium.launch();
  const c = await b.newContext({ ...devices['Pixel 7'], serviceWorkers: 'block' });
  const p = await c.newPage();
  const errs = [];
  p.on('pageerror', (e) => errs.push(e.message));
  p.on('dialog', (d) => d.accept());
  await c.route('https://accounts.google.com/**', (r) => r.fulfill({ contentType: 'application/javascript', body: GSI }));
  const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
  const NOME_FOTO = 'a'.repeat(32) + '.png';
  let pedidosFotos = 0;
  await c.route('https://script.google.com/**', async (r) => {
    const corpo = r.request().postData() || '';
    // Fotos das tabelas: o Drive não existe no simulador (a lógica é testada em testes/fotos-gs.js).
    if (/"action":"fotosIndice"/.test(corpo)) return r.fulfill({ contentType: 'application/json', body: JSON.stringify({ ok: true, fotos: { 'kd|AUDI|3D': NOME_FOTO } }) });
    if (/"action":"fotosLote"/.test(corpo)) { pedidosFotos++; return r.fulfill({ contentType: 'application/json', body: JSON.stringify({ ok: true, fotos: { [NOME_FOTO]: PNG } }) }); }
    r.fulfill({ contentType: 'application/json', body: gas(corpo) });
  });

  // ===== Serviços (comercial) =====
  await p.goto(BASE + '/socorro/?livro=comercial');
  await p.click('#fake-login');
  await p.waitForSelector('#app:not([hidden])');
  check('login e entrada no livro comercial', true);
  check('cabeçalho "Serviços"', (await p.textContent('#app-title')) === 'Serviços');

  await p.click('#fab-new');
  check('Serviços abre com "Interno" marcado', (await p.textContent('#f-local button.active')).includes('Interno'));
  await p.fill('#f-veiculo .placa-input', 'abc1d23');
  check('placa formatada em maiúsculas', (await p.inputValue('#f-veiculo .placa-input')) === 'ABC1D23');
  await p.fill('#f-veiculo input[list]', 'Ford');
  await p.fill('#f-veiculo .veiculo-grid .field:nth-child(2) input', 'Ka');
  await p.fill('#f-veiculo .veiculo-grid .field:nth-child(3) input', '2015');
  await p.fill('#f-cliente', 'Oficina do Zé');
  await p.fill('#f-telefone', '19981262585');
  await p.fill('#f-descricao', 'Cópia de chave canivete');
  await p.fill('#f-valor', '350');
  await p.click('#f-pag-forma button[data-value="Pix"]');
  await p.click('#f-pag-nfe button[data-value="Sim"]');
  await p.fill('#f-pag-cnpj', '11712950000165');
  await p.screenshot({ path: OUT + 'novo.png', fullPage: false });
  await p.click('#f-submit');
  await p.waitForSelector('.service-card');
  let r = rows('Comercial');
  check('serviço gravado na aba Comercial (na loja, sem endereço)', r.length === 1 && r[0]['Local'] === 'Interno', JSON.stringify(r[0] && r[0]['Local']));
  check('veículo gravado: Carro, Ford, Ka, 2015, placa ABC1D23', r[0]['Tipo'] === 'Carro' && r[0]['Marca'] === 'Ford' && r[0]['Modelo'] === 'Ka' && String(r[0]['Ano']).replace("'", '') === '2015' && r[0]['Placa'] === 'ABC1D23', JSON.stringify([r[0]['Tipo'], r[0]['Marca'], r[0]['Modelo'], r[0]['Ano'], r[0]['Placa']]));
  check('forma de pagamento gravada', r[0]['Forma de pagamento'] === 'Pix');
  check('NF-e + CNPJ com máscara', r[0]['NF-e'] === 'Sim' && r[0]['CNPJ NF-e'] === '11.712.950/0001-65', r[0]['CNPJ NF-e']);
  check('telefone só com dígitos continua texto', r[0]['Telefone'] === '19981262585', typeof r[0]['Telefone'] + ' ' + r[0]['Telefone']);
  check('nada caiu na aba Socorros', rows('Socorros').length === 1);

  // Detalhe + finalizar
  await p.click('.service-card');
  await p.waitForSelector('#modal-detail.open');
  const det = await p.textContent('#detail-body');
  check('detalhe mostra pagamento e NF-e', det.includes('Pix') && det.includes('11.712.950/0001-65'));
  await p.click('#detail-body button[data-action="finalizar"]');
  await p.waitForSelector('#modal-finalizar.open');
  await p.click('#fin-pag-forma button[data-value="Pix"]'); // desmarca
  await p.click('#fin-ok');
  check('finalizar sem forma de pagamento é bloqueado', (await p.textContent('#fin-status')).includes('forma de pagamento'));
  await p.fill('#fin-valor', '1.234,56');
  await p.click('#fin-pag-forma button[data-value="Crédito 3x"]');
  await p.click('#fin-pag-nfe button[data-value="Sim"]'); // desmarca o Sim que veio do cadastro
  await p.click('#fin-ok');
  check('finalizar sem informar NF-e é bloqueado', (await p.textContent('#fin-status')).includes('NF-e'));
  await p.click('#fin-pag-nfe button[data-value="Não"]');
  await p.fill('#fin-material', '1 chave canivete HU66\n1 bateria CR2032');
  await p.screenshot({ path: OUT + 'finalizar.png' });
  await p.click('#fin-ok');
  await p.waitForSelector('#modal-finalizar.open', { state: 'detached', timeout: 5000 }).catch(()=>{}); await p.waitForFunction(() => !document.querySelector('#modal-finalizar').classList.contains('open'), null, { timeout: 5000 }); await p.waitForTimeout(300);
  r = rows('Comercial');
  check('finalizado com valor 1.234,56', r[0]['Status'] === 'Finalizado' && r[0]['Valor final'] === 1234.56, r[0]['Status'] + ' ' + r[0]['Valor final']);
  check('material usado gravado ao finalizar', r[0]['Material usado'] === '1 chave canivete HU66\n1 bateria CR2032', JSON.stringify(r[0]['Material usado']));
  check('pagamento Crédito 3x, NF-e Não, CNPJ limpo', r[0]['Forma de pagamento'] === 'Crédito 3x' && r[0]['NF-e'] === 'Não' && r[0]['CNPJ NF-e'] === '');

  // Correção (admin): volta a ter nota, sem CNPJ
  await p.click('.service-card');
  await p.click('#detail-body button[data-action="editar"]');
  await p.click('#e-pag-nfe button[data-value="Sim"]');
  await p.click('#e-pag-forma button[data-value="Boleto"]');
  check('correção mostra o material usado', (await p.inputValue('#e-material')).includes('HU66'));
  await p.fill('#e-material', '1 chave canivete HU66');
  await p.click('#e-save');
  await p.waitForTimeout(800);
  r = rows('Comercial');
  check('correção do admin grava Boleto + NF-e Sim sem CNPJ', r[0]['Forma de pagamento'] === 'Boleto' && r[0]['NF-e'] === 'Sim' && r[0]['CNPJ NF-e'] === '', JSON.stringify([r[0]['Forma de pagamento'], r[0]['NF-e'], r[0]['CNPJ NF-e']]));
  check('correção altera o material usado', r[0]['Material usado'] === '1 chave canivete HU66');
  check('correção registrada no nome de quem fez', String(r[0]['Atualizado por']).includes('(correção)'));

  // Devedor e reabrir
  await p.click('.service-card');
  await p.click('#detail-body button[data-action="reabrir"]');
  await p.waitForTimeout(800);
  check('reabrir volta para Pendente', rows('Comercial')[0]['Status'] === 'Pendente');
  await p.click('.service-card');
  await p.click('#detail-body button[data-action="devedor"]');
  await p.waitForSelector('#modal-finalizar.open');
  await p.click('#fin-ok'); // devedor não exige pagamento
  await p.waitForSelector('#modal-finalizar.open', { state: 'detached', timeout: 5000 }).catch(()=>{}); await p.waitForFunction(() => !document.querySelector('#modal-finalizar').classList.contains('open'), null, { timeout: 5000 }); await p.waitForTimeout(300);
  check('marcar devedor sem exigir pagamento', rows('Comercial')[0]['Status'] === 'Devedor');

  // ===== Ícone único: voltar à Central e entrar em Socorros sem novo login =====
  await p.goto(BASE + '/app/');
  await p.click('a.tile[href="../socorro/"]');
  await p.waitForSelector('.service-card', { timeout: 5000 });
  check('Central → Socorros entra direto, sem pedir login de novo', await p.isHidden('#login-screen'));

  // ===== Socorros =====
  check('lista de socorros mostra o registro antigo', (await p.textContent('#main')).includes('Cliente Antigo'));
  check('aba antiga ganhou as colunas novas', ['Local', 'Forma de pagamento', 'NF-e', 'CNPJ NF-e'].every((k) => sheets.Socorros.d[0].includes(k)));
  await p.click('#fab-new');
  check('Socorros abre com "Externo" marcado', (await p.textContent('#f-local button.active')).includes('Externo'));
  await p.fill('#f-veiculo .placa-input', 'ABC-1D23');
  await p.waitForFunction(() => document.querySelector('#f-veiculo input[list]').value === 'Ford', null, { timeout: 4000 }).catch(() => {});
  check('placa inteligente: já atendida nos Serviços, preenche Ford Ka 2015', (await p.inputValue('#f-veiculo input[list]')) === 'Ford' && (await p.inputValue('#f-veiculo .veiculo-grid .field:nth-child(2) input')) === 'Ka', await p.textContent('#f-veiculo .placa-info'));
  await p.fill('#f-cliente', 'Cliente Socorro');
  await p.click('#f-submit');
  check('socorro exige endereço', (await p.textContent('#new-status')).includes('endereço'));
  await p.fill('#f-endereco', 'Rua B, 10');
  await p.click('#f-submit');
  await p.waitForTimeout(900);
  r = rows('Socorros');
  check('socorro gravado na aba Socorros, sem pagamento informado', r.length === 2 && r[1]['Cliente'] === 'Cliente Socorro' && r[1]['Forma de pagamento'] === '' && r[1]['NF-e'] === '');
  check('Serviços continua com 1 registro', rows('Comercial').length === 1);
  check('socorro gravado com a placa e o veículo puxados', r[1]['Placa'] === 'ABC1D23' && r[1]['Modelo'] === 'Ka' && r[1]['Local'] === 'Externo');

  // ===== Reportar =====
  await p.click('#rep-abrir');
  check('Reportar já marca a função da tela (Socorros)', (await p.textContent('.rep-funcoes button.active')) === 'Socorros');
  await p.click('.rep-funcoes button[data-f="Tabela de preços"]');
  await p.fill('#rep-texto', '=não achei a cópia do canivete do Onix 2020');
  await p.fill('#rep-nome', 'Willian');
  await p.click('#rep-enviar');
  await p.waitForFunction(() => /Recebido/.test(document.getElementById('rep-status').textContent), null, { timeout: 4000 }).catch(() => {});
  const rep = rows('Reportes');
  check('relato gravado na aba Reportes', rep.length === 1 && rep[0]['Função'] === 'Tabela de preços' && rep[0]['Quem'] === 'Willian' && rep[0]['Usuário (login)'] === 'willliantimoteo@gmail.com', JSON.stringify(rep[0]));
  check('relato começando com "=" não vira fórmula', rep[0]['Relato'] === '=não achei a cópia do canivete do Onix 2020');
  const anon = JSON.parse(gas(JSON.stringify({ action: 'reportar', reporte: { funcao: 'Frota (moto)', relato: 'teste sem login' } })));
  check('Reportar funciona sem login (tabela, moto)', anon.ok && rows('Reportes').length === 2);
  const vazio = JSON.parse(gas(JSON.stringify({ action: 'reportar', reporte: { funcao: 'Outro', relato: '' } })));
  check('relato vazio é recusado', !vazio.ok);

  // ===== Orçamento da Central vai para a aba Orcamentos =====
  const po = await c.newPage();
  po.on('pageerror', (e) => errs.push(e.message));
  await po.goto(BASE + '/app/#orcamento');
  await po.waitForTimeout(500);
  await po.click('#o-local button[data-value="Externo"]');
  await po.click('#o-categoria button[data-value="Residencial"]');
  await po.fill('#o-nome', 'Maria Orçamento');
  await po.fill('#o-whats', '19981234567');
  await po.click('#o-add-item');
  await po.fill('#o-itens textarea', 'Troca de segredo');
  await (await po.$$('#o-itens input'))[1].fill('180');
  await po.click('#o-gerar');
  await po.waitForSelector('#modal-enviar:not([hidden])', { timeout: 5000 }).catch(() => {});
  await po.waitForTimeout(800);
  const passo1 = await po.getAttribute('#env-passo1', 'href');
  check('passo 1 abre a conversa do número do cliente com a mensagem', /^https:\/\/wa\.me\/5519981234567\?text=.*or%C3%A7amento/.test(passo1 || ''), passo1);
  check('passo 2 manda o PDF (arquivo, não link)', await po.isVisible('#env-passo2') && !/drive\.google/.test(await po.innerHTML('#enviar-body')));
  await po.evaluate(() => { const a = document.getElementById('env-passo1'); a.addEventListener('click', (e) => e.preventDefault()); a.click(); });
  await po.waitForTimeout(600);
  check('depois do passo 1, o passo 2 vira o botão principal', (await po.getAttribute('#env-passo2', 'class')).includes('whats') && !(await po.getAttribute('#env-passo1', 'class')).includes('whats'));
  check('número do orçamento leva o código do aparelho', /^\d{6}-\d{4}-[A-Z2-9]{2}$/.test(await po.evaluate(() => JSON.parse(localStorage.getItem('orcamentos'))[0].numero)));
  check('formulário limpo depois de gerar', (await po.inputValue('#o-nome')) === '' && (await po.inputValue('#o-whats')) === '');
  await po.evaluate(() => { const h = JSON.parse(localStorage.getItem('orcamentos'))[0]; localStorage.setItem('orcamento-rascunho', JSON.stringify(h)); location.hash = '#home'; });
  await po.waitForTimeout(200);
  await po.evaluate(() => { location.hash = '#orcamento'; });
  await po.waitForTimeout(300);
  check('rascunho que é cópia do orçamento já gerado não volta', (await po.inputValue('#o-nome')) === '');
  await po.evaluate(() => { location.hash = '#home'; });
  let orcs = rows('Orcamentos');
  check('orçamento gravado na aba Orcamentos', orcs.length === 1 && orcs[0]['Cliente'] === 'Maria Orçamento' && orcs[0]['Total'] === 180 && orcs[0]['Local'] === 'Externo' && /Troca de segredo/.test(orcs[0]['Itens']), JSON.stringify(orcs[0]));
  check('fila do aparelho esvaziada', (await po.evaluate(() => localStorage.getItem('orcamentos-fila'))) === '[]');
  // Sem internet: fica na fila e vai quando volta, sem duplicar.
  await c.setOffline(true);
  await po.evaluate(() => window.dispatchEvent(new Event('offline')));
  const reg = await po.evaluate(() => JSON.parse(localStorage.getItem('orcamentos'))[0]);
  await po.evaluate((r) => { const f = [Object.assign({}, r, { id: 'off-1', numero: '999' }), r]; localStorage.setItem('orcamentos-fila', JSON.stringify(f)); }, reg);
  await c.setOffline(false);
  await po.evaluate(() => window.dispatchEvent(new Event('online')));
  await po.waitForTimeout(1200);
  orcs = rows('Orcamentos');
  check('fila reenviada ao voltar a internet, sem duplicar', orcs.length === 2 && orcs[1]['Número'] === 999 && (await po.evaluate(() => localStorage.getItem('orcamentos-fila'))) === '[]', orcs.length + ' linhas');
  // Apps Script ainda antigo: o orçamento espera e a lista avisa.
  await po.route('https://script.google.com/**', (r) => r.fulfill({ contentType: 'application/json', body: JSON.stringify({ ok: false, authFailed: true, error: 'Login inválido' }) }));
  await po.evaluate((r) => localStorage.setItem('orcamentos-fila', JSON.stringify([Object.assign({}, r, { id: 'velho-1', numero: '888' })])), reg);
  await po.evaluate(() => { location.hash = '#orcamentos'; });
  await po.waitForTimeout(300);
  await po.click('#h-fila-enviar');
  await po.waitForTimeout(800);
  check('com Apps Script antigo, a lista avisa o orçamento pendente', await po.isVisible('#h-fila') && /ainda não foi atualizada/.test(await po.textContent('#h-fila')), await po.textContent('#h-fila'));
  await po.unroute('https://script.google.com/**');
  await po.click('#h-fila-enviar');
  await po.waitForTimeout(800);
  check('depois de atualizar, "Tentar agora" envia e o aviso some', await po.isHidden('#h-fila') && rows('Orcamentos').some((x) => x['Número'] === 888));
  const orcVazio = JSON.parse(gas(JSON.stringify({ action: 'orcamento', orcamento: { id: 'x', numero: '1', itens: [] } })));
  check('orçamento sem itens é recusado', !orcVazio.ok);
  await po.close();

  // ===== Caderno técnico (tela Técnico da Central) =====
  const pk = await c.newPage();
  pk.on('pageerror', (e) => errs.push(e.message));
  await pk.goto(BASE + '/app/#tecnico');
  await pk.waitForTimeout(400);
  check('Técnico tem ícones: 4 máquinas, Abertura veicular e Caderno', (await pk.$$('.maquinas .maquina')).length === 6 && await pk.isHidden('#k-lista'));
  await pk.click('a[data-maq="caderno"]');
  await pk.waitForSelector('#screen-tabelas:not([hidden])');
  await pk.waitForTimeout(600);
  check('caderno vazio convida a anotar', /Nenhuma anotação ainda/.test(await pk.textContent('#k-lista')), await pk.textContent('#k-lista'));
  await pk.click('#k-novo');
  await pk.waitForSelector('#screen-anotar:not([hidden])');
  check('anotar não mostra placa', await pk.isHidden('#k-veiculo .placa-input'));
  await pk.click('#k-salvar');
  check('anotar sem máquina é barrado', /Escolha a máquina/.test(await pk.textContent('#k-salvar-status')));
  await pk.click('#k-maquina button[data-value="KM100"]');
  await pk.fill('#k-veiculo input[list]', 'Audi');
  await pk.fill('#k-veiculo .veiculo-grid .field:nth-child(2) input', 'A3');
  await pk.fill('#k-veiculo .veiculo-grid .field:nth-child(3) input', '2015');
  await pk.click('#k-servico button[data-value="Todas perdidas"]');
  await pk.click('#k-servico button[data-value="Leitura de PIN"]');
  await pk.fill('#k-chip', 'ID48');
  await pk.fill('#k-arquivo', '4D0837231R');
  await pk.click('#k-chave button[data-value="Paralela"]');
  await pk.fill('#k-proc', 'Pelo OBD.\nLeu o PIN direto, com internet na máquina.');
  await pk.fill('#k-quem', 'Tiago');
  await pk.reload();
  await pk.waitForTimeout(500);
  check('rascunho da anotação sobrevive a recarregar', (await pk.inputValue('#k-chip')) === 'ID48' && (await pk.getAttribute('#k-maquina button[data-value="KM100"]', 'class')).includes('active'));
  await pk.screenshot({ path: OUT + 'anotar.png', fullPage: true });
  await pk.click('#k-salvar');
  check('resultado é obrigatório', /resultado/.test(await pk.textContent('#k-salvar-status')));
  await pk.click('#k-resultado button[data-value="Deu certo"]');
  await pk.click('#k-salvar');
  await pk.waitForSelector('#screen-tabelas:not([hidden])');
  await pk.waitForTimeout(1200);
  let cad = rows('Caderno tecnico');
  check('anotação gravada na aba Caderno tecnico', cad.length === 1 && cad[0]['Máquina'] === 'KM100' && cad[0]['Marca'] === 'Audi' && cad[0]['Modelo'] === 'A3' && String(cad[0]['Ano']) === '2015' &&
    cad[0]['Serviço'] === 'Todas perdidas, Leitura de PIN' && cad[0]['Chip / transponder'] === 'ID48' && cad[0]['Arquivo / código'] === '4D0837231R' && cad[0]['Chave'] === 'Paralela' &&
    cad[0]['Resultado'] === 'Deu certo' && /OBD/.test(cad[0]['Como foi feito']) && cad[0]['Quem'] === 'Tiago', JSON.stringify(cad[0]));
  check('depois de salvar, formulário limpo', await pk.evaluate(() => !localStorage.getItem('caderno-rascunho')));
  // Linha escrita à mão na planilha (sem ID) também aparece.
  sheets['Caderno tecnico'].appendRow([new Date(), 'KD', 'Carro', 'Chevrolet', 'Cruze', '2019', 'Cópia de chave', 'ID46', 'Cruze KeylessGo', 'Universal', 'Deu certo', 'Gerou na KD', 'Willian', '', '', '']);
  await pk.evaluate(() => { location.hash = '#'; });
  await pk.waitForTimeout(200);
  await pk.evaluate(() => { location.hash = '#tecnico'; });
  await pk.waitForTimeout(200);
  await pk.click('a[data-maq="caderno"]');
  await pk.waitForTimeout(1000);
  check('lista mostra a anotação e a linha escrita à mão', (await pk.$$('.k-item')).length === 2, String((await pk.$$('.k-item')).length));
  await pk.fill('#k-busca', 'audi a3 id48');
  check('busca por carro e chip acha', (await pk.$$('.k-item')).length === 1 && /Audi A3 2015/.test(await pk.textContent('#k-lista')));
  await pk.fill('#k-busca', '4d0837231');
  check('busca por parte do arquivo acha', (await pk.$$('.k-item')).length === 1);
  await pk.fill('#k-busca', 'hilux');
  check('busca sem resultado convida a anotar', /Nada encontrado/.test(await pk.textContent('#k-lista')));
  await pk.fill('#k-busca', '');
  await pk.click('#tb-filtros button[data-value="kd"]');
  check('filtro por máquina', (await pk.$$('.k-item')).length === 1 && /Cruze/.test(await pk.textContent('#k-lista')));
  await pk.click('#tb-filtros button[data-value=""]');
  await pk.click('.k-item summary >> text=Audi A3');
  check('tocar abre o passo a passo', await pk.isVisible('.k-proc-texto >> text=Leu o PIN direto'));
  await pk.screenshot({ path: OUT + 'caderno.png', fullPage: true });
  // Sem internet: guarda, mostra como pendente e sobe depois, sem duplicar.
  await c.setOffline(true);
  await pk.evaluate(() => window.dispatchEvent(new Event('offline')));
  await pk.click('#k-novo');
  await pk.click('#k-maquina button[data-value="VVDi"]');
  await pk.fill('#k-veiculo input[list]', 'Hyundai');
  await pk.fill('#k-veiculo .veiculo-grid .field:nth-child(2) input', 'HB20');
  await pk.click('#k-resultado button[data-value="Não deu"]');
  await pk.click('#k-salvar');
  await pk.waitForTimeout(500);
  check('sem internet: aparece como pendente e com aviso', (await pk.$$('.k-item.pendente')).length === 1 && await pk.isVisible('#k-fila'), await pk.textContent('#k-fila'));
  await c.setOffline(false);
  await pk.evaluate(() => window.dispatchEvent(new Event('online')));
  await pk.waitForTimeout(1200);
  cad = rows('Caderno tecnico');
  check('ao voltar a internet a anotação sobe, sem duplicar', cad.length === 3 && cad.filter((x) => x['Modelo'] === 'HB20').length === 1 && await pk.isHidden('#k-fila') && (await pk.$$('.k-item.pendente')).length === 0, cad.length + ' linhas');
  const kv = JSON.parse(gas(JSON.stringify({ action: 'caderno', anotacao: { id: 'k-x', maquina: 'KD', veiculo: {} } })));
  check('anotação sem carro é recusada', !kv.ok && /sem o carro/.test(kv.error));
  // Abertura veicular: campos próprios, pelo cartão junto das máquinas.
  await pk.evaluate(() => { location.hash = '#tecnico'; });
  await pk.waitForTimeout(200);
  await pk.click('a[data-maq="abertura"]');
  await pk.waitForTimeout(500);
  check('ícone Abertura abre só o caderno da abertura, sem aba de tabela', (await pk.getAttribute('#tb-filtros button[data-value="abertura"]', 'class')).includes('active') && await pk.isHidden('#tb-abas') && /Anotar abertura/.test(await pk.textContent('#k-novo')) && /Nada encontrado|Nenhuma/.test(await pk.textContent('#k-lista')));
  await pk.click('#k-novo');
  await pk.waitForSelector('#screen-anotar:not([hidden])');
  check('anotar a partir da Abertura já marca a categoria e troca os campos', (await pk.getAttribute('#k-maquina button[data-value="Abertura veicular"]', 'class')).includes('active') && await pk.isVisible('#k-abertura') && await pk.isHidden('#k-feito'));
  await pk.fill('#k-veiculo input[list]', 'Volkswagen');
  await pk.fill('#k-veiculo .veiculo-grid .field:nth-child(2) input', 'Gol');
  await pk.fill('#k-veiculo .veiculo-grid .field:nth-child(3) input', '2012');
  await pk.click('#k-ferramenta button[data-value="Lishi"]');
  await pk.fill('#k-perfil', 'HU66');
  await pk.fill('#k-tempo', '4 min');
  await pk.click('#k-por-onde button[data-value="Porta do motorista"]');
  await pk.click('#k-resultado button[data-value="Deu certo"]');
  await pk.screenshot({ path: OUT + 'abertura.png', fullPage: true });
  await pk.click('#k-salvar');
  await pk.waitForSelector('#screen-tabelas:not([hidden])');
  await pk.waitForTimeout(1200);
  const ab = rows('Caderno tecnico').find((x) => x['Modelo'] === 'Gol');
  check('abertura gravada com ferramenta, lâmina, porta e tempo', ab && ab['Máquina'] === 'Abertura veicular' && ab['Ferramenta'] === 'Lishi' && ab['Lâmina / perfil'] === 'HU66' && ab['Por onde abriu'] === 'Porta do motorista' && ab['Tempo (min)'] === 4 && ab['Chip / transponder'] === '', JSON.stringify(ab));
  check('abertura aparece no filtro Abertura', (await pk.$$('.k-item')).length === 1 && /Lishi · Lâmina HU66 · Porta do motorista · 4 min/.test(await pk.textContent('#k-lista')), await pk.textContent('#k-lista'));
  await pk.screenshot({ path: OUT + 'caderno-abertura.png', fullPage: false });
  const kf = JSON.parse(gas(JSON.stringify({ action: 'caderno', anotacao: { id: 'k-y', maquina: '=HYPERLINK("x")', veiculo: { marca: '+cmd' }, resultado: 'Deu certo' } })));
  const kUlt = rows('Caderno tecnico');
  const ultK = kUlt[kUlt.length - 1];
  check('fórmula digitada vira texto na planilha', kf.ok && ultK['Máquina'] === '=HYPERLINK("x")' && ultK['Marca'] === '+cmd', JSON.stringify([ultK['Máquina'], ultK['Marca']]));
  await pk.close();

  // ===== Tabelas das máquinas (KD, VVDi, KM100, Tank) =====
  const pt = await c.newPage();
  pt.on('pageerror', (e) => errs.push(e.message));
  await pt.goto(BASE + '/app/#tecnico');
  await pt.waitForTimeout(500);
  const origs = await pt.$$eval('a[data-orig]', (as) => as.map((a) => a.dataset.orig + '=' + a.getAttribute('href')));
  check('Técnico mantém o botão da planilha original das 4 máquinas', origs.length === 4 && origs.some((o) => /^kd=.*1_1Wbm9siL9g04oC5ybOXvgGzFyti68ws/.test(o)) && origs.some((o) => /^vvdi=.*1yrdAXgRGkDWjwgzFInPf14Ic9mdZd1UTU0UlQIdFFaY/.test(o)) &&
    origs.some((o) => /^km100=.*1pmc3nlsVn4nTWGkv3bNnnBRhP-HTzmaqEEj4zrtDFIg/.test(o)) && origs.some((o) => /^tank=.*1VYZ94MkP_39fgJiikO3o5IpuSB5T_u5sFEo5sJ4XcTQ/.test(o)), origs.join(' '));
  check('Técnico mantém os desenhos das máquinas', (await pt.$$('.maquina .maq-foto img')).length === 4);
  const dados = await pt.evaluate(() => { const d = window.TABELAS_DADOS; return { kd: d.kd.length, vvdi: d.vvdi.length, km: d.km100.length, tank: d.tank.length, obs: d.km100obs.length, custo: JSON.stringify(d).search(/custo|valor venda/i) }; });
  check('dados das tabelas: contagem das planilhas e sem custo/valor de venda', dados.kd === 306 && dados.vvdi === 195 && dados.km === 55 && dados.tank === 31 && dados.obs === 5 && dados.custo < 0, JSON.stringify(dados));
  await pt.click('a[data-maq="kd"]');
  await pt.waitForSelector('#screen-tabelas:not([hidden])');
  check('cartão da máquina abre a busca já filtrada nela', (await pt.getAttribute('#tb-filtros button[data-value="kd"]', 'class')).includes('active') && /Abrir planilha original de KD/.test(await pt.textContent('#tb-orig')));
  await pt.fill('#tb-busca', 'audi a3');
  await pt.fill('#tb-ano', '2003');
  await pt.waitForTimeout(200);
  const resKd = await pt.textContent('#tb-res');
  const antesDeOutros = resKd.split('Outros anos')[0];
  check('KD: A3 2003 mostra os dois arquivos de 2002-2005', /4D0837231A/.test(antesDeOutros) && /4D0837231N/.test(antesDeOutros) && /serve para 2003/.test(antesDeOutros), antesDeOutros.slice(0, 300));
  check('KD: A3 de outros anos fica em "Outros anos", não some', /Outros anos \(2\)/.test(resKd) && !/4D0837231R/.test(antesDeOutros) && /4D0837231R/.test(resKd) && /TT A3 315/.test(resKd));
  check('ano buscado fica em verde no card', (await pt.$$('.tb-ano.sim')).length >= 2);
  const plan = await pt.$$eval('.tb-plan', (as) => as.map((a) => a.getAttribute('href')));
  check('cada linha tem link para a linha original na planilha', plan.length >= 2 && /1_1Wbm9siL9g04oC5ybOXvgGzFyti68ws\/edit#gid=1647985443&range=A3$/.test(plan[0]), plan[0]);
  await pt.click('#tb-abas button[data-aba="caderno"]');
  await pt.waitForTimeout(300);
  check('aba "O que já fizemos" da máquina mostra o caderno dela', await pt.isVisible('#k-lista') && await pt.isHidden('#tb-res') && /Anotar o que fizemos/.test(await pt.textContent('#k-novo')));
  await pt.click('#tb-abas button[data-aba="tabela"]');
  await pt.waitForTimeout(200);
  check('aba Tabela volta com a busca', await pt.isVisible('#tb-res'));
  await pt.waitForSelector('#tb-res .tb-foto img', { timeout: 5000 }).catch(() => {});
  check('foto do arquivo aparece no card certo (A3 3B, linha 3)', (await pt.$$('#tb-res .tb-foto img')).length >= 1 && /Arquivo/.test(await pt.textContent('#tb-res .tb-foto')) &&
    await pt.evaluate(() => { const c = [...document.querySelectorAll('#tb-res .tb-item')].find((x) => x.querySelector('.tb-foto')); return !!c && /4D0837231A/.test(c.textContent); }));
  const guardada = await pt.evaluate(() => new Promise((ok) => { const rq = indexedDB.open('central-fotos-tabelas', 1); rq.onsuccess = () => { const g = rq.result.transaction('fotos').objectStore('fotos').getAllKeys(); g.onsuccess = () => ok(g.result); }; rq.onerror = () => ok([]); }));
  check('foto baixada fica guardada no aparelho (offline)', guardada.length === 1 && guardada[0] === NOME_FOTO, JSON.stringify(guardada));
  await pt.click('#tb-res .tb-foto img');
  check('tocar na foto amplia', await pt.isVisible('.tb-zoom img'));
  await pt.click('.tb-zoom');
  await pt.waitForFunction(() => /guardadas neste aparelho/.test(document.querySelector('#tb-baixar').textContent), null, { timeout: 5000 }).catch(() => {});
  check('as fotos baixam sozinhas, sem clicar em nada, e o app avisa que estão guardadas', /guardadas neste aparelho/.test(await pt.textContent('#tb-baixar')) && (await pt.$$('#tb-baixar button')).length === 0, await pt.textContent('#tb-baixar'));
  await pt.click('#tb-filtros button[data-value=""]');
  await pt.fill('#tb-busca', 'renegade');
  await pt.fill('#tb-ano', '');
  await pt.waitForTimeout(200);
  const resRen = await pt.textContent('#tb-res');
  check('KM100: aviso do Renegade aparece e não mostra custo nem valor de venda', /Só faz a chave seca/.test(resRen) && !/custo|valor venda/i.test(resRen), resRen.slice(0, 300));
  await pt.fill('#tb-busca', 'hu100');
  await pt.waitForTimeout(150);
  check('Tank: acha pelo código da lâmina', /GM AGILE/.test(await pt.textContent('#tb-res')));
  await pt.fill('#tb-busca', 'volkswagen golf');
  await pt.waitForTimeout(150);
  check('apelido da marca: volkswagen acha a aba VOLKS', /GOLF/.test(await pt.textContent('#tb-res')) && /1J0959753A/.test(await pt.textContent('#tb-res')));
  await pt.fill('#tb-busca', 'agile');
  await pt.waitForTimeout(150);
  check('texto da planilha vem exatamente como está (erro de digitação incluso)', /AGILE \(RASIL 09-11/.test(await pt.textContent('#tb-res')) || /AGILE BRASIL 09-11/.test(await pt.textContent('#tb-res')));
  await pt.fill('#tb-ano', '');
  await pt.fill('#tb-busca', 'audi a3 2003');
  await pt.waitForTimeout(200);
  const resTxt = await pt.textContent('#tb-res');
  const antesTxt = resTxt.split('Outros anos')[0];
  check('ano digitado junto do carro ("audi a3 2003") vira filtro de ano', /4D0837231A/.test(antesTxt) && /4D0837231N/.test(antesTxt) && /Outros anos \(2\)/.test(resTxt), antesTxt.slice(0, 200));
  await pt.fill('#tb-busca', 'audi a3');
  await pt.fill('#tb-ano', '2003');
  await pt.waitForTimeout(150);
  await pt.click('.tb-fiz >> nth=0');
  await pt.waitForSelector('#screen-anotar:not([hidden])');
  const rasc = await pt.evaluate(() => JSON.parse(localStorage.getItem('caderno-rascunho')));
  check('"Já fizemos este" abre o Anotar com máquina, carro, ano e arquivo', rasc && rasc.maquina === 'KD' && rasc.veiculo.modelo === "A-3 (3B)" && rasc.veiculo.marca === 'Audi' && rasc.veiculo.ano === '2003' && /^4D0837231/.test(rasc.arquivo), JSON.stringify(rasc));
  await pt.goto(BASE + '/app/#tabelas');
  await pt.waitForTimeout(300);
  await pt.fill('#tb-busca', 'cruze');
  await pt.fill('#tb-ano', '2016');
  await pt.waitForTimeout(200);
  await pt.screenshot({ path: OUT + 'tabelas.png', fullPage: false });
  await pt.close();

  // Finalizar o registro antigo (colunas novas acrescentadas depois)
  await p.click('.service-card >> text=Cliente Antigo');
  await p.click('#detail-body button[data-action="finalizar"]');
  await p.click('#fin-pag-forma button[data-value="Dinheiro"]');
  await p.click('#fin-pag-nfe button[data-value="Não"]');
  await p.click('#fin-ok');
  await p.waitForSelector('#modal-finalizar.open', { state: 'detached', timeout: 5000 }).catch(()=>{}); await p.waitForFunction(() => !document.querySelector('#modal-finalizar').classList.contains('open'), null, { timeout: 5000 }); await p.waitForTimeout(300);
  const antigo = rows('Socorros').find((x) => x['ID'] === 'old-1');
  check('registro antigo finalizado com valor orçado e Dinheiro', antigo['Status'] === 'Finalizado' && antigo['Valor final'] === 150 && antigo['Forma de pagamento'] === 'Dinheiro', JSON.stringify([antigo['Status'], antigo['Valor final']]));

  // ===== Sessão longa: continua logado mesmo com o crachá do Google vencido =====
  check('sessão longa salva no celular', !!(await p.evaluate(() => localStorage.getItem('socorro-sessao'))));
  await p.evaluate(() => sessionStorage.clear());
  const realNow = Date.now;
  ctx.Date = class extends Date { static now() { return realNow() + 200 * 24 * 3600 * 1000; } };
  await p.goto(BASE + '/socorro/?livro=comercial');
  await p.waitForSelector('.service-card', { timeout: 5000 });
  check('200 dias depois, ainda entra sem login', await p.isHidden('#login-screen'));
  ctx.Date = Date;
  check('nenhum crachá do Google guardado depois da sessão', (await p.evaluate(() => sessionStorage.getItem('socorro-crachá'))) === null);

  // ===== Abre direto na lista, sem tela de "Verificando acesso" =====
  // Planilha lenta (4 s): a lista guardada aparece na hora.
  await p.route('https://script.google.com/**', async (r) => {
    await new Promise((ok) => setTimeout(ok, 4000));
    r.fulfill({ contentType: 'application/json', body: gas(r.request().postData() || '') });
  });
  await p.goto(BASE + '/socorro/?livro=comercial');
  await p.waitForTimeout(700);
  check('abre direto: sem tela de login e com a lista guardada', await p.isHidden('#login-screen') && await p.isVisible('#app') && (await p.$$('.service-card')).length > 0 && !(await p.textContent('#login-status')).includes('Verificando'));
  await p.waitForTimeout(4500);
  check('depois confere com a planilha por trás, sem piscar', await p.isVisible('#app') && (await p.$$('.service-card')).length > 0);
  // Sem conexão: continua na lista guardada, com aviso.
  await p.unroute('https://script.google.com/**');
  await p.route('https://script.google.com/**', (r) => r.abort());
  await p.goto(BASE + '/socorro/?livro=comercial');
  await p.waitForTimeout(1200);
  check('sem conexão: mostra a última lista com aviso, sem pedir login', await p.isVisible('#app') && (await p.$$('.service-card')).length > 0 && await p.isVisible('#aviso-conexao') && await p.isHidden('#login-screen'));
  await p.unroute('https://script.google.com/**');
  await p.route('https://script.google.com/**', async (r) => {
    r.fulfill({ contentType: 'application/json', body: gas(r.request().postData() || '') });
  });
  await p.click('#aviso-conexao button');
  await p.waitForTimeout(1000);
  check('"Tentar de novo" atualiza e o aviso some', !(await p.$('#aviso-conexao')));
  await p.unroute('https://script.google.com/**');

  // ===== Tirar alguém da lista derruba a sessão dele na hora =====
  const sessAdmin = await p.evaluate(() => localStorage.getItem('socorro-sessao'));
  JSON.parse(gas(JSON.stringify({ action: 'saveUser', sessao: sessAdmin, livro: 'socorro', data: { email: 'tecnico@gmail.com', nome: 'Técnico', perfil: 'Técnico' } })));
  const sTec = JSON.parse(gas(JSON.stringify({ action: 'session', idToken: TOK('tecnico@gmail.com'), livro: 'socorro' })));
  check('técnico cadastrado recebe sessão', sTec.ok && !!sTec.sessao);
  check('sessão do técnico funciona', JSON.parse(gas(JSON.stringify({ action: 'list', sessao: sTec.sessao, livro: 'socorro' }))).ok === true);
  JSON.parse(gas(JSON.stringify({ action: 'deleteUser', sessao: sessAdmin, livro: 'socorro', email: 'tecnico@gmail.com' })));
  const depois = JSON.parse(gas(JSON.stringify({ action: 'list', sessao: sTec.sessao, livro: 'socorro' })));
  check('removido da lista: sessão recusada na hora', depois.ok === false && depois.authFailed === true);
  const sTec2 = JSON.parse(gas(JSON.stringify({ action: 'session', idToken: TOK('willliantimoteo@gmail.com'), livro: 'socorro' })));
  const agoraReal = Date.now;
  ctx.Date = class extends Date { static now() { return agoraReal() + 400 * 24 * 3600 * 1000; } };
  const vencida = JSON.parse(gas(JSON.stringify({ action: 'list', sessao: sTec2.sessao, livro: 'socorro' })));
  ctx.Date = Date;
  check('sessão parada há mais de 1 ano vence', vencida.ok === false && vencida.authFailed === true && /falta de uso/.test(vencida.error), vencida.error);
  const falsa = JSON.parse(gas(JSON.stringify({ action: 'list', sessao: 'inventada', livro: 'socorro' })));
  check('sessão inventada é recusada', falsa.ok === false && falsa.authFailed === true);
  check('nenhuma sessão guardada em texto puro', !Object.keys(props).some((k) => k.includes(sessAdmin)) && !Object.values(props).some((v) => v.includes(sessAdmin)));

  // ===== Sair da conta apaga o crachá =====
  await p.click('#user-chip');
  await p.click('#btn-logout');
  await p.waitForTimeout(500);
  const sessaoNoServidor = JSON.parse(gas(JSON.stringify({ action: 'list', sessao: sessAdmin, livro: 'socorro' })));
  check('"Sair" apaga a sessão também no Apps Script', sessaoNoServidor.ok === false);
  await p.goto(BASE + '/socorro/?livro=comercial');
  await p.waitForTimeout(600);
  check('depois de "Sair", volta a pedir login', await p.isVisible('#fake-login') && await p.isHidden('#app'));
  check('"Sair" apaga do celular o usuário e as listas guardadas', await p.evaluate(() => !localStorage.getItem('socorro-usuario') && !localStorage.getItem('socorro-lista-comercial') && !localStorage.getItem('socorro-lista-socorro')));

  // ===== Crachá expirado não é reaproveitado =====
  await p.evaluate(() => {
    const exp = Math.floor(Date.now() / 1000) - 10;
    const corpo = btoa(JSON.stringify({ exp })).replace(/=+$/, '');
    sessionStorage.setItem('socorro-crachá', 'x.' + corpo + '.y');
  });
  await p.reload();
  await p.waitForTimeout(600);
  check('crachá vencido não entra sozinho', await p.isVisible('#fake-login') && await p.isHidden('#app'));

  // ===== Backend antigo: Serviços recusa entrar =====
  simularBackendAntigo = true;
  await p.goto(BASE + '/socorro/?livro=comercial');
  await p.click('#fake-login');
  await p.waitForTimeout(800);
  check('com Apps Script antigo, Serviços avisa e não entra', (await p.textContent('#login-status')).includes('versão antiga') && await p.isHidden('#app'));
  simularBackendAntigo = false;

  // ===== Backend recusa valores fora da lista =====
  const bad = JSON.parse(gas(JSON.stringify({ action: 'create', idToken: TOK('willliantimoteo@gmail.com'), livro: 'comercial', data: { clienteNome: 'x', formaPagamento: 'Cheque' } })));
  check('backend recusa forma de pagamento fora da lista', bad.ok === false && /inválida/.test(bad.error));
  const semLogin = JSON.parse(gas(JSON.stringify({ action: 'list', idToken: 'xx', livro: 'comercial' })));
  check('backend recusa sem login válido', semLogin.ok === false && semLogin.authFailed === true);
  const estranho = JSON.parse(gas(JSON.stringify({ action: 'list', idToken: TOK('willliantimoteo@gmail.com'), livro: 'hack' })));
  check('backend recusa livro desconhecido', estranho.ok === false);
  const intruso = JSON.parse(gas(JSON.stringify({ action: 'list', idToken: TOK('estranho@gmail.com'), livro: 'comercial' })));
  check('conta fora da lista não entra', intruso.ok === false && intruso.authFailed === true);

  // ===== Planilha reorganizada à mão: colunas movidas, "id" minúsculo =====
  const T = TOK('willliantimoteo@gmail.com');
  const call = (o) => JSON.parse(gas(JSON.stringify(Object.assign({ idToken: T }, o))));
  const inverteColunas = (sh) => { const w = sh.getLastColumn(); sh.d = sh.d.map((r) => { const o = []; for (let i = 0; i < w; i++) o.push(r[i] === undefined ? '' : r[i]); return o.reverse(); }); };
  const COLS = vm.runInContext('COLUMNS', ctx);
  // "id" escrito à mão em A, resto fora de ordem e um "ID" que o app criou
  // no fim enquanto A1 estava vazio (registro b-2 tem ID só lá).
  const mex = ['id'].concat(COLS.slice(1).reverse(), ['ID']);
  const linhaMex = (v) => mex.map((h, i) => (i === 0 ? v.a || '' : i === mex.length - 1 ? v.fim || '' : v[h] !== undefined ? v[h] : ''));
  sheets.Socorros.d = [mex.slice(),
    linhaMex({ a: 'a-1', 'Cliente': 'Antigo A', 'Status': 'Pendente', 'Criado em': new Date() }),
    linhaMex({ fim: 'b-2', 'Cliente': 'Só no fim', 'Status': 'Pendente', 'Criado em': new Date() })];
  let lst = call({ action: 'list', livro: 'socorro' });
  const porId = Object.fromEntries((lst.items || []).map((x) => [x.id, x]));
  check('planilha mexida: lista acha "id" minúsculo e o ID do fim', lst.ok && porId['a-1'] && porId['a-1'].clienteNome === 'Antigo A' && porId['b-2'] && porId['b-2'].clienteNome === 'Só no fim', JSON.stringify(lst).slice(0, 200));
  const fin = call({ action: 'setStatus', livro: 'socorro', id: 'b-2', status: 'Finalizado', data: { valorFinal: 90, formaPagamento: 'Pix' } });
  const cSt = mex.indexOf('Status'), cVf = mex.indexOf('Valor final');
  check('planilha mexida: finaliza registro com ID só no fim', fin.ok && sheets.Socorros.d[2][cSt] === 'Finalizado' && sheets.Socorros.d[2][cVf] === 90, JSON.stringify(fin));
  const largura = sheets.Socorros.d[0].length;
  const novo = call({ action: 'create', livro: 'socorro', data: { clienteNome: 'Novo Mexido', descricao: 'teste' } });
  const ult = sheets.Socorros.d[sheets.Socorros.d.length - 1];
  check('planilha mexida: novo registro sai nas colunas certas, sem coluna extra', novo.ok && sheets.Socorros.d[0].length === largura && ult[0] === novo.item.id && ult[mex.length - 1] === novo.item.id && ult[mex.indexOf('Cliente')] === 'Novo Mexido' && ult[mex.indexOf('Status')] === 'Pendente', JSON.stringify(sheets.Socorros.d[0].slice(-3)));

  inverteColunas(sheets.Usuarios);
  sheets.Usuarios.d[0] = sheets.Usuarios.d[0].map((h) => (h === 'E-mail' ? 'email' : h));
  check('Usuarios com colunas movidas: login continua', call({ action: 'list', livro: 'socorro' }).ok === true);
  const us = call({ action: 'saveUser', livro: 'socorro', data: { email: 'novo@gmail.com', nome: 'Novo', perfil: 'Técnico' } });
  const uRow = rows('Usuarios').find((x) => x['email'] === 'novo@gmail.com');
  check('Usuarios com colunas movidas: cadastro vai nas colunas certas', us.ok && uRow && uRow['Nome'] === 'Novo' && uRow['Perfil'] === 'Técnico' && uRow['Ativo'] === 'Sim', JSON.stringify(uRow));

  inverteColunas(sheets.Orcamentos);
  const orcMex = { id: 'mex-1', numero: '261212-0900-TT', nome: 'Cliente Mexido', total: 77, itens: [{ desc: 'Cópia', qtd: 1, valor: 77 }] };
  gas(JSON.stringify({ action: 'orcamento', orcamento: orcMex }));
  gas(JSON.stringify({ action: 'orcamento', orcamento: orcMex }));
  const om = rows('Orcamentos').filter((x) => x['ID'] === 'mex-1');
  check('Orcamentos com colunas movidas: grava certo e não duplica', om.length === 1 && om[0]['Cliente'] === 'Cliente Mexido' && om[0]['Total'] === 77, JSON.stringify(om));

  inverteColunas(sheets.Reportes);
  gas(JSON.stringify({ action: 'reportar', reporte: { funcao: 'Outro', relato: 'relato mexido' } }));
  const rm = rows('Reportes').filter((x) => x['Relato'] === 'relato mexido');
  check('Reportes com colunas movidas: grava certo', rm.length === 1 && rm[0]['Situação'] === 'Novo' && rm[0]['Função'] === 'Outro', JSON.stringify(rm));

  const dg = ctx.diag().s;
  check('diagnóstico mostra as abas e aponta o "id" repetido', /Aba "Socorros"/.test(dg) && /título repetido: "ID"/.test(dg) && /Escrita diferente, mas funciona: "id"/.test(dg) && /\[OK\] Aba "Orcamentos"/.test(dg), dg);
  console.log('\n' + dg + '\n');

  check('sem erros de JavaScript na página', errs.length === 0, errs.join(' | '));
  console.log(results.join('\n'));
  console.log('\nCabeçalho final Socorros:', sheets.Socorros.d[0].join(' | '));
  await b.close();
})().catch((e) => { console.log(results.join('\n')); console.error('ERRO NO TESTE:', e.message); process.exit(1); });
