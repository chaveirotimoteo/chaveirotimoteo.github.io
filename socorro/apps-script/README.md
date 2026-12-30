# Controle de Socorro — instalação e manutenção

O app (`/socorro/`) é uma página estática. Quem guarda e valida os dados é
uma planilha do Google Sheets, através de um backend em Google Apps Script.

**Como funciona o acesso:** cada pessoa entra com a própria conta Google. O
Google emite um "crachá" digital assinado, o app envia esse crachá em todo
pedido, e o Apps Script confere com o Google e procura o e-mail na aba
`Usuarios` da planilha. Não existe senha guardada em lugar nenhum — nem no
código, nem na planilha, nem no aparelho.

> **Siga as partes na ordem.** A configuração do Google exige o endereço
> definitivo do site, por isso a publicação na Netlify vem primeiro.

---

## Parte 1 — Publicar o site na Netlify

1. [app.netlify.com](https://app.netlify.com/) → **Add new site → Import an
   existing project** → GitHub → escolha este repositório
2. Branch: `main` (ou o branch onde está a versão que você quer publicar)
3. Build command: deixe **vazio**. Publish directory: `.`
   (o `netlify.toml` na raiz já define isso)
4. **Deploy**
5. A Netlify gera um nome aleatório. Troque por um definitivo em **Site
   configuration → Change site name** (ex: `chaveirotimoteo-socorro`)

Anote o endereço final — ele é usado na Parte 2 e não deve mudar depois,
sob pena de o login parar de funcionar até ser atualizado lá.

O app fica em `https://SEU-SITE.netlify.app/socorro/`.

## Parte 2 — Criar o Client ID do Google

É o que permite o botão "Entrar com Google". Gratuito.

1. Acesse [console.cloud.google.com](https://console.cloud.google.com/)
2. Crie um projeto (ex: "Chaveiro Timóteo") ou selecione um existente
3. Menu → **APIs e serviços → Tela de permissão OAuth**
   - Tipo: **Externo**
   - Nome do app: `Controle de Socorro`
   - E-mail de suporte e de contato: o seu
   - Em "Usuários de teste", adicione os e-mails da equipe **ou** publique o
     app (botão "Publicar"). Publicar evita o aviso de "app não verificado"
     reaparecendo a cada 7 dias
4. Menu → **APIs e serviços → Credenciais → Criar credenciais → ID do
   cliente OAuth**
   - Tipo: **Aplicativo da Web**
   - Nome: `Socorro Web`
   - Em **Origens JavaScript autorizadas**, adicione o endereço do site:
     - `https://SEU-SITE.netlify.app`
     - (para testar no computador, adicione também `http://localhost:8000`)
   - **Não** precisa preencher "URIs de redirecionamento"
5. Copie o **Client ID** gerado (termina em `.apps.googleusercontent.com`)

⚠️ O endereço em "Origens JavaScript autorizadas" precisa ser exatamente o
do site publicado. Se o endereço mudar, o login para de funcionar até você
atualizar aqui.

## Parte 3 — Colocar o Client ID nos dois arquivos

O mesmo valor vai em dois lugares:

- `socorro/assets/app.js` → `GOOGLE_CLIENT_ID`
- `socorro/apps-script/Code.gs` → `CLIENT_ID`

Esse valor é público por natureza — pode ficar no repositório sem problema.

## Parte 4 — Publicar o Apps Script

1. Na planilha: **Extensões → Apps Script**
2. Apague o conteúdo e cole o `Code.gs` desta pasta
3. Confira que `CLIENT_ID` está preenchido e que `BOOTSTRAP_ADMIN` tem o
   e-mail do primeiro administrador
4. **Implantar → Nova implantação** (só na primeira vez):
   - Tipo: **App da Web**
   - Executar como: **Eu**
   - Quem pode acessar: **Qualquer pessoa**
   - Autorize as permissões pedidas (planilha, Drive e requisições externas)
5. Copie a URL gerada (termina em `/exec`) para `API_URL` em
   `socorro/assets/app.js`

> "Qualquer pessoa" aqui significa que a *URL* aceita chamadas sem login do
> Google no nível do Apps Script. Quem barra o acesso é o próprio código,
> que exige um crachá válido e um e-mail cadastrado. Sem isso, nada passa.

### Erro "Você não tem permissão para chamar UrlFetchApp.fetch"

Acontece quando o script foi autorizado antes de passar a fazer chamadas
externas — a autorização antiga não cobre a permissão nova. Para resolver:

1. No editor do Apps Script: **⚙️ Configurações do projeto** → marque
   **"Mostrar o arquivo de manifesto appsscript.json no editor"**
2. Abra o `appsscript.json` que apareceu na lista de arquivos e substitua o
   conteúdo pelo do arquivo desta pasta (declara as três permissões
   necessárias)
3. Selecione a função **`protegerFotosAntigas`** no menu suspenso e clique
   em **Executar**
4. Vai aparecer **"Autorização necessária"** → **Revisar permissões** →
   escolha sua conta → **Avançado** → **Acessar (não seguro)** → **Permitir**
   - O aviso de "app não verificado" é esperado: o app é seu e não passou
     pela verificação do Google, que só faz sentido para apps públicos
5. Faça uma **nova versão** da implantação (passo abaixo) e teste de novo

### Ao alterar o Code.gs depois

**Implantar → Gerenciar implantações → ✏️ (lápis) → Versão: Nova versão →
Implantar.** Salvar o arquivo não basta, e **não** use "Nova implantação",
que geraria um endereço diferente.

## Parte 5 — Primeiro acesso e cadastro da equipe

1. Abra o app e entre com a conta definida em `BOOTSTRAP_ADMIN`
2. Toque no círculo com suas iniciais (canto superior direito)
3. Em **"Quem pode acessar"**, cadastre os demais com o Gmail de cada um
   - **Técnico**: registra e atualiza atendimentos
   - **Admin**: além disso, corrige lançamentos e gerencia os acessos
4. Para tirar o acesso de alguém, toque no **×** ao lado do nome. Vale na
   hora, em todos os aparelhos

A aba `Usuarios` é criada sozinha na planilha e pode ser conferida por lá,
mas o caminho recomendado é pela tela do app.

---

## Migrando da versão anterior (com senha no código)

Se você usou a versão que tinha `senha3457` no código:

1. As fotos antigas ficaram com link público no Drive. No editor do Apps
   Script, selecione a função **`protegerFotosAntigas`** e clique em
   **Executar**. Isso revoga o compartilhamento de todas elas
2. Os links de foto já gravados na planilha continuam funcionando — o app
   reconhece tanto o formato antigo quanto o novo
3. Se algum atendimento de teste tiver dado errado, apague a linha direto
   na planilha

## Sobre a planilha como fonte de verdade

- Colunas de fórmula adicionadas ao lado (comissão, totais) não atrapalham
  o app: ele só lê e grava nas colunas que conhece
- Exportar, filtrar e montar relatórios funciona normalmente
- Prefira corrigir pelo app, que registra quem alterou e quando

## Sobre as fotos

Ficam privadas numa pasta do Drive ("Socorro - Fotos"), visíveis apenas
para o dono da planilha. O app não usa link do Drive: pede o conteúdo pela
API já autenticada e mostra na tela. Não há link público para vazar.

---

## Serviços do horário comercial (mesmo app, outra aba)

O app também registra os serviços do horário comercial. É o mesmo app e o
mesmo login, aberto pelo endereço `/socorro/?livro=comercial`. Na Central
(`/app/`) é o bloco **Serviços**.

- Os serviços comerciais vão para a aba **`Comercial`** da mesma planilha, e
  as fotos para a pasta **`Comercial - Fotos`** do Drive. A aba e a pasta são
  criadas sozinhas no primeiro registro.
- A equipe é a mesma: quem tem acesso aos socorros também tem aos serviços.
- O formulário tem um campo a mais, **Local** (*Na loja* / *Externo*). Na loja
  o endereço não é obrigatório. A coluna `Local` também é acrescentada no fim
  da aba `Socorros` (vazia lá), sem mexer nas colunas que já existem.

**Para ativar:** cole o `Code.gs` novo no Apps Script e publique em
**Implantar → Gerenciar implantações → editar (lápis) → Versão: Nova versão**.
Assim a URL `/exec` continua a mesma. Para conferir, abra a URL com `?diag=1`:
tem que mostrar `Versão implantada: 2026-12-05-2` (ou mais nova).

Enquanto o Apps Script estiver na versão antiga, a tela de Serviços se recusa
a entrar e avisa para atualizar. Isso é de propósito, para os serviços não
caírem na aba dos socorros. O socorro continua funcionando normalmente.

## Forma de pagamento e nota fiscal (NF-e)

Socorros e serviços registram, com opções fechadas (sem texto livre):

- **Forma de pagamento:** Pix, Dinheiro, Débito, Crédito 1x, Crédito 2x,
  Crédito 3x ou Boleto. Coluna `Forma de pagamento`.
- **NF-e:** Sim ou Não. Coluna `NF-e`. Com "Sim" aparece o campo do **CNPJ
  (ou CPF)**, coluna `CNPJ NF-e`. O CNPJ nunca é obrigatório: dá para
  completar depois pela correção do administrador.

Onde aparece:
- **Ao abrir** o atendimento/serviço: opcional (se o cliente já disse).
- **Ao finalizar:** forma de pagamento e NF-e são **obrigatórias**. A
  tela de finalizar também pede o valor recebido.
- **Ao marcar como devedor:** opcionais (o que foi combinado).
- **Correção (admin):** pode alterar tudo.

O Apps Script recusa qualquer valor fora dessas listas. As três colunas
são acrescentadas sozinhas no fim das abas `Socorros` e `Comercial`.

Teste automático (planilha simulada + navegador): `node testes/socorro-e2e.js`
(com `python3 -m http.server 8765` rodando na raiz do repositório).

## Login que fica salvo no celular

A pessoa entra com o Google **só no primeiro acesso** de cada celular. Depois disso:

- O Apps Script troca o crachá do Google (que vence em ~1 hora) por uma
  **sessão própria**, salva no celular. Ela vale para Socorros e Serviços
  e para a Central inteira, que é um ícone só.
- A sessão **não vence enquanto o celular for usado**. Só vence depois de
  **1 ano sem nenhum uso** (`SESSAO_DIAS_SEM_USO` no Code.gs).
- **Tirar a pessoa de "Quem pode acessar" corta o acesso na hora**, em
  todos os celulares dela. É o que fazer se um celular for perdido.
- **"Sair desta conta"** apaga a sessão daquele celular.
- Para desconectar todo mundo de uma vez: rode `encerrarTodasAsSessoes`
  pelo editor do Apps Script (menu Executar).

As sessões ficam em **Configurações do projeto → Propriedades do script**,
guardadas só como um resumo (hash). Não aparecem na planilha e não dá para
reaproveitá-las a partir dali.

## Veículo, Interno/Externo e Reportar (versão 2026-12-05-3)

- Colunas novas, criadas sozinhas na primeira gravação: **Marca**, **Modelo**,
  **Ano** e **Placa** (placa gravada sem traço, em maiúsculas: `ABC1D23`).
- Coluna **Local** agora vale para os dois livros: `Interno` (na loja) ou
  `Externo`. Registros antigos com `Na loja` aparecem como Interno.
- Ação `placa`: procura a placa nas abas Socorros e Comercial e devolve
  marca, modelo e ano do registro mais recente (a "placa inteligente").
- Ação `reportar`: grava na aba **Reportes** (criada sozinha) data, função,
  relato, nome, e-mail de quem estava logado, página e aparelho. É a única
  ação sem login (vem também da tabela e da moto), com limite de 40 relatos
  a cada 10 minutos (hoje há também a ação `orcamento`, abaixo). Use a coluna
  "Situação" para marcar o que já resolveu.

Depois de colar o Code.gs novo: **Implantar › Gerenciar implantações ›
editar › Versão: Nova versão › Implantar**. Confira em `URL_DO_APP?diag=1`
que aparece `Versão implantada: 2026-12-05-3`.

## Material usado (versão 2026-12-05-4)

Ao finalizar (ou marcar devedor), o app pede o **Material usado** (peças,
chaves, controles, baterias). Fica na coluna nova **Material usado**, criada
sozinha, aparece no detalhe e pode ser corrigido pelo administrador.
Depois de colar o Code.gs: **Implantar › Gerenciar implantações › editar ›
Nova versão**, e confira `?diag=1` → `Versão implantada: 2026-12-05-4`.

## Orçamentos da Central (versão 2026-12-12-1)

Todo orçamento gerado na Central, **de qualquer aparelho**, vai para a aba
**Orcamentos** (criada sozinha no primeiro orçamento): data, número,
cliente, WhatsApp, endereço, referência, local, tipo, veículo, placa, itens
(um por linha, com valor), desconto, total, pagamento, prazo, validade,
observações, quem fez, e-mail de quem estava logado, aparelho e ID.

- Ação `orcamento`: sem login (a Central não pede login), com limite de 60
  a cada 10 minutos. Não duplica: o app reenvia o que ficou sem resposta.
- Sem internet, o orçamento fica numa fila no aparelho e sobe sozinho quando
  a conexão volta (ou na próxima vez que a Central abrir).
- Os relatos de **Técnico** e **Recibo** agora chegam com a função certa na
  aba Reportes (antes caíam como "Outro").

Depois de colar o Code.gs: **Implantar › Gerenciar implantações › editar ›
Versão: Nova versão › Implantar**. Confira em `URL_DO_APP?diag=1` que aparece
`Versão implantada: 2026-12-12-1`.

## Colunas pelo título, em todas as abas (versão 2026-12-12-2)

Todas as abas (Socorros, Comercial, Usuarios, Reportes e Orcamentos) agora
são lidas e gravadas pelo **título** da coluna. Pode mover colunas à vontade
em qualquer aba, inclusive o ID, que não precisa mais ficar na coluna A.

- Na comparação dos títulos não contam maiúsculas, acentos, espaços e
  sinais: "id" vale "ID", "Email" vale "E-mail". O que **não pode** é trocar
  o título por outra palavra, nem mudar o nome das abas.
- Se faltar uma coluna, o app cria no fim, com o título padrão. Na aba
  Usuarios ele não cria nada: se E-mail/Nome/Perfil/Ativo não forem achados
  pelo título, volta a ler na ordem A, B, C, D (como antes).
- Se o ID aparecer em duas colunas (ex.: "id" em A e "ID" no fim), o app
  procura nas duas e grava nas duas: nenhum registro some.
- `URL_DO_APP?diag=1` agora confere as abas: mostra as colunas de cada uma,
  títulos repetidos, colunas sem título, colunas que faltam, linhas sem ID e
  quantos administradores ativos existem. Só lê, não muda nada.

Depois de colar o Code.gs: **Implantar › Gerenciar implantações › editar ›
Versão: Nova versão › Implantar**. Confira em `URL_DO_APP?diag=1` que aparece
`Versão implantada: 2026-12-12-2` e a parte "Abas da planilha".

## Caderno técnico (versão 2026-12-14-1)

Nova aba **Caderno tecnico** (criada sozinha na primeira anotação): o que a
equipe já fez em cada máquina, anotado na tela Técnico da Central. Colunas:
Data, Máquina, Tipo, Marca, Modelo, Ano, Serviço, Chip / transponder,
Arquivo / código, Chave, Ferramenta, Lâmina / perfil, Por onde abriu,
Tempo (min), Resultado, Como foi feito, Quem, Usuário (login), Aparelho e ID.
As quatro do meio são da categoria **Abertura veicular** (Máquina =
"Abertura veicular").

- Ação `caderno`: grava, sem login (a Central não pede login), no máximo 60
  a cada 10 minutos, sem duplicar o que o app reenvia.
- Ação `cadernoLista`: devolve as anotações (até 3000, as mais novas
  primeiro) para a busca do app. Linhas escritas à mão na aba também vão,
  mesmo sem ID. Dá para corrigir qualquer anotação direto na planilha.
- `?diag=1` também confere esta aba.

Depois de colar o Code.gs: **Implantar › Gerenciar implantações › editar ›
Versão: Nova versão › Implantar**. Confira em `URL_DO_APP?diag=1` que aparece
`Versão implantada: 2026-12-14-1`.

## Atualização 2026-12-30-1: fotos das tabelas das máquinas

As planilhas KD e VVDi têm fotos do arquivo e do carro dentro das células. O endereço dessas fotos muda a cada
acesso, então o app não consegue usá-las direto. Este código copia as fotos para uma pasta do seu Drive
("Fotos tabelas Chaveiro") e o app pede as fotos por aqui.

Passo a passo (uma vez só):

1. Cole o `Code.gs` novo no Apps Script, como das outras vezes.
2. No editor, escolha a função **autorizarAgora** e clique em Executar. Vai pedir uma permissão nova (abrir outras
   planilhas). Autorize. (Sem isso o teste dá erro de permissão.)
3. **Implantar > Gerenciar implantações > editar > Nova versão > Implantar.**
4. Abra o endereço do app com `?fotos=teste` no final. Ele mostra, em texto, se conseguiu abrir a planilha KD,
   ler a foto da célula D3 da aba AUDI e baixá-la. **Me mande esse texto.**
5. Se o teste deu certo: no editor, escolha **exportarFotos** e Executar. Se aparecer "PAROU POR TEMPO", rode de
   novo (continua de onde parou). Termina com "TERMINOU" e a contagem de fotos.
6. Pronto. No app, as fotos aparecem nos cards. O botão "Baixar as N fotos para usar sem internet" guarda todas no
   celular (melhor no Wi-Fi).

Se a planilha KD ou VVDi mudar de lugar, ou entrarem fotos novas, rode `exportarFotos` de novo: só copia o que falta.
