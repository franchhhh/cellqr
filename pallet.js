(() => {
'use strict';

const $ = id => document.getElementById('pa' + id);
const key = 'cellqr-pallet-v14';
let state = {addr: '', rows: []};
let stream = null;
let busy = false;
let editing = null;

try {
  const saved = JSON.parse(localStorage.getItem(key));
  if (saved && Array.isArray(saved.rows)) state = saved;
} catch {}

const msg = value => { $('Status').textContent = value; };
const digits = value => String(value).trim().replace(/^0+/, '');
const needsRescan = row => !jobs.has(row.an) && (!row.supply || row.uncertain);

function save() {
  try {
    localStorage.setItem(key, JSON.stringify(state));
  } catch {
    msg('Не удалось сохранить сборник');
  }
}

function fill(row) {
  $('An').value = row.an || '';
  $('Supply').value = row.supply || '';
  $('Parent').value = row.parent || '';
  $('Bad').checked = Boolean(row.bad);
}

function clear() {
  editing = null;
  fill({});
  $('Edit').open = false;
  $('Edit').classList.add('hidden');
}

function editRow(row) {
  stop();
  editing = row.an;
  fill(row);
  $('Details').open = true;
  $('Edit').classList.remove('hidden');
  $('Edit').open = true;
  $('An').scrollIntoView({block: 'center'});
}

function removeRow(row) {
  if (!confirm('Удалить ' + row.an + '?')) return;
  jobs.delete(row.an);
  attempts.delete(row.an);
  state.rows = state.rows.filter(item => item.an !== row.an);
  if (editing === row.an) clear();
  save();
  refresh();
}

function element(tag, value) {
  const node = document.createElement(tag);
  node.textContent = value;
  return node;
}

function renderRow(row) {
  const wrapper = document.createElement('div');
  wrapper.className = 'pallet-row';
  const data = document.createElement('div');
  data.className = 'pallet-row-data';
  const status = jobs.has(row.an) ? 'В обработке' : needsRescan(row) ? 'Пересканировать' : '';
  const fields = [status || row.supply, row.bad && 'брак', row.parent && ('р ' + row.parent)];
  data.append(element('strong', row.an), element('span', fields.filter(Boolean).join(' · ')));
  const controls = document.createElement('div');
  controls.className = 'pallet-row-actions';
  const edit = element('button', 'Изменить');
  edit.type = 'button';
  edit.onclick = () => editRow(row);
  const remove = element('button', 'Удалить');
  remove.type = 'button';
  remove.onclick = () => removeRow(row);
  controls.append(edit, remove);
  wrapper.append(data, controls);
  return wrapper;
}

function renderRetry(row) {
  const item = element('li', '');
  item.append(element('strong', row.an), element('span', row.supply ? 'Уточнить данные' : 'ПУО не прочитан'));
  return item;
}

function refresh() {
  const groups = new Map();
  const supplies = new Set();
  const retry = [];
  let badCount = 0;
  for (const row of state.rows) {
    if (row.bad) badCount++;
    if (needsRescan(row)) retry.push(row);
    if (!row.supply) continue;
    supplies.add(row.supply);
    const group = JSON.stringify([row.supply, row.bad, row.parent]);
    groups.set(group, (groups.get(group) || 0) + 1);
  }

  $('BoxTotal').textContent = state.rows.length;
  $('SupplyTotal').textContent = supplies.size;
  $('BadTotal').textContent = badCount;
  $('Pending').hidden = jobs.size === 0;
  $('Pending').textContent = jobs.size ? 'В обработке: ' + jobs.size : '';
  $('Retry').hidden = retry.length === 0;
  $('Rescan').hidden = !stream;
  $('RetryTotal').textContent = retry.length;
  $('RetryRows').replaceChildren(...retry.map(renderRetry));
  $('Rows').replaceChildren(...state.rows.map(renderRow));

  $('Out').value = [state.addr, ...Array.from(groups, ([group, count]) => {
    const [supply, bad, parent] = JSON.parse(group);
    return supply + (count > 1 ? ' ' + count + 'к' : '') + (bad ? ' брак' : '') + (parent ? ' р ' + parent : '');
  })].filter(Boolean).join('\n');
  $('Ans').value = state.rows.map(row => row.an).join('\n');
  $('Copy').disabled = Boolean(jobs.size || retry.length || !state.addr || !state.rows.length);
  $('CopyAn').disabled = Boolean(jobs.size || !state.rows.length);
}

$('Addr').value = state.addr;
$('Addr').oninput = () => {
  state.addr = $('Addr').value.trim().toUpperCase();
  save();
  refresh();
};

$('Add').onclick = () => {
  const row = {
    an: $('An').value.trim().toUpperCase(),
    supply: digits($('Supply').value),
    parent: digits($('Parent').value),
    bad: $('Bad').checked,
    scanVersion: 1
  };
  if (!/^AN\d{10}$/.test(row.an) || !/^\d{7}$/.test(row.supply) || (row.parent && !/^\d{7}$/.test(row.parent))) {
    msg('Проверь AN и семизначные номера поставок');
    return;
  }
  if (state.rows.some(item => item.an === row.an && item.an !== editing)) {
    msg('Эта коробка уже добавлена');
    return;
  }
  if (editing) {
    jobs.delete(editing);
    state.rows = state.rows.map(item => item.an === editing ? row : item);
  } else {
    state.rows.push(row);
  }
  clear();
  save();
  refresh();
  msg('Сохранено');
  signal();
};

let epoch = 0;
let audio;
let scanTone;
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
    const now = audio.currentTime;
    oscillator.type = 'triangle';
    oscillator.frequency.setValueAtTime(1080, now);
    oscillator.frequency.setValueAtTime(1480, now + 0.11);
    gain.gain.setValueAtTime(0, now);
    gain.gain.linearRampToValueAtTime(0.74, now + 0.006);
    gain.gain.setValueAtTime(0.74, now + 0.071);
    gain.gain.linearRampToValueAtTime(0, now + 0.086);
    gain.gain.setValueAtTime(0, now + 0.11);
    gain.gain.linearRampToValueAtTime(0.74, now + 0.116);
    gain.gain.setValueAtTime(0.74, now + 0.2);
    gain.gain.linearRampToValueAtTime(0, now + 0.22);
    oscillator.connect(gain);
    gain.connect(audio.destination);
    scanTone?.stop(now);
    scanTone = oscillator;
    oscillator.onended = () => {
      if (scanTone === oscillator) scanTone = null;
    };
    oscillator.start(now);
    oscillator.stop(now + 0.22);
  } catch {}
}

function stop() {
  epoch++;
  stream?.getTracks().forEach(track => track.stop());
  stream = null;
  $('Video').srcObject = null;
  $('View').classList.add('hidden');
  $('Stop').classList.add('hidden');
  $('Rescan').hidden = true;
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
  labelRPC ||= connectWorker('./scan-label-worker.js?v=2');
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

function printClarity(canvas, qr) {
  const {w, h, x, y} = qr;
  if (!(w > 0 && h > 0 && Number.isFinite(x) && Number.isFinite(y))) return 0;
  const left = Math.max(0, Math.floor((x - 1.8 * w) * canvas.width));
  const right = Math.min(canvas.width, Math.ceil((x + 0.45 * w) * canvas.width));
  const top = Math.max(0, Math.floor((y - 1.5 * h) * canvas.height));
  const bottom = Math.min(canvas.height, Math.ceil((y - 0.4 * h) * canvas.height));
  const width = right - left;
  const height = bottom - top;
  if (width < 4 || height < 4) return 0;

  const {data} = canvas.getContext('2d').getImageData(left, top, width, height);
  let edges = 0;
  let samples = 0;
  for (let row = 1; row < height; row += 3) {
    for (let col = 1; col < width; col += 3) {
      const i = 4 * (row * width + col) + 1;
      edges += Math.abs(data[i] - data[i - 4]);
      samples++;
    }
  }
  const coverage = width * height / (2.25 * w * canvas.width * 1.1 * h * canvas.height);
  return (edges / samples) * Math.min(1, coverage);
}

function addAN(an) {
  const old = state.rows.find(row => row.an === an);
  if (old) return old;
  const row = { an, supply:'', parent:'', bad:false, uncertain:true };
  state.rows.push(row);
  save();
  return row;
}

function applyResult(row, result) {
  if (!result || row.an !== result.an) return;
  if (result.supply) row.supply = result.supply;
  if (result.parent && !result.uncertain) row.parent = result.parent;
  row.bad ||= result.bad;
  row.uncertain = Boolean(result.uncertain || (!result.supply && row.uncertain));
  row.scanVersion = 1;
  save();
  if (result.supply && !row.uncertain) {
    msg('Готово · ПУО ' + row.supply);
    signal();
  } else {
    msg('');
  }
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

function enqueue(key,row,frame,qr,clarity=0) {
  const job = {key,row,frame,qr,clarity,collecting:Boolean(qr)};
  jobs.set(key,job);
  refresh();
  const submit = () => {
    if (jobs.get(key) !== job) return;
    job.collecting = false;
    queue.push(job);
    void drain();
  };
  if (job.collecting) {
    msg('QR найден. Держи обе наклейки в кадре');
    // Let the camera settle and keep the clearest live frame for this same AN.
    setTimeout(submit, 300);
  } else {
    submit();
  }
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
        const job = jobs.get(q.an);
        if (job?.collecting) {
          const clarity = printClarity(quick, q);
          if (clarity >= job.clarity) {
            job.frame = pixels(capture);
            job.qr = q;
            job.clarity = clarity;
          }
        }
        const row = state.rows.find(item=>item.an===q.an);
        if (jobs.size >= 8 || job || row && row.scanVersion === 1 && row.supply && !row.uncertain) return;
        const attempt = attempts.get(q.an);
        if (attempt && (attempt.count >= 2 || now-attempt.time<1100)) return;
        attempts.set(q.an,{count:(attempt?.count||0)+1,time:now});
        enqueue(q.an,row||addAN(q.an),pixels(capture),q,printClarity(quick,q));
      } else if (now-lastQR>1800 && now-lastFallback>3000 && jobs.size===0) {
        lastFallback=now;
        enqueue('printed',null,pixels(capture),null);
      }
    } catch {
      if (token === epoch) msg('Кадр не прочитан');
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
    labelRPC().catch(()=>{if(token===epoch)msg('Распознавание не загрузилось');});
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
    $('Rescan').hidden = false;
    msg('');
    scan(token);
  } catch {
    if (token !== epoch) return;
    stop();
    msg('Камера недоступна. Проверьте разрешение камеры.');
  }
};
$('Stop').onclick = () => {
  stop();
  msg('');
};

$('Rescan').onclick = () => {
  for (const row of state.rows.filter(needsRescan)) attempts.delete(row.an);
  $('View').scrollIntoView({block: 'nearest'});
};

document.querySelectorAll('[data-tab]').forEach(button => button.addEventListener('click', () => {
  if (button.dataset.tab !== 'pallet') stop();
}));
window.addEventListener('pagehide', stop);

async function copy(id) {
  try {
    await navigator.clipboard.writeText($(id).value);
    msg('Скопировано');
  } catch {
    $('Details').open = true;
    $('Export').open = true;
    $(id).focus();
    $(id).select();
    msg('Выбери «Копировать» в меню iPhone');
  }
}

$('Copy').onclick = () => {
  if (!$('Copy').disabled) void copy('Out');
};
$('CopyAn').onclick = () => {
  if (!$('CopyAn').disabled) void copy('Ans');
};
$('Reset').onclick = () => {
  if (!confirm('Очистить весь сборник?')) return;
  stop();
  jobs.clear();
  queue.length = 0;
  attempts.clear();
  state = {addr: '', rows: []};
  $('Addr').value = '';
  $('Details').open = false;
  clear();
  save();
  refresh();
  msg('');
};
refresh();
})();
