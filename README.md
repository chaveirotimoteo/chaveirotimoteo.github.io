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

## Orçamento

- Funciona sem internet e sem login. O PDF é gerado no próprio celular.
- Os itens podem vir da tabela de valores (busca igual à da tabela, que
  também funciona offline) ou ser digitados à mão.
- Para enviar: **1)** abre a conversa no WhatsApp com o resumo já escrito,
  **2)** compartilha o PDF nessa conversa. O registro para o cliente fica
  na conversa.
- **Dados da empresa no PDF** (telefone, endereço, CNPJ, Pix, rodapé): preencha
  em `app/assets/empresa.js` para valer em todos os aparelhos. Cada aparelho
  também pode ajustar pela tela "Dados da empresa" da Central.
- **Logo do PDF:** coloque uma imagem em `app/assets/logo-pdf.png` (fundo
  escuro, quadrada). Sem ela, o PDF usa o logo da chave (`app/assets/logo.svg`).

## Instalar no celular

Abra o site no Chrome (Android) ou no Safari (iPhone) e use **Adicionar à
tela inicial**. O ícone "Timóteo" abre a Central, e de lá todos os apps.
