// Teste das funções de fotos das tabelas (Apps Script), com Drive e planilhas simulados.
const fs = require('fs'), vm = require('vm'), crypto = require('crypto'), path = require('path');
const ROOT = path.join(__dirname, '..');
const arquivos = {};   // nome -> { bytes, tipo }
const pasta = {
  getFilesByName: (n) => { const a = arquivos[n] ? [{ getBlob: () => ({ getDataAsString: () => Buffer.from(arquivos[n].bytes).toString(), getContentType: () => arquivos[n].tipo, getBytes: () => arquivos[n].bytes }), setContent: (t) => { arquivos[n].bytes = Array.from(Buffer.from(t)); } }] : []; let i = 0; return { hasNext: () => i < a.length, next: () => a[i++] }; },
  createFile: (a, b, c) => { const blob = typeof a === 'string' ? { name: a, bytes: Array.from(Buffer.from(b)), tipo: c } : { name: a.__nome, bytes: a.__bytes, tipo: a.__tipo }; arquivos[blob.name] = { bytes: blob.bytes, tipo: blob.tipo }; return {}; },
};
const img = (id) => ({ getContentUrl: () => 'https://exemplo/' + id });
const abas = {
  AUDI: [['CARRO', '', 'ANO', 'ARQUIVO'], ['A3', '', '2002', img('x')], ['A3', '', '2002', img('x')], ['A4', img('y'), '2003', '']],
  'CHRYSLER ': [['CARRO', '', 'ANO', 'ARQUIVO'], ['', '', '', img('z')]],
  MONTADORAS: [[img('nao-deve-entrar')]],
};
const sheet = (n) => ({ getName: () => n, getDataRange: () => ({ getValues: () => abas[n] }) });
const ctx = {
  SpreadsheetApp: { getActiveSpreadsheet: () => ({}), openById: () => ({ getName: () => 'tabela', getSheets: () => Object.keys(abas).map(sheet), getSheetByName: (n) => (abas[n] ? { getRange: () => ({ getValue: () => abas[n][1][3] }) } : null) }) },
  UrlFetchApp: { fetch: (u) => ({ getResponseCode: () => 200, getHeaders: () => ({ 'Content-Type': 'image/jpeg' }), getBlob: () => ({ getContentType: () => 'image/jpeg', getBytes: () => Array.from(Buffer.from('foto-' + u.split('/').pop().replace(/=w700$/, ''))), setName(n) { this.__nome = n; return this; }, get __bytes() { return Array.from(Buffer.from('foto-' + u.split('/').pop().replace(/=w700$/, ''))); }, __tipo: 'image/jpeg' }) }) },
  ScriptApp: { getOAuthToken: () => 'tok' },
  Utilities: { DigestAlgorithm: { MD5: 'md5' }, computeDigest: (a, bytes) => Array.from(crypto.createHash('md5').update(Buffer.from(bytes)).digest()).map((b) => (b > 127 ? b - 256 : b)), base64Encode: (a) => Buffer.from(a).toString('base64') },
  DriveApp: { getFoldersByName: () => ({ hasNext: () => true, next: () => pasta }), createFolder: () => pasta },
  Logger: { log: () => {} }, ContentService: {}, console,
};
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(ROOT + '/socorro/apps-script/Code.gs', 'utf8'), ctx);
const r = [];
const ok = (n, c, e) => r.push((c ? 'OK   ' : 'FALHA') + ' ' + n + (e ? ' → ' + e : ''));
const resumo = ctx.exportarFotos();
const idx = ctx.fotosIndiceApp();
ok('exportar: acha as fotos pela linha e coluna (kd e vvdi), ignora MONTADORAS', !!idx['kd|AUDI|2D'] && !!idx['kd|AUDI|4B'] && !!idx['vvdi|AUDI|4B'] && !!idx['kd|CHRYSLER|2D'] && !Object.keys(idx).some((k) => /MONTADORAS/.test(k)), JSON.stringify(idx));
ok('exportar: foto igual em duas linhas guarda um arquivo só', idx['kd|AUDI|2D'] === idx['kd|AUDI|3D']);
ok('aba com espaço no nome é guardada sem o espaço', Object.keys(idx).some((k) => k === 'kd|CHRYSLER|2D'));
ok('resumo diz que terminou e conta as imagens diferentes', /TERMINOU/.test(resumo) && /diferentes guardadas: 3/.test(resumo), resumo);
const nomes = [...new Set(Object.values(idx))];
ok('3 imagens diferentes viram 3 arquivos (+ índice)', nomes.length === 3 && Object.keys(arquivos).filter((n) => /\.jpg$/.test(n)).length === 3, nomes.join(','));
const lote = ctx.fotosLoteApp(nomes.concat(['../segredo.txt', 'naoexiste.jpg']));
ok('lote devolve base64 só dos nomes válidos', Object.keys(lote).length === 3 && Object.values(lote).every((v) => /^data:image\/jpeg;base64,/.test(v)), Object.keys(lote).join(','));
const resumo2 = ctx.exportarFotos();
ok('rodar de novo não duplica nada', Object.keys(ctx.fotosIndiceApp()).length === Object.keys(idx).length && /TERMINOU/.test(resumo2));
console.log(r.join('\n'));
process.exit(r.some((x) => x.startsWith('FALHA')) ? 1 : 0);
