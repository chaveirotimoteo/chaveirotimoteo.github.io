/**
 * Dados da empresa que aparecem no cabeçalho e no rodapé do orçamento em PDF.
 *
 * Estes são os valores padrão, iguais em todos os aparelhos. Cada aparelho
 * ainda pode ajustar pela tela "Dados da empresa" do app (fica salvo só
 * nele) — mas o certo é preencher aqui, uma vez, para todo mundo.
 *
 * Para trocar o logo do PDF, ponha uma imagem em shared/logo.png
 * (fundo escuro, de preferência quadrada). Sem ela, o PDF usa o logo.svg.
 */
window.EMPRESA_PADRAO = {
  nome: 'Chaveiro Timóteo',
  slogan: 'Chaveiro automotivo e residencial',
  razaoSocial: 'G Timoteo Chaveiro',
  telefone: '(19) 98126-2585',
  endereco: "Av. da Amizade, 2311 — Jd. Europa, Santa Bárbara d'Oeste/SP",
  cidade: "Santa Bárbara d'Oeste/SP", // local que aparece no recibo
  cnpj: '11.712.950/0001-65',
  instagram: '',     // ex: @chaveirotimoteo
  pix: '',           // chave Pix, se quiser que apareça no orçamento
  validadeDias: 7,
  rodape: 'Orçamento sem compromisso. Valores sujeitos a confirmação após avaliação no local.',
};
