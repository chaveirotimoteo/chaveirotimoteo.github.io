# Chaveiro Timóteo: apps da equipe

A raiz do site abre a **Central** (`/app/`), a tela inicial com todos os apps:

| Bloco na Central | Endereço | O que é |
|---|---|---|
| Novo orçamento | `/app/#orcamento` | Orçamento rápido em PDF, enviado no WhatsApp do cliente |
| Tabela de valores | `/tabelachaveirotimoteo/` | Preços dos serviços |
| Serviços | `/socorro/?livro=comercial` | Serviços do horário comercial (aba `Comercial` da planilha) |
| Socorros | `/socorro/` | Atendimentos fora do horário (aba `Socorros`) |
| Controle da frota | `/moto/` | Diário, abastecimento, manutenção e ocorrências da moto |
| Orçamentos enviados | `/app/#orcamentos` | Histórico de orçamentos deste aparelho (todos, de qualquer aparelho, também vão para a aba `Orcamentos` da planilha dos socorros) |

Cada app tem um botão de casinha no topo que volta para a Central.

Serviços e Socorros: o celular que já entrou abre **direto na lista**, sem
tela de login: mostra a última lista guardada no aparelho e confere com a
planilha por trás. Sem conexão, continua na lista guardada com um aviso. O
login só volta se a pessoa sair da conta (o que apaga a lista guardada) ou
for tirada da aba Usuarios.

Visual: tema comum a todos os apps em `shared/futuro.css` (fundo escuro com
luzes coloridas desfocadas, painéis de vidro, cada função com a sua cor e
ícone 3D na Central). Fonte **Exo 2** para textos e valores (números largos,
fáceis de ler) e Orbitron só no relógio, guardadas em `shared/fonts/`
(funcionam sem internet). Na tela inicial fica a **chave presencial (foto
real da frente e do verso, com a faixa vermelha do LED acima do botão de
abrir)** no formato medido de um modelo 3D da chave (espessura, frente abaulada como
o teto de um 911, faixa cromada mais alta, costas retas): fica em pé e
gira, o LED acende ao apertar "abrir", o brasão ganha brilho, depois ela deita
como um carro e gira na mesa. Animação só em CSS (`app/assets/central.css`),
fotos em `shared/chave/`. As camadas da chave saem de
`shared/chave/gerador/gera.py` (com o perfil medido em `perfil.json`): para
mudar o formato, ajuste lá e rode o script, em vez de editar o HTML à mão. O nome da loja fica escrito embaixo e o ícone da
Central (celular e navegador) é a mesma chave.

Peças comuns em `shared/`:

| Arquivo | O que faz |
|---|---|
| `veiculo.js` | Carro/Moto, **placa** no padrão Mercosul, marca, modelo e ano. A placa puxa marca/modelo/ano de registros anteriores (orçamentos do aparelho e serviços/socorros da planilha). Consulta em Detran/Senatran não é aberta ao público, por isso não é usada. |
| `reportar.js` | Botão discreto **Reportar** no fim de toda tela. O relato vai para a aba `Reportes` da planilha dos socorros; sem internet, oferece mandar pelo WhatsApp da loja. |
| `tabela-fonte.js` | De onde vem a tabela de preços: planilha ao vivo → `data.json` do site → última salva no aparelho. |

## Orçamento

- Funciona sem internet e sem login. O PDF é gerado no próprio celular.
- Começa por **Interno (na loja) / Externo** e **Automotivo / Residencial /
  Variáveis**. Em Automotivo: Carro/Moto, placa, marca, modelo e ano.
- Os itens podem vir da tabela de valores ou ser digitados à mão.
- **Formas de pagamento aceitas** (pode marcar várias). NF-e não entra no
  orçamento: fica só em Serviços e Socorros.
- **Desconto:** só aparece no PDF quando houver; mostra o valor em reais e
  a porcentagem logo abaixo.
- **Enviar:** o botão "Enviar PDF no WhatsApp" abre o compartilhamento do
  celular com o PDF e uma mensagem curta (apresentação, número e validade).
  Nenhum site consegue anexar o arquivo sozinho numa conversa: é preciso
  escolher o contato. Cliente novo, fora da lista? "Abrir conversa" primeiro.
- **Dados da empresa no PDF:** fixos em `app/assets/empresa.js`.

## Tabela de preços

A tabela pode ler a **planilha do Google ao vivo**: veja
`tabelachaveirotimoteo/apps-script/README.md`. Enquanto isso não estiver
configurado, vale o `data.json` publicado pelo `admin.html`, como antes.

## Técnico

Ícone **Técnico** na tela inicial: um botão para cada máquina (**KD**
KD-X2/KD-X4, **Mini VVDi**, **KM100 Autel**, **Tank 2M2**), cada um abre a
planilha da máquina no Google Planilhas. Os links ficam em `app/index.html`
(seção `screen-tecnico`) e as fotos das máquinas em `app/img/tecnico/`.

### Caderno técnico

No alto da tela Técnico: o que a equipe **já fez** em cada máquina, para
consultar depois ("já fizemos Audi A3 com a KM100?"). **+ Anotar o que
fizemos** abre um formulário curto: máquina (KD, VVDi, KM100, Tank 2M2 ou
outra), carro (marca, modelo, ano), serviço (vários), chip/transponder,
arquivo/código, chave usada, resultado (deu certo, com ressalva, não deu),
como foi feito e quem fez. Vai para a aba `Caderno tecnico` da planilha dos
socorros, sem login, como os orçamentos; sem internet fica numa fila no
aparelho e sobe sozinho, sem duplicar. A lista baixa tudo da planilha,
guarda no aparelho e busca por qualquer coisa (carro, ano, chip, arquivo,
quem fez), com filtro por máquina; linhas escritas à mão na aba também
aparecem. Código em `app/assets/caderno.js`.

Categoria **Abertura veicular**: escolhida no lugar da máquina (ou pelo
cartão "Abertura veicular" abaixo das máquinas, que filtra o caderno). Troca
chip, arquivo e chave por ferramenta (Lishi, cunha/bolsa de ar, haste,
gazua, decodificador), lâmina/perfil (ex.: HU66), por onde abriu e tempo em
minutos.

## Busca nas tabelas das máquinas

Na tela **Técnico**, o botão "Buscar carro nas tabelas" (ou tocar numa das
máquinas) abre uma busca única em KD, VVDi, KM100 e Tank 2M2, mais o caderno
("Já fizemos"). Digite o carro e, se quiser, o ano: as linhas que valem para
o ano aparecem marcadas ("serve para 2016"); as de outros anos ficam em
"Outros anos", sem sumir. Cada linha mostra o arquivo, transponder, chip de
clonagem, frequência e remoto exatamente como estão na planilha. KM100 mostra
as observações de aviso (ex.: Renegade só faz chave seca) no alto, e não traz
mais as colunas de custo e valor de venda. O botão "Já fizemos este" abre o
Anotar já preenchido. Cada máquina mantém o botão da **planilha original**
(que mostra as fotos dos arquivos).

Na tela Técnico, cada máquina, a Abertura veicular e o Caderno são ícones. Tocar numa máquina abre a tela dela com duas abas: **Tabela** e **O que já fizemos** (o caderno daquela máquina, com "+ Anotar"). Cada linha tem "Ver na planilha", que abre a planilha original na linha certa. A conferência está em `docs/conferencia-tabelas.md`.

Fotos do arquivo e do carro (KD e VVDi): copiadas para o Drive pelo Apps Script (`exportarFotos`, ver `socorro/apps-script/README.md`) e mostradas no card, com toque para ampliar; o botão "Baixar as fotos" guarda todas no aparelho para usar sem internet. Teste da parte do Apps Script: `node testes/fotos-gs.js`.

Os dados são uma cópia das planilhas feita em 30/12/2026
(`app/assets/tabelas-dados.js`, funciona sem internet). Foram conferidas
3.497 campos linha a linha contra as originais. Para voltar ao visual anterior à busca:
commit `97c5011`. Próxima etapa prevista: uma aba "Tabelas" na planilha, para
a equipe editar e o app ler de lá.

## Recibo digital

Ícone **Recibo digital** na tela inicial, parecido com o orçamento, para um
valor só: valor (sai também por extenso), a que se refere, forma de
pagamento e data; nome, CPF/CNPJ e WhatsApp do cliente são opcionais. Gera o
PDF no próprio celular, com o cabeçalho da empresa, o texto de quitação,
cidade e data e a razão social com CNPJ de quem recebeu, e envia pelo
WhatsApp como o orçamento. Os recibos emitidos ficam listados no aparelho,
para reenviar ou excluir. A cidade do recibo vem de `cidade` em
`app/assets/empresa.js`.

## Instalar no celular

Abra o site no Chrome (Android) ou no Safari (iPhone) e use **Adicionar à
tela inicial**. O ícone "Timóteo" abre a Central, e de lá todos os apps.

## Serviços e socorros

- **Interno (na loja) / Externo** nos dois. Endereço obrigatório só no Externo.
- Automotivo: Carro/Moto, placa (com busca nos registros), marca, modelo e ano.
- Ao finalizar: campo **Material usado** e, obrigatória, a forma de pagamento (Pix, Dinheiro, Débito,
  Crédito 1x/2x/3x, Boleto) e se tem NF-e (Sim/Não). O CNPJ é opcional.
Detalhes em `socorro/apps-script/README.md`.
