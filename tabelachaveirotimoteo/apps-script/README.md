# Tabela de preços ao vivo (direto da planilha)

Antes, a tabela do app só mudava quando alguém baixava a planilha em
`.xlsx` e publicava pelo `admin.html`. Com este script, **o app lê a
planilha do Google direto**: alterou um valor, salvou, abriu o app — já está lá.

> Funciona se a tabela estiver numa **Planilha Google**. Se hoje ela é um
> arquivo do Excel no computador, suba para o Google Drive e abra como
> Planilha Google (Arquivo › Salvar como Planilhas Google).

## Passo a passo (uma vez só)

1. Abra a **planilha de preços** no Google Planilhas.
2. Menu **Extensões › Apps Script**.
3. Apague o que estiver no editor e cole todo o conteúdo de `Code.gs`
   desta pasta. Salve (ícone de disquete).
4. (Opcional) Escolha a função `testar` e clique em **Executar**: autorize
   e veja no registro quantos itens ele leu de cada aba.
5. **Implantar › Nova implantação** › tipo **App da Web**:
   - Executar como: **Eu**
   - Quem pode acessar: **Qualquer pessoa**
6. Copie a URL que termina em `/exec`.
7. Mande a URL para o Claude (ou cole em `shared/tabela-fonte.js`, na
   linha `var PLANILHA_URL = '';`).

Pronto: o app mostra no rodapé **"Direto da planilha"** quando está lendo
ao vivo. Se a planilha não responder, ele usa o `data.json` do site
(o admin continua funcionando como reserva) e, sem internet, a última
tabela salva no aparelho.

## Regras da planilha (as mesmas de antes)

- Cada **aba** vira uma categoria. Abas **ocultas** ou com nome começando
  por `_` ficam de fora.
- A **1ª linha** é o cabeçalho. Colunas reconhecidas pelo nome: serviço /
  item / produto / descrição / nome / veículo; sub / variação / tamanho /
  opção / detalhe; preço / valor; obs / nota. Outras colunas (ex.: **Ano**)
  aparecem como informação extra no card.
- Uma linha só com o **nome** preenchido abre uma subcategoria (ex.: FORD).
- Linha sem nome repete o nome da linha de cima.

Alterou o script depois? **Implantar › Gerenciar implantações › editar ›
Versão: Nova versão**, para a mesma URL continuar valendo.
