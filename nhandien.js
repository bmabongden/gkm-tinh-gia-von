/* GKM – Nhận diện dòng xe / đời xe từ ảnh.
   Chạy hoàn toàn trong trình duyệt (onnxruntime-web, WASM). Mô hình tải 1 lần từ nhánh
   "nhandien-model" của kho GitHub rồi lưu trong IndexedDB, lần sau dùng không cần mạng. */
(() => {
  const MODEL_BASE = `https://raw.githubusercontent.com/${REPO}/nhandien-model/`;
  const SIZE = 224, MEAN = [0.485, 0.456, 0.406], STD = [0.229, 0.224, 0.225];

  /* ---------- IndexedDB riêng: files (mô hình) + samples (ảnh đã xác nhận) ---------- */
  let _db;
  const ndDB = () => _db || (_db = new Promise((res, rej) => {
    const r = indexedDB.open('gkm-nhandien', 1);
    r.onupgradeneeded = () => { r.result.createObjectStore('files'); r.result.createObjectStore('samples', { keyPath: 'id' }); };
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  }));
  const tx = async (store, mode, fn) => { const db = await ndDB(); return new Promise((res, rej) => { const t = db.transaction(store, mode), s = t.objectStore(store); const q = fn(s); t.oncomplete = () => res(q && q.result); t.onerror = () => rej(t.error); }); };
  const fget = k => tx('files', 'readonly', s => s.get(k));
  const fput = (k, v) => tx('files', 'readwrite', s => s.put(v, k));
  const samplesAll = () => tx('samples', 'readonly', s => s.getAll());
  const samplePut = v => tx('samples', 'readwrite', s => s.put(v));

  const norm = s => String(s || '').normalize('NFC').toLowerCase().replace(/\s+/g, ' ').trim();

  /* ---------- tải / cập nhật mô hình ---------- */
  async function fetchBuf(name, label) {
    const r = await fetch(MODEL_BASE + name, { cache: 'no-store' });
    if (!r.ok) throw new Error(name + ' HTTP ' + r.status);
    const total = +r.headers.get('content-length') || 0;
    if (!r.body || !total) return r.arrayBuffer();
    const rd = r.body.getReader(), parts = []; let got = 0;
    for (;;) { const { done, value } = await rd.read(); if (done) break; parts.push(value); got += value.length; busy(`${label} ${Math.round(got / total * 100)}%`); }
    const out = new Uint8Array(got); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; } return out.buffer;
  }
  /** Kiểm tra bản mô hình mới (khi có mạng). force=true: bắt buộc phải có mô hình */
  async function ensureModel(force) {
    let local = await fget('manifest');
    let remote = null;
    if (navigator.onLine) {
      try { const r = await fetch(MODEL_BASE + 'manifest.json', { cache: 'no-store' }); if (r.ok) remote = await r.json(); } catch { }
    }
    if (remote && (!local || String(remote.version) !== String(local.version))) {
      if (!force && local) return local; // có bản cũ dùng được, để lần mở nhận diện sau sẽ tải
      const mb = Math.round(Object.values(remote.sizes || {}).reduce((a, b) => a + b, 0) / 1e6);
      if (!local && !await confirmBox(`Lần đầu dùng nhận diện ảnh cần tải bộ nhận diện khoảng <b>${mb} MB</b> (chỉ tải 1 lần, sau đó dùng không cần mạng). Tải ngay?`, 'Tải', false)) return null;
      try {
        const files = remote.files;
        const need = Object.entries(files).filter(([k]) => !local || !local.hash || !remote.hash || local.hash[k] !== remote.hash[k]);
        for (const [i, [k, name]] of need.entries()) {
          const label = `Đang tải bộ nhận diện (${i + 1}/${need.length})…`; busy(label);
          const buf = await fetchBuf(name, label);
          await fput('f:' + k, k === 'classes' ? JSON.parse(new TextDecoder().decode(buf)) : buf);
        }
        await fput('manifest', remote); local = remote; SESSION = null;
        busy(null); if (force) toast(`Đã tải bộ nhận diện bản ${remote.version}`, 'ok');
      } catch (e) { busy(null); toast('Tải bộ nhận diện chưa xong: ' + e.message, 'bad', 5000); if (!local) return null; }
    }
    if (!local && force) toast('Chưa có bộ nhận diện. Cần mạng để tải lần đầu.', 'bad', 5000);
    return local;
  }

  /* ---------- chạy mô hình ---------- */
  let SESSION = null, ORT = null, CLASSES = null;
  async function getSession() {
    if (SESSION) return SESSION;
    busy('Đang mở bộ nhận diện…');
    try {
      if (!ORT) {
        const js = await fget('f:ortjs'); const url = URL.createObjectURL(new Blob([js], { type: 'text/javascript' }));
        ORT = await import(url);
        ORT.env.wasm.wasmBinary = await fget('f:wasm'); ORT.env.wasm.numThreads = 1;
      }
      CLASSES = await fget('f:classes');
      SESSION = await ORT.InferenceSession.create(new Uint8Array(await fget('f:model')), { executionProviders: ['wasm'] });
    } finally { busy(null); }
    return SESSION;
  }
  /** Ảnh -> canvas vuông 224 (đệm viền như lúc huấn luyện) */
  function toSquare(img, flip) {
    const c = document.createElement('canvas'); c.width = c.height = SIZE; const g = c.getContext('2d');
    const w = img.naturalWidth || img.width, h = img.naturalHeight || img.height, m = Math.max(w, h), sc = SIZE / m;
    // màu đệm: điểm ảnh góc trên trái
    const t = document.createElement('canvas'); t.width = t.height = 1; t.getContext('2d').drawImage(img, 0, 0, 1, 1, 0, 0, 1, 1);
    const p = t.getContext('2d').getImageData(0, 0, 1, 1).data; g.fillStyle = `rgb(${p[0]},${p[1]},${p[2]})`; g.fillRect(0, 0, SIZE, SIZE);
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
  async function predict(img) {
    const s = await getSession();
    const a = toTensor(toSquare(img, false)), b = toTensor(toSquare(img, true));
    const x = new Float32Array(a.length * 2); x.set(a); x.set(b, a.length);
    const r = await s.run({ x: new ORT.Tensor('float32', x, [2, 3, SIZE, SIZE]) });
    const L = r.logits.data, F = r.feat.data, C = CLASSES.classes.length, D = F.length / 2;
    const p1 = softmax([...L.slice(0, C)]), p2 = softmax([...L.slice(C)]);
    let prob = p1.map((v, i) => (v + p2[i]) / 2);
    const feat = new Float32Array(D); for (let i = 0; i < D; i++) feat[i] = (F[i] + F[D + i]) / 2;
    let nf = Math.hypot(...feat) || 1; for (let i = 0; i < D; i++) feat[i] /= nf;
    // Ảnh anh đã xác nhận trước đây: ảnh rất giống thì cộng thêm điểm cho đời xe đó
    const sm = (await samplesAll()).filter(x => x.feat && x.feat.length === D && x.model === CLASSES.version);
    if (sm.length) {
      const boost = new Array(C).fill(0); let any = false;
      for (const x of sm) { let d = 0; for (let i = 0; i < D; i++) d += x.feat[i] * feat[i]; const ci = CLASSES.classes.indexOf(x.cls); if (ci >= 0 && d > 0.75) { boost[ci] = Math.max(boost[ci], (d - 0.75) * 4); any = true; } }
      if (any) { prob = prob.map((v, i) => v + boost[i]); const s2 = prob.reduce((a, b) => a + b, 0); prob = prob.map(v => v / s2); }
    }
    return { prob, feat };
  }

  /* ---------- giao diện ---------- */
  const kitsByClass = cls => {
    const names = new Set((CLASSES.kits[cls] || []).map(norm));
    const out = []; S.kits.forEach(s => s.kits.forEach(k => { if (names.has(norm(k.name))) out.push({ s, k }); }));
    return out;
  };
  const thumbOf = cls => {
    const ks = kitsByClass(cls).find(x => x.k.images && x.k.images[0]);
    return ks ? blobUrl(ks.k.images[0]) : (CLASSES.thumbs && CLASSES.thumbs[cls]) || '';
  };
  const lineOfCls = cls => CLASSES.line[cls] || cls.split(' ')[0];

  async function loadImg(blob) {
    const url = URL.createObjectURL(blob);
    const img = new Image(); img.src = url; await img.decode(); return { img, url };
  }
  async function smallJpeg(img) {
    const c = document.createElement('canvas'), m = Math.max(img.naturalWidth, img.naturalHeight), sc = Math.min(1, 480 / m);
    c.width = Math.round(img.naturalWidth * sc); c.height = Math.round(img.naturalHeight * sc);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    return new Promise(r => c.toBlob(r, 'image/jpeg', 0.85));
  }

  async function openRecognize() {
    const man = await ensureModel(true); if (!man) return;
    try { await getSession(); } catch (e) { return toast('Không mở được bộ nhận diện: ' + e.message, 'bad', 6000); }
    const nSm = (await samplesAll()).length;
    const body = document.createElement('div');
    body.innerHTML = `
      <div class="nd-drop" data-drop>📷 <b>Dán ảnh (Ctrl+V)</b>, kéo thả ảnh vào đây, hoặc bấm để chọn ảnh<div class="small muted">Ảnh khách gửi qua Zalo: chuột phải vào ảnh → Sao chép, rồi Ctrl+V ở đây</div></div>
      <div data-res></div>
      <div class="small muted" style="margin-top:10px">Bộ nhận diện bản ${esc(String(man.version))} · ${CLASSES.classes.length} đời xe · ${nSm} ảnh anh đã xác nhận
        ${nSm ? ' · <a href="#" data-exp>Xuất ảnh đã xác nhận</a>' : ''}</div>`;
    let curBlob = null, curRes = null, curImg = null;
    const run = async blob => {
      if (!blob || !/^image\//.test(blob.type || 'image/')) return toast('Đây không phải ảnh', 'bad');
      curBlob = blob;
      const { img, url } = await loadImg(blob); curImg = img;
      const res = $('[data-res]', body);
      res.innerHTML = `<div class="nd-wrap"><img class="nd-prev" src="${url}"><div class="nd-out muted">Đang nhận diện…</div></div>`;
      await nextFrame();
      try { curRes = await predict(img); } catch (e) { $('.nd-out', res).textContent = 'Lỗi nhận diện: ' + e.message; return; }
      draw();
    };
    const draw = () => {
      const { prob } = curRes, C = CLASSES.classes;
      const idx = prob.map((p, i) => [p, i]).sort((a, b) => b[0] - a[0]);
      const lines = {}; idx.forEach(([p, i]) => { const l = lineOfCls(C[i]); lines[l] = (lines[l] || 0) + p; });
      const topLines = Object.entries(lines).sort((a, b) => b[1] - a[1]).slice(0, 3);
      const pct = p => (p * 100 < 1 ? '<1' : Math.round(p * 100)) + '%';
      const top = idx.slice(0, 5);
      $('.nd-out', body).classList.remove('muted');
      $('.nd-out', body).innerHTML = `
        <div class="small muted">Dòng xe</div>
        <div class="nd-lines">${topLines.map(([l, p], i) => `<span class="nd-line ${i ? '' : 'on'}">${esc(l)} <b>${pct(p)}</b></span>`).join('')}</div>
        <div class="small muted" style="margin-top:8px">Đời xe gần nhất (bấm để chọn)</div>
        <div class="nd-list">${top.map(([p, i]) => { const c = C[i], th = thumbOf(c), n = kitsByClass(c).length; return `
          <button class="nd-item" data-c="${esc(c)}">${th ? `<img src="${th}" alt="">` : '<span class="nd-noimg">🏍️</span>'}
            <span class="nd-t"><b>${esc(c)}</b><span class="small muted">${n ? n + ' bộ nhựa' : 'chưa có bộ nhựa trong app'}</span></span><span class="nd-p">${pct(p)}</span></button>`; }).join('')}</div>
        <button class="btn sm" data-other style="margin-top:8px">Không có đời nào đúng…</button>`;
      $$('.nd-item', body).forEach(b => b.onclick = () => choose(b.dataset.c));
      $('[data-other]', body).onclick = async () => {
        const opts = [...C].sort((a, b) => a.localeCompare(b, 'vi')).map(c => `<option>${esc(c)}</option>`).join('');
        const c = await modal({ title: 'Chọn đúng đời xe', body: `<label class="fld">Đời xe<select data-s>${opts}</select></label><div class="small muted">App sẽ nhớ ảnh này để lần sau nhận ra tốt hơn.</div>`, buttons: [{ text: 'Hủy', value: null }, { text: 'Chọn', cls: 'pri', value: mb => $('[data-s]', mb).value }] });
        if (c) choose(c);
      };
    };
    const choose = async cls => {
      try { await samplePut({ id: uid(), cls, model: CLASSES.version, at: Date.now(), feat: Array.from(curRes.feat), img: await smallJpeg(curImg) }); } catch (e) { console.warn(e); }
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
    const onPaste = e => { const it = [...(e.clipboardData || {}).items || []].find(x => x.type.startsWith('image/')); if (it) { e.preventDefault(); run(it.getAsFile()); } };
    document.addEventListener('paste', onPaste);
    const ex = $('[data-exp]', body); if (ex) ex.onclick = e => { e.preventDefault(); exportSamples(); };
    await pr;
    document.removeEventListener('paste', onPaste);
  }

  /** Lọc danh sách bộ nhựa theo đời xe đã chọn */
  function showClass(cls) {
    const list = kitsByClass(cls);
    S.ndFilter = { cls, names: new Set((CLASSES.kits[cls] || []).map(norm)) };
    S.kitLine = ''; $('#kitSearch').value = '';
    if (typeof showTab === 'function') showTab('kits');
    if (typeof closeKit === 'function' && S.kitView) closeKit();
    renderKits(); window.scrollTo(0, 0);
    if (!list.length) toast(`Chưa có bộ nhựa nào của ${cls} trong app (cần nhập file bộ nhựa Honda).`, 'bad', 5000);
  }
  /** Gọi từ app.js khi vẽ danh sách bộ nhựa */
  window.ndApplyFilter = list => S.ndFilter ? list.filter(x => S.ndFilter.names.has(norm(x.k.name))) : list;
  window.ndBanner = () => S.ndFilter ? `<div class="nd-banner">📷 Đang xem các bộ nhựa của <b>${esc(S.ndFilter.cls)}</b> (theo nhận diện ảnh) <button class="btn sm" data-ndclear>✕ Bỏ lọc</button></div>` : '';
  window.ndBind = el => { const b = $('[data-ndclear]', el); if (b) b.onclick = () => { S.ndFilter = null; renderKits(); }; };

  async function exportSamples() {
    const sm = await samplesAll(); if (!sm.length) return;
    busy('Đang đóng gói ảnh…');
    try {
      const zip = new JSZip(), meta = [];
      sm.forEach((x, i) => { const fn = `${String(i + 1).padStart(4, '0')}.jpg`; zip.file('anh/' + fn, x.img); meta.push({ file: fn, cls: x.cls, at: new Date(x.at).toISOString() }); });
      zip.file('nhan.json', JSON.stringify(meta, null, 1));
      const blob = await zip.generateAsync({ type: 'blob' });
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `anh-xac-nhan-${new Date().toISOString().slice(0, 10)}.zip`; a.click();
    } finally { busy(null); }
  }

  // Nút trên tab Bộ nhựa
  const css = document.createElement('style');
  css.textContent = `.nd-drop{border:2px dashed #94a3b8;border-radius:12px;padding:22px;text-align:center;cursor:pointer;background:#f8fafc}.nd-drop.over{border-color:#2563eb;background:#eff6ff}
  .nd-wrap{display:flex;gap:14px;margin-top:12px;flex-wrap:wrap}.nd-prev{max-width:260px;max-height:260px;border-radius:10px;object-fit:contain;background:#f1f5f9}
  .nd-out{flex:1;min-width:260px}.nd-lines{display:flex;gap:6px;flex-wrap:wrap;margin-top:4px}.nd-line{border:1px solid #cbd5e1;border-radius:999px;padding:4px 10px;font-size:13.5px}.nd-line.on{background:#2563eb;color:#fff;border-color:#2563eb}
  .nd-list{display:flex;flex-direction:column;gap:6px;margin-top:4px}.nd-item{display:flex;align-items:center;gap:10px;border:1px solid #e2e8f0;background:#fff;border-radius:10px;padding:6px 10px;cursor:pointer;text-align:left;font:inherit}
  .nd-item:hover{border-color:#2563eb;background:#eff6ff}.nd-item img,.nd-noimg{width:84px;height:56px;object-fit:contain;flex:none;display:flex;align-items:center;justify-content:center;font-size:26px}
  .nd-t{display:flex;flex-direction:column;flex:1}.nd-p{font-weight:700;color:#2563eb}
  .nd-banner{margin-top:10px;padding:8px 12px;border-radius:10px;background:#eff6ff;color:#1e3a8a;display:flex;gap:10px;align-items:center;flex-wrap:wrap}`;
  document.head.appendChild(css);
  const anchor = $('#kitSearch');
  if (anchor) {
    const b = document.createElement('button'); b.className = 'btn pri'; b.id = 'ndBtn'; b.textContent = '📷 Nhận diện xe từ ảnh';
    b.onclick = () => openRecognize().catch(e => { busy(null); toast('Lỗi: ' + e.message, 'bad', 5000); });
    anchor.insertAdjacentElement('beforebegin', b);
  }
  // Mở app: nếu có mạng thì kiểm tra bản mô hình mới (chỉ tải khi đã từng dùng)
  setTimeout(async () => { try { const m = await fget('manifest'); if (m && navigator.onLine) { const r = await fetch(MODEL_BASE + 'manifest.json', { cache: 'no-store' }); if (r.ok && String((await r.json()).version) !== String(m.version)) await ensureModel(true); } } catch { } }, 4000);
})();
