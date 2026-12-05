/**
 * Chaveiro Timóteo — Tabela de preços AO VIVO.
 *
 * Este script fica DENTRO da planilha de preços (Extensões › Apps Script)
 * e entrega a tabela para o app no mesmo formato do data.json. Assim, o
 * que for alterado na planilha aparece no app na próxima abertura, sem
 * precisar baixar .xlsx nem publicar pelo admin.
 *
 * Mesmas regras do admin.html (assets/admin.js):
 *  - cada aba vira uma categoria (abas ocultas ou com nome começando por
 *    "_" são ignoradas);
 *  - a 1ª linha é o cabeçalho; colunas reconhecidas pelo nome: serviço/
 *    item/produto/descrição/nome/veículo, sub/variação/tamanho/opção/
 *    detalhe, preço/valor, obs/nota; as demais viram "informação extra"
 *    no card (ex.: Ano);
 *  - uma linha só com o nome preenchido inicia uma subcategoria (ex.: a
 *    montadora);
 *  - linha sem nome repete o nome da linha de cima.
 *
 * Só leitura: o script não altera nada na planilha. A tabela de preços é
 * pública no app de qualquer jeito, então a URL não precisa de login.
 */

var VERSAO = '2026-12-05-1';

function doGet(e) {
  var out;
  try {
    out = { ok: true, versao: VERSAO, data: lerTabela() };
  } catch (err) {
    out = { ok: false, error: err && err.message ? err.message : String(err) };
  }
  return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
}

function normHeader(h) {
  return String(h == null ? '' : h).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
}

function capitalize(str) {
  str = String(str == null ? '' : str).trim();
  return str ? str.charAt(0).toUpperCase() + str.slice(1) : str;
}

function lerTabela() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var categories = [];

  ss.getSheets().forEach(function (sheet) {
    var sheetName = sheet.getName();
    if (sheet.isSheetHidden() || /^_/.test(sheetName)) return;
    var range = sheet.getDataRange();
    var values = range.getValues();
    var shown = range.getDisplayValues();
    if (!values.length) return;

    // Número vira texto "cru" (150 -> "150"); datas e o resto, como aparecem.
    var rows = values.map(function (row, i) {
      return row.map(function (v, j) {
        if (typeof v === 'number') return String(v);
        if (v instanceof Date) return shown[i][j];
        return String(v == null ? '' : v);
      });
    });

    var rawHeader = rows[0].map(function (h) { return String(h || '').trim(); });
    var header = rawHeader.map(normHeader);
    var find = function (re) { for (var i = 0; i < header.length; i++) if (re.test(header[i])) return i; return -1; };
    var colName = find(/servic|item|produto|descri|nome|veic/);
    var colSub = find(/sub|variac|tamanho|opcao|detalhe/);
    var colPrice = find(/prec|valor/);
    var colNote = find(/obs|nota/);

    var nameIdx = colName >= 0 ? colName : 0;
    var priceIdx = colPrice >= 0 ? colPrice : header.length - 1;
    var known = [nameIdx, colSub, priceIdx, colNote].filter(function (i) { return i >= 0; });
    var extraIdx = [];
    for (var h = 0; h < header.length; h++) if (known.indexOf(h) < 0 && rawHeader[h]) extraIdx.push(h);

    var cellAt = function (row, idx) { return idx >= 0 && row[idx] !== undefined ? String(row[idx]).trim() : ''; };

    var groups = [];
    var current = { name: '', services: [] };
    var lastName = '';

    for (var r = 1; r < rows.length; r++) {
      var row = rows[r];
      if (row.every(function (c) { return c === ''; })) continue;

      var name = cellAt(row, nameIdx);
      var sub = cellAt(row, colSub);
      var note = cellAt(row, colNote);
      var rawPrice = cellAt(row, priceIdx);
      var extras = extraIdx
        .map(function (idx) { return { label: capitalize(rawHeader[idx]), value: cellAt(row, idx) }; })
        .filter(function (f) { return f.value; });

      if (name && !sub && !note && !rawPrice && extras.length === 0) {
        if (current.services.length) groups.push(current);
        current = { name: name, services: [] };
        lastName = '';
        continue;
      }

      var itemName = name;
      if (!itemName && lastName) itemName = lastName;
      else if (itemName) lastName = itemName;
      if (!itemName) continue;

      var price = 0;
      if (rawPrice) {
        var cleaned = rawPrice.replace(/[^\d,.-]/g, '').replace(/\.(?=\d{3},)/g, '').replace(',', '.');
        var n = parseFloat(cleaned);
        price = isNaN(n) ? 0 : n;
      }
      current.services.push({ name: itemName, sub: sub, price: price, note: note, fields: extras });
    }
    if (current.services.length) groups.push(current);
    if (!groups.length) return;
    categories.push({ name: sheetName.trim(), groups: groups });
  });

  return { updatedAt: new Date().toISOString(), categories: categories };
}

/** Rode no editor para conferir: mostra no registro quantos itens leu. */
function testar() {
  var t = lerTabela();
  t.categories.forEach(function (c) {
    var n = c.groups.reduce(function (s, g) { return s + g.services.length; }, 0);
    Logger.log(c.name + ': ' + n + ' itens');
  });
}
