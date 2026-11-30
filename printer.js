(()=>{'use strict';
const $=id=>document.getElementById(id), status=s=>$('printStatus').textContent=s;
const service='49535343-fe7d-4ae5-8fa9-9fafd205e455', characteristic='49535343-8841-43f4-a8d4-ecbe34729bb3';
$('printerSettings').onclick=()=>{const pin=window.prompt('Введите PIN-код настроек принтера');if(pin===null)return;if(pin!=='4444'){window.alert('Неверный PIN-код');return;}document.querySelector('[data-tab=printer]').click();};$('printerBack').onclick=()=>document.querySelector('[data-tab=manual]').click();
let device, channel, last, busy=false; const auto=$('printAuto');
try{auto.checked=localStorage.getItem('cellqr.print.auto')==='1';last=localStorage.getItem('cellqr.print.last')}catch(e){}
function remember(n){last=n;$('printPreview').textContent=n;$('printLast').disabled=false;try{localStorage.setItem('cellqr.print.last',n)}catch(e){}}
if(/^\d{1,6}$/.test(last||''))remember(last);
auto.onchange=()=>{try{localStorage.setItem('cellqr.print.auto',auto.checked?'1':'0')}catch(e){}};
$('printConnect').onclick=async()=>{if(busy)return;busy=true;try{if(!navigator.bluetooth)throw Error('Откройте сайт в Bluefy');if(device?.gatt?.connected)device.gatt.disconnect();channel=null;device=await navigator.bluetooth.requestDevice({filters:[{namePrefix:'PS-'}],optionalServices:[service]});device.addEventListener('gattserverdisconnected',()=>{channel=null;status('Принтер отключён. Подключите снова.')});const server=await device.gatt.connect();channel=await (await server.getPrimaryService(service)).getCharacteristic(characteristic);status('Подключён: '+device.name)}catch(e){status('Ошибка подключения: '+e.message)}finally{busy=false}};
async function print(n){if(!/^\d{1,6}$/.test(n||''))return;remember(n);if(busy){status('Принтер занят. Повторите печать вручную.');return}if(!channel||!device?.gatt?.connected){status('Этикетка '+n+' сохранена. Подключите принтер и повторите печать.');return}busy=true;try{const w=Math.min(480,Math.floor(1440/n.length));const bytes=new TextEncoder().encode(`^XA^PW800^LL800^FO0,70^A0N,660,${w}^FB800,1,0,C,0^FD${n}^FS^PQ1^XZ`);for(let i=0;i<bytes.length;i+=20){const chunk=bytes.slice(i,i+20);if(channel.writeValueWithoutResponse)await channel.writeValueWithoutResponse(chunk);else await channel.writeValue(chunk);await new Promise(r=>setTimeout(r,35))}status('Команда '+n+' отправлена. Проверьте этикетку.')}catch(e){status('Ошибка печати: '+e.message+'. Проверьте принтер перед повтором.')}finally{busy=false}}
$('printTest').onclick=()=>print('300');$('printLast').onclick=()=>print(last);
window.CellPrint={onClaim(code){const m=/^ANO-CON(\d{1,6})$/.exec(code);if(m&&auto.checked){remember(m[1]);void print(m[1]);}}};
})();
