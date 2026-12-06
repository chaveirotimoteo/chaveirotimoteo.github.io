// Simula o Apps Script da planilha Técnico (doGet) sem o Google: node testes/tecnico-apps-script.js
const fs=require('fs');const vm=require('vm');
const code=fs.readFileSync(require('path').join(__dirname,'..','tecnico','apps-script','Code.gs'),'utf8');
function sheet(nome,vals,hidden){return{getName:()=>nome,isSheetHidden:()=>!!hidden,getDataRange:()=>({getValues:()=>vals,getDisplayValues:()=>vals.map(r=>r.map(v=>(v&&v.getTime)?'06/12/2026':String(v)))}),getLastRow:()=>vals.length}}
const sheets=[sheet('KD',[['Marca','Modelo','Freq',''],['A','X',433,''],['','','',''],['B','Y',315.5,'']]),sheet('_rascunho',[['a'],['b']]),sheet('Oculta',[['a']],true),sheet('Datas',[['Quando'],[new Date()]])];
const ctx={SpreadsheetApp:{getActiveSpreadsheet:()=>({getSheets:()=>sheets})},ContentService:{createTextOutput:t=>({t,setMimeType(){return this}}),MimeType:{JSON:1}},Logger:{log:console.log}};
vm.createContext(ctx);vm.runInContext(code,ctx);sheets[3]=sheet('Datas',[['Quando'],[vm.runInContext('new Date()',ctx)]]);
const out=JSON.parse(ctx.doGet({}).t);console.log(JSON.stringify(out));
const ok=out.ok&&out.abas.length===2&&out.abas[0].colunas.length===3&&out.abas[0].linhas.length===2&&out.abas[0].linhas[1][2]==='315.5'&&out.abas[1].linhas[0][0]==='06/12/2026';
console.log(ok?'OK simulador do Apps Script':'FALHA');process.exit(ok?0:1);
