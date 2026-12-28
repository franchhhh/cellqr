(()=>{'use strict';
const $=id=>document.getElementById(id);if(!$ ('cfInput'))return;
// Автоматически увеличиваем поле исходного списка по мере ввода/вставки.
const sourceBox=$('cfInput');
function fitSourceBox(){sourceBox.style.height='auto';sourceBox.style.height=Math.max(180,sourceBox.scrollHeight)+'px'}
sourceBox.addEventListener('input',fitSourceBox);
sourceBox.addEventListener('change',fitSourceBox);
window.addEventListener('resize',fitSourceBox);
requestAnimationFrame(fitSourceBox);
const cellRe=/\bK(?:09|10)-\d{2}[ABC]S?\d\b/gi;
const anRe=/\bAN\d{10}\b/gi;
// Только «Р.» — родная/основная поставка. «Д.» — допоставка, её намеренно игнорируем.
const supplyRe=/Р\s*[.:,]?\s*(\d{10})/gi;
const extraSupplyRe=/Д\s*[.:,]?\s*\d{10}/gi;
let rows=[],errors=[];
function naturalCell(a,b){const pa=a.match(/^K(\d+)-(\d+)([ABC])S?(\d+)$/i),pb=b.match(/^K(\d+)-(\d+)([ABC])S?(\d+)$/i);if(!pa||!pb)return a.localeCompare(b);return (+pa[1]-+pb[1])||(+pa[2]-+pb[2])||('ABC'.indexOf(pa[3].toUpperCase())-'ABC'.indexOf(pb[3].toUpperCase()))||(+pa[4]-+pb[4])||a.localeCompare(b)}
function parse(src){
 const out=[],issues=[];let currentSupply='',ignoredExtras=0;
 const lines=src.replace(/\u00a0/g,' ').split(/\r?\n/);
 for(let i=0;i<lines.length;i++){
  const line=lines[i].trim();if(!line)continue;
  const supplies=[...line.matchAll(supplyRe)].map(m=>m[1]);
  ignoredExtras += [...line.matchAll(extraSupplyRe)].length;
  if(supplies.length){currentSupply=supplies[0];if(supplies.length>1)issues.push(`Строка ${i+1}: найдено несколько основных поставок «Р.» — использована первая, проверь вручную.`)}
  const ans=[...line.matchAll(anRe)].map(m=>m[0].toUpperCase());
  const cells=[...line.matchAll(cellRe)].map(m=>m[0].toUpperCase());
  if(!ans.length&&!cells.length)continue;
  // Поставка действует от своей строки «Р.» до следующей строки «Р.». «Д.» никогда её не меняет.
  const rowSupply=currentSupply;
  if(ans.length&&cells.length){
   if(ans.length===cells.length){for(let j=0;j<ans.length;j++)out.push({cell:cells[j],supply:rowSupply,an:ans[j],line:i+1})}
   else if(cells.length===1){for(const an of ans)out.push({cell:cells[0],supply:rowSupply,an,line:i+1});issues.push(`Строка ${i+1}: ${ans.length} АНК и один адрес — адрес назначен каждой АНК, проверь.`)}
   else{issues.push(`Строка ${i+1}: количество АНК и адресов не совпадает — строка пропущена.`)}
  }else if(ans.length){for(const an of ans)out.push({cell:'',supply:rowSupply,an,line:i+1})}
  else{for(const cell of cells)out.push({cell,supply:rowSupply,an:'',line:i+1})}
 }
 const seen=new Set(),unique=[];
 for(const r of out){const k=[r.cell,r.supply,r.an].join('|');if(seen.has(k)){issues.push(`Строка ${r.line}: повтор записи ${r.cell||'без адреса'} ${r.an||''} удалён.`);continue}seen.add(k);unique.push(r)}
 unique.sort((a,b)=>{if(!a.cell&&b.cell)return 1;if(a.cell&&!b.cell)return -1;return naturalCell(a.cell,b.cell)||a.supply.localeCompare(b.supply)||a.an.localeCompare(b.an)});
 for(const r of unique){if(!r.cell)issues.push(`Строка ${r.line}: для ${r.an||'записи'} не найден адрес ячейки.`);if(!r.supply)issues.push(`Строка ${r.line}: для ${r.cell||r.an||'записи'} не найдена основная поставка «Р.».`);if(!r.an)issues.push(`Строка ${r.line}: ${r.cell} — АНК отсутствует.`)}
 return {rows:unique,issues,ignoredExtras};
}
function render(){const text=rows.map(r=>`${r.cell}\t${r.supply}\t${r.an}`).join('\n');$('cfOutput').value=text;$('cfStats').textContent=`Строк: ${rows.length} · Ячеек: ${new Set(rows.map(r=>r.cell).filter(Boolean)).size} · Поставок: ${new Set(rows.map(r=>r.supply).filter(Boolean)).size} · АНК: ${rows.filter(r=>r.an).length} · Допоставок «Д.» пропущено: ${window.cfIgnoredExtras||0} · Замечаний: ${errors.length}`;$('cfErrors').replaceChildren();if(errors.length){const box=document.createElement('div');box.className='status';box.style.border='1px solid #8a633e';const title=document.createElement('b');title.textContent='Проверить вручную';box.append(title);const list=document.createElement('ul');list.style.margin='8px 0 0';list.style.paddingLeft='20px';for(const e of errors){const li=document.createElement('li');li.textContent=e;list.append(li)}box.append(list);$('cfErrors').append(box)}else if(rows.length){const ok=document.createElement('div');ok.className='status';ok.textContent='Ошибок связки не обнаружено. Допоставки «Д.» в результат не попадают.';$('cfErrors').append(ok)}$('cfCopy').disabled=!text;$('cfCsv').disabled=!text}
$('cfProcess').addEventListener('click',()=>{if(!$('cfInput').value.trim())return alert('Сначала вставь исходный список.');const r=parse($('cfInput').value);rows=r.rows;errors=r.issues;window.cfIgnoredExtras=r.ignoredExtras;render()});
$('cfClear').addEventListener('click',()=>{$('cfInput').value='';$('cfOutput').value='';$('cfStats').textContent='Ожидаю исходный список';$('cfErrors').replaceChildren();rows=[];errors=[];window.cfIgnoredExtras=0;$('cfCopy').disabled=true;$('cfCsv').disabled=true});
$('cfCopy').addEventListener('click',async()=>{try{await navigator.clipboard.writeText($('cfOutput').value);alert('Готовый список скопирован')}catch{$('cfOutput').focus();$('cfOutput').select();alert('Выдели текст и выбери «Копировать»')}});
$('cfCsv').addEventListener('click',()=>{const csv=['Ячейка;Поставка;АНК',...rows.map(r=>[r.cell,r.supply,r.an].map(v=>'"'+String(v).replace(/"/g,'""')+'"').join(';'))].join('\r\n');const blob=new Blob(['\ufeff'+csv],{type:'text/csv;charset=utf-8'}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='filtr_yacheek.csv';a.click();URL.revokeObjectURL(url)});
})();
