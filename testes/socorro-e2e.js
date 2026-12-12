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
    createFolder: (n) => ({ createFile: (blob) => { const id = 'f' + crypto.randomBytes(14).toString('hex'); files[id] = Object.assign({ folder: n }, blob); return { getId: () => id, setSharing: (a, p) => { files[id].sharing = a + '/' + p; } }; } }),
    Access: { ANYONE_WITH_LINK: 'ANYONE_WITH_LINK' }, Permission: { VIEW: 'VIEW' },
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
  await c.route('https://script.google.com/**', async (r) => {
    r.fulfill({ contentType: 'application/json', body: gas(r.request().postData() || '') });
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
  await po.waitForFunction(() => { const b = document.getElementById('env-direto'); return b && b.getAttribute('href'); }, null, { timeout: 5000 }).catch(() => {});
  const hrefDireto = await po.getAttribute('#env-direto', 'href');
  check('"Enviar no WhatsApp" vai direto para o número do cliente com o link do PDF', /^https:\/\/wa\.me\/5519981234567\?text=/.test(hrefDireto || '') && /drive\.google\.com%2Ffile%2Fd%2F/.test(hrefDireto || ''), hrefDireto);
  const pdfs = Object.values(files).filter((f) => f.folder === 'Orçamentos - PDF');
  check('PDF guardado no Drive, visível só para quem tem o link', pdfs.length === 1 && pdfs[0].sharing === 'ANYONE_WITH_LINK/VIEW' && String(pdfs[0].mime) === 'application/pdf');
  check('número do orçamento leva o código do aparelho', /^\d{6}-\d{4}-[A-Z2-9]{2}$/.test(await po.evaluate(() => JSON.parse(localStorage.getItem('orcamentos'))[0].numero)));
  check('formulário limpo depois de gerar', (await po.inputValue('#o-nome')) === '' && (await po.inputValue('#o-whats')) === '');
  await po.evaluate(() => { const h = JSON.parse(localStorage.getItem('orcamentos'))[0]; localStorage.setItem('orcamento-rascunho', JSON.stringify(h)); location.hash = '#home'; });
  await po.waitForTimeout(200);
  await po.evaluate(() => { location.hash = '#orcamento'; });
  await po.waitForTimeout(300);
  check('rascunho que é cópia do orçamento já gerado não volta', (await po.inputValue('#o-nome')) === '');
  await po.evaluate(() => { location.hash = '#home'; });
  let orcs = rows('Orcamentos');
  check('orçamento gravado na aba Orcamentos, com o link do PDF', orcs.length === 1 && orcs[0]['Cliente'] === 'Maria Orçamento' && orcs[0]['Total'] === 180 && /drive\.google\.com/.test(orcs[0]['PDF']) && orcs[0]['Local'] === 'Externo' && /Troca de segredo/.test(orcs[0]['Itens']), JSON.stringify(orcs[0]));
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

  check('sem erros de JavaScript na página', errs.length === 0, errs.join(' | '));
  console.log(results.join('\n'));
  console.log('\nCabeçalho final Socorros:', sheets.Socorros.d[0].join(' | '));
  await b.close();
})().catch((e) => { console.log(results.join('\n')); console.error('ERRO NO TESTE:', e.message); process.exit(1); });
