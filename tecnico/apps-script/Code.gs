/**
 * Chaveiro Timóteo — Técnico (tabelas e guias técnicos) AO VIVO.
 *
 * Este script fica DENTRO da planilha "Técnico" (Extensões › Apps Script)
 * e entrega as abas para a tela Técnico da Central. Alterou a planilha,
 * o app mostra na próxima abertura, sem publicar nada no site.
 *
 * Regras:
 *  - cada ABA vira uma aba no app (ex.: KD, VVDi, Tank 2M2, KM100 Autel,
 *    Guias). Abas ocultas ou com nome começando por "_" ficam de fora;
 *  - a 1ª linha é o cabeçalho: os nomes das colunas aparecem no app;
 *  - linhas totalmente vazias são ignoradas;
 *  - célula com link (http...) vira um botão "Abrir" no app.
 *
 * Para começar com as abas e colunas sugeridas, rode uma vez a função
 * criarModelo (ela só cria o que ainda não existe, não apaga nada).
 *
 * O app só LÊ: doGet não altera nada na planilha.
 */

var VERSAO = '2026-12-06-1';

function doGet(e) {
  var out;
  try {
    out = { ok: true, versao: VERSAO, abas: lerAbas() };
  } catch (err) {
    out = { ok: false, error: err && err.message ? err.message : String(err) };
  }
  return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
}

function texto(v, mostrado) {
  if (v instanceof Date) return mostrado;
  if (typeof v === 'number') return mostrado || String(v);
  return String(v == null ? '' : v).trim();
}

function lerAbas() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var abas = [];
  ss.getSheets().forEach(function (sheet) {
    var nome = sheet.getName();
    if (sheet.isSheetHidden() || /^_/.test(nome)) return;
    var range = sheet.getDataRange();
    var valores = range.getValues();
    var mostrados = range.getDisplayValues();
    if (!valores.length) return;

    var colunas = valores[0].map(function (h, j) { return texto(h, mostrados[0][j]); });
    // corta colunas vazias no fim do cabeçalho
    var n = colunas.length;
    while (n > 0 && !colunas[n - 1]) n--;
    colunas = colunas.slice(0, n);
    if (!n) return;

    var linhas = [];
    for (var i = 1; i < valores.length; i++) {
      var linha = [];
      var temAlgo = false;
      for (var j = 0; j < n; j++) {
        var t = texto(valores[i][j], mostrados[i][j]);
        if (t) temAlgo = true;
        linha.push(t);
      }
      if (temAlgo) linhas.push(linha);
    }
    abas.push({ nome: nome, colunas: colunas, linhas: linhas });
  });
  return abas;
}

// Cria as abas sugeridas com o cabeçalho (só as que ainda não existem).
function criarModelo() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var modelo = [
    ['KD', ['Marca do alarme', 'Modelo / controle', 'Frequência', 'Arquivo / controle KD', 'Observação']],
    ['VVDi', ['Marca do alarme', 'Modelo / controle', 'Frequência', 'Arquivo / controle VVDi', 'Observação']],
    ['Tank 2M2', ['Marca', 'Modelo', 'Ano', 'Lâmina / perfil', 'Código de corte', 'Garra', 'Observação']],
    ['KM100 Autel', ['Marca', 'Modelo', 'Ano', 'Chip / transponder', 'O que faz', 'Observação']],
    ['Guias', ['Título', 'Máquina', 'Passo a passo', 'Link (vídeo ou PDF)']],
  ];
  modelo.forEach(function (m) {
    var sheet = ss.getSheetByName(m[0]);
    if (!sheet) sheet = ss.insertSheet(m[0]);
    if (sheet.getLastRow() === 0) {
      sheet.getRange(1, 1, 1, m[1].length).setValues([m[1]]).setFontWeight('bold').setBackground('#f2c94c');
      sheet.setFrozenRows(1);
      sheet.autoResizeColumns(1, m[1].length);
    }
  });
  // a aba padrão vazia ("Página1"/"Sheet1") sai, se existir e estiver vazia
  ['Página1', 'Sheet1', 'Planilha1'].forEach(function (n) {
    var s = ss.getSheetByName(n);
    if (s && s.getLastRow() === 0 && ss.getSheets().length > 1) ss.deleteSheet(s);
  });
}

// Para conferir no editor: Executar › testar e ver o registro.
function testar() {
  lerAbas().forEach(function (a) {
    Logger.log(a.nome + ': ' + a.linhas.length + ' linha(s) · colunas: ' + a.colunas.join(' | '));
  });
}
