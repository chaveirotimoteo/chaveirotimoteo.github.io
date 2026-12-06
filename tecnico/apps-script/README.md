# Técnico: tabelas e guias técnicos (direto da planilha)

A tela **Técnico** da Central mostra as tabelas das máquinas (arquivos de
alarme do **KD** e do **VVDi**, cortes da **Tank 2M2**, a **KM100 Autel**) e
os **guias** de passo a passo. Tudo vem de uma Planilha Google: alterou a
planilha, o app mostra na próxima abertura, **sem publicar nada no site**.

## Passo a passo (uma vez só)

1. No Google Drive, crie uma **Planilha Google** nova chamada `Técnico`.
2. Menu **Extensões › Apps Script**.
3. Apague o que estiver no editor e cole todo o conteúdo de `Code.gs`
   desta pasta. Salve (ícone de disquete).
4. Escolha a função **`criarModelo`** e clique em **Executar**. Autorize.
   Ela cria as abas `KD`, `VVDi`, `Tank 2M2`, `KM100 Autel` e `Guias` com
   as colunas sugeridas (não apaga nada que já exista).
5. **Implantar › Nova implantação** › tipo **App da Web**:
   - Executar como: **Eu**
   - Quem pode acessar: **Qualquer pessoa**
6. Copie a URL que termina em `/exec` e mande para o Claude (ou cole em
   `app/assets/tecnico.js`, na linha `var TECNICO_URL = '';`).

## Como preencher

- Cada **aba** vira uma aba no app. Pode criar mais (ex.: `Transponders`,
  `Lâminas`) e renomear as colunas à vontade: o app mostra o que estiver
  no cabeçalho.
- Abas **ocultas** ou com nome começando por `_` ficam de fora (bom para
  rascunho).
- A **1ª linha** é o cabeçalho. Cada linha abaixo vira um cartão no app,
  com a 1ª coluna em destaque.
- Célula com **link** (vídeo do YouTube, PDF no Drive) vira um botão
  **Abrir**.
- A busca do app procura em todas as colunas.

Sem internet, o app mostra a última versão que o aparelho recebeu.

Alterou o script depois? **Implantar › Gerenciar implantações › editar ›
Versão: Nova versão**, para a mesma URL continuar valendo.
