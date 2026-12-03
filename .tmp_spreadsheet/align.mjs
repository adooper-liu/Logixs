import fs from 'node:fs/promises';
import { FileBlob, SpreadsheetFile } from '@oai/artifact-tool';
const root = 'D:/Logixs';
const inputData=JSON.parse(await fs.readFile(root+'/.tmp_spreadsheet/inputs.json','utf8'));
const files = inputData.map(x=>x.file);
const books = [];
for (const file of files) {
  const wb = await SpreadsheetFile.importXlsx(await FileBlob.load(root+'/docs/'+file));
  console.log(file, (await wb.inspect({kind:'sheet',include:'id,name',maxChars:3500})).ndjson);
  books.push({file,wb});
}
const authData=inputData.find(x=>x.file.includes('+'));
const prdData=inputData.find(x=>!x.file.includes('+'));
const auth=books.find(x=>x.file.includes('+')).wb;
const prd=books.find(x=>!x.file.includes('+')).wb;
const changes=[];
function write(wb,sheet,address,value,reason='编号名称对齐') {
  const s=wb.worksheets.getItem(sheet), r=s.getRange(address);
  const old=r.values[0]?.[0]??null;
  if(old===value)return;
  r.values=[[value]]; changes.push({book:wb===auth?authData.file:prdData.file,sheet,address,old,value,reason});
}
function norm(text, isPrd) {
  if(typeof text!=='string'||text.startsWith('='))return text;
  return text.replace(/(?<![A-Za-z0-9_])S(\d{1,2})([a-zA-Z]?)(?![A-Za-z0-9_])/g,(all,num,suffix)=>{
    const token=num+suffix.toLowerCase();
    if(isPrd) {
      if(token==='9a')return 's13a';
      if(token==='18')return 's9a';
      if(token==='19')return '费用结算';
      if(token==='20')return '异常复盘';
      if(token==='21')return '归档';
    }
    return 's'+token;
  });
}
for (const d of inputData) {
  const wb=d===authData?auth:prd;
  for(const sh of d.sheets)for(let r=0;r<sh.values.length;r++)for(let c=0;c<sh.values[r].length;c++) {
    const v=sh.values[r][c], n=norm(v,wb===prd);
    if(n!==v)write(wb,sh.name,wb.worksheets.getItem(sh.name).getCell(r,c).address.split('!').pop(),n);
  }
}
// Authority correction explicitly confirmed by the owner.
write(auth,'阶段与节点定义','C15','s9','负责人确认：提柜编号为s9');
write(auth,'阶段与节点定义','C1','节点编号');
write(auth,'阶段与节点定义','D1','节点名称');
auth.worksheets.getItem('四维控制面板').getRange('C23').formulas=[['=阶段与节点定义!B24']];
changes.push({book:authData.file,sheet:'四维控制面板',address:'C23',old:'=阶段与节点定义!B23',value:'=阶段与节点定义!B24',reason:'还箱归属N13，修正错指N12的公式'});
write(auth,'状态机','B6','N02 提箱 & 装箱','装箱还场条目误标为N01');
// Canonical hierarchy is inherited by blank stage/link cells.
let stage='',link='';
const canonical=authData.sheets[0].values.slice(1).map((r,i)=>{
  if(r[0])stage=r[0]; if(r[1])link=r[1].trimEnd();
  return {stage,link,id:i===13?'s9':r[2],name:r[3],type:r[5],system:r[6],source:`阶段与节点定义!A${i+2}:H${i+2}`};
});
const panel=auth.worksheets.getItem('四维控制面板');
for(const merge of authData.sheets.find(s=>s.name==='四维控制面板').merges) {
  if(/^D\d+:D\d+$/.test(merge))panel.unmergeCells(merge);
}
for(let i=0;i<21;i++)write(auth,'四维控制面板','D'+(i+2),canonical[i].id,'按实际行补齐主节点与子状态，不再合并编号');
const oldState=prdData.sheets.find(s=>s.name==='02_状态机').values;
const oldByName=new Map(oldState.slice(3).map(r=>[norm(r[0],true),r]));
const sm=prd.worksheets.getItem('02_状态机');
sm.getRange('A3:M3').values=[['节点编号','标准名称','阶段','入场事件（状态变更触发）','入场前置条件（AND）','出场事件','合法下一状态','SLA参考值','完成验证方式','环节','节点类型','系统枚举（基准原文）','定义来源']];
const missing=new Set(['s1a','s1b','s2a']);
const stateRows=canonical.map(n=>{
  const key=n.id==='—'?n.name:n.id;
  const old=oldByName.get(key);
  const details=old?old.slice(3,9).map(x=>norm(x,true)):Array(6).fill('待补充（基准仅定义节点）');
  // The PRD never defined this target. Keep the business intent without inventing a node.
  if(typeof details[3]==='string')details[3]=details[3].replace('s11b(重入池)','重新入池（目标节点待定）');
  return [n.id==='—'?null:n.id,n.name,n.stage,...details,n.link,n.type,n.system,n.source];
});
sm.getRange('A4:M29').values=stateRows;
// Copy existing body/header conventions for the extended definition columns and rows.
sm.getRange('J3:M3').format=sm.getRange('C3').format;
sm.getRange('J4:M29').format.font={name:'Microsoft YaHei',size:10};
sm.getRange('J4:M29').format.wrapText=true;
sm.getRange('J4:J29').format.columnWidth=28;
sm.getRange('K4:K29').format.columnWidth=18;
sm.getRange('L4:L29').format.columnWidth=40;
sm.getRange('M4:M29').format.columnWidth=32;
sm.getRange('C4:C29').format.columnWidth=30;
sm.getRange('A27:I29').copyFrom(sm.getRange('A24:I26'),'all');
sm.getRange('A4:M29').values=stateRows;
sm.getRange('A2:M2').merge();
sm.getRange('A2').values=[['编号与名称以基准表为准；空白编号表示无编号。新增定义未擅自补造流转；入场/出场规则与编号顺序分离。']];
sm.getRange('A2:M2').format.wrapText=true;
sm.getRange('A2:M2').format.rowHeight=32;
changes.push({book:prdData.file,sheet:'02_状态机',address:'A3:M29',reason:'按26条基准定义重排，补齐三个缺失子节点，保留原规则；增加环节、类型、枚举及溯源'});
write(prd,'00_封面','B5','需求确认至归档：8阶段、14环节、23个有编号节点及3个无编号节点');
write(prd,'00_封面','A13','02_状态机（State Machine）—— 以基准定义对齐阶段、环节、节点及现有流转规则');
write(prd,'00_封面','A10','对齐基准：跨境全链路+颗粒度.xlsx「阶段与节点定义」；2026-11-16确认 s9提柜、s9a还箱，费用结算/异常复盘/归档无编号。');
prd.worksheets.getItem('00_封面').getRange('A10:D10').merge();
prd.worksheets.getItem('00_封面').getRange('A10:D10').format.wrapText=true;
prd.worksheets.getItem('00_封面').getRange('A10:D10').format.rowHeight=48;
const fd='01_字段字典';
write(prd,fd,'B56','enum');
write(prd,fd,'F56','当前节点依据基准定义（23个有编号节点）；费用结算、异常复盘、归档没有节点编号，分别以既有系统枚举标识，不生成S19/S20/S21等编号。');
write(prd,fd,'F57','子状态分类以基准节点类型为准：s1a/s1b/s2a/s7a/s10a/s10b/s11/s11a/s13a；s9a为还箱，不是退货或异常子状态；null=无。');
write(prd,fd,'G38','s10 / s10a / s10b / s11 / s11a / s12 / s13 / s13a（原s17无基准定义，原关联终点待核）');
write(prd,fd,'G46','s11 / s11a / s12 / s13 / s13a（原s15a无基准定义，原关联终点待核）');
// Ranges extending to empty return express business scope, never lexical enum order.
for(const sh of prdData.sheets)for(let ri=0;ri<sh.values.length;ri++)for(let ci=0;ci<sh.values[ri].length;ci++){
  const cell=prd.worksheets.getItem(sh.name).getCell(ri,ci),v=cell.values[0]?.[0];
  if(typeof v==='string' && /s\d+[a-z]?-s9a/.test(v))write(prd,sh.name,cell.address.split('!').pop(),v.replace(/(s\d+[a-z]?)-s9a/g,'$1 至 s9a（业务范围，非编号大小顺序）'));
}
write(prd,'10_非功能与配置','C9','当前节点编号与名称严格引用基准表；新增中转/海铁等节点或枚举仅为候选，需另行定案；不得将S22-S30占位当作已定义节点。');
write(prd,'09_审计与幂等','C8','状态变更按受控合法转换表校验，不按节点编号大小或字符串顺序比较；迟到事件不得回退已完成节点，异常恢复按既有合法转换处理；无编号节点使用基准既有系统枚举标识。');
write(prd,'02_状态机','N3','原规则待核事项');
const reviewNotes={s1a:'基准有定义；原PRD缺流转、事件和SLA，待补充。',s1b:'基准有定义；原PRD缺流转、事件和SLA，待补充。',s2a:'基准有定义；原PRD缺流转、事件和SLA，待补充。',s2:'原PRD入场为空柜提箱、封号待生成；与装柜封柜的时间边界待核，未静默改写。',s4:'基准名称含开船，货柜状态仍为待开船；实际开船与s5的边界待核。',s9:'原PRD下一状态含退货分支；是否适用于港后转运对象需核对，保留原意。',s13:'原PRD将妥投标终态；与后续退货、结算、归档的对象边界待核。',s13a:'原PRD重入池目标s11b无基准定义，标为待定；基准系统枚举空白，未编造。'};
canonical.forEach((n,i)=>{if(reviewNotes[n.id])write(prd,'02_状态机','N'+(i+4),reviewNotes[n.id],'保留原业务规则并显式标注定义差距');});
sm.getRange('N3').copyFrom(sm.getRange('I3'),'all');
sm.getRange('N3').values=[['原规则待核事项']];
sm.getRange('N4:N29').format.wrapText=true;
sm.getRange('N4:N29').format.columnWidth=48;
// No new public fields, event names, SLA thresholds or transitions are invented.
await fs.mkdir(root+'/.tmp_spreadsheet/candidates',{recursive:true});
for(const {file,wb} of books) {
  wb.recalculate();
  console.log('CHECK',file,(await wb.inspect({kind:'match',searchTerm:'#REF!|#DIV/0!|#VALUE!|#NAME\\?|#NUM!|#NULL!',options:{useRegex:true,maxResults:20},maxChars:1500})).ndjson);
  const blob=await SpreadsheetFile.exportXlsx(wb);
  await blob.save(root+'/.tmp_spreadsheet/candidates/'+file);
  console.log('EXPORTED',file);
}
await fs.writeFile(root+'/.tmp_spreadsheet/changes.json',JSON.stringify(changes,null,2));
for(const [i,{wb}] of books.entries()) {
  const preview=await wb.render({sheetName:i===0?'阶段与节点定义':'02_状态机',range:i===0?'A10:H16':'A3:D16',scale:1,format:'png'});
  await fs.writeFile(root+'/.tmp_spreadsheet/after'+i+'.png',new Uint8Array(await preview.arrayBuffer()));
}
console.log('DONE');
