/**
 * Gerador de PDF mínimo, feito à mão para o orçamento.
 *
 * Por que não uma biblioteca pronta? O orçamento é feito na rua, muitas
 * vezes sem sinal. Este arquivo tem poucos KB, fica guardado no aparelho
 * junto com o app e gera o PDF inteiro no próprio celular, sem internet.
 *
 * Suporta só o que o orçamento usa: texto em Helvetica (normal e negrito,
 * com acentos do português), retângulos, linhas e uma imagem JPEG (o logo).
 * Coordenadas em pontos (1/72 pol.), com a origem no canto SUPERIOR
 * esquerdo — mais natural para desenhar de cima para baixo.
 */
(function () {
  'use strict';

  // Larguras dos caracteres 32..255 (codificação WinAnsi), em milésimos do
  // tamanho da fonte. São as métricas oficiais da Helvetica.
  var W_REG = '278,278,355,556,556,889,667,191,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,278,278,584,584,584,556,1015,667,667,722,722,667,611,778,722,278,500,667,556,833,722,778,667,778,722,667,611,722,667,944,667,667,611,278,278,278,469,556,333,556,556,500,556,556,278,556,556,222,222,500,222,833,556,556,556,556,333,500,278,556,500,722,500,500,500,334,260,334,584,761,556,556,222,556,333,1000,556,556,333,1000,667,333,1000,556,611,556,556,222,222,333,333,350,556,1000,333,1000,500,333,944,556,500,667,278,333,556,556,556,556,260,556,333,737,370,556,584,333,737,333,400,584,333,333,333,556,537,278,333,333,365,556,834,834,834,611,667,667,667,667,667,667,1000,722,667,667,667,667,278,278,278,278,722,722,778,778,778,778,778,584,778,722,722,722,722,667,667,611,556,556,556,556,556,556,889,500,556,556,556,556,278,278,278,278,556,556,556,556,556,556,556,584,611,556,556,556,556,500,556,500'.split(',').map(Number);
  var W_BOLD = '278,333,474,556,556,889,722,238,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,333,333,584,584,584,611,975,722,722,722,722,667,611,778,722,278,556,722,611,833,722,778,667,778,722,667,611,722,667,944,667,667,611,333,278,333,584,556,333,556,611,556,611,556,333,611,611,278,278,556,278,889,611,611,611,611,389,556,333,611,556,778,556,556,500,389,280,389,584,761,556,611,278,556,500,1000,556,556,333,1000,667,333,1000,611,611,611,611,278,278,500,500,350,556,1000,333,1000,556,333,944,611,500,667,278,333,556,556,556,556,280,556,333,737,370,556,584,333,737,333,400,584,333,333,333,611,556,278,333,333,365,556,834,834,834,611,722,722,722,722,722,722,1000,722,667,667,667,667,278,278,278,278,722,722,778,778,778,778,778,584,778,722,722,722,722,667,667,611,556,556,556,556,556,556,889,556,556,556,556,556,278,278,278,278,611,611,611,611,611,611,611,584,611,611,611,611,611,556,611,556'.split(',').map(Number);

  // Caracteres da faixa 0x80–0x9F do WinAnsi (aspas curvas, travessão...).
  var CP1252 = {
    0x20AC: 0x80, 0x201A: 0x82, 0x0192: 0x83, 0x201E: 0x84, 0x2026: 0x85, 0x2020: 0x86,
    0x2021: 0x87, 0x02C6: 0x88, 0x2030: 0x89, 0x0160: 0x8A, 0x2039: 0x8B, 0x0152: 0x8C,
    0x017D: 0x8E, 0x2018: 0x91, 0x2019: 0x92, 0x201C: 0x93, 0x201D: 0x94, 0x2022: 0x95,
    0x2013: 0x96, 0x2014: 0x97, 0x02DC: 0x98, 0x2122: 0x99, 0x0161: 0x9A, 0x203A: 0x9B,
    0x0153: 0x9C, 0x017E: 0x9E, 0x0178: 0x9F,
  };

  // Converte texto comum para os códigos WinAnsi (um byte por caractere).
  function toWinAnsi(str) {
    var out = '';
    str = String(str == null ? '' : str).normalize('NFC').replace(/[\r\n\t]+/g, ' ');
    for (var i = 0; i < str.length; i++) {
      var c = str.charCodeAt(i);
      if (c >= 32 && c < 127) out += str[i];
      else if (c >= 0xA0 && c <= 0xFF) out += String.fromCharCode(c);
      else if (CP1252[c]) out += String.fromCharCode(CP1252[c]);
      else out += '?';
    }
    return out;
  }

  function textWidth(str, size, bold) {
    var w = bold ? W_BOLD : W_REG;
    var s = toWinAnsi(str);
    var total = 0;
    for (var i = 0; i < s.length; i++) total += w[s.charCodeAt(i) - 32] || 556;
    return total * size / 1000;
  }

  // Quebra o texto em linhas que caibam na largura dada.
  function wrap(str, size, bold, maxWidth) {
    var paragraphs = String(str == null ? '' : str).split(/\r?\n/);
    var lines = [];
    paragraphs.forEach(function (p) {
      var words = p.split(/\s+/).filter(Boolean);
      if (!words.length) { lines.push(''); return; }
      var line = '';
      words.forEach(function (word) {
        var tryLine = line ? line + ' ' + word : word;
        if (textWidth(tryLine, size, bold) <= maxWidth) { line = tryLine; return; }
        if (line) lines.push(line);
        // Palavra sozinha maior que a linha: corta no meio.
        while (textWidth(word, size, bold) > maxWidth && word.length > 1) {
          var cut = word.length - 1;
          while (cut > 1 && textWidth(word.slice(0, cut), size, bold) > maxWidth) cut--;
          lines.push(word.slice(0, cut));
          word = word.slice(cut);
        }
        line = word;
      });
      if (line) lines.push(line);
    });
    return lines;
  }

  function escapePdf(s) {
    return s.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
  }

  function num(n) {
    return (Math.round(n * 100) / 100).toString();
  }

  function hexToRgb(hex) {
    var h = hex.replace('#', '');
    if (h.length === 3) h = h.split('').map(function (c) { return c + c; }).join('');
    var v = parseInt(h, 16);
    return [((v >> 16) & 255) / 255, ((v >> 8) & 255) / 255, (v & 255) / 255].map(function (x) { return num(x); }).join(' ');
  }

  function Doc(opts) {
    opts = opts || {};
    this.width = opts.width || 595.28;   // A4
    this.height = opts.height || 841.89;
    this.pages = [];
    this.images = [];
    this.addPage();
  }

  Doc.prototype.addPage = function () {
    this.ops = [];
    this.pages.push(this.ops);
    return this;
  };

  Doc.prototype.pageCount = function () { return this.pages.length; };

  // y no topo → y no rodapé, como o PDF espera.
  Doc.prototype._y = function (y) { return this.height - y; };

  Doc.prototype.rect = function (x, y, w, h, fill, stroke, lineWidth) {
    var o = this.ops;
    o.push('q');
    if (fill) o.push(hexToRgb(fill) + ' rg');
    if (stroke) o.push(hexToRgb(stroke) + ' RG ' + num(lineWidth || 0.8) + ' w');
    o.push(num(x) + ' ' + num(this._y(y + h)) + ' ' + num(w) + ' ' + num(h) + ' re ' + (fill && stroke ? 'B' : fill ? 'f' : 'S'));
    o.push('Q');
    return this;
  };

  Doc.prototype.line = function (x1, y1, x2, y2, color, lineWidth) {
    this.ops.push('q ' + hexToRgb(color || '#000') + ' RG ' + num(lineWidth || 0.8) + ' w ' +
      num(x1) + ' ' + num(this._y(y1)) + ' m ' + num(x2) + ' ' + num(this._y(y2)) + ' l S Q');
    return this;
  };

  /**
   * Escreve uma linha de texto. "y" é a linha de base.
   * opts: size, bold, color, align ('left' | 'right' | 'center').
   */
  Doc.prototype.text = function (str, x, y, opts) {
    opts = opts || {};
    var size = opts.size || 10;
    var bold = !!opts.bold;
    var s = toWinAnsi(str);
    if (!s) return this;
    var w = textWidth(str, size, bold);
    if (opts.align === 'right') x -= w;
    else if (opts.align === 'center') x -= w / 2;
    this.ops.push('BT ' + hexToRgb(opts.color || '#000') + ' rg /' + (bold ? 'F2' : 'F1') + ' ' + num(size) +
      ' Tf ' + num(x) + ' ' + num(this._y(y)) + ' Td (' + escapePdf(s) + ') Tj ET');
    return this;
  };

  /**
   * Imagem JPEG. "data" é o conteúdo binário do arquivo (string de bytes),
   * pxW/pxH o tamanho em pixels; x, y, w, h onde desenhar, em pontos.
   */
  Doc.prototype.image = function (data, pxW, pxH, x, y, w, h) {
    var name = 'Im' + (this.images.length + 1);
    this.images.push({ name: name, data: data, w: pxW, h: pxH });
    this.ops.push('q ' + num(w) + ' 0 0 ' + num(h) + ' ' + num(x) + ' ' + num(this._y(y + h)) + ' cm /' + name + ' Do Q');
    return this;
  };

  // Monta o arquivo final: objetos numerados + tabela de referências.
  Doc.prototype.output = function () {
    var objs = [];
    function add(body) { objs.push(body); return objs.length; }

    var catalogId = add(null);
    var pagesId = add(null);
    var f1 = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
    var f2 = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');

    var xobj = [];
    this.images.forEach(function (img) {
      var id = add('<< /Type /XObject /Subtype /Image /Width ' + img.w + ' /Height ' + img.h +
        ' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ' + img.data.length +
        ' >>\nstream\n' + img.data + '\nendstream');
      xobj.push('/' + img.name + ' ' + id + ' 0 R');
    });

    var resources = '<< /Font << /F1 ' + f1 + ' 0 R /F2 ' + f2 + ' 0 R >>' +
      (xobj.length ? ' /XObject << ' + xobj.join(' ') + ' >>' : '') + ' >>';

    var self = this;
    var kids = [];
    this.pages.forEach(function (ops) {
      var content = ops.join('\n');
      var cId = add('<< /Length ' + content.length + ' >>\nstream\n' + content + '\nendstream');
      var pId = add('<< /Type /Page /Parent ' + pagesId + ' 0 R /MediaBox [0 0 ' + num(self.width) + ' ' + num(self.height) +
        '] /Resources ' + resources + ' /Contents ' + cId + ' 0 R >>');
      kids.push(pId + ' 0 R');
    });

    objs[catalogId - 1] = '<< /Type /Catalog /Pages ' + pagesId + ' 0 R >>';
    objs[pagesId - 1] = '<< /Type /Pages /Kids [' + kids.join(' ') + '] /Count ' + kids.length + ' >>';

    var out = '%PDF-1.4\n%\xE2\xE3\xCF\xD3\n';
    var offsets = [];
    objs.forEach(function (body, i) {
      offsets.push(out.length);
      out += (i + 1) + ' 0 obj\n' + body + '\nendobj\n';
    });
    var xref = out.length;
    out += 'xref\n0 ' + (objs.length + 1) + '\n0000000000 65535 f \n';
    offsets.forEach(function (o) { out += ('0000000000' + o).slice(-10) + ' 00000 n \n'; });
    out += 'trailer\n<< /Size ' + (objs.length + 1) + ' /Root ' + catalogId + ' 0 R >>\nstartxref\n' + xref + '\n%%EOF';

    var bytes = new Uint8Array(out.length);
    for (var i = 0; i < out.length; i++) bytes[i] = out.charCodeAt(i) & 255;
    return new Blob([bytes], { type: 'application/pdf' });
  };

  window.MiniPDF = { Doc: Doc, textWidth: textWidth, wrap: wrap };
})();
