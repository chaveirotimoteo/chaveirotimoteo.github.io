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
const ctx = {
  SpreadsheetApp: { getActiveSpreadsheet: () => ss },
  UrlFetchApp: {
    fetch(url) {
      const tok = decodeURIComponent(url.split('id_token=')[1] || '');
      const ok = tok.startsWith('tok-');
      return {
        getResponseCode: () => (ok ? 200 : 400),
        getContentText: () => JSON.stringify({ aud: ctx.CLIENT_ID, email_verified: 'true', exp: String(Math.floor(Date.now() / 1000) + 3600), email: tok.slice(4), name: 'Teste' }),
      };
    },
  },
  ContentService: { MimeType: { JSON: 'json', TEXT: 'text' }, createTextOutput: (s) => ({ s, setMimeType() { return this; } }) },
  Utilities: {
    getUuid: () => crypto.randomUUID(),
    base64Decode: (b) => Array.from(Buffer.from(b, 'base64')),
    base64Encode: (a) => Buffer.from(a).toString('base64'),
    newBlob: (bytes, mime, name) => ({ bytes, mime, name }),
  },
  DriveApp: {
    getFoldersByName: () => ({ hasNext: () => false }),
    createFolder: (n) => ({ createFile: (blob) => { const id = 'f' + crypto.randomBytes(14).toString('hex'); files[id] = blob; return { getId: () => id }; } }),
    getFileById: (id) => ({ getBlob: () => ({ getContentType: () => files[id].mime, getBytes: () => files[id].bytes }) }),
    getRootFolder: () => ({}),
  },
  Logger: { log: () => {} },
  console,
};
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(ROOT + '/socorro/apps-script/Code.gs', 'utf8'), ctx);
ctx.CLIENT_ID = vm.runInContext('CLIENT_ID', ctx);

let simularBackendAntigo = false;
function gas(body) {
  const out = ctx.doPost({ postData: { contents: body } });
  if (simularBackendAntigo) {
    const j = JSON.parse(out.s); delete j.livros; return JSON.stringify(j);
  }
  return out.s;
}

// ---------- Login do Google simulado ----------
const GSI = `window.google={accounts:{id:{
  initialize(o){this.cb=o.callback;},
  renderButton(el){const b=document.createElement('button');b.id='fake-login';b.textContent='Entrar (teste)';b.onclick=()=>this.cb({credential:'tok-willliantimoteo@gmail.com'});el.appendChild(b);},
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
  check('serviço gravado na aba Comercial (na loja, sem endereço)', r.length === 1 && r[0]['Local'] === 'Na loja', JSON.stringify(r[0] && r[0]['Local']));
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
  await p.screenshot({ path: OUT + 'finalizar.png' });
  await p.click('#fin-ok');
  await p.waitForSelector('#modal-finalizar.open', { state: 'detached', timeout: 5000 }).catch(()=>{}); await p.waitForFunction(() => !document.querySelector('#modal-finalizar').classList.contains('open'), null, { timeout: 5000 }); await p.waitForTimeout(300);
  r = rows('Comercial');
  check('finalizado com valor 1.234,56', r[0]['Status'] === 'Finalizado' && r[0]['Valor final'] === 1234.56, r[0]['Status'] + ' ' + r[0]['Valor final']);
  check('pagamento Crédito 3x, NF-e Não, CNPJ limpo', r[0]['Forma de pagamento'] === 'Crédito 3x' && r[0]['NF-e'] === 'Não' && r[0]['CNPJ NF-e'] === '');

  // Correção (admin): volta a ter nota, sem CNPJ
  await p.click('.service-card');
  await p.click('#detail-body button[data-action="editar"]');
  await p.click('#e-pag-nfe button[data-value="Sim"]');
  await p.click('#e-pag-forma button[data-value="Boleto"]');
  await p.click('#e-save');
  await p.waitForTimeout(800);
  r = rows('Comercial');
  check('correção do admin grava Boleto + NF-e Sim sem CNPJ', r[0]['Forma de pagamento'] === 'Boleto' && r[0]['NF-e'] === 'Sim' && r[0]['CNPJ NF-e'] === '', JSON.stringify([r[0]['Forma de pagamento'], r[0]['NF-e'], r[0]['CNPJ NF-e']]));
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

  // ===== Socorros =====
  await p.goto(BASE + '/socorro/');
  await p.click('#fake-login');
  await p.waitForSelector('.service-card');
  check('lista de socorros mostra o registro antigo', (await p.textContent('#main')).includes('Cliente Antigo'));
  check('aba antiga ganhou as colunas novas', ['Local', 'Forma de pagamento', 'NF-e', 'CNPJ NF-e'].every((k) => sheets.Socorros.d[0].includes(k)));
  check('campo Local não aparece no socorro', await p.isHidden('#f-local-wrap'));
  await p.click('#fab-new');
  await p.fill('#f-cliente', 'Cliente Socorro');
  await p.click('#f-submit');
  check('socorro exige endereço', (await p.textContent('#new-status')).includes('endereço'));
  await p.fill('#f-endereco', 'Rua B, 10');
  await p.click('#f-submit');
  await p.waitForTimeout(900);
  r = rows('Socorros');
  check('socorro gravado na aba Socorros, sem pagamento informado', r.length === 2 && r[1]['Cliente'] === 'Cliente Socorro' && r[1]['Forma de pagamento'] === '' && r[1]['NF-e'] === '');
  check('Serviços continua com 1 registro', rows('Comercial').length === 1);

  // Finalizar o registro antigo (colunas novas acrescentadas depois)
  await p.click('.service-card >> text=Cliente Antigo');
  await p.click('#detail-body button[data-action="finalizar"]');
  await p.click('#fin-pag-forma button[data-value="Dinheiro"]');
  await p.click('#fin-pag-nfe button[data-value="Não"]');
  await p.click('#fin-ok');
  await p.waitForSelector('#modal-finalizar.open', { state: 'detached', timeout: 5000 }).catch(()=>{}); await p.waitForFunction(() => !document.querySelector('#modal-finalizar').classList.contains('open'), null, { timeout: 5000 }); await p.waitForTimeout(300);
  const antigo = rows('Socorros').find((x) => x['ID'] === 'old-1');
  check('registro antigo finalizado com valor orçado e Dinheiro', antigo['Status'] === 'Finalizado' && antigo['Valor final'] === 150 && antigo['Forma de pagamento'] === 'Dinheiro', JSON.stringify([antigo['Status'], antigo['Valor final']]));

  // ===== Backend antigo: Serviços recusa entrar =====
  simularBackendAntigo = true;
  await p.goto(BASE + '/socorro/?livro=comercial');
  await p.click('#fake-login');
  await p.waitForTimeout(800);
  check('com Apps Script antigo, Serviços avisa e não entra', (await p.textContent('#login-status')).includes('versão antiga') && await p.isHidden('#app'));
  simularBackendAntigo = false;

  // ===== Backend recusa valores fora da lista =====
  const bad = JSON.parse(gas(JSON.stringify({ action: 'create', idToken: 'tok-willliantimoteo@gmail.com', livro: 'comercial', data: { clienteNome: 'x', formaPagamento: 'Cheque' } })));
  check('backend recusa forma de pagamento fora da lista', bad.ok === false && /inválida/.test(bad.error));
  const semLogin = JSON.parse(gas(JSON.stringify({ action: 'list', idToken: 'xx', livro: 'comercial' })));
  check('backend recusa sem login válido', semLogin.ok === false && semLogin.authFailed === true);
  const estranho = JSON.parse(gas(JSON.stringify({ action: 'list', idToken: 'tok-willliantimoteo@gmail.com', livro: 'hack' })));
  check('backend recusa livro desconhecido', estranho.ok === false);
  const intruso = JSON.parse(gas(JSON.stringify({ action: 'list', idToken: 'tok-estranho@gmail.com', livro: 'comercial' })));
  check('conta fora da lista não entra', intruso.ok === false && intruso.authFailed === true);

  check('sem erros de JavaScript na página', errs.length === 0, errs.join(' | '));
  console.log(results.join('\n'));
  console.log('\nCabeçalho final Socorros:', sheets.Socorros.d[0].join(' | '));
  await b.close();
})().catch((e) => { console.log(results.join('\n')); console.error('ERRO NO TESTE:', e.message); process.exit(1); });
