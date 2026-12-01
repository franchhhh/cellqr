(()=>{'use strict';const $=id=>document.getElementById('pa'+id),key='cellqr-pallet-v14';let state={addr:'',rows:[]},stream=null,busy=false,editing=null;try{const x=JSON.parse(localStorage.getItem(key));if(x&&Array.isArray(x.rows))state=x}catch{};const msg=t=>$('Status').textContent=t;const digits=s=>String(s).trim().replace(/^0+/,'');function save(){try{localStorage.setItem(key,JSON.stringify(state))}catch{msg('Не удалось сохранить локально')}}function draw(){const groups=new Map();for(const r of state.rows){if(!r.supply)continue;const k=JSON.stringify([r.supply,r.bad,r.parent]);groups.set(k,(groups.get(k)||0)+1)}$('Count').textContent=`Коробок: ${state.rows.length} · Поставок: ${new Set(state.rows.map(r=>r.supply).filter(Boolean)).size} · Брак: ${state.rows.filter(r=>r.bad).length}`;$('Out').value=[state.addr,...Array.from(groups,([k,n])=>{const [s,b,p]=JSON.parse(k);return s+(n>1?' '+n+'к':'')+(b?' брак':'')+(p?' р '+p:'')})].filter(Boolean).join('\n');$('Ans').value=state.rows.map(r=>r.an).join('\n');$('Rows').replaceChildren();for(const r of state.rows){const el=document.createElement('div');el.className='item';const t=document.createElement('span');t.textContent=r.an+' · '+(r.uncertain?'Пересканировать':r.supply||'ПУО не прочитан')+(r.bad?' брак':'')+(r.parent?' р '+r.parent:'');const b=document.createElement('button');b.textContent='Изменить';b.onclick=()=>{stop();editing=r.an;fill(r);$('Edit').classList.remove('hidden');$('Edit').open=true;$('An').scrollIntoView({block:'center'})};const d=document.createElement('button');d.textContent='Удалить';d.onclick=()=>{if(confirm('Удалить '+r.an+'?')){jobs.delete(r.an);attempts.delete(r.an);state.rows=state.rows.filter(x=>x.an!==r.an);if(editing===r.an)clear();save();draw()}};el.append(t,b,d);$('Rows').append(el)}}function fill(r){$('An').value=r.an||'';$('Supply').value=r.supply||'';$('Parent').value=r.parent||'';$('Bad').checked=!!r.bad}function clear(){editing=null;fill({});$('Edit').open=false;$('Edit').classList.add('hidden')} $('Addr').value=state.addr;$('Addr').oninput=()=>{state.addr=$('Addr').value.trim().toUpperCase();save();draw()};$('Add').onclick=()=>{const r={an:$('An').value.trim().toUpperCase(),supply:digits($('Supply').value),parent:digits($('Parent').value),bad:$('Bad').checked,scanVersion:1};if(!/^AN\d{10}$/.test(r.an)||!/^\d{7}$/.test(r.supply)||(r.parent&&!/^\d{7}$/.test(r.parent)))return msg('Проверьте AN и семизначные номера поставок');if(state.rows.some(x=>x.an===r.an&&x.an!==editing))return msg('Дубль: эта AN уже добавлена');if(editing)jobs.delete(editing);if(editing)state.rows=state.rows.map(x=>x.an===editing?r:x);else state.rows.push(r);clear();save();draw();msg('Сохранено: '+r.an);signal()};
let epoch = 0;
let audio;
let labelRPC, qrRPC;
const queue = [];
const jobs = new Map();
const attempts = new Map();

function signal() {
  try {
    navigator.vibrate?.(80);
    if (!audio || audio.state !== 'running') return;
    const oscillator = audio.createOscillator();
    const gain = audio.createGain();
    oscillator.frequency.value = 1050;
    gain.gain.value = 0.18;
    oscillator.connect(gain);
    gain.connect(audio.destination);
    oscillator.start();
    oscillator.stop(audio.currentTime + 0.13);
  } catch {}
}

function stop() {
  epoch++;
  stream?.getTracks().forEach(track => track.stop());
  stream = null;
  $('Video').srcObject = null;
  $('View').classList.add('hidden');
  $('Stop').classList.add('hidden');
  $('Start').classList.remove('hidden');
}

function connectWorker(url) {
  const instance = new Worker(url);
  const requests = new Map();
  let nextId = 0;
  let failure;
  instance.onmessage = ({ data: { id, result, error } }) => {
    const complete = requests.get(id);
    if (!complete) return;
    requests.delete(id);
    if (error) complete.reject(new Error(error));
    else complete.resolve(result);
  };
  instance.onerror = event => {
    failure = new Error(event.message || 'Ошибка распознавания');
    instance.terminate();
    for (const complete of requests.values()) complete.reject(failure);
    requests.clear();
  };
  return (frame, qr) => new Promise((resolve, reject) => {
    if (failure) return reject(failure);
    const id = ++nextId;
    requests.set(id, {resolve, reject});
    try {
      instance.postMessage({id, frame, qr}, frame ? [frame.data.buffer] : []);
    } catch (error) {
      requests.delete(id);
      reject(error);
    }
  });
}

function readers() {
  labelRPC ||= connectWorker('./scan-label-worker.js?v=1');
  qrRPC ||= connectWorker('./scan-qr-worker.js?v=1');
}

function drawFrame(video, limit, canvas) {
  const sourceWidth = video.videoWidth || video.width;
  const sourceHeight = video.videoHeight || video.height;
  const scale = Math.min(1, limit / Math.max(sourceWidth, sourceHeight));
  const width = Math.max(1, Math.round(sourceWidth * scale));
  const height = Math.max(1, Math.round(sourceHeight * scale));
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
  const context = canvas.getContext('2d', {willReadFrequently:true});
  context.drawImage(video, 0, 0, width, height);
}

function pixels(canvas) {
  return canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height);
}

function refresh() {
  draw();
  const unresolved = state.rows.filter(row => !row.supply || row.uncertain).length;
  $('Count').textContent += ` · В обработке: ${jobs.size} · На повторное считывание: ${unresolved}`;
}

function addAN(an) {
  const old = state.rows.find(row => row.an === an);
  if (old) return old;
  const row = { an, supply:'', parent:'', bad:false, uncertain:true };
  state.rows.push(row);
  save();
  signal();
  msg('AN записана: ' + an + ' — следующая коробка');
  return row;
}

function applyResult(row, result) {
  if (!result || row.an !== result.an) return;
  if (result.supply) row.supply = result.supply;
  if (result.parent && !result.uncertain) row.parent = result.parent;
  row.bad ||= result.bad;
  row.uncertain = Boolean(result.uncertain);
  row.scanVersion = 1;
  save();
  if (row.uncertain || !row.supply) msg('Наведите ещё раз на обе наклейки ' + row.an);
}

async function drain() {
  if (busy) return;
  busy = true;
  try {
    while (queue.length) {
      const job = queue.shift();
      if (jobs.get(job.key) !== job) continue;
      try {
        const result = await labelRPC(job.frame,job.qr);
        if (jobs.get(job.key) !== job || !result) continue;
        if (job.row) applyResult(job.row,result);
        else if (result.supply) {
          const old=state.rows.find(row=>row.an===result.an);
          if (!old || old.scanVersion !== 1 || old.uncertain || !old.supply) applyResult(addAN(result.an),result);
        }
      } catch {
        if (jobs.get(job.key) === job) msg('Распознавание недоступно. Записанные AN сохранены.');
      } finally {
        if (jobs.get(job.key) === job) jobs.delete(job.key);
        refresh();
      }
    }
  } finally { busy = false; }
}

function enqueue(key,row,frame,qr) {
  const job = {key,row,frame,qr};
  jobs.set(key,job);
  queue.push(job);
  refresh();
  void drain();
}

function scan(token) {
  const quick = document.createElement('canvas');
  const capture = document.createElement('canvas');
  let lastFrameTime = -1;
  let lastRun = -Infinity;
  let lastQR = performance.now();
  let lastFallback = lastQR;
  let waiting = false;
  let pass = 0;
  async function tick(now) {
    if (token !== epoch || !stream) return;
    requestAnimationFrame(tick);
    const video = $('Video');
    if (waiting || now - lastRun < 115 || video.readyState < 2 || video.currentTime === lastFrameTime) return;
    lastFrameTime = video.currentTime;
    lastRun = now;
    waiting = true;
    try {
      const limit = pass++ % 4 === 3 ? 1440 : 800;
      // Preserve the same frame used to find the QR so text cannot come from the next box.
      drawFrame(video,1800,capture);
      drawFrame(capture,limit,quick);
      const q = await qrRPC(pixels(quick));
      if (token !== epoch) return;
      if (q) {
        lastQR = now;
        const row = state.rows.find(item=>item.an===q.an);
        if (jobs.size >= 8 || jobs.has(q.an) || row && row.scanVersion === 1 && row.supply && !row.uncertain) return;
        const attempt = attempts.get(q.an);
        if (attempt && (attempt.count >= 2 || now-attempt.time<1100)) return;
        attempts.set(q.an,{count:(attempt?.count||0)+1,time:now});
        enqueue(q.an,row||addAN(q.an),pixels(capture),q);
      } else if (now-lastQR>1800 && now-lastFallback>3000 && jobs.size===0) {
        lastFallback=now;
        enqueue('printed',null,pixels(capture),null);
      }
    } catch {
      if (token === epoch) msg('Кадр не обработан. Наведите камеру снова.');
    } finally { waiting = false; }
  }
  requestAnimationFrame(tick);
}

$('Start').onclick = async () => {
  stop();
  clear();
  attempts.clear();
  const token = epoch;
  $('Start').classList.add('hidden');
  $('Stop').classList.remove('hidden');
  try {
    const Audio = window.AudioContext || window.webkitAudioContext;
    if (Audio) {
      try { audio ||= new Audio(); audio.resume().catch(()=>{}); } catch {}
    }
    readers();
    msg('Открываю камеру…');
    labelRPC().catch(()=>{if(token===epoch)msg('Не удалось загрузить распознавание этикеток.');});
    const camera=await navigator.mediaDevices.getUserMedia({
      video:{facingMode:{ideal:'environment'},width:{ideal:1920},height:{ideal:1080}},audio:false
    });
    if (token !== epoch) {
      camera.getTracks().forEach(track=>track.stop());
      return;
    }
    stream=camera;
    $('Video').srcObject=stream;
    $('View').classList.remove('hidden');
    await $('Video').play();
    if (token !== epoch) return;
    msg('Наведите камеру на обе наклейки коробки');
    scan(token);
  } catch {
    if (token !== epoch) return;
    stop();
    msg('Камера недоступна. Проверьте разрешение камеры.');
  }
};
$('Stop').onclick=()=>{stop();msg(jobs.size?'Камера остановлена, обработка продолжается':'Сканирование завершено')};document.querySelectorAll('[data-tab]').forEach(b=>b.addEventListener('click',()=>{if(b.dataset.tab!=='pallet')stop()}));window.addEventListener('pagehide',stop);async function copy(id){try{await navigator.clipboard.writeText($(id).value);msg('Скопировано')}catch{$(id).focus();$(id).select();msg('Выберите «Копировать» в меню iPhone')}}$('Copy').onclick=()=>{if(jobs.size)return msg('Дождитесь обработки всех кадров');if(state.rows.some(r=>!r.supply||r.uncertain))return msg('Есть коробки на повторное считывание');if(!state.addr||!state.rows.length)return msg('Укажите адрес и добавьте коробки');copy('Out')};$('CopyAn').onclick=()=>jobs.size?msg('Дождитесь обработки всех кадров'):copy('Ans');$('Reset').onclick=()=>{if(confirm('Очистить весь сборник?')){stop();jobs.clear();queue.length=0;attempts.clear();state={addr:'',rows:[]};$('Addr').value='';clear();save();draw();msg('Новый сборник')}};refresh()})();
