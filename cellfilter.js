(()=>{'use strict';
const $=id=>document.getElementById(id);
const input=$('cfInput'),output=$('cfOutput'),stats=$('cfStats'),errors=$('cfErrors');
if(!input||!output||!stats||!errors)return;
const cellRe=/\bK(?:09|10)-\d{2}[A-C]\d\b/gi;
const anRe=/\bAN\d{10}\b/gi;
const supplyRe=/\b\d{10}\b/g;
const clean=s=>String(s||'').toUpperCase();
function matches(re,s){re.lastIndex=0;return [...s.matchAll(re)].map(m=>m[0].toUpperCase());}
function parse(text){
 const lines=text.split(/\r?\n/);let currentSupply='',rows=[],issues=[],ignoredD=0,normal=0,old=0,pending=[];
 const add=(cell,supply,an,line,kind)=>{rows.push({cell:cell||'',supply:supply||'',an:an||'',line,kind});};
 for(let i=0;i<lines.length;i++){
  const raw=lines[i],s=clean(raw).trim();if(!s)continue;
  const hasR=/(^|\s)Р\s*\.?\s*/i.test(raw)||/(^|\s)P\s*\.?\s*/i.test(raw);
  const hasD=/(^|\s)Д\s*[,\.]?\s*/i.test(raw)||/(^|\s)D\s*[,\.]?\s*/i.test(raw);
  const cells=matches(cellRe,s),ans=matches(anRe,s);
  // Допоставка и её содержимое никогда не должны становиться основной поставкой.
  if(hasD&&!hasR){ignoredD++;continue;}
  if(hasR){
   const afterR=s.replace(/^.*?(?:Р|P)\s*\.??\s*/i,'');
   const rNums=matches(supplyRe,afterR);currentSupply=rNums[0]||'';
   // Если предыдущая строка содержала AN+ячейку без поставки, связываем её с ближайшей следующей Р.
   if(currentSupply&&pending.length){for(const p of pending){for(const an of p.ans)add(p.cell,currentSupply,an,p.line,'old');}pending=[];}
   if(ans.length){for(const an of ans)add(cells[0]||'',currentSupply,an,i+1,'old');old++;}
   continue;
  }
  // Нормальный формат: ячейка + поставка + один или несколько AN в одной строке.
  const nums=matches(supplyRe,s);
  if(cells.length&&nums.length&&ans.length){
   const supply=nums.find(n=>!ans.some(a=>a===n))||nums[0];
   for(const an of ans)add(cells[0],supply,an,i+1,'normal');
   normal++;continue;
  }
  // Дополнительные строки старого формата: AN и ячейка наследуют последнюю Р.
  if(ans.length){
   if(cells.length&&currentSupply){for(const an of ans)add(cells[0],currentSupply,an,i+1,'old');old++;}
   else if(cells.length&&!currentSupply){pending.push({cell:cells[0],ans,line:i+1});}
   else for(const an of ans)add(cells[0]||'',currentSupply,an,i+1,'old');
  }
 }
 // Уникальные записи; сохраняем порядок до сортировки.
 const seen=new Set();rows=rows.filter(r=>{const k=[r.cell,r.supply,r.an].join('|');if(seen.has(k))return false;seen.add(k);return true;});
 const cellSort=(a,b)=>a.cell.localeCompare(b.cell,'en',{numeric:true})||a.supply.localeCompare(b.supply)||a.an.localeCompare(b.an);
 rows.sort(cellSort);
 for(const r of rows){if(!r.cell||!r.supply)issues.push(`Строка ${r.line}: ${!r.cell?'нет ячейки':''}${!r.cell&&!r.supply?' и ':''}${!r.supply?'нет поставки':''} · ${r.an}`);}
 if(pending.length)for(const p of pending)issues.push(`Строка ${p.line}: не найдена основная поставка «Р.» для ${p.ans.join(', ')}`);
 return {rows,issues,ignoredD,normal,old};
}
function process(){const r=parse(input.value);output.value=r.rows.map(x=>`${x.cell}\t${x.supply}\t${x.an}`).join('\n');stats.textContent=`Найдено АНК: ${r.rows.length} · обычных строк: ${r.normal} · из формата «Р.»: ${r.old} · пропущено допоставок: ${r.ignoredD}`;errors.innerHTML='';if(r.issues.length){const box=document.createElement('div');box.className='status';box.textContent='Нужно проверить:\n'+r.issues.join('\n');errors.appendChild(box);}else{const box=document.createElement('div');box.className='status';box.textContent='Ошибок привязки не найдено';errors.appendChild(box);} $('cfCopy').disabled=!r.rows.length;$('cfCsv').disabled=!r.rows.length;}
function grow(){input.style.height='auto';input.style.height=Math.max(180,input.scrollHeight+2)+'px';}
input.addEventListener('input',grow);input.addEventListener('change',grow);grow();
$('cfProcess')?.addEventListener('click',process);
$('cfClear')?.addEventListener('click',()=>{input.value='';output.value='';errors.innerHTML='';stats.textContent='Ожидаю исходный список';$('cfCopy').disabled=true;$('cfCsv').disabled=true;grow();});
$('cfCopy')?.addEventListener('click',async()=>{if(!output.value)return;try{await navigator.clipboard.writeText(output.value);stats.textContent+=' · Скопировано';}catch(e){output.focus();output.select();try{document.execCommand('copy');stats.textContent+=' · Скопировано';}catch(_){stats.textContent+=' · Выделите результат и скопируйте вручную';}}});
$('cfCsv')?.addEventListener('click',()=>{const blob=new Blob(['\ufeffЯчейка;Поставка;АНК\r\n'+output.value.split('\n').map(l=>l.split('\t').join(';')).join('\r\n')],{type:'text/csv;charset=utf-8'});const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='cell-filter.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);});
})();
