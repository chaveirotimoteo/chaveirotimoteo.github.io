/**
 * Dados da empresa que aparecem no cabeçalho e no rodapé do orçamento em PDF.
 *
 * Estes são os valores padrão, iguais em todos os aparelhos. Cada aparelho
 * ainda pode ajustar pela tela "Dados da empresa" do app (fica salvo só
 * nele) — mas o certo é preencher aqui, uma vez, para todo mundo.
 *
 * Para trocar o logo do PDF, ponha uma imagem em app/assets/logo-pdf.png
 * (fundo escuro, de preferência quadrada). Sem ela, o PDF usa o logo.svg.
 */
window.EMPRESA_PADRAO = {
  nome: 'Chaveiro Timóteo',
  slogan: 'Chaveiro automotivo e residencial',
  telefone: '',      // ex: (31) 99999-9999
  endereco: '',      // ex: Rua Exemplo, 123 — Centro, Timóteo/MG
  cnpj: '',          // ex: 00.000.000/0001-00
  instagram: '',     // ex: @chaveirotimoteo
  pix: '',           // chave Pix, se quiser que apareça no orçamento
  validadeDias: 7,
  pagamento: 'Pix, dinheiro ou cartão',
  rodape: 'Orçamento sem compromisso. Valores sujeitos a confirmação após avaliação no local.',
};
