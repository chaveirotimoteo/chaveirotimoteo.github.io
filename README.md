# Chaveiro Timóteo: apps da equipe

A raiz do site abre a **Central** (`/app/`), a tela inicial com todos os apps:

| Bloco na Central | Endereço | O que é |
|---|---|---|
| Novo orçamento | `/app/#orcamento` | Orçamento rápido em PDF, enviado no WhatsApp do cliente |
| Tabela de valores | `/tabelachaveirotimoteo/` | Preços dos serviços |
| Serviços | `/socorro/?livro=comercial` | Serviços do horário comercial (aba `Comercial` da planilha) |
| Socorros | `/socorro/` | Atendimentos fora do horário (aba `Socorros`) |
| Controle da frota | `/moto/` | Diário, abastecimento, manutenção e ocorrências da moto |
| Orçamentos enviados | `/app/#orcamentos` | Histórico de orçamentos deste aparelho |

Cada app tem um botão de casinha no topo que volta para a Central.

Visual: tema comum a todos os apps em `shared/futuro.css` (fundo escuro com
luzes coloridas desfocadas, painéis de vidro, cada função com a sua cor e
ícone 3D na Central). Fonte **Exo 2** para textos e valores (números largos,
fáceis de ler) e Orbitron só no relógio, guardadas em `shared/fonts/`
(funcionam sem internet). Na tela inicial fica a **chave presencial (foto
real da frente e do verso, com a faixa vermelha do LED acima do botão de
abrir)** com corpo grosso no formato de carro (mais largo embaixo, parte de cima
menor como o teto de um 911): fica em pé e
gira, o LED acende ao apertar "abrir", o brasão ganha brilho, depois ela deita
como um carro e gira na mesa. Animação só em CSS (`app/assets/central.css`),
fotos em `shared/chave/`. O nome da loja fica escrito embaixo e o ícone da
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

Ícone **Técnico** na tela inicial: tabelas e guias das máquinas (arquivos de
alarme do **KD** e do **VVDi**, cortes da **Tank 2M2**, **KM100 Autel** e
**Guias**). Cada aba da planilha "Técnico" vira uma aba no app, com busca em
todas as colunas; link na célula vira botão **Abrir**. Os dados vêm da
planilha ao vivo por um Apps Script: veja `tecnico/apps-script/README.md`.
A URL fica em `app/assets/tecnico.js` (`TECNICO_URL`). Sem internet, mostra a
última versão salva no aparelho.

Testes: `node testes/tecnico-apps-script.js` e `node testes/tecnico-e2e.js`
(com o site servido em `localhost:8765`).

## Instalar no celular

Abra o site no Chrome (Android) ou no Safari (iPhone) e use **Adicionar à
tela inicial**. O ícone "Timóteo" abre a Central, e de lá todos os apps.

## Serviços e socorros

- **Interno (na loja) / Externo** nos dois. Endereço obrigatório só no Externo.
- Automotivo: Carro/Moto, placa (com busca nos registros), marca, modelo e ano.
- Ao finalizar: campo **Material usado** e, obrigatória, a forma de pagamento (Pix, Dinheiro, Débito,
  Crédito 1x/2x/3x, Boleto) e se tem NF-e (Sim/Não). O CNPJ é opcional.
Detalhes em `socorro/apps-script/README.md`.
