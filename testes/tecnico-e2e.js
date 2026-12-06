// Teste da tela Técnico (Central). Precisa do site servido em http://localhost:8765
// (python3 -m http.server 8765 na raiz). Dados de exemplo simulados, nada real.
const {chromium,devices}=require('playwright');
const fs=require('fs');
const FAKE='https://script.google.com/macros/s/FAKE/exec';
const abas=[
 {nome:'KD',colunas:['Marca do alarme','Modelo / controle','Frequência','Arquivo / controle KD','Observação'],linhas:[['EXEMPLO-A','Controle X','433 MHz','Arquivo 01',''],['EXEMPLO-B','Controle Y','315 MHz','Arquivo 02','linha 1\nlinha 2']]},
 {nome:'VVDi',colunas:['Marca do alarme','Modelo / controle','Frequência','Arquivo / controle VVDi','Observação'],linhas:[['EXEMPLO-A','Controle Z','433 MHz','Arquivo 09','']]},
 {nome:'Guias',colunas:['Título','Máquina','Passo a passo','Link (vídeo ou PDF)'],linhas:[['Como gerar controle','KD','1. ...\n2. ...','https://example.com/video']]},
 {nome:'Tank 2M2',colunas:['Marca','Modelo'],linhas:[]},
];
(async()=>{
 const ok=[];const falha=[];const t=(c,m)=>(c?ok:falha).push(m);
 const b=await chromium.launch();
 const ctx=await b.newContext({...devices['Pixel 7']});
 let online=true;
 await ctx.route(/tecnico\.js/, async r=>{const res=await r.fetch();let body=await res.text();body=body.replace("var TECNICO_URL = '';","var TECNICO_URL = '"+FAKE+"';");r.fulfill({response:res,body});});
 await ctx.route(/script\.google\.com\/macros\/s\/FAKE/, r=> online? r.fulfill({contentType:'application/json',body:JSON.stringify({ok:true,versao:'t',abas})}) : r.abort());
 const p=await ctx.newPage(); const errs=[];p.on('pageerror',e=>errs.push(e.message));
 await p.goto('http://localhost:8765/app/');
 t(await p.locator('a.tile[href="#tecnico"]').isVisible(),'ícone Técnico na tela inicial');
 await p.click('a.tile[href="#tecnico"]'); await p.waitForTimeout(500);
 t((await p.textContent('#screen-title'))==='Técnico','título da tela');
 const nomes=await p.$$eval('.tec-aba',e=>e.map(x=>x.textContent));
 t(nomes.length===4 && nomes[0].startsWith('KD'),'abas da planilha: '+nomes.join(','));
 t((await p.$$('.tec-card')).length===2,'aba KD mostra 2 cartões');
 t(/linha 1/.test(await p.innerHTML('#tec-lista')) && /<br>/.test(await p.innerHTML('#tec-lista')),'quebra de linha preservada');
 await p.click('.tec-aba[data-i="2"]'); t(await p.locator('.tec-link').count()===1,'link vira botão Abrir');
 await p.click('.tec-aba[data-i="3"]'); t(/Nenhuma linha/.test(await p.textContent('#tec-lista')),'aba vazia avisa');
 await p.fill('#tec-busca','exemplo-a'); await p.waitForTimeout(300);
 t((await p.$$('.tec-card')).length===2 && (await p.$$('.tec-tag')).length===2,'busca em todas as abas com etiqueta');
 await p.fill('#tec-busca','433 arquivo 09'); await p.waitForTimeout(300);
 t((await p.$$('.tec-card')).length===1,'busca com várias palavras');
 await p.fill('#tec-busca','zzzz'); await p.waitForTimeout(300);
 t(/Nada encontrado/.test(await p.textContent('#tec-lista')),'busca sem resultado');
 t(/Direto da planilha/.test(await p.textContent('#tec-status')),'status ao vivo');
 await p.screenshot({path:'tec-1.png'});
 online=false;
 const p2=await ctx.newPage(); await p2.goto('http://localhost:8765/app/#tecnico'); await p2.waitForTimeout(800);
 t((await p2.$$('.tec-card')).length===2 && /versão salva/.test(await p2.textContent('#tec-status')),'sem internet usa a versão salva');
 await p2.fill('#tec-busca',''); await p2.click('.tec-aba[data-i="0"]'); await p2.screenshot({path:'tec-2.png'});
 const ov=await p2.evaluate(()=>document.documentElement.scrollWidth-innerWidth); t(ov===0,'sem rolagem lateral');
 // sem URL configurada
 const c2=await b.newContext({...devices['Pixel 7']}); const p3=await c2.newPage(); await p3.goto('http://localhost:8765/app/#tecnico'); await p3.waitForTimeout(400);
 t(/Planilha ainda não ligada/.test(await p3.textContent('#tec-lista')),'sem URL mostra como ligar');
 await p.goto('http://localhost:8765/app/'); await p.waitForTimeout(300); await p.screenshot({path:'tec-home.png',fullPage:true});
 t(errs.length===0,'sem erros JS '+errs.join(';'));
 ok.forEach(m=>console.log('OK   ',m)); falha.forEach(m=>console.log('FALHA',m));
 await b.close(); process.exit(falha.length?1:0);
})();
