/* GKM – Nhận diện dòng xe / đời xe từ ảnh.
   Chạy hoàn toàn trong trình duyệt (onnxruntime-web, WASM). Mô hình tải 1 lần từ nhánh
   "nhandien-model" của kho GitHub rồi lưu trong IndexedDB, lần sau dùng không cần mạng. */
(() => {
  const MODEL_BASE = `https://raw.githubusercontent.com/${REPO}/nhandien-model/`;
  // Nguồn dự phòng khi mạng ở máy chặn raw.githubusercontent.com
  const API_BASE = `https://api.github.com/repos/${REPO}/contents/`;
  const sources = name => [
    [MODEL_BASE + name, {}],
    [API_BASE + name + '?ref=nhandien-model', { headers: { Accept: 'application/vnd.github.raw' } }],
  ];
  let lastNetErr = '';
  const SIZE = 224, MEAN = [0.485, 0.456, 0.406], STD = [0.229, 0.224, 0.225];

  /* ---------- IndexedDB riêng: files (mô hình) + samples (ảnh đã xác nhận) ---------- */
  let _db;
  const ndDB = () => _db || (_db = new Promise((res, rej) => {
    const r = indexedDB.open('gkm-nhandien', 1);
    r.onupgradeneeded = () => { r.result.createObjectStore('files'); r.result.createObjectStore('samples', { keyPath: 'id' }); };
    r.onsuccess = () => res(r.result); r.onerror = () => { _db = null; rej(r.error); };
  }));
  const tx = async (store, mode, fn) => { const db = await ndDB(); return new Promise((res, rej) => { const t = db.transaction(store, mode), s = t.objectStore(store); const q = fn(s); t.oncomplete = () => res(q && q.result); t.onerror = () => rej(t.error); t.onabort = () => rej(t.error || new Error('IndexedDB bị hủy')); }); };
  const fget = k => tx('files', 'readonly', s => s.get(k));
  /** Ghi nhiều file mô hình + manifest trong 1 giao dịch: hoặc ghi đủ, hoặc không ghi gì */
  const fputAll = entries => tx('files', 'readwrite', s => { entries.forEach(([k, v]) => s.put(v, k)); });
  const samplesAll = () => tx('samples', 'readonly', s => s.getAll());
  const samplePut = v => tx('samples', 'readwrite', s => s.put(v));
  const sampleDel = id => tx('samples', 'readwrite', s => s.delete(id));

  const norm = s => String(s || '').normalize('NFC').toLowerCase().replace(/\s+/g, ' ').trim();

  /* ---------- tải / cập nhật mô hình ---------- */
  async function fetchOk(name, extra = {}) {
    let err;
    for (const [url, opt] of sources(name)) {
      try { const r = await fetch(url, { cache: 'no-store', ...opt, ...extra }); if (r.ok) return r; err = new Error(name + ' HTTP ' + r.status); }
      catch (e) { err = e; }
    }
    throw err;
  }
  async function fetchBuf(name, onPct) {
    const r = await fetchOk(name);
    const total = +r.headers.get('content-length') || 0;
    if (!r.body || !total) return r.arrayBuffer();
    const rd = r.body.getReader(), parts = []; let got = 0;
    for (;;) { const { done, value } = await rd.read(); if (done) break; parts.push(value); got += value.length; onPct && onPct(Math.min(99, Math.round(got / total * 100))); }
    const out = new Uint8Array(got); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; } return out.buffer;
  }
  async function remoteManifest() {
    if (!navigator.onLine) { lastNetErr = 'máy đang mất mạng'; return null; }
    const ac = new AbortController(), to = setTimeout(() => ac.abort(), 15000);
    try { const r = await fetchOk('manifest.json', { signal: ac.signal }); lastNetErr = ''; return await r.json(); }
    catch (e) { lastNetErr = e.name === 'AbortError' ? 'quá 15 giây không có phản hồi' : (e.message || String(e)); return null; }
    finally { clearTimeout(to); }
  }
  let _dl = null; // chỉ tải 1 lần tại một thời điểm
  /** Tải các file mô hình đã đổi. silent=true: tải ngầm, không che màn hình */
  function download(local, remote, silent) {
    return _dl || (_dl = (async () => {
      const need = Object.entries(remote.files).filter(([k]) => !local || !local.hash || !remote.hash || local.hash[k] !== remote.hash[k]);
      const got = [];
      for (const [i, [k, name]] of need.entries()) {
        const label = `Đang tải bộ nhận diện (${i + 1}/${need.length})…`;
        if (!silent) busy(label);
        const buf = await fetchBuf(name, silent ? null : p => busy(`${label} ${p}%`));
        if (remote.sizes && remote.sizes[k] && buf.byteLength !== remote.sizes[k]) throw new Error(`${name} tải thiếu (${buf.byteLength}/${remote.sizes[k]} byte)`);
        got.push(['f:' + k, k === 'classes' ? JSON.parse(new TextDecoder().decode(buf)) : buf]);
      }
      // Đã tải đủ mới ghi, để không bao giờ bị nửa cũ nửa mới
      await fputAll([...got, ['manifest', remote]]);
      SESSION = null; CLASSES = null;
      if (got.some(([k]) => k === 'f:ortjs' || k === 'f:wasm')) ORT = null;
      return remote;
    })().finally(() => { _dl = null; if (!silent) busy(null); }));
  }
  /** Khi người dùng bấm nhận diện: bắt buộc phải có mô hình */
  async function ensureModel() {
    const local = await fget('manifest');
    const remote = await remoteManifest();
    if (remote && (!local || String(remote.version) !== String(local.version))) {
      if (!local) {
        const mb = Math.round(Object.values(remote.sizes || {}).reduce((a, b) => a + b, 0) / 1e6);
        if (!await confirmBox(`Lần đầu dùng nhận diện ảnh cần tải bộ nhận diện khoảng <b>${mb} MB</b> (chỉ tải 1 lần, sau đó dùng không cần mạng). Tải ngay?`, 'Tải', false)) return null;
      }
      if (_dl) busy('Đang cập nhật bộ nhận diện…'); // đang tải ngầm thì chờ tải xong
      try { const m = await download(local, remote, false); busy(null); toast(`Đã tải bộ nhận diện bản ${m.version}`, 'ok'); return m; }
      catch (e) { busy(null); toast('Tải bộ nhận diện chưa xong: ' + e.message + (local ? '. Tạm dùng bản cũ.' : '. Thử lại sau.'), 'bad', 6000); return local || null; }
    }
    if (!local) toast('Chưa có bộ nhận diện. Cần mạng để tải lần đầu.', 'bad', 5000);
    return local || null;
  }

  /* ---------- chạy mô hình ---------- */
  let SESSION = null, ORT = null, CLASSES = null;
  async function getSession() {
    if (SESSION && CLASSES) return SESSION;
    busy('Đang mở bộ nhận diện…');
    try {
      if (!ORT) {
        const js = await fget('f:ortjs'); const url = URL.createObjectURL(new Blob([js], { type: 'text/javascript' }));
        const mod = await import(url); URL.revokeObjectURL(url);
        mod.env.wasm.wasmBinary = await fget('f:wasm'); mod.env.wasm.numThreads = 1;
        ORT = mod;
      }
      CLASSES = await fget('f:classes');
      SESSION = await ORT.InferenceSession.create(new Uint8Array(await fget('f:model')), { executionProviders: ['wasm'] });
    } finally { busy(null); }
    return SESSION;
  }
  /** Ảnh -> canvas vuông 224 (đệm viền như lúc huấn luyện) */
  function toSquare(img, flip) {
    const c = document.createElement('canvas'); c.width = c.height = SIZE; const g = c.getContext('2d', { willReadFrequently: true });
    const w = img.naturalWidth || img.width, h = img.naturalHeight || img.height, m = Math.max(w, h), sc = SIZE / m;
    // màu đệm: điểm ảnh góc trên trái
    const t = document.createElement('canvas'); t.width = t.height = 1; const tg = t.getContext('2d', { willReadFrequently: true }); tg.drawImage(img, 0, 0, 1, 1, 0, 0, 1, 1);
    const p = tg.getImageData(0, 0, 1, 1).data; g.fillStyle = `rgb(${p[0]},${p[1]},${p[2]})`; g.fillRect(0, 0, SIZE, SIZE);
    g.save(); if (flip) { g.translate(SIZE, 0); g.scale(-1, 1); }
    g.imageSmoothingQuality = 'high'; g.drawImage(img, (SIZE - w * sc) / 2, (SIZE - h * sc) / 2, w * sc, h * sc); g.restore();
    return c;
  }
  function toTensor(c) {
    const d = c.getContext('2d').getImageData(0, 0, SIZE, SIZE).data, n = SIZE * SIZE, f = new Float32Array(3 * n);
    for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) f[k * n + i] = (d[i * 4 + k] / 255 - MEAN[k]) / STD[k];
    return f;
  }
  const softmax = a => { const m = Math.max(...a), e = a.map(x => Math.exp(x - m)), s = e.reduce((x, y) => x + y, 0); return e.map(x => x / s); };
  /** Chạy mô hình: xác suất từng đời xe + đặc trưng ảnh (để so với ảnh anh đã xác nhận) */
  async function infer(img) {
    const s = await getSession();
    const a = toTensor(toSquare(img, false)), b = toTensor(toSquare(img, true));
    const x = new Float32Array(a.length * 2); x.set(a); x.set(b, a.length);
    const r = await s.run({ x: new ORT.Tensor('float32', x, [2, 3, SIZE, SIZE]) });
    const L = r.logits.data, F = r.feat.data, C = CLASSES.classes.length, D = F.length / 2;
    const p1 = softmax([...L.slice(0, C)]), p2 = softmax([...L.slice(C)]);
    const prob = p1.map((v, i) => (v + p2[i]) / 2);
    const feat = new Float32Array(D); for (let i = 0; i < D; i++) feat[i] = (F[i] + F[D + i]) / 2;
    let nf = 0; for (let i = 0; i < D; i++) nf += feat[i] * feat[i]; nf = Math.sqrt(nf) || 1; for (let i = 0; i < D; i++) feat[i] /= nf;
    return { prob, feat };
  }
  async function predict(img) {
    let { prob, feat } = await infer(img);
    const C = CLASSES.classes.length, D = feat.length;
    // Ảnh anh đã xác nhận trước đây: ảnh rất giống (cùng xe, cùng kiểu chụp) thì cộng thêm điểm cho đời xe đó
    const sm = (await samplesAll()).filter(x => x.feat && x.feat.length === D && String(x.model) === String(CLASSES.version));
    if (sm.length) {
      const boost = new Array(C).fill(0); let any = false;
      for (const x of sm) { const ci = CLASSES.classes.indexOf(x.cls); if (ci < 0) continue; let d = 0; for (let i = 0; i < D; i++) d += x.feat[i] * feat[i]; if (d > 0.75) { boost[ci] = Math.max(boost[ci], (d - 0.75) * 4); any = true; } }
      if (any) { prob = prob.map((v, i) => v + boost[i]); const s2 = prob.reduce((a, b) => a + b, 0); prob = prob.map(v => v / s2); }
    }
    return { prob, feat };
  }
  /** Sau khi đổi bản nhận diện: tính lại đặc trưng cho ảnh anh đã xác nhận (để vẫn dùng được) */
  async function refreshSamples() {
    const old = (await samplesAll()).filter(x => x.img && String(x.model) !== String(CLASSES.version));
    if (!old.length) return;
    try {
      for (const [i, x] of old.entries()) {
        busy(`Đang cập nhật ảnh đã xác nhận… ${i + 1}/${old.length}`);
        let li = null;
        try { li = await loadImg(x.img); const { feat } = await infer(li.img); await samplePut({ ...x, feat: Array.from(feat), model: CLASSES.version }); }
        catch (e) { console.warn('Bỏ qua ảnh mẫu', x.id, e); }
        finally { li && URL.revokeObjectURL(li.url); }
      }
    } finally { busy(null); }
  }

  /* ---------- đời xe của bộ nhựa trong app ---------- */
  // Đoán đời xe từ tên bộ nhựa theo đúng quy tắc lúc huấn luyện (cho các bộ không có ảnh hoặc nhập sau này)
  const CC_LINES = new Set(['Air Blade', 'SH', 'Lead', 'Future', 'Vario', 'Click', 'PCX']);
  const genCache = new WeakMap();
  function genOf(k) {
    if (genCache.has(k)) return genCache.get(k);
    let out = null;
    const line = k.line || kitLine(k.name);
    if (line && line !== OTHER_LINE) {
      const L = line === 'SH 125 / 150 / 160' ? 'SH' : line.split(' (')[0];
      const s = String(k.name || '').normalize('NFC').toLowerCase().replace(/\s+/g, ' ');
      const y = s.match(/(20\d\d)(?:\s*-\s*(20\d\d))?/), fr = s.match(/(?:^|[^a-z0-9])(k[a-z0-9]{2,4})(?![a-z0-9])/);
      let g = y ? y[0].replace(/ /g, '') : fr ? fr[1].toUpperCase() : null;
      if (g) {
        let cc = '';
        if (CC_LINES.has(L)) { const c = s.match(/(?:^|[^a-z0-9])(110|125|150|160)\s*(?:cc|i)?(?![a-z0-9])/); if (c) cc = ' ' + c[1]; }
        if (L === 'Lead' && g === '2018' && s.includes('mới')) g = '2018 mới';
        out = `${L}${cc} ${g}`;
      }
    }
    genCache.set(k, out); return out;
  }
  const clsNames = cls => new Set(((CLASSES && CLASSES.kits[cls]) || []).map(norm));
  const kitMatch = (cls, names) => ({ k }) => names.has(norm(k.name)) || genOf(k) === cls;
  const kitsByClass = (cls, all) => { const f = kitMatch(cls, clsNames(cls)), src = all ? S.kits.flatMap(s => s.kits.map(k => ({ s, k }))) : kitsInSession(); return src.filter(f); };
  const thumbOf = cls => {
    const ks = kitsByClass(cls, true).find(x => x.k.images && x.k.images[0]);
    return ks ? blobUrl(ks.k.images[0]) : (CLASSES.thumbs && CLASSES.thumbs[cls]) || '';
  };
  const lineOfCls = cls => CLASSES.line[cls] || cls.split(' ')[0];

  async function loadImg(blob) {
    const url = URL.createObjectURL(blob);
    try { const img = new Image(); img.src = url; await img.decode(); return { img, url }; }
    catch (e) { URL.revokeObjectURL(url); throw e; }
  }
  async function smallJpeg(img) {
    const c = document.createElement('canvas'), m = Math.max(img.naturalWidth, img.naturalHeight), sc = Math.min(1, 480 / m);
    c.width = Math.max(1, Math.round(img.naturalWidth * sc)); c.height = Math.max(1, Math.round(img.naturalHeight * sc));
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    return new Promise(r => c.toBlob(r, 'image/jpeg', 0.85));
  }

  /* Trỏ chuột vào ảnh xe gợi ý: phóng to cho dễ nhìn */
  let zoomEl = null;
  const hideZoom = () => { if (zoomEl) zoomEl.style.display = 'none'; };
  function bindZoom(img) {
    const place = e => {
      const w = zoomEl.offsetWidth, h = zoomEl.offsetHeight, vw = innerWidth, vh = innerHeight;
      let x = e.clientX + 18; const y = e.clientY - h / 2;
      if (x + w > vw - 8) x = e.clientX - w - 18;
      zoomEl.style.left = Math.max(8, x) + 'px'; zoomEl.style.top = Math.min(Math.max(8, y), vh - h - 8) + 'px';
    };
    img.addEventListener('mouseenter', e => {
      if (!zoomEl) { zoomEl = document.createElement('div'); zoomEl.className = 'nd-zoom'; zoomEl.innerHTML = '<img alt=""><div></div>'; document.body.appendChild(zoomEl); }
      const it = img.closest('.nd-item');
      zoomEl.firstChild.onload = () => place(e);
      zoomEl.firstChild.src = img.src; zoomEl.lastChild.textContent = it ? it.dataset.c : '';
      zoomEl.style.display = 'block'; place(e);
    });
    img.addEventListener('mousemove', e => zoomEl && place(e));
    img.addEventListener('mouseleave', hideZoom);
  }
  let lastSample = null, pendingSave = null; // ảnh vừa xác nhận (để bỏ nếu chọn nhầm)
  async function openRecognize() {
    const man = await ensureModel(); if (!man) return;
    try { await getSession(); } catch (e) { return toast('Không mở được bộ nhận diện: ' + e.message, 'bad', 6000); }
    await refreshSamples();
    const nSm = (await samplesAll()).length;
    const body = document.createElement('div');
    body.innerHTML = `
      <div class="nd-drop" data-drop tabindex="0">📷 <b>Dán ảnh (Ctrl+V)</b>, kéo thả ảnh vào đây, hoặc bấm để chọn ảnh<div class="small muted">Ảnh khách gửi qua Zalo: chuột phải vào ảnh → Sao chép, rồi Ctrl+V ở đây</div></div>
      <div data-res></div>
      <div class="small muted" style="margin-top:10px">Bộ nhận diện bản ${esc(String(CLASSES.version))} · ${CLASSES.classes.length} đời xe · ${nSm} ảnh anh đã xác nhận
        ${nSm ? ' · <a href="#" data-exp>Xuất ảnh đã xác nhận</a>' : ''} · <a href="#" data-chk>Kiểm tra bản mới</a>
        ${lastNetErr ? `<div style="color:var(--bad)">Chưa kiểm tra được bản mới (${esc(lastNetErr)}). Máy cần vào được github.com.</div>` : ''}</div>`;
    let curRes = null, curImg = null, curUrl = null, runId = 0, open = true;
    const setUrl = u => { if (curUrl) URL.revokeObjectURL(curUrl); curUrl = u; };
    const run = async blob => {
      if (!blob) return;
      if (blob.type && !/^image\//.test(blob.type)) return toast('Đây không phải file ảnh', 'bad');
      const my = ++runId;
      let li;
      try { li = await loadImg(blob); }
      catch { return toast('Không đọc được ảnh này. Nếu là ảnh HEIC của iPhone, anh mở ảnh trên Zalo rồi sao chép (Ctrl+C) và dán lại.', 'bad', 7000); }
      if (my !== runId || !open) { URL.revokeObjectURL(li.url); return; }
      setUrl(li.url); curImg = li.img; curRes = null;
      const res = $('[data-res]', body);
      res.innerHTML = `<div class="nd-wrap"><img class="nd-prev" src="${li.url}" alt=""><div class="nd-out muted">Đang nhận diện…</div></div>`;
      await nextFrame();
      let r;
      try { r = await predict(li.img); } catch (e) { if (my === runId) $('.nd-out', res).textContent = 'Lỗi nhận diện: ' + e.message; return; }
      if (my !== runId || !open) return;
      curRes = r; draw();
    };
    const draw = () => {
      const { prob } = curRes, C = CLASSES.classes;
      const idx = prob.map((p, i) => [p, i]).sort((a, b) => b[0] - a[0]);
      const lines = {}; idx.forEach(([p, i]) => { const l = lineOfCls(C[i]); lines[l] = (lines[l] || 0) + p; });
      const topLines = Object.entries(lines).sort((a, b) => b[1] - a[1]).slice(0, 3);
      const pct = p => (p * 100 < 1 ? '<1' : Math.round(p * 100)) + '%';
      const top = idx.slice(0, 5);
      const unsure = top[0][0] < 0.25;
      $('.nd-out', body).classList.remove('muted');
      $('.nd-out', body).innerHTML = `
        <div class="small muted">Dòng xe</div>
        <div class="nd-lines">${topLines.map(([l, p], i) => `<span class="nd-line ${i ? '' : 'on'}">${esc(l)} <b>${pct(p)}</b></span>`).join('')}</div>
        ${unsure ? '<div class="small nd-warn">Ảnh này app chưa chắc lắm, anh xem kỹ cả 5 gợi ý.</div>' : ''}
        <div class="small muted" style="margin-top:8px">Đời xe gần nhất (bấm để chọn)</div>
        <div class="nd-list">${top.map(([p, i]) => { const c = C[i], th = thumbOf(c), n = kitsByClass(c, true).length; return `
          <button class="nd-item" data-c="${esc(c)}">${th ? `<img src="${th}" alt="">` : '<span class="nd-noimg">🏍️</span>'}
            <span class="nd-t"><b>${esc(c)}</b><span class="small muted">${n ? n + ' bộ nhựa' : 'chưa có bộ nhựa trong app'}</span></span><span class="nd-p">${pct(p)}</span></button>`; }).join('')}</div>
        <button class="btn sm" data-other style="margin-top:8px">Không có đời nào đúng…</button>`;
      $$('.nd-item', body).forEach(b => b.onclick = () => { hideZoom(); choose(b.dataset.c); });
      $$('.nd-item img', body).forEach(bindZoom);
      $('[data-other]', body).onclick = async () => {
        // các đời mô hình biết + các đời chỉ có trong bảng bộ nhựa (chưa có ảnh để học)
        const all = new Set(C); S.kits.forEach(s => s.kits.forEach(k => { const g = genOf(k); if (g) all.add(g); }));
        const opts = [...all].sort((a, b) => a.localeCompare(b, 'vi', { numeric: true })).map(c => `<option>${esc(c)}</option>`).join('');
        const c = await modal({ title: 'Chọn đúng đời xe', body: `<label class="fld">Đời xe<select data-s>${opts}</select></label><div class="small muted">App sẽ nhớ ảnh này để lần sau nhận ra tốt hơn.</div>`, buttons: [{ text: 'Hủy', value: null }, { text: 'Chọn', cls: 'pri', value: mb => $('[data-s]', mb).value }] });
        if (c) choose(c);
      };
    };
    const choose = async cls => {
      if (!curRes || !curImg) return;
      // lọc ngay cho nhanh, ảnh được lưu song song
      const id = uid(), feat = Array.from(curRes.feat), img = curImg, ver = CLASSES.version;
      lastSample = id;
      pendingSave = (async () => { try { await samplePut({ id, cls, model: ver, at: Date.now(), feat, img: await smallJpeg(img) }); } catch (e) { console.warn(e); } })();
      closeM();
      showClass(cls);
    };
    let closeM = () => { };
    const pr = modal({ title: '📷 Nhận diện xe từ ảnh', body, wide: true, buttons: [{ text: 'Đóng', value: null }], onOpen: mb => { closeM = () => { const x = mb.closest('.modal-bg'); x && $('[data-x]', x).click(); }; } });
    const drop = $('[data-drop]', body);
    drop.onclick = () => { const i = document.createElement('input'); i.type = 'file'; i.accept = 'image/*'; i.onchange = () => i.files[0] && run(i.files[0]); i.click(); };
    drop.ondragover = e => { e.preventDefault(); drop.classList.add('over'); };
    drop.ondragleave = () => drop.classList.remove('over');
    drop.ondrop = e => { e.preventDefault(); drop.classList.remove('over'); const f = e.dataTransfer.files[0]; if (f) run(f); };
    const onPaste = e => {
      // chỉ nhận khi khung nhận diện đang ở trên cùng (không bị hộp chọn đời xe che)
      const top = [...document.querySelectorAll('.modal-bg')].pop(); if (!top || !top.contains(body)) return;
      const it = [...((e.clipboardData || {}).items || [])].find(x => x.kind === 'file' && x.type.startsWith('image/'));
      if (it) { e.preventDefault(); run(it.getAsFile()); }
    };
    document.addEventListener('paste', onPaste);
    const ex = $('[data-exp]', body); if (ex) ex.onclick = e => { e.preventDefault(); exportSamples(); };
    $('[data-chk]', body).onclick = async e => {
      e.preventDefault();
      busy('Đang kiểm tra bản nhận diện mới…');
      const local = await fget('manifest'), remote = await remoteManifest();
      busy(null);
      if (!remote) return toast(`Không kết nối được máy chủ bộ nhận diện (${lastNetErr}). Máy cần vào được github.com.`, 'bad', 8000);
      if (local && String(remote.version) === String(local.version)) return toast(`Máy đang dùng bản mới nhất (bản ${local.version}).`, 'ok', 4000);
      try {
        const m = await download(local, remote, false); busy(null);
        const x = $('.modal-bg [data-x]'); if (x) x.click();
        toast(`Đã cập nhật bộ nhận diện lên bản ${m.version}. Anh bấm nhận diện lại để dùng.`, 'ok', 6000);
      } catch (err) { busy(null); toast('Tải bộ nhận diện chưa xong: ' + err.message, 'bad', 7000); }
    };
    try { await pr; } finally { open = false; hideZoom(); document.removeEventListener('paste', onPaste); setUrl(null); }
  }

  /** Lọc danh sách bộ nhựa theo đời xe đã chọn */
  function showClass(cls) {
    const names = clsNames(cls);
    // phiên đang chọn không có bộ nào của đời này thì chuyển về "Tất cả phiên"
    const ss = $('#kitSessSel');
    if (ss && ss.value && !kitsByClass(cls).length && kitsByClass(cls, true).length) ss.value = '';
    const list = kitsByClass(cls);
    const cnt = {}; list.forEach(({ k }) => { const g = typeof kitGroups === 'function' ? kitGroups(k)[0] : k.line; cnt[g] = (cnt[g] || 0) + 1; });
    const line = Object.keys(cnt).sort((a, b) => cnt[b] - cnt[a])[0] || '';
    S.ndFilter = { cls, names, line, sample: lastSample };
    S.kitLine = ''; LS.set('kitLine', ''); $('#kitSearch').value = '';
    if (typeof showTab === 'function') showTab('kits');
    if (typeof closeKit === 'function' && S.kitView) closeKit();
    renderKits(); window.scrollTo(0, 0);
    if (!list.length) toast(`Chưa có bộ nhựa nào của ${cls} trong app (cần nhập file bộ nhựa Honda).`, 'bad', 5000);
  }
  /** Gọi từ app.js khi vẽ danh sách bộ nhựa */
  window.ndApplyFilter = list => S.ndFilter ? list.filter(kitMatch(S.ndFilter.cls, S.ndFilter.names)) : list;
  window.ndBanner = () => {
    const f = S.ndFilter; if (!f) return '';
    return `<div class="nd-banner">📷 Đang xem các bộ nhựa của <b>${esc(f.cls)}</b> (theo nhận diện ảnh)
      <button class="btn sm" data-ndclear>✕ Bỏ lọc</button>
      ${f.line && f.line !== OTHER_LINE ? `<button class="btn sm" data-ndline>Xem cả mục ${esc(f.line)}</button>` : ''}
      ${f.sample ? '<button class="btn sm" data-ndundo title="Xóa ảnh vừa lưu để app không học sai">↩ Chọn nhầm đời</button>' : ''}</div>`;
  };
  window.ndBind = el => {
    const f = S.ndFilter; if (!f) return;
    const b = $('[data-ndclear]', el); if (b) b.onclick = () => { S.ndFilter = null; renderKits(); };
    const l = $('[data-ndline]', el); if (l) l.onclick = () => { S.kitLine = f.line; LS.set('kitLine', f.line); S.ndFilter = null; renderKits(); };
    const u = $('[data-ndundo]', el); if (u) u.onclick = async () => {
      try { await pendingSave; await sampleDel(f.sample); } catch { }
      S.ndFilter = null; renderKits(); toast('Đã bỏ ảnh vừa chọn. Anh nhận diện lại để chọn đời đúng.', 'ok', 4000);
      openRecognize().catch(e => { busy(null); toast('Lỗi: ' + e.message, 'bad', 5000); });
    };
  };

  async function exportSamples() {
    const sm = await samplesAll(); if (!sm.length) return;
    busy('Đang đóng gói ảnh…');
    try {
      const zip = new JSZip(), meta = [];
      sm.forEach((x, i) => { const fn = `${String(i + 1).padStart(4, '0')}.jpg`; zip.file('anh/' + fn, x.img); meta.push({ file: fn, cls: x.cls, at: new Date(x.at).toISOString() }); });
      zip.file('nhan.json', JSON.stringify(meta, null, 1));
      const blob = await zip.generateAsync({ type: 'blob' });
      const a = document.createElement('a'), url = URL.createObjectURL(blob); a.href = url; a.download = `anh-xac-nhan-${new Date().toISOString().slice(0, 10)}.zip`; a.click();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    } catch (e) { toast('Không xuất được ảnh: ' + e.message, 'bad', 5000); }
    finally { busy(null); }
  }

  // Nút trên tab Bộ nhựa
  const css = document.createElement('style');
  css.textContent = `.nd-drop{border:2px dashed #94a3b8;border-radius:12px;padding:22px;text-align:center;cursor:pointer;background:#f8fafc}.nd-drop.over{border-color:#2563eb;background:#eff6ff}
  .nd-wrap{display:flex;gap:14px;margin-top:12px;flex-wrap:wrap}.nd-prev{max-width:260px;max-height:260px;border-radius:10px;object-fit:contain;background:#f1f5f9}
  .nd-out{flex:1;min-width:260px}.nd-lines{display:flex;gap:6px;flex-wrap:wrap;margin-top:4px}.nd-line{border:1px solid #cbd5e1;border-radius:999px;padding:4px 10px;font-size:13.5px}.nd-line.on{background:#2563eb;color:#fff;border-color:#2563eb}
  .nd-warn{margin-top:6px;color:#b45309}
  .nd-list{display:flex;flex-direction:column;gap:6px;margin-top:4px}.nd-item{display:flex;align-items:center;gap:10px;border:1px solid #e2e8f0;background:#fff;border-radius:10px;padding:6px 10px;cursor:pointer;text-align:left;font:inherit;color:inherit}
  .nd-item:hover{border-color:#2563eb;background:#eff6ff}.nd-item img,.nd-noimg{width:84px;height:56px;object-fit:contain;flex:none;display:flex;align-items:center;justify-content:center;font-size:26px}
  .nd-t{display:flex;flex-direction:column;flex:1}.nd-p{font-weight:700;color:#2563eb}
  .nd-zoom{position:fixed;z-index:10000;display:none;pointer-events:none;background:#fff;border:1px solid #cbd5e1;border-radius:12px;box-shadow:0 12px 32px rgba(15,23,42,.28);padding:6px;text-align:center;font-weight:600;font-size:14px}.nd-zoom img{display:block;width:min(560px,70vw);max-height:70vh;object-fit:contain;border-radius:8px;margin-bottom:4px}
  .nd-item img{cursor:zoom-in}
  .nd-banner{margin-top:10px;padding:8px 12px;border-radius:10px;background:#eff6ff;color:#1e3a8a;display:flex;gap:10px;align-items:center;flex-wrap:wrap}`;
  document.head.appendChild(css);
  const anchor = $('#kitSearch');
  if (anchor) {
    const b = document.createElement('button'); b.className = 'btn pri'; b.id = 'ndBtn'; b.textContent = '📷 Nhận diện xe từ ảnh';
    let running = false;
    b.onclick = async () => {
      if (running) return; running = true;
      try { await openRecognize(); } catch (e) { busy(null); toast('Lỗi: ' + e.message, 'bad', 5000); } finally { running = false; }
    };
    anchor.insertAdjacentElement('beforebegin', b);
  }
  // Mở app: nếu đã từng dùng và có bản nhận diện mới thì tải ngầm phần thay đổi (không che màn hình)
  setTimeout(async () => {
    try {
      const m = await fget('manifest'); if (!m) return;
      const r = await remoteManifest();
      if (r && String(r.version) !== String(m.version)) { const n = await download(m, r, true); toast(`Đã cập nhật bộ nhận diện ảnh lên bản ${n.version}`, 'ok', 4000); }
    } catch (e) { console.warn('Cập nhật bộ nhận diện ngầm chưa được', e); }
  }, 5000);
})();
