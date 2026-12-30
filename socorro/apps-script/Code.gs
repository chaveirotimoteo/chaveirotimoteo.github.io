/**
 * Chaveiro Timóteo — Controle de Socorro e de Serviços (horário comercial)
 * Backend em Google Apps Script.
 *
 * Dois "livros" na mesma planilha, com a mesma equipe e o mesmo login:
 *   - socorro:   aba "Socorros"  — atendimentos fora do horário comercial
 *   - comercial: aba "Comercial" — serviços do horário comercial
 * O app manda em cada pedido qual livro está usando (campo "livro").
 *
 * Autenticação: no primeiro acesso a pessoa entra com o Google. O app manda
 * o "crachá" do Google (ID token, vale ~1 hora); este script confere com o
 * Google e devolve uma SESSÃO própria, de longa duração, que fica salva no
 * celular — assim ninguém precisa entrar de novo a cada hora. A sessão vale
 * enquanto for usada e vence após SESSAO_DIAS_SEM_USO dias parada. Em TODO
 * pedido, com sessão ou com crachá do Google, o e-mail é procurado de novo
 * na aba "Usuarios": tirar alguém da lista corta o acesso na hora.
 *
 * Detalhe do crachá do Google: Este script confere o crachá direto com
 * o Google e depois procura o e-mail na aba "Usuarios" desta planilha. Não
 * existe senha guardada em lugar nenhum — quem não estiver na lista, ou
 * estiver marcado como inativo, não passa.
 */

// Sobe a cada mudança neste arquivo. Serve só para você conferir, pela
// resposta de diagnóstico (ver função diag()), se a implantação está
// rodando esta versão ou uma versão antiga esquecida.
var CODE_VERSION = '2026-12-30-1';

// Por padrão a lista traz TODOS os pendentes e devedores (trabalho em
// aberto nunca some de vista) mas só os finalizados recentes. O histórico
// completo continua na planilha e é carregado sob demanda pelo app.
var HISTORICO_DIAS = 90;

// Cole aqui o Client ID criado no Google Cloud Console (ver README.md).
// Precisa ser IDÊNTICO ao GOOGLE_CLIENT_ID de assets/app.js.
// Este valor é público por natureza — não é segredo.
var CLIENT_ID = '725408565457-tva4ijg1dvu1mdfb0tcvj0d87fml43k2.apps.googleusercontent.com';

// Primeiro administrador. Se a aba "Usuarios" ainda não existir ou estiver
// vazia, este e-mail é cadastrado como Admin para você conseguir entrar e
// cadastrar o resto da equipe pela tela de administração do app.
var BOOTSTRAP_ADMIN = 'willliantimoteo@gmail.com';

var USERS_SHEET = 'Usuarios';

// Cada livro tem a sua aba e a sua pasta de fotos. Pedidos sem "livro"
// (versões antigas do app) caem no socorro, como sempre foi.
var LIVROS = {
  socorro: { sheet: 'Socorros', photos: 'Socorro - Fotos' },
  comercial: { sheet: 'Comercial', photos: 'Comercial - Fotos' },
};
var PHOTOS_FOLDER = LIVROS.socorro.photos; // usado no diagnóstico

function getLivro(nome) {
  var key = nome ? String(nome) : 'socorro';
  if (!LIVROS[key]) throw new Error('Livro desconhecido: ' + key);
  return LIVROS[key];
}

var COLUMNS = [
  'ID', 'Criado em', 'Técnico', 'Categoria', 'Tipo', 'Cliente', 'Telefone',
  'Endereço', 'Descrição', 'Valor orçado', 'Valor final', 'Status',
  'Previsão de finalização', 'Data de finalização', 'Fotos', 'Observações',
  'Atualizado em', 'Atualizado por', 'Local',
  'Forma de pagamento', 'NF-e', 'CNPJ NF-e',
  'Marca', 'Modelo', 'Ano', 'Placa', 'Material usado',
];

// "Interno" = feito na loja; "Externo" = no local do cliente. Registros
// antigos do comercial têm "Na loja", que vale o mesmo que "Interno".
var LOCAIS = ['Interno', 'Externo', 'Na loja'];

// Texto digitado livre: no máximo 1000 letras e sem virar fórmula na
// planilha (texto começando com = + - @).
function textoLivre(v) {
  var s = String(v == null ? '' : v).trim().slice(0, 1000);
  return /^[=+\-@]/.test(s) ? "'" + s : s;
}

// Placa só com letras e números, em maiúsculas: "abc-1d23" vira "ABC1D23".
function limparPlaca(v) {
  return String(v == null ? '' : v).toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 7);
}

// Opções fechadas, iguais às do app: registro preciso, sem variações de
// escrita ("cartao", "Crédito", "cred 2x"...) que atrapalham somar depois.
var FORMAS_PAGAMENTO = ['Pix', 'Dinheiro', 'Débito', 'Crédito 1x', 'Crédito 2x', 'Crédito 3x', 'Boleto'];
var NFE_OPCOES = ['Sim', 'Não'];

function validarPagamento(data) {
  if (data.formaPagamento && FORMAS_PAGAMENTO.indexOf(data.formaPagamento) < 0) {
    throw new Error('Forma de pagamento inválida: ' + data.formaPagamento);
  }
  if (data.nfe && NFE_OPCOES.indexOf(data.nfe) < 0) {
    throw new Error('Valor de NF-e inválido: ' + data.nfe);
  }
  if (data.local && LOCAIS.indexOf(data.local) < 0) {
    throw new Error('Local inválido: ' + data.local);
  }
}

// O Sheets transforma texto só com dígitos em número: telefone e CNPJ
// perderiam o zero da frente ou virariam notação científica. CNPJ/CPF com
// a quantidade certa de dígitos ganham a máscara; o resto vai como texto.
function textoSeguro(v) {
  var s = String(v == null ? '' : v).trim();
  var d = s.replace(/\D/g, '');
  if (d.length === 14 && /^[\d.\/\-\s]+$/.test(s)) {
    return d.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5');
  }
  if (d.length === 11 && /^[\d.\-\s]+$/.test(s) && s.indexOf('-') === s.length - 3) {
    return d.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, '$1.$2.$3-$4');
  }
  return /^\+?\d+$/.test(s) ? "'" + s : s;
}

var USER_COLUMNS = ['E-mail', 'Nome', 'Perfil', 'Ativo', 'Criado em'];

// ===================== Títulos das colunas =====================
//
// Todas as abas são lidas e gravadas pelo TÍTULO da coluna, não pela
// posição: dá para mover colunas à vontade. Na comparação, maiúsculas,
// acentos, espaços e sinais não contam ("id" = "ID", "Email" = "E-mail").

function chaveCab(h) {
  return String(h == null ? '' : h).normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/[^a-z0-9]/g, '');
}

function lerCabecalho(sheet) {
  var n = sheet.getLastColumn();
  return n ? sheet.getRange(1, 1, 1, n).getValues()[0] : [];
}

// Garante que a aba tenha todas as colunas esperadas (as que faltam entram
// no fim, sem mexer nas outras) e devolve o cabeçalho atualizado.
function garantirColunas(sheet, esperadas) {
  if (sheet.getLastRow() === 0) {
    sheet.appendRow(esperadas);
    sheet.setFrozenRows(1);
    return esperadas.slice();
  }
  var header = lerCabecalho(sheet);
  var chaves = header.map(chaveCab);
  var faltando = esperadas.filter(function (c) { return chaves.indexOf(chaveCab(c)) < 0; });
  if (faltando.length) {
    sheet.getRange(1, header.length + 1, 1, faltando.length).setValues([faltando]);
    header = header.concat(faltando);
  }
  return header;
}

// Posição (0 = coluna A) da coluna com este título, ou -1.
function indiceCol(header, nome) {
  return header.map(chaveCab).indexOf(chaveCab(nome));
}

// Todas as posições com este título (ex.: uma coluna "ID" repetida).
function indicesCol(header, nome) {
  var k = chaveCab(nome);
  var out = [];
  header.forEach(function (h, i) { if (chaveCab(h) === k) out.push(i); });
  return out;
}

// Monta a linha na ordem das colunas da aba, casando pelo título.
function linhaPorTitulo(header, valores) {
  var porChave = {};
  Object.keys(valores).forEach(function (k) { porChave[chaveCab(k)] = valores[k]; });
  return header.map(function (h) {
    var v = porChave[chaveCab(h)];
    return v === undefined ? '' : v;
  });
}

// Sessão salva no celular: vence só depois deste tempo sem nenhum uso.
var SESSAO_DIAS_SEM_USO = 365;

// ===================== Roteamento =====================

function doPost(e) {
  return handleRequest(e);
}

function doGet(e) {
  // Abrir a URL do app com "?diag=1" no final, direto no navegador (sem
  // precisar do editor do Apps Script nem de login), mostra na hora se as
  // permissões estão liberadas e qual versão do código está implantada.
  if (e && e.parameter && e.parameter.diag === '1') {
    return diag();
  }
  // Teste pequeno das fotos das tabelas: abrir a URL do app com "?fotos=teste".
  if (e && e.parameter && e.parameter.fotos === 'teste') {
    return ContentService.createTextOutput(fotosTeste()).setMimeType(ContentService.MimeType.TEXT);
  }
  return handleRequest(e);
}

function diag() {
  var linhas = [];
  linhas.push('Versão implantada: ' + CODE_VERSION);
  linhas.push('');

  try {
    var res = UrlFetchApp.fetch('https://oauth2.googleapis.com/tokeninfo?id_token=teste', { muteHttpExceptions: true });
    linhas.push('[OK] Chamadas externas (UrlFetchApp) — HTTP ' + res.getResponseCode() + ' (400 aqui é o esperado).');
  } catch (err) {
    linhas.push('[FALHA] Chamadas externas bloqueadas: ' + err.message);
    linhas.push('        -> Precisa reautorizar o script. Veja apps-script/README.md.');
  }

  try {
    linhas.push('[OK] Planilha acessível: "' + SpreadsheetApp.getActiveSpreadsheet().getName() + '".');
  } catch (err) {
    linhas.push('[FALHA] Planilha inacessível: ' + err.message);
  }

  try {
    getOrCreateFolder(PHOTOS_FOLDER);
    linhas.push('[OK] Drive acessível (pasta de fotos).');
  } catch (err) {
    linhas.push('[FALHA] Drive inacessível: ' + err.message);
  }

  linhas.push('');
  linhas.push('Client ID configurado: ' + (CLIENT_ID.indexOf('COLE_AQUI') === 0 ? 'NÃO' : 'sim'));
  linhas.push('Administrador inicial: ' + BOOTSTRAP_ADMIN);

  try {
    linhas = linhas.concat(conferirAbas());
  } catch (err) {
    linhas.push('');
    linhas.push('[FALHA] Não deu para conferir as abas: ' + err.message);
  }

  return ContentService.createTextOutput(linhas.join('\n')).setMimeType(ContentService.MimeType.TEXT);
}

// Confere a estrutura de cada aba (só lê, não muda nada) e diz, em
// português, o que está certo e o que precisa de atenção.
function conferirAbas() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var out = ['', '===== Abas da planilha ====='];
  var abas = [
    { nome: LIVROS.socorro.sheet, cols: COLUMNS, id: true },
    { nome: LIVROS.comercial.sheet, cols: COLUMNS, id: true },
    { nome: USERS_SHEET, cols: USER_COLUMNS, usuarios: true },
    { nome: REPORTES_SHEET, cols: REPORTES_COLUMNS },
    { nome: ORCAMENTOS_SHEET, cols: ORCAMENTOS_COLUMNS, idOrc: true },
    { nome: CADERNO_SHEET, cols: CADERNO_COLUMNS },
  ];
  abas.forEach(function (a) {
    out.push('');
    var sheet = ss.getSheetByName(a.nome);
    if (!sheet) {
      out.push('[AVISO] Aba "' + a.nome + '" não existe (é criada sozinha no primeiro uso).');
      return;
    }
    var header = lerCabecalho(sheet);
    var linhas = Math.max(0, sheet.getLastRow() - 1);
    var problemas = [];
    var chaves = header.map(chaveCab);
    var faltando = a.cols.filter(function (c) { return chaves.indexOf(chaveCab(c)) < 0; });
    if (faltando.length) problemas.push('falta coluna: ' + faltando.join(', ') + (a.usuarios ? '' : ' (o app cria no fim no próximo uso)'));
    var vistos = {};
    header.forEach(function (h, i) {
      var k = chaveCab(h);
      if (!k) return;
      if (vistos[k] !== undefined) problemas.push('título repetido: "' + h + '" (colunas ' + letraCol(vistos[k]) + ' e ' + letraCol(i) + ')');
      else vistos[k] = i;
    });
    header.forEach(function (h, i) { if (!chaveCab(h)) problemas.push('coluna ' + letraCol(i) + ' está sem título na linha 1'); });
    var diferentes = [];
    header.forEach(function (h) {
      var k = chaveCab(h);
      a.cols.forEach(function (c) { if (chaveCab(c) === k && String(h) !== c) diferentes.push('"' + h + '" (padrão: "' + c + '")'); });
    });

    if (linhas && (a.id || a.idOrc)) {
      var values = sheet.getDataRange().getValues();
      var cols = indicesCol(header, 'ID');
      var semId = 0;
      for (var r = 1; r < values.length; r++) {
        var temDado = values[r].some(function (v) { return v !== '' && v !== null; });
        var temId = cols.some(function (c) { return values[r][c] !== '' && values[r][c] !== null; });
        if (temDado && !temId) semId++;
      }
      if (semId) problemas.push(semId + ' linha(s) com dados mas sem ID' + (a.id ? ' — não aparecem no app' : ''));
    }
    if (a.usuarios) {
      var c = colunasUsuarios(sheet);
      if (!c.porTitulo) problemas.push('títulos E-mail/Nome/Perfil/Ativo não achados: lendo pela ordem padrão A, B, C, D');
      var admins = listUsersSemCriar(sheet, c).filter(function (u) { return u.perfil === 'Admin' && u.ativo; }).length;
      if (!admins) problemas.push('nenhum administrador ativo');
      out.push((problemas.length ? '[ATENÇÃO] ' : '[OK] ') + 'Aba "' + a.nome + '": ' + linhas + ' linha(s), ' + admins + ' admin(s) ativo(s).');
    } else {
      out.push((problemas.length ? '[ATENÇÃO] ' : '[OK] ') + 'Aba "' + a.nome + '": ' + linhas + ' linha(s).');
    }
    out.push('    Colunas: ' + header.map(function (h, i) { return letraCol(i) + '=' + (String(h) || '(vazio)'); }).join(' | '));
    if (diferentes.length) out.push('    Escrita diferente, mas funciona: ' + diferentes.join(', '));
    problemas.forEach(function (p) { out.push('    -> ' + p); });
  });
  var conhecidas = abas.map(function (a) { return a.nome; });
  var outras = ss.getSheets().map(function (s) { return s.getName(); }).filter(function (n) { return conhecidas.indexOf(n) < 0; });
  if (outras.length) {
    out.push('');
    out.push('Outras abas (o app não usa): ' + outras.join(', '));
  }
  return out;
}

function letraCol(i) {
  var s = '';
  i = i + 1;
  while (i > 0) { var m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); }
  return s;
}

// Lê os usuários sem criar nada (para o diagnóstico).
function listUsersSemCriar(sheet, c) {
  var values = sheet.getDataRange().getValues();
  var users = [];
  for (var i = 1; i < values.length; i++) {
    var email = String(values[i][c.email] == null ? '' : values[i][c.email]).trim();
    if (!email) continue;
    var ativo = String(values[i][c.ativo] == null ? '' : values[i][c.ativo]).trim().toLowerCase();
    users.push({
      perfil: String(values[i][c.perfil] || '').trim().toLowerCase() === 'admin' ? 'Admin' : 'Técnico',
      ativo: ativo !== 'não' && ativo !== 'nao',
    });
  }
  return users;
}

function handleRequest(e) {
  var out;
  try {
    var body = {};
    if (e && e.postData && e.postData.contents) {
      body = JSON.parse(e.postData.contents);
    }

    if (!body.action) {
      out = { ok: true, info: 'Controle de Socorro — backend ativo.' };
      return jsonOut(out);
    }

    // "Reportar" vem de qualquer app (tabela, moto, Central), inclusive de
    // quem não tem login nos socorros: não exige crachá. Se houver sessão,
    // o relato sai com o nome de quem mandou.
    if (body.action === 'reportar') {
      return jsonOut({ ok: true, id: salvarReporte(body.reporte || {}, body.sessao) });
    }

    // Orçamentos gerados na Central, de qualquer aparelho: também sem login
    // (a Central não pede login). Se houver sessão, sai com o e-mail.
    if (body.action === 'orcamento') {
      return jsonOut({ ok: true, id: salvarOrcamento(body.orcamento || {}, body.sessao) });
    }

    // Caderno técnico (o que a equipe já fez em cada máquina): também sem
    // login, como o resto da Central.
    if (body.action === 'caderno') {
      return jsonOut({ ok: true, id: salvarCaderno(body.anotacao || {}, body.sessao) });
    }
    if (body.action === 'cadernoLista') {
      return jsonOut({ ok: true, itens: listarCaderno() });
    }
    // Fotos das tabelas das máquinas (copiadas para o Drive por exportarFotos).
    if (body.action === 'fotosIndice') {
      return jsonOut({ ok: true, fotos: fotosIndiceApp() });
    }
    if (body.action === 'fotosLote') {
      return jsonOut({ ok: true, fotos: fotosLoteApp(body.nomes) });
    }

    // Todo pedido exige um crachá válido e um usuário ativo na lista.
    // Sessão salva no celular (dura) ou, no primeiro acesso, o crachá do Google.
    var identity = body.sessao ? lerSessao(body.sessao) : verifyIdToken(body.idToken);
    var user = requireActiveUser(identity);

    var livro = getLivro(body.livro);

    switch (body.action) {
      case 'session':
        // "livros" avisa ao app quais livros este backend conhece: um app
        // novo falando com um backend antigo recusa usar o livro comercial,
        // em vez de gravar serviços comerciais na aba dos socorros.
        out = { ok: true, user: user, livros: Object.keys(LIVROS), versao: CODE_VERSION };
        // Entrou com o Google: troca o crachá de 1 hora por uma sessão longa.
        if (!body.sessao) out.sessao = criarSessao(user.email);
        break;
      case 'logout':
        if (body.sessao) encerrarSessao(body.sessao);
        out = { ok: true };
        break;
      case 'list':
        var lista = listServices(livro, body.historico === true);
        out = { ok: true, items: lista.items, ocultos: lista.ocultos, user: user };
        break;
      case 'create':
        out = { ok: true, item: createService(livro, body.data || {}, user) };
        break;
      case 'setStatus':
        out = { ok: true, item: setStatus(livro, body.id, body.status, body.data || {}, user) };
        break;
      case 'photo':
        out = { ok: true, photo: readPhoto(body.fileId) };
        break;
      case 'placa':
        out = { ok: true, veiculo: buscarPlaca(body.placa) };
        break;
      case 'edit':
        requireAdmin(user);
        out = { ok: true, item: editService(livro, body.id, body.data || {}, user) };
        break;
      case 'listUsers':
        requireAdmin(user);
        out = { ok: true, users: listUsers() };
        break;
      case 'saveUser':
        requireAdmin(user);
        out = { ok: true, users: saveUser(body.data || {}, user) };
        break;
      case 'deleteUser':
        requireAdmin(user);
        out = { ok: true, users: deleteUser(body.email, user) };
        break;
      default:
        out = { ok: false, error: 'Ação desconhecida.' };
    }
  } catch (err) {
    out = { ok: false, error: err && err.message ? err.message : String(err) };
    if (err && err.authFailed) out.authFailed = true;
  }
  return jsonOut(out);
}

// ===================== Fotos das tabelas das máquinas (KD e VVDi) =====================
//
// As planilhas KD e VVDi têm fotos dentro das células (foto do arquivo e foto
// do carro). O endereço dessas imagens muda a cada acesso, então o app não
// consegue usá-las direto. A solução: UMA VEZ, a função exportarFotos() (rodar
// pelo editor) copia cada foto para uma pasta do Drive; o app pede as fotos
// por aqui (ações fotosIndice e fotosLote) e guarda no aparelho.
// Fotos iguais em várias linhas são guardadas uma vez só (nome = hash).

var TABELAS_PLANILHAS = {
  kd: '1_1Wbm9siL9g04oC5ybOXvgGzFyti68ws',
  vvdi: '1yrdAXgRGkDWjwgzFInPf14Ic9mdZd1UTU0UlQIdFFaY',
};
var FOTOS_TABELAS_FOLDER = 'Fotos tabelas Chaveiro';
var FOTOS_INDICE = 'indice.json';
var FOTOS_TEMPO_MAX_MS = 4.5 * 60 * 1000;

function ehImagemCelula(v) {
  return !!v && typeof v === 'object' && typeof v.getContentUrl === 'function';
}

// Baixa a imagem de uma célula. Tenta em tamanho de celular (=w700) e, se
// não der, no original; com e sem a identificação do usuário.
function baixarImagemCelula(img) {
  var base = img.getContentUrl();
  var urls = [base + '=w700', base];
  var cabecalhos = [{}, { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() }];
  for (var u = 0; u < urls.length; u++) {
    for (var h = 0; h < cabecalhos.length; h++) {
      try {
        var res = UrlFetchApp.fetch(urls[u], { muteHttpExceptions: true, headers: cabecalhos[h] });
        var tipo = String((res.getHeaders() || {})['Content-Type'] || res.getBlob().getContentType() || '');
        if (res.getResponseCode() === 200 && tipo.indexOf('image/') === 0) return res.getBlob();
      } catch (err) { /* tenta a próxima forma */ }
    }
  }
  return null;
}

function hashBytes(bytes) {
  var dig = Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, bytes);
  return dig.map(function (b) { return ('0' + ((b < 0 ? b + 256 : b)).toString(16)).slice(-2); }).join('');
}

function extensaoImagem(tipo) {
  tipo = String(tipo || '');
  return tipo.indexOf('png') >= 0 ? 'png' : tipo.indexOf('webp') >= 0 ? 'webp' : tipo.indexOf('gif') >= 0 ? 'gif' : 'jpg';
}

function abrirTabelaMaquina(maq) {
  return SpreadsheetApp.openById(TABELAS_PLANILHAS[maq]);
}

// Teste pequeno: lê UMA foto (KD, aba AUDI, célula D3) e diz o que deu.
// Rode pelo editor ("fotosTeste") ou abra a URL do app com ?fotos=teste.
function fotosTeste() {
  var linhas = [];
  try {
    var ss = abrirTabelaMaquina('kd');
    linhas.push('[OK] Abriu a planilha KD: "' + ss.getName() + '".');
    var aba = ss.getSheetByName('AUDI');
    if (!aba) { linhas.push('[FALHA] Não achei a aba AUDI.'); return linhas.join('\n'); }
    var v = aba.getRange('D3').getValue();
    linhas.push('Tipo do valor de D3: ' + typeof v + (v && v.constructor ? ' (' + (v.constructor.name || '?') + ')' : ''));
    if (!ehImagemCelula(v)) {
      linhas.push('[FALHA] D3 não veio como imagem de célula. Valor: ' + String(v).slice(0, 80));
      linhas.push('        -> Me avise: o caminho das fotos precisa mudar.');
      return linhas.join('\n');
    }
    var url = v.getContentUrl();
    linhas.push('[OK] A célula D3 é uma imagem (endereço temporário obtido).');
    var blob = baixarImagemCelula(v);
    if (!blob) {
      linhas.push('[FALHA] Não consegui baixar a imagem (nenhuma das formas funcionou).');
    } else {
      linhas.push('[OK] Baixou a imagem: ' + blob.getContentType() + ', ' + Math.round(blob.getBytes().length / 1024) + ' KB.');
    }
    linhas.push('A pasta de destino será: "' + FOTOS_TABELAS_FOLDER + '" no seu Drive.');
  } catch (err) {
    linhas.push('[FALHA] ' + err.message);
    linhas.push('        -> Se falar de permissão: rode autorizarAgora() no editor e autorize de novo.');
  }
  var texto = linhas.join('\n');
  Logger.log(texto);
  return texto;
}

function lerIndiceFotos(pasta) {
  var it = pasta.getFilesByName(FOTOS_INDICE);
  if (!it.hasNext()) return { fotos: {}, feitas: [], falhas: {} };
  try { return JSON.parse(it.next().getBlob().getDataAsString()); } catch (err) { return { fotos: {}, feitas: [], falhas: {} }; }
}
function gravarIndiceFotos(pasta, indice) {
  var it = pasta.getFilesByName(FOTOS_INDICE);
  var texto = JSON.stringify(indice);
  if (it.hasNext()) it.next().setContent(texto);
  else pasta.createFile(FOTOS_INDICE, texto, 'application/json');
}

/**
 * Copia as fotos das tabelas KD e VVDi para o Drive. Rode pelo editor
 * (menu Executar). Pode demorar: se parar por tempo, é só rodar de novo,
 * que continua de onde parou. No fim mostra quantas fotos foram copiadas.
 */
function exportarFotos() {
  var inicio = Date.now();
  var pasta = getOrCreateFolder(FOTOS_TABELAS_FOLDER);
  var indice = lerIndiceFotos(pasta);
  var feitas = {};
  (indice.feitas || []).forEach(function (k) { feitas[k] = true; });
  var parou = false;

  Object.keys(TABELAS_PLANILHAS).forEach(function (maq) {
    if (parou) return;
    var ss = abrirTabelaMaquina(maq);
    ss.getSheets().forEach(function (sheet) {
      if (parou) return;
      var aba = sheet.getName().replace(/^\s+|\s+$/g, '');
      var chaveAba = maq + '|' + aba;
      if (aba === 'MONTADORAS' || feitas[chaveAba]) return;
      var valores = sheet.getDataRange().getValues();
      for (var r = 0; r < valores.length; r++) {
        for (var c = 0; c < valores[r].length; c++) {
          var v = valores[r][c];
          if (!ehImagemCelula(v)) continue;
          if (Date.now() - inicio > FOTOS_TEMPO_MAX_MS) { parou = true; return; }
          var chave = chaveAba + '|' + (r + 1) + letraCol(c);
          if (indice.fotos[chave]) continue;
          var blob = baixarImagemCelula(v);
          if (!blob) { indice.falhas[chave] = 'não baixou'; continue; }
          var bytes = blob.getBytes();
          var nome = hashBytes(bytes) + '.' + extensaoImagem(blob.getContentType());
          if (!pasta.getFilesByName(nome).hasNext()) pasta.createFile(blob.setName(nome));
          indice.fotos[chave] = nome;
          delete indice.falhas[chave];
        }
      }
      indice.feitas = (indice.feitas || []).concat([chaveAba]);
      feitas[chaveAba] = true;
      gravarIndiceFotos(pasta, indice);
    });
  });
  gravarIndiceFotos(pasta, indice);
  var resumo = (parou ? 'PAROU POR TEMPO — rode exportarFotos() de novo. ' : 'TERMINOU. ') +
    'Fotos ligadas a linhas: ' + Object.keys(indice.fotos).length +
    ' · imagens diferentes guardadas: ' + Object.keys(Object.keys(indice.fotos).reduce(function (a, k) { a[indice.fotos[k]] = 1; return a; }, {})).length +
    ' · falhas: ' + Object.keys(indice.falhas).length + '.';
  Logger.log(resumo);
  return resumo;
}

// Índice usado pelo app: "kd|AUDI|3D" -> "nome-do-arquivo.jpg".
function fotosIndiceApp() {
  var pasta = getOrCreateFolder(FOTOS_TABELAS_FOLDER);
  return lerIndiceFotos(pasta).fotos || {};
}

// Devolve algumas fotos (até 8 por pedido) em base64, pelo nome do arquivo.
function fotosLoteApp(nomes) {
  var pasta = getOrCreateFolder(FOTOS_TABELAS_FOLDER);
  var out = {};
  (nomes || []).slice(0, 8).forEach(function (nome) {
    nome = String(nome || '');
    if (!/^[0-9a-f]{32}\.(jpg|png|webp|gif)$/.test(nome)) return;
    var it = pasta.getFilesByName(nome);
    if (!it.hasNext()) return;
    var blob = it.next().getBlob();
    out[nome] = 'data:' + blob.getContentType() + ';base64,' + Utilities.base64Encode(blob.getBytes());
  });
  return out;
}

function jsonOut(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function authError(message) {
  var err = new Error(message);
  err.authFailed = true; // o app usa isso para reabrir a tela de login
  return err;
}

// ===================== Autenticação =====================

/**
 * Confere o crachá com o próprio Google. Se o token foi adulterado, expirou
 * ou foi emitido para outra aplicação, o Google recusa e ninguém entra.
 */
function verifyIdToken(idToken) {
  if (!idToken) throw authError('Faça login para continuar.');
  if (CLIENT_ID.indexOf('COLE_AQUI') === 0) {
    throw new Error('O Client ID do Google ainda não foi configurado no Code.gs.');
  }

  var res = UrlFetchApp.fetch(
    'https://oauth2.googleapis.com/tokeninfo?id_token=' + encodeURIComponent(idToken),
    { muteHttpExceptions: true }
  );
  if (res.getResponseCode() !== 200) {
    throw authError('Sessão expirada. Entre novamente com o Google.');
  }

  var info = JSON.parse(res.getContentText());
  if (info.aud !== CLIENT_ID) throw authError('Login emitido para outra aplicação.');
  if (String(info.email_verified) !== 'true') throw authError('E-mail não verificado no Google.');
  if (Number(info.exp) * 1000 < Date.now()) throw authError('Sessão expirada. Entre novamente.');
  if (!info.email) throw authError('Não foi possível ler o e-mail da sua conta Google.');

  return { email: String(info.email).toLowerCase(), nomeGoogle: info.name || '' };
}

function requireActiveUser(identity) {
  var user = findUser(identity.email);
  if (!user) {
    throw authError('A conta ' + identity.email + ' não tem acesso a este aplicativo. Peça para o administrador liberar.');
  }
  if (!user.ativo) {
    throw authError('O acesso da conta ' + identity.email + ' está desativado.');
  }
  if (!user.nome && identity.nomeGoogle) user.nome = identity.nomeGoogle;
  return user;
}

function requireAdmin(user) {
  if (user.perfil !== 'Admin') {
    throw new Error('Somente um administrador pode fazer isso.');
  }
}

// ===================== Planilhas =====================

function getSheet(livro) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getSheetByName(livro.sheet);
  if (!sheet) sheet = ss.insertSheet(livro.sheet);
  // Abas criadas por versões antigas não têm as colunas novas (ex.: "Local"):
  // acrescenta no fim, sem mexer nas que já existem.
  garantirColunas(sheet, COLUMNS);
  return sheet;
}

function getUsersSheet() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getSheetByName(USERS_SHEET);
  if (!sheet) sheet = ss.insertSheet(USERS_SHEET);
  if (sheet.getLastRow() === 0) {
    sheet.appendRow(USER_COLUMNS);
    sheet.setFrozenRows(1);
  }
  // Sem ninguém cadastrado, o administrador inicial entra automaticamente —
  // senão não haveria como fazer o primeiro login.
  if (sheet.getLastRow() === 1 && BOOTSTRAP_ADMIN) {
    sheet.appendRow(colunasUsuarios(sheet).linha({
      email: BOOTSTRAP_ADMIN.toLowerCase(), nome: 'Administrador', perfil: 'Admin', ativo: 'Sim', criado: new Date(),
    }));
  }
  return sheet;
}

// Onde está cada coluna da aba Usuarios. Pelo título; se algum título das
// 4 principais não for achado, volta para a ordem padrão (A..E) — nunca
// cria coluna nova aqui, para não trancar ninguém do lado de fora por
// causa de um título digitado diferente.
function colunasUsuarios(sheet) {
  var header = lerCabecalho(sheet);
  var c = {
    email: indiceCol(header, 'E-mail'), nome: indiceCol(header, 'Nome'),
    perfil: indiceCol(header, 'Perfil'), ativo: indiceCol(header, 'Ativo'),
    criado: indiceCol(header, 'Criado em'),
  };
  var porTitulo = c.email >= 0 && c.nome >= 0 && c.perfil >= 0 && c.ativo >= 0;
  if (!porTitulo) c = { email: 0, nome: 1, perfil: 2, ativo: 3, criado: 4 };
  c.porTitulo = porTitulo;
  c.largura = Math.max(header.length, 5);
  c.linha = function (v) {
    var row = [];
    for (var i = 0; i < c.largura; i++) row.push('');
    ['email', 'nome', 'perfil', 'ativo', 'criado'].forEach(function (k) {
      if (c[k] >= 0 && v[k] !== undefined) row[c[k]] = v[k];
    });
    return row;
  };
  return c;
}

function listUsers() {
  var sheet = getUsersSheet();
  var c = colunasUsuarios(sheet);
  var values = sheet.getDataRange().getValues();
  var users = [];
  for (var i = 1; i < values.length; i++) {
    var r = values[i];
    var email = String(r[c.email] == null ? '' : r[c.email]).trim().toLowerCase();
    if (!email) continue;
    var ativo = String(r[c.ativo] == null ? '' : r[c.ativo]).trim().toLowerCase();
    users.push({
      email: email,
      nome: r[c.nome] || '',
      perfil: String(r[c.perfil] || '').trim().toLowerCase() === 'admin' ? 'Admin' : 'Técnico',
      ativo: ativo !== 'não' && ativo !== 'nao',
    });
  }
  return users;
}

function findUser(email) {
  var target = String(email || '').toLowerCase();
  var users = listUsers();
  for (var i = 0; i < users.length; i++) {
    if (users[i].email === target) return users[i];
  }
  return null;
}

function findUserRow(sheet, email) {
  var target = String(email || '').toLowerCase();
  var lastRow = sheet.getLastRow();
  if (lastRow < 2) return -1;
  var col = colunasUsuarios(sheet).email + 1;
  var values = sheet.getRange(2, col, lastRow - 1, 1).getValues();
  for (var i = 0; i < values.length; i++) {
    if (String(values[i][0]).trim().toLowerCase() === target) return i + 2;
  }
  return -1;
}

function saveUser(data, actor) {
  var email = String(data.email || '').trim().toLowerCase();
  if (!email || email.indexOf('@') < 0) throw new Error('Informe um e-mail válido.');

  var perfil = data.perfil === 'Admin' ? 'Admin' : 'Técnico';
  var ativo = data.ativo === false ? 'Não' : 'Sim';
  var nome = String(data.nome || '').trim();

  var sheet = getUsersSheet();
  var row = findUserRow(sheet, email);

  // Trava de segurança: um admin não pode se rebaixar nem se desativar, para
  // não existir a situação de uma planilha sem nenhum administrador ativo.
  if (email === actor.email && (perfil !== 'Admin' || ativo === 'Não')) {
    throw new Error('Você não pode remover o seu próprio acesso de administrador.');
  }

  var c = colunasUsuarios(sheet);
  if (row < 0) {
    sheet.appendRow(c.linha({ email: email, nome: nome, perfil: perfil, ativo: ativo, criado: new Date() }));
  } else {
    sheet.getRange(row, c.email + 1).setValue(email);
    sheet.getRange(row, c.nome + 1).setValue(nome);
    sheet.getRange(row, c.perfil + 1).setValue(perfil);
    sheet.getRange(row, c.ativo + 1).setValue(ativo);
  }
  return listUsers();
}

function deleteUser(email, actor) {
  var target = String(email || '').trim().toLowerCase();
  if (target === actor.email) throw new Error('Você não pode remover a si mesmo.');
  var sheet = getUsersSheet();
  var row = findUserRow(sheet, target);
  if (row < 0) throw new Error('Usuário não encontrado.');
  sheet.deleteRow(row);
  encerrarSessoesDe(target);
  return listUsers();
}

// ===================== Sessões salvas no celular =====================
//
// Guardadas nas "Propriedades do script" (não aparecem na planilha). A
// chave é o resumo SHA-256 do código da sessão: nem quem abrir as
// propriedades consegue reaproveitar uma sessão a partir do que está lá.

function sessaoProps() {
  return PropertiesService.getScriptProperties();
}

function chaveSessao(token) {
  var bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(token), Utilities.Charset.UTF_8);
  return 'sessao_' + Utilities.base64EncodeWebSafe(bytes);
}

function criarSessao(email) {
  limparSessoesVencidas();
  var token = Utilities.getUuid() + Utilities.getUuid();
  var agora = Date.now();
  sessaoProps().setProperty(chaveSessao(token), JSON.stringify({ email: email, criadoEm: agora, usadoEm: agora }));
  return token;
}

function lerSessao(token) {
  var chave = chaveSessao(token);
  var bruto = sessaoProps().getProperty(chave);
  if (!bruto) throw authError('Sua sessão foi encerrada. Entre novamente com o Google.');
  var s = JSON.parse(bruto);
  var limite = SESSAO_DIAS_SEM_USO * 24 * 3600 * 1000;
  if (Date.now() - Number(s.usadoEm) > limite) {
    sessaoProps().deleteProperty(chave);
    throw authError('Sua sessão venceu por falta de uso. Entre novamente com o Google.');
  }
  // Renova o "último uso" no máximo uma vez por dia (evita gravar a cada pedido).
  if (Date.now() - Number(s.usadoEm) > 24 * 3600 * 1000) {
    s.usadoEm = Date.now();
    sessaoProps().setProperty(chave, JSON.stringify(s));
  }
  return { email: String(s.email).toLowerCase(), nomeGoogle: '' };
}

function encerrarSessao(token) {
  sessaoProps().deleteProperty(chaveSessao(token));
}

function cadaSessao(fn) {
  var todas = sessaoProps().getProperties();
  Object.keys(todas).forEach(function (k) {
    if (k.indexOf('sessao_') !== 0) return;
    try { fn(k, JSON.parse(todas[k])); } catch (err) { sessaoProps().deleteProperty(k); }
  });
}

function encerrarSessoesDe(email) {
  cadaSessao(function (k, s) { if (s.email === email) sessaoProps().deleteProperty(k); });
}

function limparSessoesVencidas() {
  var limite = SESSAO_DIAS_SEM_USO * 24 * 3600 * 1000;
  cadaSessao(function (k, s) { if (Date.now() - Number(s.usadoEm) > limite) sessaoProps().deleteProperty(k); });
}

/**
 * Rode pelo editor (menu Executar) para desconectar TODOS os aparelhos de
 * uma vez — todo mundo vai precisar entrar com o Google de novo.
 */
function encerrarTodasAsSessoes() {
  var n = 0;
  cadaSessao(function (k) { sessaoProps().deleteProperty(k); n++; });
  Logger.log('Sessões encerradas: ' + n);
}

// ===================== Atendimentos =====================

function rowToObject(header, row) {
  // Pelo título (sem ligar para maiúsculas/acentos). Se um título aparece
  // duas vezes (ex.: "id" em A e "ID" no fim), vale o primeiro preenchido.
  var porChave = {};
  header.forEach(function (h, i) {
    var k = chaveCab(h);
    if (!k) return;
    if (porChave[k] === undefined || porChave[k] === '' || porChave[k] === null) porChave[k] = row[i];
  });
  var obj = {};
  COLUMNS.forEach(function (nome) { obj[nome] = porChave[chaveCab(nome)]; });
  return {
    id: obj['ID'],
    criadoEm: obj['Criado em'],
    tecnico: obj['Técnico'],
    categoria: obj['Categoria'],
    tipo: obj['Tipo'],
    clienteNome: obj['Cliente'],
    clienteTelefone: obj['Telefone'],
    endereco: obj['Endereço'],
    descricao: obj['Descrição'],
    valorOrcado: obj['Valor orçado'],
    valorFinal: obj['Valor final'],
    status: obj['Status'],
    previsao: obj['Previsão de finalização'],
    dataFinalizacao: obj['Data de finalização'],
    fotos: parsePhotoIds(obj['Fotos']),
    observacoes: obj['Observações'],
    atualizadoEm: obj['Atualizado em'],
    atualizadoPor: obj['Atualizado por'],
    local: obj['Local'] || '',
    formaPagamento: obj['Forma de pagamento'] || '',
    nfe: obj['NF-e'] || '',
    cnpjNfe: obj['CNPJ NF-e'] || '',
    marca: obj['Marca'] || '',
    modelo: obj['Modelo'] || '',
    ano: obj['Ano'] === undefined || obj['Ano'] === '' ? '' : String(obj['Ano']),
    placa: obj['Placa'] || '',
    material: obj['Material usado'] || '',
  };
}

/**
 * Devolve os atendimentos, do mais recente para o mais antigo.
 *
 * Sem "incluirHistorico", oculta os finalizados com mais de HISTORICO_DIAS
 * — o que mantém a tela enxuta e a resposta leve conforme a planilha
 * cresce. Pendentes e devedores nunca são ocultados, por mais antigos que
 * sejam: são trabalho em aberto e dinheiro a receber.
 */
function listServices(livro, incluirHistorico) {
  var sheet = getSheet(livro);
  var values = sheet.getDataRange().getValues();
  var header = values[0];

  var limite = new Date();
  limite.setDate(limite.getDate() - HISTORICO_DIAS);

  var items = [];
  var ocultos = 0;

  for (var i = 1; i < values.length; i++) {
    var item = rowToObject(header, values[i]);
    if (!item.id) continue;

    if (!incluirHistorico && item.status === 'Finalizado') {
      var ref = item.dataFinalizacao || item.criadoEm;
      var data = ref ? new Date(ref) : null;
      // Sem data legível, mantém na lista: melhor mostrar a mais do que
      // sumir com um registro por causa de uma célula mal preenchida.
      if (data && !isNaN(data.getTime()) && data < limite) {
        ocultos++;
        continue;
      }
    }

    items.push(item);
  }

  items.reverse();
  return { items: items, ocultos: ocultos };
}

function findRowById(sheet, id) {
  var lastRow = sheet.getLastRow();
  if (lastRow < 2 || !id) return -1;
  // Procura em toda coluna com título "ID" (normalmente só a A).
  var cols = indicesCol(lerCabecalho(sheet), 'ID');
  if (!cols.length) cols = [0];
  for (var c = 0; c < cols.length; c++) {
    var ids = sheet.getRange(2, cols[c] + 1, lastRow - 1, 1).getValues();
    for (var i = 0; i < ids.length; i++) {
      if (String(ids[i][0]) === String(id)) return i + 2;
    }
  }
  return -1;
}

function createService(livro, data, user) {
  validarPagamento(data);
  var sheet = getSheet(livro);
  var id = Utilities.getUuid();
  var now = new Date();
  var fotoIds = savePhotos(livro, data.fotos);

  var valores = {
    'ID': id,
    'Criado em': now,
    'Técnico': user.nome || user.email,
    'Categoria': data.categoria || '',
    'Tipo': data.tipo || '',
    'Cliente': data.clienteNome || '',
    'Telefone': textoSeguro(data.clienteTelefone),
    'Endereço': data.endereco || '',
    'Descrição': data.descricao || '',
    'Valor orçado': data.valorOrcado || '',
    'Status': 'Pendente',
    'Previsão de finalização': data.previsao || '',
    'Fotos': fotoIds.join(','),
    'Observações': data.observacoes || '',
    'Atualizado em': now,
    'Atualizado por': user.nome || user.email,
    'Local': data.local || '',
    'Forma de pagamento': data.formaPagamento || '',
    'NF-e': data.nfe || '',
    'CNPJ NF-e': data.nfe === 'Sim' ? textoSeguro(data.cnpjNfe) : '',
    'Marca': data.marca || '',
    'Modelo': data.modelo || '',
    'Ano': textoSeguro(data.ano),
    'Placa': limparPlaca(data.placa),
  };
  // Grava pelo nome da coluna, não pela posição: assim a linha sai certa
  // mesmo que alguém tenha reordenado as colunas da planilha.
  sheet.appendRow(linhaPorTitulo(lerCabecalho(sheet), valores));

  return { id: id, status: 'Pendente' };
}

function setStatus(livro, id, status, data, user) {
  if (['Pendente', 'Devedor', 'Finalizado'].indexOf(status) < 0) throw new Error('Status inválido.');
  validarPagamento(data);
  var sheet = getSheet(livro);
  var row = findRowById(sheet, id);
  if (row < 0) throw new Error('Registro não encontrado.');
  var header = lerCabecalho(sheet);
  var col = function (name) { return indiceCol(header, name) + 1; };

  sheet.getRange(row, col('Status')).setValue(status);
  if (status === 'Finalizado' || status === 'Devedor') {
    sheet.getRange(row, col('Data de finalização')).setValue(new Date());
    if (data.valorFinal !== undefined && data.valorFinal !== '' && data.valorFinal !== null) {
      sheet.getRange(row, col('Valor final')).setValue(data.valorFinal);
    }
    // Pagamento e nota são confirmados ao finalizar (ou ao marcar devedor,
    // com a forma combinada). Só grava o que veio preenchido.
    if (data.formaPagamento) sheet.getRange(row, col('Forma de pagamento')).setValue(data.formaPagamento);
    // Material usado (peças, chaves, controles...), informado ao finalizar.
    if (data.material !== undefined) sheet.getRange(row, col('Material usado')).setValue(textoLivre(data.material));
    if (data.nfe) {
      sheet.getRange(row, col('NF-e')).setValue(data.nfe);
      sheet.getRange(row, col('CNPJ NF-e')).setValue(data.nfe === 'Sim' ? textoSeguro(data.cnpjNfe) : '');
    }
  }

  var novasFotos = savePhotos(livro, data.fotos);
  if (novasFotos.length) {
    var atual = sheet.getRange(row, col('Fotos')).getValue();
    sheet.getRange(row, col('Fotos')).setValue((atual ? atual + ',' : '') + novasFotos.join(','));
  }

  sheet.getRange(row, col('Atualizado em')).setValue(new Date());
  sheet.getRange(row, col('Atualizado por')).setValue(user.nome || user.email);
  return { id: id, status: status };
}

function editService(livro, id, data, user) {
  validarPagamento(data);
  if (data.clienteTelefone !== undefined) data.clienteTelefone = textoSeguro(data.clienteTelefone);
  if (data.cnpjNfe !== undefined) data.cnpjNfe = data.nfe === 'Não' ? '' : textoSeguro(data.cnpjNfe);
  if (data.ano !== undefined) data.ano = textoSeguro(data.ano);
  if (data.placa !== undefined) data.placa = limparPlaca(data.placa);
  if (data.material !== undefined) data.material = textoLivre(data.material);
  var sheet = getSheet(livro);
  var row = findRowById(sheet, id);
  if (row < 0) throw new Error('Registro não encontrado.');
  var header = lerCabecalho(sheet);
  var col = function (name) { return indiceCol(header, name) + 1; };

  var map = {
    tecnico: 'Técnico', categoria: 'Categoria', tipo: 'Tipo',
    clienteNome: 'Cliente', clienteTelefone: 'Telefone', endereco: 'Endereço',
    descricao: 'Descrição', valorOrcado: 'Valor orçado', valorFinal: 'Valor final',
    status: 'Status', previsao: 'Previsão de finalização', observacoes: 'Observações',
    local: 'Local', formaPagamento: 'Forma de pagamento', nfe: 'NF-e', cnpjNfe: 'CNPJ NF-e',
    marca: 'Marca', modelo: 'Modelo', ano: 'Ano', placa: 'Placa', material: 'Material usado',
  };
  Object.keys(map).forEach(function (key) {
    if (data[key] !== undefined) sheet.getRange(row, col(map[key])).setValue(data[key]);
  });

  sheet.getRange(row, col('Atualizado em')).setValue(new Date());
  sheet.getRange(row, col('Atualizado por')).setValue((user.nome || user.email) + ' (correção)');
  return { id: id };
}

// ===================== Fotos =====================

// ===================== Placa inteligente =====================

/**
 * Procura a placa nos registros já feitos (socorros e comercial) e devolve
 * o veículo do registro mais recente: tipo, marca, modelo e ano. Assim a
 * equipe digita a placa de um cliente que volta e o resto se preenche.
 */
function buscarPlaca(placa) {
  var alvo = limparPlaca(placa);
  if (alvo.length < 7) return null;
  var achado = null;
  Object.keys(LIVROS).forEach(function (nome) {
    var sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(LIVROS[nome].sheet);
    if (!sheet || sheet.getLastRow() < 2) return;
    var values = sheet.getDataRange().getValues();
    var header = values[0];
    var cPlaca = indiceCol(header, 'Placa');
    if (cPlaca < 0) return;
    for (var i = values.length - 1; i >= 1; i--) {
      if (limparPlaca(values[i][cPlaca]) !== alvo) continue;
      var item = rowToObject(header, values[i]);
      if (!(item.marca || item.modelo || item.ano)) continue;
      var quando = item.criadoEm ? new Date(item.criadoEm) : null;
      if (!achado || (quando && achado.quando && quando > achado.quando)) {
        achado = {
          quando: quando,
          tipo: item.tipo || '', marca: item.marca, modelo: item.modelo, ano: item.ano,
          fonte: (nome === 'comercial' ? 'Serviços' : 'Socorros') +
            (quando && !isNaN(quando.getTime()) ? ' ' + Utilities.formatDate(quando, Session.getScriptTimeZone(), 'dd/MM/yyyy') : ''),
        };
      }
      break; // o mais recente desta aba já basta
    }
  });
  if (achado) delete achado.quando;
  return achado;
}

// ===================== Reportar =====================

var REPORTES_SHEET = 'Reportes';
var REPORTES_COLUMNS = ['Data', 'Função', 'Relato', 'Quem', 'Usuário (login)', 'Página', 'Aparelho', 'Situação'];
var REPORTES_FUNCOES = ['Orçamento', 'Tabela de preços', 'Serviços', 'Socorros', 'Frota (moto)', 'Técnico', 'Recibo', 'Outro'];

function salvarReporte(r, sessao) {
  var funcao = REPORTES_FUNCOES.indexOf(r.funcao) >= 0 ? r.funcao : 'Outro';
  var relato = String(r.relato || '').trim().slice(0, 2000);
  if (relato.length < 2) throw new Error('Escreva o que aconteceu.');

  // Freio contra abuso (a ação não exige login): no máximo 40 relatos a
  // cada 10 minutos, somando todos os aparelhos.
  var cache = CacheService.getScriptCache();
  var n = Number(cache.get('reportes-10min') || 0);
  if (n >= 40) throw new Error('Muitos relatos agora. Tente de novo em alguns minutos.');
  cache.put('reportes-10min', String(n + 1), 600);

  var usuario = '';
  if (sessao) {
    try { usuario = lerSessao(sessao).email; } catch (e) { usuario = ''; }
  }
  // Texto começando com = + - @ viraria fórmula na planilha.
  function seguro(v, max) {
    var s = String(v == null ? '' : v).slice(0, max || 300);
    return /^[=+\-@]/.test(s) ? "'" + s : s;
  }

  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var sheet = ss.getSheetByName(REPORTES_SHEET) || ss.insertSheet(REPORTES_SHEET);
    var header = garantirColunas(sheet, REPORTES_COLUMNS);
    sheet.appendRow(linhaPorTitulo(header, {
      'Data': new Date(), 'Função': funcao, 'Relato': seguro(relato, 2000), 'Quem': seguro(r.nome, 60),
      'Usuário (login)': usuario, 'Página': seguro(r.pagina, 200), 'Aparelho': seguro(r.aparelho, 160),
      'Situação': 'Novo',
    }));
  } finally {
    lock.releaseLock();
  }
  return true;
}

// ===================== Orçamentos (Central) =====================

var ORCAMENTOS_SHEET = 'Orcamentos';
var ORCAMENTOS_COLUMNS = ['Data', 'Número', 'Cliente', 'WhatsApp', 'Endereço', 'Referência', 'Local', 'Tipo',
  'Veículo', 'Placa', 'Itens', 'Desconto', 'Total', 'Pagamento', 'Prazo', 'Validade (dias)', 'Observações',
  'Quem', 'Usuário (login)', 'Aparelho', 'ID'];

function salvarOrcamento(o, sessao) {
  var id = String(o.id || '').slice(0, 40);
  var numero = String(o.numero || '').slice(0, 30);
  if (!id || !numero) throw new Error('Orçamento sem número.');
  var itens = Array.isArray(o.itens) ? o.itens.slice(0, 60) : [];
  if (!itens.length) throw new Error('Orçamento sem itens.');

  // Freio contra abuso (sem login): no máximo 60 a cada 10 minutos.
  var cache = CacheService.getScriptCache();
  var n = Number(cache.get('orcamentos-10min') || 0);
  if (n >= 60) throw new Error('Muitos orçamentos agora. Tente de novo em alguns minutos.');
  cache.put('orcamentos-10min', String(n + 1), 600);

  var usuario = '';
  if (sessao) {
    try { usuario = lerSessao(sessao).email; } catch (e) { usuario = ''; }
  }
  function seguro(v, max) {
    var s = String(v == null ? '' : v).slice(0, max || 300);
    return /^[=+\-@]/.test(s) ? "'" + s : s;
  }
  function num(v) { var x = Number(v); return isFinite(x) ? Math.round(x * 100) / 100 : 0; }
  var linhasItens = itens.map(function (it) {
    var q = num(it.qtd) || 1;
    return (q !== 1 ? q + ' x ' : '') + String(it.desc || '').slice(0, 200) + ' — R$ ' + num(it.valor).toFixed(2).replace('.', ',');
  }).join('\n');
  var v = o.veiculo || {};
  var veiculo = [v.tipo, v.marca, v.modelo, v.ano].filter(function (x) { return x; }).join(' ');
  var pag = Array.isArray(o.pagamento) ? o.pagamento.join(', ') : String(o.pagamento || '');
  var quando = new Date(o.criadoEm);
  if (isNaN(quando.getTime())) quando = new Date();

  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var sheet = ss.getSheetByName(ORCAMENTOS_SHEET) || ss.insertSheet(ORCAMENTOS_SHEET);
    var header = garantirColunas(sheet, ORCAMENTOS_COLUMNS);
    // O app reenvia o que não teve resposta (sem internet): não duplica.
    var ultima = sheet.getLastRow();
    var cId = indiceCol(header, 'ID');
    if (ultima > 1 && cId >= 0) {
      var desde = Math.max(2, ultima - 499);
      var ids = sheet.getRange(desde, cId + 1, ultima - desde + 1, 1).getValues();
      for (var i = 0; i < ids.length; i++) if (String(ids[i][0]) === id) return id;
    }
    sheet.appendRow(linhaPorTitulo(header, {
      'Data': quando, 'Número': seguro(numero, 30), 'Cliente': seguro(o.nome, 120),
      'WhatsApp': seguro(o.whats, 30), 'Endereço': seguro(o.endereco, 200),
      'Referência': seguro(o.referencia, 200), 'Local': seguro(o.local, 20), 'Tipo': seguro(o.categoria, 20),
      'Veículo': seguro(veiculo, 120), 'Placa': seguro(v.placa, 10), 'Itens': seguro(linhasItens, 5000),
      'Desconto': num(o.desconto), 'Total': num(o.total), 'Pagamento': seguro(pag, 120),
      'Prazo': seguro(o.prazo, 120), 'Validade (dias)': num(o.validadeDias), 'Observações': seguro(o.obs, 1000),
      'Quem': seguro(o.quem, 60), 'Usuário (login)': usuario, 'Aparelho': seguro(o.aparelho, 160), 'ID': id,
    }));
  } finally {
    lock.releaseLock();
  }
  return id;
}

// ===================== Caderno técnico (Central) =====================
//
// O que a equipe já fez em cada máquina (KD, VVDi, KM100, Tank 2M2...):
// carro, serviço, chip, arquivo, chave, resultado e como foi feito. Fica na
// aba "Caderno tecnico"; o app busca tudo e pesquisa no próprio aparelho.
// Dá para corrigir ou acrescentar linhas direto na planilha. Na categoria
// "Abertura veicular" vão ferramenta, lâmina, por onde abriu e tempo.

var CADERNO_SHEET = 'Caderno tecnico';
var CADERNO_COLUMNS = ['Data', 'Máquina', 'Tipo', 'Marca', 'Modelo', 'Ano', 'Serviço', 'Chip / transponder',
  'Arquivo / código', 'Chave', 'Ferramenta', 'Lâmina / perfil', 'Por onde abriu', 'Tempo (min)', 'Resultado',
  'Como foi feito', 'Quem', 'Usuário (login)', 'Aparelho', 'ID'];
var CADERNO_RESULTADOS = ['Deu certo', 'Deu com ressalva', 'Não deu'];

function salvarCaderno(a, sessao) {
  var id = String(a.id || '').slice(0, 40);
  if (!id) throw new Error('Anotação sem identificação.');
  var maquina = String(a.maquina || '').trim().slice(0, 40);
  if (!maquina) throw new Error('Anotação sem máquina.');
  var v = a.veiculo || {};
  if (!String(v.marca || '').trim() && !String(v.modelo || '').trim()) throw new Error('Anotação sem o carro.');
  var resultado = CADERNO_RESULTADOS.indexOf(a.resultado) >= 0 ? a.resultado : '';

  // Freio contra abuso (sem login): no máximo 60 a cada 10 minutos.
  var cache = CacheService.getScriptCache();
  var n = Number(cache.get('caderno-10min') || 0);
  if (n >= 60) throw new Error('Muitas anotações agora. Tente de novo em alguns minutos.');
  cache.put('caderno-10min', String(n + 1), 600);

  var usuario = '';
  if (sessao) {
    try { usuario = lerSessao(sessao).email; } catch (e) { usuario = ''; }
  }
  function seguro(x, max) {
    var t = String(x == null ? '' : x).trim().slice(0, max || 200);
    return /^[=+\-@]/.test(t) ? "'" + t : t;
  }
  var servico = Array.isArray(a.servico) ? a.servico.join(', ') : String(a.servico || '');
  var ferramenta = Array.isArray(a.ferramenta) ? a.ferramenta.join(', ') : String(a.ferramenta || '');
  var tempo = String(a.tempo == null ? '' : a.tempo).replace(/\D/g, '').slice(0, 4);
  var quando = new Date(a.criadoEm);
  if (isNaN(quando.getTime())) quando = new Date();

  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var sheet = ss.getSheetByName(CADERNO_SHEET) || ss.insertSheet(CADERNO_SHEET);
    var header = garantirColunas(sheet, CADERNO_COLUMNS);
    // O app reenvia o que ficou sem resposta (sem internet): não duplica.
    var ultima = sheet.getLastRow();
    var cId = indiceCol(header, 'ID');
    if (ultima > 1 && cId >= 0) {
      var desde = Math.max(2, ultima - 499);
      var ids = sheet.getRange(desde, cId + 1, ultima - desde + 1, 1).getValues();
      for (var i = 0; i < ids.length; i++) if (String(ids[i][0]) === id) return id;
    }
    sheet.appendRow(linhaPorTitulo(header, {
      'Data': quando, 'Máquina': seguro(maquina, 40), 'Tipo': seguro(v.tipo, 10),
      'Marca': seguro(v.marca, 40), 'Modelo': seguro(v.modelo, 60), 'Ano': textoSeguro(seguro(v.ano, 12)),
      'Serviço': seguro(servico, 200), 'Chip / transponder': seguro(a.chip, 60),
      'Arquivo / código': seguro(a.arquivo, 120), 'Chave': seguro(a.chave, 60),
      'Ferramenta': seguro(ferramenta, 120), 'Lâmina / perfil': seguro(a.perfil, 40),
      'Por onde abriu': seguro(a.porOnde, 40), 'Tempo (min)': tempo ? Number(tempo) : '', 'Resultado': resultado,
      'Como foi feito': seguro(a.procedimento, 3000), 'Quem': seguro(a.quem, 60),
      'Usuário (login)': usuario, 'Aparelho': seguro(a.aparelho, 160), 'ID': id,
    }));
  } finally {
    lock.releaseLock();
  }
  return id;
}

// Todas as anotações, da mais nova para a mais antiga (até 3000). Linhas
// escritas à mão na planilha também entram, mesmo sem ID.
function listarCaderno() {
  var sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(CADERNO_SHEET);
  if (!sheet || sheet.getLastRow() < 2) return [];
  var values = sheet.getDataRange().getValues();
  var header = values[0];
  var c = {};
  CADERNO_COLUMNS.forEach(function (nome) { c[nome] = indiceCol(header, nome); });
  function val(r, nome) {
    var i = c[nome];
    if (i < 0) return '';
    var x = r[i];
    if (x instanceof Date) return x.toISOString();
    return x == null ? '' : String(x);
  }
  var out = [];
  for (var i = values.length - 1; i >= 1 && out.length < 3000; i--) {
    var r = values[i];
    var item = {
      id: val(r, 'ID') || ('linha-' + (i + 1)),
      data: val(r, 'Data'), maquina: val(r, 'Máquina'), tipo: val(r, 'Tipo'),
      marca: val(r, 'Marca'), modelo: val(r, 'Modelo'), ano: val(r, 'Ano'),
      servico: val(r, 'Serviço'), chip: val(r, 'Chip / transponder'), arquivo: val(r, 'Arquivo / código'),
      chave: val(r, 'Chave'), resultado: val(r, 'Resultado'), procedimento: val(r, 'Como foi feito'),
      ferramenta: val(r, 'Ferramenta'), perfil: val(r, 'Lâmina / perfil'), porOnde: val(r, 'Por onde abriu'),
      tempo: val(r, 'Tempo (min)'),
      quem: val(r, 'Quem'),
    };
    if (!(item.maquina || item.marca || item.modelo)) continue;
    out.push(item);
  }
  return out;
}

function getOrCreateFolder(name) {
  var it = DriveApp.getFoldersByName(name);
  if (it.hasNext()) return it.next();
  return DriveApp.createFolder(name);
}

/**
 * As fotos ficam PRIVADAS no Drive (visíveis só para o dono da planilha).
 * O app não usa o link do Drive: pede o conteúdo por aqui, e só entrega a
 * quem já passou pela verificação de login acima.
 */
function savePhotos(livro, fotos) {
  if (!fotos || !fotos.length) return [];
  var folder = getOrCreateFolder(livro.photos);
  var ids = [];
  fotos.forEach(function (f) {
    try {
      var blob = Utilities.newBlob(
        Utilities.base64Decode(f.base64),
        f.mimeType || 'image/jpeg',
        f.name || ('foto-' + Date.now() + '.jpg')
      );
      ids.push(folder.createFile(blob).getId());
    } catch (err) {
      // Uma foto que falhe não pode derrubar o lançamento inteiro.
    }
  });
  return ids;
}

// Aceita tanto os IDs novos quanto os links completos gravados antes.
function parsePhotoIds(cell) {
  if (!cell) return [];
  return String(cell)
    .split(',')
    .map(function (part) {
      part = part.trim();
      if (!part) return '';
      var m = part.match(/[-\w]{25,}/);
      return m ? m[0] : part;
    })
    .filter(Boolean);
}

function readPhoto(fileId) {
  if (!fileId) throw new Error('Foto não informada.');
  var file = DriveApp.getFileById(fileId);
  var blob = file.getBlob();
  return {
    id: fileId,
    mimeType: blob.getContentType(),
    base64: Utilities.base64Encode(blob.getBytes()),
  };
}

// ===================== Diagnóstico =====================

/**
 * Rode ESTA função pelo editor (menu Executar) para forçar a tela de
 * autorização a aparecer. De propósito, SEM try/catch: o Apps Script só
 * mostra "Autorização necessária" quando o erro de permissão não é
 * capturado pelo código — testarPermissoes() e diag() capturam o erro
 * pra reportar bonitinho, e isso acaba escondendo o pedido de permissão.
 */
function autorizarAgora() {
  UrlFetchApp.fetch('https://oauth2.googleapis.com/tokeninfo?id_token=teste', { muteHttpExceptions: true });
  DriveApp.getRootFolder();
  SpreadsheetApp.getActiveSpreadsheet();
  SpreadsheetApp.openById(TABELAS_PLANILHAS.kd);
  Logger.log('Se você está vendo esta linha sem ter passado por uma tela de autorização antes, as permissões já estavam concedidas.');
}

/**
 * Rode pelo editor (menu Executar) para conferir se as permissões estão
 * concedidas. O resultado aparece no "Registro de execução", embaixo.
 * Se esta função passar e o app ainda falhar, o problema é a implantação
 * estar servindo uma versão antiga — refaça "Nova versão".
 */
function testarPermissoes() {
  var linhas = [];

  try {
    var res = UrlFetchApp.fetch('https://oauth2.googleapis.com/tokeninfo?id_token=teste', { muteHttpExceptions: true });
    linhas.push('OK  - Chamadas externas (UrlFetchApp) liberadas. Código HTTP: ' + res.getResponseCode() + ' (400 aqui é esperado, o token é falso).');
  } catch (err) {
    linhas.push('FALHA - Chamadas externas bloqueadas: ' + err.message);
  }

  try {
    var nome = SpreadsheetApp.getActiveSpreadsheet().getName();
    linhas.push('OK  - Planilha acessível: "' + nome + '".');
  } catch (err) {
    linhas.push('FALHA - Planilha inacessível: ' + err.message);
  }

  try {
    getOrCreateFolder(PHOTOS_FOLDER);
    linhas.push('OK  - Drive acessível (pasta de fotos).');
  } catch (err) {
    linhas.push('FALHA - Drive inacessível: ' + err.message);
  }

  linhas.push('Client ID configurado: ' + (CLIENT_ID.indexOf('COLE_AQUI') === 0 ? 'NÃO' : 'sim'));
  linhas.push('Administrador inicial: ' + BOOTSTRAP_ADMIN);

  var texto = linhas.join('\n');
  Logger.log(texto);
  return texto;
}

/**
 * Rode UMA VEZ pelo editor do Apps Script (menu Executar) para revogar o
 * compartilhamento público das fotos enviadas na versão anterior do app.
 */
function protegerFotosAntigas() {
  var folder = getOrCreateFolder(PHOTOS_FOLDER);
  var files = folder.getFiles();
  var n = 0;
  while (files.hasNext()) {
    var file = files.next();
    try {
      file.setSharing(DriveApp.Access.PRIVATE, DriveApp.Permission.NONE);
      n++;
    } catch (err) {
      // Alguns arquivos podem já estar privados.
    }
  }
  Logger.log('Fotos protegidas: ' + n);
}
