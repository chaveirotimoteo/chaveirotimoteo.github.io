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
var CODE_VERSION = '2026-12-12-2';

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

  return ContentService.createTextOutput(linhas.join('\n')).setMimeType(ContentService.MimeType.TEXT);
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

    // PDF do orçamento no Drive, com link para mandar direto na conversa do
    // cliente pelo WhatsApp (o WhatsApp não aceita anexo vindo de um site
    // com o contato já escolhido). Também sem login, com limite.
    if (body.action === 'orcamentoPdf') {
      return jsonOut({ ok: true, url: salvarPdfOrcamento(body.pdf || {}) });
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
  if (sheet.getLastRow() === 0) {
    sheet.appendRow(COLUMNS);
    sheet.setFrozenRows(1);
    return sheet;
  }
  // Abas criadas por versões antigas não têm as colunas novas (ex.: "Local"):
  // acrescenta no fim, sem mexer nas que já existem.
  var header = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0];
  var faltando = COLUMNS.filter(function (c) { return header.indexOf(c) < 0; });
  if (faltando.length) {
    sheet.getRange(1, header.length + 1, 1, faltando.length).setValues([faltando]);
  }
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
    sheet.appendRow([BOOTSTRAP_ADMIN.toLowerCase(), 'Administrador', 'Admin', 'Sim', new Date()]);
  }
  return sheet;
}

function listUsers() {
  var sheet = getUsersSheet();
  var values = sheet.getDataRange().getValues();
  var users = [];
  for (var i = 1; i < values.length; i++) {
    if (!values[i][0]) continue;
    users.push({
      email: String(values[i][0]).toLowerCase(),
      nome: values[i][1] || '',
      perfil: values[i][2] === 'Admin' ? 'Admin' : 'Técnico',
      ativo: String(values[i][3]).toLowerCase() !== 'não' && String(values[i][3]).toLowerCase() !== 'nao',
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
  var values = sheet.getRange(2, 1, lastRow - 1, 1).getValues();
  for (var i = 0; i < values.length; i++) {
    if (String(values[i][0]).toLowerCase() === target) return i + 2;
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

  if (row < 0) {
    sheet.appendRow([email, nome, perfil, ativo, new Date()]);
  } else {
    sheet.getRange(row, 1, 1, 4).setValues([[email, nome, perfil, ativo]]);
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
  var obj = {};
  header.forEach(function (h, i) { obj[h] = row[i]; });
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
    if (!values[i][0]) continue;
    var item = rowToObject(header, values[i]);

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
  if (lastRow < 2) return -1;
  var ids = sheet.getRange(2, 1, lastRow - 1, 1).getValues();
  for (var i = 0; i < ids.length; i++) {
    if (ids[i][0] === id) return i + 2;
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
  var header = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0];
  sheet.appendRow(header.map(function (h) { return valores[h] !== undefined ? valores[h] : ''; }));

  return { id: id, status: 'Pendente' };
}

function setStatus(livro, id, status, data, user) {
  if (['Pendente', 'Devedor', 'Finalizado'].indexOf(status) < 0) throw new Error('Status inválido.');
  validarPagamento(data);
  var sheet = getSheet(livro);
  var row = findRowById(sheet, id);
  if (row < 0) throw new Error('Registro não encontrado.');
  var header = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0];
  var col = function (name) { return header.indexOf(name) + 1; };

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
  var header = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0];
  var col = function (name) { return header.indexOf(name) + 1; };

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
    var cPlaca = header.indexOf('Placa');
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
    var sheet = ss.getSheetByName(REPORTES_SHEET);
    if (!sheet) {
      sheet = ss.insertSheet(REPORTES_SHEET);
      sheet.appendRow(REPORTES_COLUMNS);
      sheet.setFrozenRows(1);
    }
    sheet.appendRow([
      new Date(), funcao, seguro(relato, 2000), seguro(r.nome, 60), usuario,
      seguro(r.pagina, 200), seguro(r.aparelho, 160), 'Novo',
    ]);
  } finally {
    lock.releaseLock();
  }
  return true;
}

// ===================== Orçamentos (Central) =====================

var ORCAMENTOS_SHEET = 'Orcamentos';
var ORCAMENTOS_COLUMNS = ['Data', 'Número', 'Cliente', 'WhatsApp', 'Endereço', 'Referência', 'Local', 'Tipo',
  'Veículo', 'Placa', 'Itens', 'Desconto', 'Total', 'Pagamento', 'Prazo', 'Validade (dias)', 'Observações',
  'Quem', 'Usuário (login)', 'Aparelho', 'ID', 'PDF'];
var ORCAMENTOS_PDF_FOLDER = 'Orçamentos - PDF';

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
    var sheet = ss.getSheetByName(ORCAMENTOS_SHEET);
    if (!sheet) {
      sheet = ss.insertSheet(ORCAMENTOS_SHEET);
      sheet.appendRow(ORCAMENTOS_COLUMNS);
      sheet.setFrozenRows(1);
    }
    // Aba criada antes da coluna PDF: acrescenta o cabeçalho que faltar.
    var head = sheet.getRange(1, 1, 1, Math.max(1, sheet.getLastColumn())).getValues()[0];
    ORCAMENTOS_COLUMNS.forEach(function (c, i) { if (head[i] !== c) sheet.getRange(1, i + 1).setValue(c); });
    var cId = ORCAMENTOS_COLUMNS.indexOf('ID') + 1;
    // O app reenvia o que não teve resposta (sem internet): não duplica.
    var ultima = sheet.getLastRow();
    if (ultima > 1) {
      var desde = Math.max(2, ultima - 499);
      var ids = sheet.getRange(desde, cId, ultima - desde + 1, 1).getValues();
      for (var i = 0; i < ids.length; i++) if (String(ids[i][0]) === id) return id;
    }
    sheet.appendRow([
      quando, seguro(numero, 30), seguro(o.nome, 120), seguro(o.whats, 30), seguro(o.endereco, 200),
      seguro(o.referencia, 200), seguro(o.local, 20), seguro(o.categoria, 20), seguro(veiculo, 120),
      seguro(v.placa, 10), seguro(linhasItens, 5000), num(o.desconto), num(o.total), seguro(pag, 120),
      seguro(o.prazo, 120), num(o.validadeDias), seguro(o.obs, 1000), seguro(o.quem, 60), usuario,
      seguro(o.aparelho, 160), id, seguro(linkPdfValido(o.pdfUrl) || cache.get('pdf-' + id) || '', 300),
    ]);
  } finally {
    lock.releaseLock();
  }
  return id;
}

function linkPdfValido(u) {
  u = String(u || '');
  return /^https:\/\/drive\.google\.com\/[\w\/?=&.\-]+$/.test(u) ? u : '';
}

function salvarPdfOrcamento(pdf) {
  var id = String(pdf.id || '').replace(/[^\w\-]/g, '').slice(0, 40);
  var numero = String(pdf.numero || '').replace(/[^\w\-]/g, '').slice(0, 30);
  if (!id || !numero) throw new Error('PDF sem número.');
  var b64 = String(pdf.base64 || '');
  if (b64.length > 4 * 1024 * 1024) throw new Error('PDF grande demais.');
  var bytes = Utilities.base64Decode(b64);
  // Só aceita PDF de verdade ("%PDF" no começo).
  if (bytes.length < 5 || bytes[0] !== 37 || bytes[1] !== 80 || bytes[2] !== 68 || bytes[3] !== 70) throw new Error('Arquivo não é PDF.');

  var cache = CacheService.getScriptCache();
  // Mesmo orçamento enviado de novo: devolve o mesmo link.
  var ja = cache.get('pdf-' + id);
  if (ja) return ja;
  var n = Number(cache.get('pdfs-10min') || 0);
  if (n >= 60) throw new Error('Muitos PDFs agora. Tente de novo em alguns minutos.');
  cache.put('pdfs-10min', String(n + 1), 600);

  var nome = String(pdf.nome || '').replace(/[^\wÀ-ÿ \-]/g, '').trim().slice(0, 60);
  var arquivo = 'Orcamento-' + numero + (nome ? '-' + nome.replace(/\s+/g, '-') : '') + '.pdf';
  var file = getOrCreateFolder(ORCAMENTOS_PDF_FOLDER).createFile(Utilities.newBlob(bytes, 'application/pdf', arquivo));
  // Qualquer pessoa com o link pode VER (é o link que vai para o cliente).
  file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
  var url = 'https://drive.google.com/file/d/' + file.getId() + '/view';
  cache.put('pdf-' + id, url, 21600);

  // Se o orçamento já está na planilha, completa a coluna PDF.
  try {
    var sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(ORCAMENTOS_SHEET);
    if (sheet && sheet.getLastRow() > 1) {
      var head = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0];
      var cId = head.indexOf('ID') + 1, cPdf = head.indexOf('PDF') + 1;
      if (cPdf < 1) { cPdf = head.length + 1; sheet.getRange(1, cPdf).setValue('PDF'); }
      if (cId > 0) {
        var ultima = sheet.getLastRow(), desde = Math.max(2, ultima - 499);
        var ids = sheet.getRange(desde, cId, ultima - desde + 1, 1).getValues();
        for (var i = ids.length - 1; i >= 0; i--) {
          if (String(ids[i][0]) === id) { sheet.getRange(desde + i, cPdf).setValue(url); break; }
        }
      }
    }
  } catch (e) { /* o link já vale; a coluna é só registro */ }
  return url;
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
