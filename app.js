/* GKM Tính giá vốn — chạy offline hoàn toàn */
'use strict';

/* ---------------- tiện ích ---------------- */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const strip = s => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[đĐ]/g, 'd').toLowerCase().replace(/\s+/g, ' ').trim();
const normCode = s => String(s ?? '').trim().toUpperCase().replace(/\s+/g, '');
const looseCode = s => normCode(s).replace(/[^A-Z0-9]/g, '');
const fmt = n => (n == null || isNaN(n)) ? '—' : Math.round(n).toLocaleString('vi-VN');
const fmtQ = n => (n == null || isNaN(n)) ? '—' : (+n).toLocaleString('vi-VN', { maximumFractionDigits: 3 });
const fmtDate = t => new Date(t).toLocaleString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const colName = i => XLSX.utils.encode_col(i);
/**
 * Tìm không cần đúng thứ tự: mỗi từ gõ vào chỉ cần có mặt trong tên (không dấu) hoặc trong mã.
 * Ví dụ "sh mode 2020", "2020 sh mode" hay "mode nam 2020 sh" đều ra "SH Mode năm 2020".
 * minCodeTok: từ ngắn hơn số ký tự này chỉ so với tên, không so với mã (tránh "2020" khớp nhầm mã phụ tùng).
 */
function makeMatcher(q, minCodeTok = 1) {
  const toks = strip(q).split(' ').filter(Boolean);
  if (!toks.length) return null;
  const tc = toks.map(t => looseCode(t)), qc = looseCode(q);
  return (text, codes = []) => {
    const h = strip(text), lcs = codes.map(looseCode);
    if (qc.length >= Math.max(3, minCodeTok) && lcs.some(c => c.includes(qc))) return true;
    return toks.every((t, i) => h.includes(t) || (tc[i].length >= minCodeTok && tc[i] && lcs.some(c => c.includes(tc[i]))));
  };
}
const APP_VERSION = '4.4';
const REPO = 'bmabongden/gkm-tinh-gia-von';
const verNum = v => String(v || '').replace(/^v/i, '').split('.').map(Number);
const newer = (a, b) => { const x = verNum(a), y = verNum(b); for (let i = 0; i < Math.max(x.length, y.length); i++) { if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); } return false; };
async function checkUpdate() {
  if (!navigator.onLine) return toast('Máy đang không có mạng. Cần mạng để kiểm tra bản mới.', 'bad', 4000);
  busy('Đang kiểm tra bản mới…');
  let rel;
  try {
    const ac = new AbortController(), to = setTimeout(() => ac.abort(), 10000);
    const r = await fetch(`https://api.github.com/repos/${REPO}/releases/latest`, { cache: 'no-store', signal: ac.signal }).finally(() => clearTimeout(to));
    if (!r.ok) throw new Error('HTTP ' + r.status);
    rel = await r.json();
  } catch (e) { busy(null); return toast('Không kiểm tra được bản mới' + (e.name === 'AbortError' ? ' (mạng chậm hoặc bị chặn)' : ': ' + e.message) + '. Thử lại sau.', 'bad', 4500); }
  busy(null);
  const tag = rel.tag_name || '';
  if (!newer(tag, APP_VERSION)) return toast(`Đang dùng bản mới nhất (v${APP_VERSION}).`, 'ok', 3500);
  const zip = `https://github.com/${REPO}/archive/refs/tags/${encodeURIComponent(tag)}.zip`;
  const canSelf = typeof window.showDirectoryPicker === 'function';
  const notes = rel.body ? `<div class="small" style="white-space:pre-wrap;background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;padding:8px 10px;max-height:30vh;overflow:auto">${esc(rel.body)}</div>` : '';
  const folder = appFolderName();
  const body = canSelf
    ? `<p style="margin-top:0">Có bản mới <b>${esc(tag)}</b> (đang dùng v${APP_VERSION}).</p>${notes}
      <p>Bấm <b>Cập nhật ngay</b>, rồi chọn thư mục app${folder ? ` <b>${esc(folder)}</b>` : ''} (thư mục đang chứa <code>index.html</code>) và bấm <b>Cho phép / Lưu thay đổi</b> khi trình duyệt hỏi. App tự tải bản mới, ghi đè vào đúng chỗ rồi mở lại.</p>
      <p class="small muted" style="margin-bottom:0">Bảng giá, bộ nhựa, ảnh xe vẫn giữ nguyên.</p>`
    : `<p style="margin-top:0">Có bản mới <b>${esc(tag)}</b> (đang dùng v${APP_VERSION}).</p>${notes}
      <p>Trình duyệt này không cho app tự cập nhật (hãy dùng Chrome hoặc Edge). Cách làm tay: tải file zip, giải nén rồi chép đè tất cả file vào đúng thư mục app đang dùng.</p>`;
  const go = await modal({ title: '🔄 Cập nhật app', body, buttons: [{ text: 'Để sau', value: false }, { text: canSelf ? '⚡ Cập nhật ngay' : '⬇️ Tải bản mới', value: true, cls: 'pri' }] });
  if (!go) return;
  if (canSelf) await selfUpdate(tag); else window.open(zip, '_blank');
}
/** Tên thư mục đang chứa index.html (lấy từ đường dẫn file:// đang mở) */
function appFolderName() {
  try { const parts = decodeURIComponent(location.pathname).split(/[\\/]/).filter(Boolean); return parts.length >= 2 ? parts[parts.length - 2] : ''; } catch { return ''; }
}
/** Tự cập nhật: tải các file của bản mới từ GitHub rồi ghi đè vào thư mục app người dùng chọn */
async function selfUpdate(tag) {
  let dir;
  try { dir = await window.showDirectoryPicker({ id: 'gkm-app', mode: 'readwrite' }); }
  catch (e) { if (e.name !== 'AbortError') toast('Không mở được thư mục: ' + e.message, 'bad', 4500); return; }
  // Kiểm tra đúng thư mục app
  try {
    const f = await (await dir.getFileHandle('app.js')).getFile(), txt = await f.text();
    await dir.getFileHandle('index.html');
    if (!txt.includes('GKM') || !txt.includes('APP_VERSION')) throw new Error('x');
  } catch { return toast('Thư mục này không phải thư mục app GKM (phải có index.html và app.js). Hãy chọn lại.', 'bad', 5000); }
  const folder = appFolderName();
  if (folder && dir.name !== folder && !await confirmBox(`Anh đang mở app từ thư mục <b>${esc(folder)}</b> nhưng lại chọn thư mục <b>${esc(dir.name)}</b>. Vẫn cập nhật thư mục <b>${esc(dir.name)}</b>?`, 'Vẫn cập nhật', false)) return;
  try {
    if ((await dir.requestPermission({ mode: 'readwrite' })) !== 'granted') return toast('Chưa được cho phép ghi vào thư mục, chưa cập nhật.', 'bad', 4500);
  } catch { }
  busy('Đang tải bản mới…');
  try {
    let files = ['index.html', 'app.js', 'nhandien.js', 'khachweb.js', 'sw.js', 'manifest.json', 'icon.svg', 'icon-192.png', 'gkm.ico', 'tao-bieu-tuong.bat', 'HUONG-DAN.md', 'README.md', 'lib/xlsx.full.min.js', 'lib/jszip.min.js', 'tonkho/gkm-tonkho.ps1', 'tonkho/chay-an.vbs', 'tonkho/cai-dat.bat', 'tonkho/go-cai-dat.bat'];
    try {
      const r = await fetch(`https://api.github.com/repos/${REPO}/git/trees/${encodeURIComponent(tag)}?recursive=1`, { cache: 'no-store' });
      if (r.ok) files = (await r.json()).tree.filter(x => x.type === 'blob' && !x.path.startsWith('.') && !x.path.startsWith('trangkhach/')).map(x => x.path);
    } catch { /* dùng danh sách mặc định */ }
    if (!files.includes('index.html') || !files.includes('app.js')) throw new Error('bản mới thiếu file');
    const got = [];
    for (const [n, path] of files.entries()) {
      busy(`Đang tải bản mới… ${n + 1}/${files.length}`);
      const fr = await fetch(`https://raw.githubusercontent.com/${REPO}/${encodeURIComponent(tag)}/${path.split('/').map(encodeURIComponent).join('/')}`, { cache: 'no-store' });
      if (!fr.ok) throw new Error(path + ' HTTP ' + fr.status);
      got.push([path, await fr.blob()]);
    }
    // Đã tải đủ mới bắt đầu ghi, để không bị nửa cũ nửa mới. app.js ghi sau cùng.
    got.sort((a, b) => (a[0] === 'app.js') - (b[0] === 'app.js'));
    for (const [n, [path, blob]] of got.entries()) {
      busy(`Đang ghi file… ${n + 1}/${got.length}`);
      const segs = path.split('/'); let d = dir;
      for (const sg of segs.slice(0, -1)) d = await d.getDirectoryHandle(sg, { create: true });
      const w = await (await d.getFileHandle(segs[segs.length - 1], { create: true })).createWritable();
      await w.write(blob); await w.close();
    }
    busy(null);
    toast(`Đã cập nhật lên ${tag}. App đang mở lại…`, 'ok', 3000);
    setTimeout(() => location.reload(), 1500);
  } catch (e) {
    busy(null);
    toast('Cập nhật chưa xong: ' + e.message + '. Dữ liệu không bị ảnh hưởng, thử lại sau.', 'bad', 6000);
  }
}
const LS = {
  get(k, d) { try { const v = localStorage.getItem('gkm.' + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem('gkm.' + k, JSON.stringify(v)); return true; } catch { return false; } }
};

/** Đọc số kiểu Việt Nam: 1.234.000 / 1,234,000 / 1234000.5 / "12.000 đ" */
function parseNum(v) {
  if (v == null || v === '') return null;
  if (typeof v === 'number') return isFinite(v) ? v : null;
  let s = String(v).trim().replace(/\s|đ|₫|vnd|vnđ/gi, '');
  if (!s) return null;
  let neg = /^\(.*\)$/.test(s) || /^-/.test(s);
  s = s.replace(/[^0-9.,]/g, '');
  if (!s) return null;
  const hasDot = s.includes('.'), hasCom = s.includes(',');
  if (hasDot && hasCom) {
    if (s.lastIndexOf(',') > s.lastIndexOf('.')) s = s.replace(/\./g, '').replace(',', '.');
    else s = s.replace(/,/g, '');
  } else if (hasDot || hasCom) {
    const sep = hasDot ? '.' : ',';
    const parts = s.split(sep);
    if (parts.length === 2 && /^0?$/.test(parts[0])) s = parts.join('.'); // 0,125 là số lẻ, không phải 125
    else if (parts.length > 2 || (parts.length === 2 && parts[1].length === 3)) s = parts.join('');
    else s = parts.join('.');
  }
  const n = parseFloat(s);
  return isNaN(n) ? null : (neg ? -n : n);
}

/** Hệ số nhân / chia / phần trăm: 1 dấu chấm hoặc phẩy luôn là số lẻ (1,125 là 1.125, không phải 1125) */
function parseFactor(v) {
  const s = String(v ?? '').trim();
  return /^-?\d+[.,]\d+\s*%?$/.test(s) ? parseFloat(s.replace(',', '.')) : parseNum(s);
}

function toast(msg, type = '', ms = 2800) {
  const d = document.createElement('div');
  d.className = type; d.textContent = msg;
  $('#toast').appendChild(d);
  setTimeout(() => d.remove(), ms);
}

function busy(msg) {
  let el = $('#busy');
  if (!msg) { if (el) el.remove(); return; }
  if (!el) { el = document.createElement('div'); el.id = 'busy'; el.className = 'modal-bg'; el.style.alignItems = 'center'; el.innerHTML = '<div class="modal" style="max-width:360px;padding:22px;text-align:center"><div style="font-size:34px">⏳</div><div data-m style="font-weight:600;margin-top:6px"></div></div>'; document.body.appendChild(el); }
  $('[data-m]', el).textContent = msg;
}
const nextFrame = () => new Promise(r => setTimeout(r, 0));

/* ---------------- modal ---------------- */
function modal({ title, body, buttons = [], wide = false, onOpen }) {
  return new Promise(resolve => {
    const bg = document.createElement('div');
    bg.className = 'modal-bg';
    bg.innerHTML = `<div class="modal" style="${wide ? '' : 'max-width:520px'}">
      <div class="mh"><span>${title}</span><button class="btn sm" data-x>✕</button></div>
      <div class="mb"></div><div class="mf"></div></div>`;
    const mb = $('.mb', bg);
    if (typeof body === 'string') mb.innerHTML = body; else mb.appendChild(body);
    const close = v => { bg.remove(); document.removeEventListener('keydown', onKey); resolve(v); };
    buttons.forEach(b => {
      const el = document.createElement('button');
      el.className = 'btn ' + (b.cls || '');
      el.textContent = b.text;
      el.onclick = async () => {
        if (b.validate) { const ok = await b.validate(mb); if (!ok) return; }
        close(b.value !== undefined ? (typeof b.value === 'function' ? b.value(mb) : b.value) : null);
      };
      $('.mf', bg).appendChild(el);
    });
    $('[data-x]', bg).onclick = () => close(null);
    const onKey = e => {
      if ($$('.modal-bg').filter(x => x.id !== 'busy').pop() !== bg) return; // nhiều cửa sổ chồng nhau: phím chỉ tác động cửa sổ trên cùng
      if (e.key === 'Escape') close(null);
      if (e.key === 'Enter' && e.target.tagName === 'INPUT') { const p = $('.mf .pri', bg); if (p) p.click(); }
    };
    document.addEventListener('keydown', onKey);
    document.body.appendChild(bg);
    onOpen && onOpen(mb);
    const f = $('input[autofocus],textarea[autofocus]', mb); if (f) { f.focus(); f.select && f.select(); }
  });
}
const confirmBox = (msg, okText = 'Đồng ý', danger = true) => modal({
  title: 'Xác nhận', body: `<p style="margin:0">${msg}</p>`,
  buttons: [{ text: 'Hủy', value: false }, { text: okText, cls: danger ? 'pri' : 'pri', value: true }]
});
const promptBox = (title, label, def = '') => modal({
  title, body: `<label class="fld">${label}<input type="text" autofocus value="${esc(def)}"></label>`,
  buttons: [{ text: 'Hủy', value: null }, { text: 'Lưu', cls: 'pri', value: mb => $('input', mb).value.trim() || null }]
});

/* ---------------- IndexedDB ---------------- */
const DB = {
  db: null,
  open() {
    return new Promise((res, rej) => {
      const rq = indexedDB.open('gkm-tinh-gia-von', 1);
      rq.onupgradeneeded = () => {
        const db = rq.result;
        if (!db.objectStoreNames.contains('prices')) db.createObjectStore('prices', { keyPath: 'id' });
        if (!db.objectStoreNames.contains('kits')) db.createObjectStore('kits', { keyPath: 'id' });
      };
      rq.onsuccess = () => { this.db = rq.result; res(); };
      rq.onerror = () => rej(rq.error);
    });
  },
  tx(store, mode, fn) {
    return new Promise((res, rej) => {
      const t = this.db.transaction(store, mode);
      const s = t.objectStore(store);
      const r = fn(s);
      t.oncomplete = () => res(r && r.result);
      t.onerror = () => rej(t.error);
      t.onabort = () => rej(t.error || new Error('Giao dịch bị hủy (có thể hết dung lượng)'));
    });
  },
  all(store) { return this.tx(store, 'readonly', s => s.getAll()); },
  put(store, v) { return this.tx(store, 'readwrite', s => s.put(v)); },
  del(store, id) { return this.tx(store, 'readwrite', s => s.delete(id)); },
  clear(store) { return this.tx(store, 'readwrite', s => s.clear()); }
};

/* ---------------- trạng thái ---------------- */
const S = {
  prices: [],        // phiên bảng giá
  kits: [],          // phiên bộ nhựa
  idx: new Map(),    // cache chỉ mục tra cứu theo id phiên
  invoice: null,     // { fileName, lines:[{code,name,qty,manual}] }
  invFilter: 'all',
  kitView: null      // { sessId, kitId }
};

function priceIndex(sessId) {
  if (!sessId) return null;
  if (S.idx.has(sessId)) return S.idx.get(sessId);
  const sess = S.prices.find(p => p.id === sessId);
  if (!sess) return null;
  const exact = new Map(), loose = new Map();
  for (const it of sess.items) {
    const k = normCode(it.code);
    if (!exact.has(k)) exact.set(k, it);
    const l = looseCode(it.code);
    if (l && !loose.has(l)) loose.set(l, it);
  }
  const ix = { exact, loose, sess };
  S.idx.set(sessId, ix);
  return ix;
}
function lookup(ix, code) {
  if (!ix) return null;
  return ix.exact.get(normCode(code)) || ix.loose.get(looseCode(code)) || null;
}
function defaultPriceId(kind = 'inv') {
  const list = S.prices.filter(p => (p.kind || 'inv') === kind);
  const d = LS.get('defPrice.' + kind);
  if (d && list.some(p => p.id === d)) return d;
  return list.length ? list[list.length - 1].id : null;
}

/* ---------------- đọc file Excel/CSV ---------------- */
const FIELDS = {
  code: { label: 'Mã hàng', kw: ['ma hang', 'ma chi tiet', 'ma hang hoa', 'ma sp', 'ma san pham', 'ma phu tung', 'ma pt', 'ma vt', 'ma vat tu', 'part number', 'part no', 'sku', 'ma so', 'ma'] },
  name: { label: 'Tên hàng', kw: ['ten hang', 'ten tieng viet', 'ten hang hoa', 'ten san pham', 'ten sp', 'ten phu tung', 'ten vat tu', 'ten chi tiet', 'dien giai', 'mo ta', 'ten', 'san pham', 'chi tiet'] },
  cost: { label: 'Giá vốn', kw: ['gia von', 'don gia von', 'gia nhap', 'don gia nhap', 'gia goc', 'cost', 'von', 'don gia', 'gia'] },
  sell: { label: 'Giá bán', kw: ['gia ban', 'don gia ban', 'gia ban le', 'gia le', 'gia ban si', 'don gia', 'sale price', 'price'] },
  qty: { label: 'Số lượng', kw: ['so luong', 'sl', 'qty', 'quantity', 's.l', 'so luong ban', 'sl ban'] },
  note: { label: 'Ghi chú', kw: ['ghi chu', 'luu y', 'note', 'chu thich'] },
  share: { label: 'Thay thế / Dùng chung', kw: ['thay the', 'dung chung'] },
  kit: { label: 'Tên bộ / xe', kw: ['ma loai', 'bo nhua', 'ten bo nhua', 'ten bo', 'ten xe', 'dong xe', 'loai xe', 'mau xe', 'model', 'xe', 'bo'] }
};

function scoreHeader(cell, field) {
  const h = strip(cell);
  if (!h) return 0;
  const kws = FIELDS[field].kw;
  let best = 0;
  kws.forEach((k, i) => {
    let sc = 0;
    if (h === k) sc = 200 - i;
    else if (k.length > 3 && h.includes(k)) sc = 100 - i;
    else if (k.length <= 3 && new RegExp('(^|[^a-z])' + k.replace('.', '\\.') + '([^a-z]|$)').test(h) && h.length <= 12) sc = 60 - i;
    if (sc > best) best = sc;
  });
  // tránh nhầm "giá bán" thành giá vốn
  if (field === 'cost' && /ban|le|si|thanh tien|tong/.test(h) && !/von|nhap|goc/.test(h)) best = Math.min(best, 5);
  if (field === 'code' && /ten|gia/.test(h) && !/^ma/.test(h)) best = 0;
  if (field === 'sell' && /von|nhap|goc|giam/.test(h)) best = 0;
  return best;
}

function detectMapping(row, fields) {
  const cand = [];
  row.forEach((cell, c) => fields.forEach(f => { const s = scoreHeader(cell, f); if (s > 0) cand.push({ f, c, s }); }));
  cand.sort((a, b) => b.s - a.s);
  const map = {}, usedC = new Set();
  for (const x of cand) if (map[x.f] == null && !usedC.has(x.c)) { map[x.f] = x.c; usedC.add(x.c); }
  return map;
}
function detectHeaderRow(aoa, fields) {
  let best = -1, bestScore = 0;
  for (let r = 0; r < Math.min(aoa.length, 40); r++) {
    const m = detectMapping(aoa[r] || [], fields);
    const sc = Object.keys(m).length * 10 + (m.code != null ? 5 : 0);
    if (sc > bestScore) { bestScore = sc; best = r; }
  }
  return best; // -1 = không có tiêu đề
}

function sheetToAoa(ws) {
  if (!ws || !ws['!ref']) return { raw: [], txt: [] };
  const rg = XLSX.utils.decode_range(ws['!ref']);
  rg.s.r = 0; rg.s.c = 0;
  const opt = { header: 1, range: rg, blankrows: true, defval: '' };
  const raw = XLSX.utils.sheet_to_json(ws, { ...opt, raw: true });
  const txt = XLSX.utils.sheet_to_json(ws, { ...opt, raw: false });
  // điền ô gộp (merge) để tên bộ nhựa / tên xe không bị trống
  (ws['!merges'] || []).forEach(m => {
    const v = raw[m.s.r] && raw[m.s.r][m.s.c], t = txt[m.s.r] && txt[m.s.r][m.s.c];
    for (let r = m.s.r; r <= m.e.r; r++) for (let c = m.s.c; c <= m.e.c; c++) {
      if (r === m.s.r && c === m.s.c) continue;
      if (raw[r]) { raw[r][c] = v; } if (txt[r]) { txt[r][c] = t; }
    }
  });
  return { raw, txt };
}

async function readWorkbook(file) {
  busy('Đang đọc file ' + file.name + '…'); await nextFrame();
  try { return await readWorkbook0(file); } finally { busy(null); }
}
async function readWorkbook0(file) {
  const buf = await file.arrayBuffer();
  let wb;
  if (/\.(csv|txt)$/i.test(file.name)) {
    let text = new TextDecoder('utf-8').decode(buf);
    if (text.includes('�')) text = new TextDecoder('windows-1258').decode(buf);
    wb = XLSX.read(text, { type: 'string', raw: true }); // giữ nguyên chữ để đọc số kiểu VN (10.000) và mã có số 0 đầu
  } else {
    wb = XLSX.read(buf, { type: 'array', cellDates: false });
  }
  const sheets = wb.SheetNames.map((n, i) => ({ name: n, hidden: !!wb.Workbook?.Sheets?.[i]?.Hidden, ...sheetToAoa(wb.Sheets[n]) })).filter(s => s.raw.length);
  return { buf, sheets, isZip: /\.(xlsx|xlsm)$/i.test(file.name) };
}
function textToSheets(text) {
  const rows = text.replace(/\r/g, '').split('\n');
  while (rows.length && !rows[rows.length - 1].trim()) rows.pop();
  const sep = rows.some(r => r.includes('\t')) ? '\t' : (rows.some(r => r.includes(';')) ? ';' : ',');
  const aoa = rows.map(r => r.split(sep).map(c => c.trim()));
  return [{ name: 'Dữ liệu dán', raw: aoa, txt: aoa }];
}
function cellCode(sh, r, c) {
  if (c == null) return '';
  const t = sh.txt[r] && sh.txt[r][c], v = sh.raw[r] && sh.raw[r][c];
  let s = String(t ?? '').trim();
  if (/^[\d.,]+E\+\d+$/i.test(s) && typeof v === 'number') s = String(v);
  return s;
}
const isTotalRow = v => /^(tong cong|tong tien|tong|cong|total|sum)\s*:?$/.test(strip(v));
const cellTxt = (sh, r, c) => c == null ? '' : String((sh.txt[r] || [])[c] ?? '').trim();
const cellNum = (sh, r, c) => c == null ? null : parseNum((sh.raw[r] || [])[c]);

// các sheet dùng làm hóa đơn được: đang hiện, có cột Mã hàng + Số lượng và có dòng dữ liệu (theo thứ tự trong file)
function invoiceSheets(sheets) {
  const fields = ['code', 'qty', 'name', 'sell'], out = [];
  sheets.forEach((sh, i) => {
    if (sh.hidden) return;
    const hr = detectHeaderRow(sh.raw, fields);
    if (hr < 0) return;
    const m = detectMapping(sh.raw[hr], fields);
    if (m.code == null || m.qty == null) return;
    let n = 0;
    for (let r = hr + 1; r < sh.raw.length; r++) { const c = cellCode(sh, r, m.code); if (c && !isTotalRow(c)) n++; }
    if (n) out.push({ i, name: sh.name, n, qtyCol: cellTxt(sh, hr, m.qty) });
  });
  return out;
}

/* ---------------- hộp thoại chọn cột ---------------- */
/**
 * kind: 'price' | 'invoice' | 'kit'
 * trả về { sheetIdx, headerRow, map, name, perSheet } hoặc null
 */
function mappingDialog({ kind, sheets, fileName, title, auto, sheetIdx }) {
  const fields = { price: ['code', 'name', 'cost', 'sell'], invoice: ['code', 'qty', 'name', 'sell'], kit: ['kit', 'code', 'name', 'qty', 'cost', 'note', 'share'] }[kind];
  const required = { price: ['code', 'cost'], invoice: ['code'], kit: ['code'] }[kind];
  const st = { sheetIdx: 0, headerRow: 0, map: {}, perSheet: false };
  // chọn sheet có nhiều dữ liệu nhất & tiêu đề tốt nhất
  let bestSc = -1;
  sheets.forEach((sh, i) => {
    const hr = detectHeaderRow(sh.raw, fields);
    const sc = (hr >= 0 ? Object.keys(detectMapping(sh.raw[hr], fields)).length * 1000 : 0) + Math.min(sh.raw.length, 999);
    if (sc > bestSc) { bestSc = sc; st.sheetIdx = i; }
  });
  // hóa đơn: sheet được chỉ định, không chọn theo số dòng (sheet đối chiếu thường dài hơn sheet cần tính)
  if (sheetIdx != null) st.sheetIdx = sheetIdx;
  const autoDetect = () => {
    const sh = sheets[st.sheetIdx];
    st.headerRow = detectHeaderRow(sh.raw, fields);
    st.map = st.headerRow >= 0 ? detectMapping(sh.raw[st.headerRow], fields) : {};
    if (st.headerRow < 0) { st.map = kind === 'invoice' ? { code: 0, qty: 1 } : kind === 'price' ? { code: 0, cost: 1 } : { code: 0 }; }
  };
  autoDetect();
  if (kind === 'kit' && sheets.length > 1 && st.map.kit == null) st.perSheet = true;
  // hóa đơn nhận đủ cột thì tính luôn, không hỏi lại
  if (kind === 'invoice' && st.headerRow >= 0 && st.map.code != null && st.map.qty != null) return Promise.resolve({ ...st, name: fileName });
  // tự lấy từ KiotViet: nhận đủ cột Mã hàng + Giá vốn thì lưu luôn, không hỏi
  if (auto && st.headerRow >= 0 && st.map.code != null && st.map.cost != null) return Promise.resolve({ ...st, name: fileName });

  const defName = fileName.replace(/\.[^.]+$/, '');
  const body = document.createElement('div');
  body.innerHTML = `
    <div class="row">
      ${sheets.length > 1 ? `<label class="fld">Sheet<select data-sheet>${sheets.map((s, i) => `<option value="${i}">${esc(s.name)} (${s.raw.length} dòng)</option>`).join('')}</select></label>` : ''}
      <label class="fld">Dòng tiêu đề (0 = không có)<input type="number" min="0" data-hr style="width:110px"></label>
      ${kind !== 'invoice' ? `<label class="fld grow">Tên phiên lưu<input type="text" data-name value="${esc(defName)}"></label>` : ''}
    </div>
    ${kind === 'kit' && sheets.length > 1 ? `<label class="row small" style="margin-top:10px;gap:6px"><input type="checkbox" data-per> Mỗi sheet là một bộ nhựa (tên bộ = tên sheet), lấy tất cả ${sheets.length} sheet</label>` : ''}
    <div class="mapgrid" data-maps></div>
    <div class="small muted" data-info style="margin-bottom:6px"></div>
    <div class="tblwrap" style="max-height:42vh"><table data-prev></table></div>`;
  const shSel = $('[data-sheet]', body), hrIn = $('[data-hr]', body), per = $('[data-per]', body);

  const render = () => {
    const sh = sheets[st.sheetIdx];
    if (shSel) shSel.value = st.sheetIdx;
    hrIn.value = st.headerRow + 1;
    if (per) per.checked = st.perSheet;
    const hdr = st.headerRow >= 0 ? (sh.txt[st.headerRow] || []) : [];
    const ncol = Math.max(...sh.raw.slice(0, 60).map(r => r.length), hdr.length, 1);
    const opts = ['<option value="">— không có —</option>'];
    for (let c = 0; c < ncol; c++) opts.push(`<option value="${c}">${colName(c)}${hdr[c] ? ': ' + esc(String(hdr[c]).slice(0, 30)) : ''}</option>`);
    $('[data-maps]', body).innerHTML = fields.map(f => {
      if (f === 'kit' && st.perSheet) return '';
      const hint = f === 'cost' && kind === 'kit' ? ' <span class="muted">(bỏ trống = tra theo bảng giá)</span>' : '';
      return `<label class="fld">${FIELDS[f].label}${required.includes(f) ? ' <span class="req">*</span>' : ''}${hint}<select data-f="${f}">${opts.join('')}</select></label>`;
    }).join('');
    fields.forEach(f => { const s = $(`[data-f="${f}"]`, body); if (s) s.value = st.map[f] ?? ''; });
    $$('[data-f]', body).forEach(s => s.onchange = () => { st.map[s.dataset.f] = s.value === '' ? null : +s.value; render(); });
    // xem trước
    const show = fields.filter(f => st.map[f] != null && !(f === 'kit' && st.perSheet));
    const rows = [];
    for (let r = st.headerRow + 1; r < sh.raw.length && rows.length < 8; r++) {
      if (!cellCode(sh, r, st.map.code)) continue;
      rows.push(r);
    }
    let total = 0;
    for (let r = st.headerRow + 1; r < sh.raw.length; r++) if (cellCode(sh, r, st.map.code)) total++;
    $('[data-prev]', body).innerHTML = `<thead><tr><th>Dòng</th>${show.map(f => `<th class="${['cost', 'qty', 'sell'].includes(f) ? 'n' : ''}">${FIELDS[f].label}</th>`).join('')}</tr></thead><tbody>${rows.map(r => `<tr><td class="muted">${r + 1}</td>${show.map(f => {
      if (f === 'cost' || f === 'qty' || f === 'sell') { const n = cellNum(sh, r, st.map[f]); return `<td class="n">${n == null ? (f === 'sell' ? '—' : '<span class="tag bad">trống</span>') : (f === 'qty' ? fmtQ(n) : fmt(n))}</td>`; }
      return `<td class="${f === 'code' ? 'code' : ''}">${esc(f === 'code' ? cellCode(sh, r, st.map[f]) : cellTxt(sh, r, st.map[f]))}</td>`;
    }).join('')}</tr>`).join('') || `<tr><td class="empty" colspan="9">Không thấy dòng dữ liệu nào: hãy chọn lại cột Mã hàng hoặc dòng tiêu đề.</td></tr>`}</tbody>`;
    $('[data-info]', body).textContent = `Tìm thấy ${total.toLocaleString('vi-VN')} dòng có mã hàng${st.perSheet ? ' (sheet đang xem)' : ''}. Xem trước 8 dòng đầu:`;
  };
  if (shSel) shSel.onchange = () => { st.sheetIdx = +shSel.value; autoDetect(); render(); };
  hrIn.onchange = () => {
    st.headerRow = Math.max(0, +hrIn.value || 0) - 1;
    const sh = sheets[st.sheetIdx];
    if (st.headerRow >= 0) { const m = detectMapping(sh.raw[st.headerRow] || [], fields); if (m.code != null) st.map = m; }
    render();
  };
  if (per) per.onchange = () => { st.perSheet = per.checked; render(); };
  render();

  return modal({
    title: title, body, wide: true,
    buttons: [
      { text: 'Hủy', value: null },
      {
        text: kind === 'invoice' ? 'Tính giá vốn' : 'Lưu phiên', cls: 'pri',
        validate: () => {
          const miss = required.filter(f => st.map[f] == null);
          if (miss.length) { toast('Chưa chọn cột: ' + miss.map(f => FIELDS[f].label).join(', '), 'bad'); return false; }
          return true;
        },
        value: () => ({ ...st, name: ($('[data-name]', body)?.value || defName).trim() || defName })
      }
    ]
  });
}

/* ---------------- ảnh trong Excel ---------------- */
const attr = (tag, n) => { const m = tag.match(new RegExp('\\b' + n.replace(':', '\\:') + '="([^"]*)"')); return m ? m[1] : null; };
function resolvePath(baseDir, target) {
  if (target.startsWith('/')) return target.slice(1);
  const parts = (baseDir + target).split('/'), out = [];
  for (const p of parts) { if (p === '..') out.pop(); else if (p && p !== '.') out.push(p); }
  return out.join('/');
}
const dirOf = p => p.slice(0, p.lastIndexOf('/') + 1);
const relsOf = p => dirOf(p) + '_rels/' + p.slice(p.lastIndexOf('/') + 1) + '.rels';
function parseRels(xml, baseDir) {
  const m = {};
  if (!xml) return m;
  for (const t of xml.match(/<Relationship\b[^>]*>/g) || []) m[attr(t, 'Id')] = resolvePath(baseDir, attr(t, 'Target'));
  return m;
}
/** Trả về { [tên sheet]: [{row, col, path}] } — gồm ảnh nổi (drawing) và ảnh trong ô (Place in cell) */
async function extractImages(buf) {
  if (typeof JSZip === 'undefined') return { zip: null, bySheet: {} };
  let zip;
  try { zip = await JSZip.loadAsync(buf); } catch { return { zip: null, bySheet: {} }; }
  const read = p => zip.file(p) ? zip.file(p).async('string') : Promise.resolve(null);
  const wbXml = await read('xl/workbook.xml');
  if (!wbXml) return { zip, bySheet: {} };
  const wbRels = parseRels(await read('xl/_rels/workbook.xml.rels'), 'xl/');

  // ảnh trong ô (Excel 365 "Place in cell")
  let richImgs = [];
  try {
    const rvRel = await read('xl/richData/richValueRel.xml');
    if (rvRel) {
      const relMap = parseRels(await read('xl/richData/_rels/richValueRel.xml.rels'), 'xl/richData/');
      const relList = (rvRel.match(/<rel\b[^>]*>/g) || []).map(t => relMap[attr(t, 'r:id')]);
      const structXml = await read('xl/richData/rdrichvaluestructure.xml') || '';
      const structs = (structXml.match(/<s\b[\s\S]*?<\/s>/g) || []).map(s => (s.match(/<k\b[^>]*>/g) || []).map(k => attr(k, 'n')));
      const rvXml = await read('xl/richData/rdrichvalue.xml') || '';
      const rvs = (rvXml.match(/<rv\b[\s\S]*?<\/rv>/g) || []).map(rv => {
        const s = +(attr(rv.match(/<rv\b[^>]*>/)[0], 's') || 0);
        const vals = [...rv.matchAll(/<v\b[^>]*>([^<]*)<\/v>/g)].map(m => m[1]);
        const keys = structs[s] || [];
        let ki = keys.indexOf('_rvRel:LocalImageIdentifier'); if (ki < 0) ki = 0;
        return relList[+vals[ki]] || null;
      });
      // vm -> rv qua metadata.xml
      const meta = await read('xl/metadata.xml');
      let vmToRv = null;
      if (meta) {
        const fm = (meta.match(/<futureMetadata\b[^>]*name="XLRICHVALUE"[\s\S]*?<\/futureMetadata>/) || [''])[0];
        const fmList = (fm.match(/<bk>[\s\S]*?<\/bk>/g) || []).map(b => { const m = b.match(/rvb\b[^>]*\bi="(\d+)"/); return m ? +m[1] : null; });
        const vmBlock = (meta.match(/<valueMetadata\b[\s\S]*?<\/valueMetadata>/) || [''])[0];
        vmToRv = (vmBlock.match(/<bk>[\s\S]*?<\/bk>/g) || []).map(b => { const m = b.match(/<rc\b[^>]*\bv="(\d+)"/); return m ? fmList[+m[1]] : null; });
      }
      richImgs = { rvs, vmToRv };
    }
  } catch (e) { console.warn('richData', e); }

  const bySheet = {};
  for (const t of wbXml.match(/<sheet\b[^>]*>/g) || []) {
    const name = attr(t, 'name').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'");
    const path = wbRels[attr(t, 'r:id')];
    if (!path) continue;
    const xml = await read(path);
    if (!xml) continue;
    const list = [];
    const sRels = parseRels(await read(relsOf(path)), dirOf(path));
    const dm = xml.match(/<drawing\b[^>]*r:id="([^"]+)"/);
    if (dm && sRels[dm[1]]) {
      const dPath = sRels[dm[1]];
      const dXml = await read(dPath);
      const dRels = parseRels(await read(relsOf(dPath)), dirOf(dPath));
      if (dXml) for (const a of dXml.match(/<(\w+:)?(twoCellAnchor|oneCellAnchor)\b[\s\S]*?<\/(\w+:)?(twoCellAnchor|oneCellAnchor)>/g) || []) {
        const from = a.match(/<(?:\w+:)?from>[\s\S]*?<(?:\w+:)?col>(\d+)<\/(?:\w+:)?col>[\s\S]*?<(?:\w+:)?row>(\d+)<\/(?:\w+:)?row>/);
        const to = a.match(/<(?:\w+:)?to>[\s\S]*?<(?:\w+:)?row>(\d+)<\/(?:\w+:)?row>/);
        const emb = a.match(/r:embed="([^"]+)"/);
        if (from && emb && dRels[emb[1]]) list.push({ row: +from[2], rowEnd: to ? +to[1] : +from[2], col: +from[1], path: dRels[emb[1]] });
      }
    }
    if (richImgs.rvs) {
      for (const m of xml.matchAll(/<c\b[^>]*\bvm="(\d+)"[^>]*>/g)) {
        const ref = attr(m[0], 'r'); if (!ref) continue;
        const vm = +m[1];
        const rvi = richImgs.vmToRv && richImgs.vmToRv[vm - 1] != null ? richImgs.vmToRv[vm - 1] : vm - 1;
        const p = richImgs.rvs[rvi];
        if (p) { const rc = XLSX.utils.decode_cell(ref); list.push({ row: rc.r, rowEnd: rc.r, col: rc.c, path: p }); }
      }
    }
    if (list.length) bySheet[name] = list.sort((a, b) => a.row - b.row || a.col - b.col);
  }
  return { zip, bySheet };
}
async function compressImage(blob, max = 800) {
  try {
    const bmp = await createImageBitmap(blob);
    const sc = Math.min(1, max / Math.max(bmp.width, bmp.height));
    const w = Math.round(bmp.width * sc), h = Math.round(bmp.height * sc);
    const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
    const ctx = cv.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h); ctx.drawImage(bmp, 0, 0, w, h);
    return await new Promise(r => cv.toBlob(r, 'image/jpeg', 0.8));
  } catch { return null; }
}
/** Chép riêng ảnh xe đang xem vào bộ nhớ (để dán Zalo gửi khách); không chép được thì tải về */
async function copyKitPhoto() {
  const ck = curKit(); const img = ck && (ck.k.images[kdImgIdx] || ck.k.images[0]);
  if (!img) return toast('Bộ nhựa này không có ảnh xe', 'bad');
  let png = null;
  try {
    const bmp = await createImageBitmap(img), cv = document.createElement('canvas'); cv.width = bmp.width; cv.height = bmp.height;
    const ctx = cv.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, cv.width, cv.height); ctx.drawImage(bmp, 0, 0);
    png = await new Promise(r => cv.toBlob(r, 'image/png'));
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': png })]);
    toast('Đã chép ảnh xe. Mở Zalo, bấm vào ô chat rồi nhấn Ctrl+V.', 'ok', 4500);
  } catch (e) {
    console.warn(e);
    const a = document.createElement('a'); a.href = URL.createObjectURL(png || img);
    a.download = 'AnhXe_' + strip(ck.k.name).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) + (png ? '.png' : '.jpg');
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60000);
    toast('Máy không cho chép ảnh tự động nên đã tải ảnh về, gửi file đó qua Zalo.', 'bad', 5000);
  }
}
const urlCache = new WeakMap();
function blobUrl(b) { if (!b) return ''; let u = urlCache.get(b); if (!u) { u = URL.createObjectURL(b); urlCache.set(b, u); } return u; }

/* ---------------- tính giá bán ---------------- */
const OPS = { '+': (a, b) => a + b, '-': (a, b) => a - b, '*': (a, b) => a * b, '/': (a, b) => b ? a / b : NaN, '%': (a, b) => a * (1 + b / 100) };
const OP_LABEL = { '+': '+', '-': '−', '*': '×', '/': '÷', '%': '+%' };
// v2.5: mặc định phép nhân, bỏ làm tròn (đưa cấu hình cũ về phép × một lần)
if (!LS.get('sellV25')) { for (const c of ['inv', 'kit']) { const o = LS.get('sell.' + c); if (o) LS.set('sell.' + c, { op: '*', val: o.op === '*' ? o.val : '' }); } LS.set('sellV25', 1); }
function sellCfg(ctx) {
  if (staffLocked()) return { op: '*', val: staffCfg().k || '1,3' };
  const c = LS.get('sell.' + ctx, { op: '*', val: '' }); return OPS[c.op] ? c : { ...c, op: '*' };
}
function sellPrice(cost, cfg) {
  const v = ['*', '/', '%'].includes(cfg.op) ? parseFactor(cfg.val) : parseNum(cfg.val);
  if (cost == null || v == null) return null;
  return OPS[cfg.op](cost, v);
}
/** Vẽ ô tính giá bán; onChange gọi lại khi đổi cấu hình */
function renderSell(el, ctx, cost, onChange) {
  const cfg = sellCfg(ctx);
  const res = sellPrice(cost, cfg);
  const diff = res != null && cost != null ? res - cost : null;
  el.innerHTML = `
    <h2>💰 Tính giá bán</h2>
    <div class="formula">
      <span>Giá vốn <b>${fmt(cost)}</b></span>
      <button class="opcur" data-opt title="Bấm để đổi phép tính (mặc định là nhân)">${OP_LABEL[cfg.op]}</button>
      <div class="ops hide" data-ops>${Object.keys(OPS).map(o => `<button data-op="${o}" class="${cfg.op === o ? 'on' : ''}" title="${o === '%' ? 'Cộng thêm phần trăm' : ''}">${OP_LABEL[o]}</button>`).join('')}</div>
      <input type="text" inputmode="decimal" data-val value="${esc(cfg.val)}" placeholder="${cfg.op === '%' ? 'vd 20' : cfg.op === '*' ? 'vd 1,3' : 'nhập số'}" style="width:140px;font-size:16px;font-weight:700">
      <span>=</span>
      <span class="res" data-res>${res == null ? '…' : fmt(res)}</span>
    </div>
    <div class="row small muted" style="margin-top:8px">
      <span data-diff>${diff != null ? `Chênh lệch so với giá vốn: <b style="color:${diff >= 0 ? 'var(--ok)' : 'var(--bad)'}">${diff >= 0 ? '+' : ''}${fmt(diff)}</b>${cost ? ` (${(diff / cost * 100).toLocaleString('vi-VN', { maximumFractionDigits: 1 })}%)` : ''}` : ''}</span>
    </div>`;
  const save = (patch, redraw) => { LS.set('sell.' + ctx, { ...sellCfg(ctx), ...patch }); onChange && onChange(); if (redraw) renderSell(el, ctx, cost, onChange); };
  $$('[data-op]', el).forEach(b => b.onclick = () => save({ op: b.dataset.op }, true));
  $('[data-opt]', el).onclick = () => $('[data-ops]', el).classList.toggle('hide');
  const inp = $('[data-val]', el);
  inp.oninput = () => {
    LS.set('sell.' + ctx, { ...sellCfg(ctx), val: inp.value });
    const c = sellCfg(ctx), r = sellPrice(cost, c);
    $('[data-res]', el).textContent = r == null ? '…' : fmt(r);
    const d = r != null && cost != null ? r - cost : null;
    $('[data-diff]', el).innerHTML = d != null ? `Chênh lệch so với giá vốn: <b style="color:${d >= 0 ? 'var(--ok)' : 'var(--bad)'}">${d >= 0 ? '+' : ''}${fmt(d)}</b>${cost ? ` (${(d / cost * 100).toLocaleString('vi-VN', { maximumFractionDigits: 1 })}%)` : ''}` : '';
    onChange && onChange();
  };
}

/* ---------------- chọn file chung ---------------- */
function pickFile(accept) {
  return new Promise(res => {
    const inp = $('#filePick');
    inp.accept = accept || '.xlsx,.xls,.xlsm,.csv,.txt,.ods';
    inp.value = '';
    inp.onchange = () => res(inp.files[0] || null);
    inp.click();
  });
}
function setupDrop(el, onFile) {
  el.onclick = async () => { const f = await pickFile(); if (f) onFile(f); };
  el.ondragover = e => { e.preventDefault(); el.classList.add('over'); };
  el.ondragleave = () => el.classList.remove('over');
  el.ondrop = e => { e.preventDefault(); el.classList.remove('over'); const f = e.dataTransfer.files[0]; if (f) onFile(f); };
}

/* ================= BẢNG GIÁ VỐN ================= */
const KIND_LABEL = { inv: 'hóa đơn (hàng đang bán)', kit: 'bộ nhựa' };
const sessKind = p => p.kind || 'inv';
async function importPrices(file, replaceId, kind = 'inv', opt = {}) {
  let wb = opt.wb;
  if (!wb) try { wb = await readWorkbook(file); } catch (e) { console.error(e); return toast('Không đọc được file: ' + file.name, 'bad'); }
  if (!wb.sheets.length) return toast('File không có dữ liệu', 'bad');
  const old = replaceId ? S.prices.find(p => p.id === replaceId) : null;
  if (old) kind = sessKind(old);
  const r = await mappingDialog({ kind: 'price', sheets: wb.sheets, fileName: old ? old.name + '.x' : file.name, title: old ? `Cập nhật phiên “${esc(old.name)}”` : `Nhập bảng giá vốn ${KIND_LABEL[kind]}`, auto: opt.auto });
  if (!r) return;
  if (opt.auto) r.name = old ? old.name : 'KiotViet';
  const sh = wb.sheets[r.sheetIdx];
  const items = []; let noCost = 0;
  for (let i = r.headerRow + 1; i < sh.raw.length; i++) {
    const code = cellCode(sh, i, r.map.code);
    if (!code) continue;
    const cost = cellNum(sh, i, r.map.cost);
    if (cost == null) noCost++;
    items.push({ code, name: cellTxt(sh, i, r.map.name), cost, sell: cellNum(sh, i, r.map.sell) });
  }
  if (!items.length) return toast('Không có dòng nào có mã hàng', 'bad');
  const sess = old ? { ...old, name: r.name, fileName: file.name, items, updatedAt: Date.now() }
    : { id: uid(), kind, name: r.name, fileName: file.name, createdAt: Date.now(), items };
  try { await DB.put('prices', sess); } catch (e) { return toast('Lỗi lưu: ' + e.message, 'bad'); }
  S.idx.delete(sess.id);
  if (old) S.prices[S.prices.indexOf(old)] = sess; else S.prices.push(sess);
  if (!old && !S.prices.some(p => p.id === LS.get('defPrice.' + kind))) LS.set('defPrice.' + kind, sess.id);
  if (!old && kind === 'kit' && !S.prices.some(p => p.id === LS.get('kitPrice'))) LS.set('kitPrice', sess.id);
  if (!opt.auto) toast(`Đã lưu ${items.length.toLocaleString('vi-VN')} sản phẩm vào phiên “${sess.name}”${noCost ? ` (${noCost} dòng không có giá)` : ''}`, 'ok', 4000);
  refreshAll();
  return items.length;
}

function renderPriceList(kind, el) {
  const def = defaultPriceId(kind);
  const list = S.prices.filter(p => sessKind(p) === kind);
  if (!list.length) {
    el.innerHTML = `<div class="empty" style="grid-column:1/-1"><div class="ic">📦</div>Chưa có bảng giá vốn ${KIND_LABEL[kind]}.</div>`;
    return;
  }
  el.innerHTML = [...list].reverse().map(p => `
    <div class="sesscard ${p.id === def ? 'def' : ''}" data-id="${p.id}">
      <div class="row"><span class="t grow">${esc(p.name)}</span>${p.id === def ? '<span class="tag info">Mặc định</span>' : ''}</div>
      <div class="small muted">${p.items.length.toLocaleString('vi-VN')} sản phẩm · ${esc(p.fileName || '')}</div>
      <div class="small muted">${p.updatedAt ? 'Cập nhật ' + fmtDate(p.updatedAt) : 'Nhập ' + fmtDate(p.createdAt)}</div>
      <div class="row" style="gap:6px;margin-top:4px">
        ${p.id !== def ? '<button class="btn sm" data-a="def">⭐ Đặt mặc định</button>' : ''}
        <button class="btn sm" data-a="upd" title="Thay dữ liệu bằng file mới, giữ tên phiên">🔄 Cập nhật</button>
        <button class="btn sm" data-a="ren" title="Đổi tên">✏️</button>
        <button class="btn sm bad" data-a="del" title="Xóa">🗑️</button>
      </div>
    </div>`).join('');
  $$('[data-a]', el).forEach(b => b.onclick = async () => {
    const id = b.closest('[data-id]').dataset.id, p = S.prices.find(x => x.id === id);
    const a = b.dataset.a;
    if (a === 'def') { LS.set('defPrice.' + kind, id); if (kind === 'kit') LS.set('kitPrice', id); refreshAll(); }
    if (a === 'upd') { const f = await pickFile(); if (f) importPrices(f, id, kind); }
    if (a === 'ren') { const n = await promptBox('Đổi tên phiên', 'Tên mới', p.name); if (n) { p.name = n; await DB.put('prices', p); refreshAll(); } }
    if (a === 'mv') {
      const to = kind === 'inv' ? 'kit' : 'inv';
      if (await confirmBox(`Chuyển phiên “<b>${esc(p.name)}</b>” sang nhóm bảng giá vốn <b>${KIND_LABEL[to]}</b>?`, 'Chuyển', false)) {
        p.kind = to; await DB.put('prices', p);
        if (!S.prices.some(x => x.id === LS.get('defPrice.' + to) && sessKind(x) === to)) LS.set('defPrice.' + to, id);
        refreshAll();
      }
    }
    if (a === 'del') {
      if (await confirmBox(`Xóa phiên bảng giá “<b>${esc(p.name)}</b>” (${p.items.length} sản phẩm)?`, 'Xóa')) {
        await DB.del('prices', id); S.prices = S.prices.filter(x => x.id !== id); S.idx.delete(id);
        toast('Đã xóa phiên'); refreshAll();
      }
    }
  });
}
function renderPrices() {}

/* ================= THÊM / BỚT SẢN PHẨM (dùng chung) ================= */
/** So sánh danh sách hiện tại với bản gốc: trả về thêm / bớt / đổi số lượng */
function diffLines(orig, cur) {
  cur = cur.filter(c => !c.off); // mã đã gạt bỏ (bộ nhựa) tính như đã bớt
  const om = new Map((orig || []).map(o => [o.id, o]));
  const ids = new Set(cur.map(c => c.id));
  const added = [], removed = [], changed = [], recoded = [];
  cur.forEach(c => {
    const o = om.get(c.id);
    if (!o) { added.push(c); return; }
    if (normCode(o.code) !== normCode(c.code)) recoded.push({ c, o });
    if (+o.qty !== +c.qty) changed.push({ c, o });
  });
  (orig || []).forEach(o => { if (!ids.has(o.id)) removed.push(o); });
  return { added, removed, changed, recoded, any: added.length + removed.length + changed.length + recoded.length > 0 };
}
function noticeHtml(d, what) {
  if (!d.any) return '';
  const li = [];
  if (d.added.length) li.push(`<li><b>Thêm ${d.added.length} món:</b> ${d.added.map(x => `<span class="code">${esc(x.code)}</span> (SL ${fmtQ(x.qty)})`).join(', ')}</li>`);
  if (d.removed.length) li.push(`<li><b>Bớt ${d.removed.length} món:</b> ${d.removed.map(x => `<span class="code">${esc(x.code)}</span> (SL ${fmtQ(x.qty)})`).join(', ')}</li>`);
  if (d.recoded.length) li.push(`<li><b>Đổi mã thay thế ${d.recoded.length} món:</b> ${d.recoded.map(x => `<span class="code">${esc(x.o.code)}</span> → <span class="code">${esc(x.c.code)}</span>`).join(', ')}</li>`);
  if (d.changed.length) li.push(`<li><b>Đổi số lượng ${d.changed.length} món:</b> ${d.changed.map(x => `<span class="code">${esc(x.c.code)}</span> ${fmtQ(x.o.qty)} → ${fmtQ(x.c.qty)}`).join(', ')}</li>`);
  return `<div class="notice">⚠️ <b>${what} đã được chỉnh sửa (thêm / bớt / đổi) so với bản gốc.</b><ul>${li.join('')}</ul></div>`;
}
function noticeText(d, what) {
  if (!d.any) return [];
  const out = [`LƯU Ý: ${what} đã được thêm / bớt sản phẩm so với bản gốc`];
  if (d.added.length) out.push('Thêm: ' + d.added.map(x => `${x.code} (SL ${x.qty})`).join(', '));
  if (d.removed.length) out.push('Bớt: ' + d.removed.map(x => `${x.code} (SL ${x.qty})`).join(', '));
  if (d.recoded.length) out.push('Đổi mã: ' + d.recoded.map(x => `${x.o.code} → ${x.c.code}`).join(', '));
  if (d.changed.length) out.push('Đổi SL: ' + d.changed.map(x => `${x.c.code} ${x.o.qty} → ${x.c.qty}`).join(', '));
  return out;
}
/** Tìm trong các bảng giá theo mã hoặc tên (không dấu), trả về tối đa `max` món, mã trùng chỉ lấy 1 */
function searchItems(sessIds, q, max = 8) {
  const qc = looseCode(q), m = makeMatcher(q), out = [], seen = new Set();
  if (!m) return out;
  for (const id of sessIds) {
    const ix = priceIndex(id); if (!ix) continue;
    // ưu tiên mã bắt đầu bằng chữ gõ vào, sau đó mới tới mã/tên có chứa
    for (const pass of [0, 1]) {
      for (const it of ix.sess.items) {
        const lc = looseCode(it.code);
        const hit = pass === 0 ? (qc && lc.startsWith(qc)) : m(it.name, [it.code]);
        if (hit && !seen.has(lc)) { seen.add(lc); out.push(it); if (out.length >= max) return out; }
      }
    }
  }
  return out;
}
/** Danh sách gợi ý thả xuống dưới một ô nhập */
function attachSuggest(input, searchFn, onPick) {
  const box = document.createElement('div');
  box.className = 'suggest hide';
  input.parentNode.style.position = 'relative';
  input.after(box);
  let items = [], hi = -1, t;
  const close = () => { box.classList.add('hide'); hi = -1; };
  const draw = () => {
    box.innerHTML = items.map((it, i) => `<div data-i="${i}" class="${i === hi ? 'on' : ''}"><span class="code">${esc(it.code)}</span> <span>${esc(it.name || '')}</span>${it.cost != null ? `<span class="muted"> · vốn ${fmt(it.cost)}</span>` : ''}</div>`).join('');
    box.classList.toggle('hide', !items.length);
    box.style.left = input.offsetLeft + 'px'; box.style.top = (input.offsetTop + input.offsetHeight + 2) + 'px';
    $$('div[data-i]', box).forEach(d => d.onmousedown = e => { e.preventDefault(); onPick(items[+d.dataset.i]); close(); });
  };
  input.addEventListener('input', () => { clearTimeout(t); t = setTimeout(() => { items = input.value.trim() ? searchFn(input.value.trim()) : []; hi = -1; draw(); }, 120); });
  input.addEventListener('blur', () => setTimeout(close, 150));
  input.addEventListener('keydown', e => {
    if (box.classList.contains('hide')) return;
    if (e.key === 'ArrowDown') { hi = Math.min(items.length - 1, hi + 1); draw(); e.preventDefault(); }
    else if (e.key === 'ArrowUp') { hi = Math.max(0, hi - 1); draw(); e.preventDefault(); }
    else if (e.key === 'Enter' && items.length) { onPick(items[hi >= 0 ? hi : 0]); close(); e.preventDefault(); e.stopImmediatePropagation(); }
    else if (e.key === 'Escape') { close(); e.stopPropagation(); }
  });
}
/** Ô thêm sản phẩm: gõ mã/tên → gợi ý → Thêm */
function renderAddRow(el, lookupFn, onAdd, searchFn) {
  el.innerHTML = `<div class="addrow">
    <b>➕ Thêm sản phẩm</b>
    <input type="text" data-code placeholder="Gõ mã hoặc tên hàng…" style="width:220px" autocomplete="off">
    <input type="text" inputmode="decimal" data-qty value="1" style="width:70px" title="Số lượng">
    <button class="btn sm pri" data-add>Thêm</button>
    <span class="small muted" data-hint></span></div>`;
  const code = $('[data-code]', el), qty = $('[data-qty]', el), hint = $('[data-hint]', el);
  code.oninput = () => {
    const v = code.value.trim();
    if (!v) { hint.textContent = ''; return; }
    const it = lookupFn(v);
    hint.innerHTML = it ? `✓ ${esc(it.name || '')}${it.cost != null ? ' · giá vốn ' + fmt(it.cost) : ''}` : '<span style="color:var(--bad)">Không có trong bảng giá (vẫn thêm được)</span>';
  };
  const go = () => {
    const c = code.value.trim(); if (!c) { code.focus(); return; }
    const q = parseNum(qty.value); if (!q) return toast('Số lượng không hợp lệ', 'bad');
    onAdd(c, q); code.value = ''; qty.value = '1'; hint.textContent = ''; code.focus();
  };
  $('[data-add]', el).onclick = go;
  if (searchFn) attachSuggest(code, searchFn, it => { code.value = it.code; code.oninput(); qty.focus(); qty.select(); });
  code.addEventListener('keydown', e => { if (e.key === 'Enter') go(); });
  qty.onkeydown = e => { if (e.key === 'Enter') go(); };
}

/* ================= HÓA ĐƠN ================= */
function saveInvoice() { try { sessionStorage.setItem('gkm.invoice', JSON.stringify(S.invoice)); } catch { } }
async function loadInvoice(sheets, fileName, sheetIdx) {
  const list = invoiceSheets(sheets);
  if (sheetIdx == null && list.length) sheetIdx = list[0].i; // file nhiều sheet: lấy sheet đầu tiên dùng được
  const r = await mappingDialog({ kind: 'invoice', sheets, fileName, title: 'Chọn cột của hóa đơn', sheetIdx });
  if (!r) return;
  const sh = sheets[r.sheetIdx];
  const lines = [];
  for (let i = r.headerRow + 1; i < sh.raw.length; i++) {
    const code = cellCode(sh, i, r.map.code);
    if (!code) continue;
    if (isTotalRow(code)) continue;
    let qty = r.map.qty != null ? cellNum(sh, i, r.map.qty) : 1;
    if (qty == null) qty = 1;
    lines.push({ id: uid(), code, name: cellTxt(sh, i, r.map.name), qty, sell: cellNum(sh, i, r.map.sell), manual: null });
  }
  if (!lines.length) return toast('Không có dòng nào có mã hàng', 'bad');
  S.invoice = { fileName, lines, orig: lines.map(l => ({ id: l.id, code: l.code, qty: l.qty })), origFull: JSON.parse(JSON.stringify(lines)), sheetName: sheets.length > 1 ? sh.name : null };
  S.invSrc = list.length > 1 ? { inv: S.invoice, sheets, list, cur: r.sheetIdx } : null; // chỉ giữ trong bộ nhớ, tải lại trang thì mất
  S.invFilter = 'all';
  $('#invSearch').value = '';
  saveInvoice();
  renderInvoice();
  toast(`Đã đọc ${lines.length} dòng hóa đơn${S.invoice.sheetName ? ` từ sheet “${S.invoice.sheetName}”` : ''}`, 'ok');
}
function computeInvoice() {
  const ix = priceIndex(defaultPriceId('inv'));
  let total = 0, qty = 0, miss = 0, sellTotal = 0, sellMiss = 0, profitSell = 0, profitSkip = 0;
  const profitAcc = { v: 0 };
  const rows = S.invoice.lines.map((l, i) => {
    const it = lookup(ix, l.code);
    let cost = it ? it.cost : null, status = it ? (it.cost == null ? 'nocost' : 'ok') : 'miss';
    if (cost == null && l.manual != null) { cost = l.manual; status = 'manual'; }
    if (status === 'miss' || status === 'nocost') miss++;
    const amount = cost != null ? cost * l.qty : null;
    if (amount != null) total += amount;
    const sell = l.sell != null ? l.sell : (it && it.sell != null ? it.sell : null);
    const sellFrom = l.sell != null ? 'file' : (sell != null ? 'table' : null);
    const sellAmt = sell != null ? sell * l.qty : null;
    if (sellAmt != null) sellTotal += sellAmt; else sellMiss++;
    const profit = sellAmt != null && amount != null ? sellAmt - amount : null;
    if (profit != null) { profitAcc.v += profit; profitSell += sellAmt; } else profitSkip++;
    qty += l.qty;
    const stock = (it ? stockOf(it.code) : null) ?? stockOf(l.code); // mã khớp gần đúng thì lấy tồn theo mã trong KiotViet
    return { i, l, it, stock, cost, amount, status, sell, sellFrom, sellAmt, profit, name: l.name || (it && it.name) || '' };
  });
  return { rows, total, qty, miss, sellTotal, sellMiss, profit: profitAcc.v, profitSell, profitSkip };
}
const pct = (a, b) => b ? (a / b * 100).toLocaleString('vi-VN', { maximumFractionDigits: 1 }) + '%' : '';
function renderInvSheet() {
  const el = $('#invSheet'), inv = S.invoice, src = S.invSrc && S.invSrc.inv === inv ? S.invSrc : null;
  el.classList.toggle('hide', !(inv && inv.sheetName));
  if (!inv || !inv.sheetName) return;
  if (!src) { el.innerHTML = `📑 Đang tính theo sheet <b>${esc(inv.sheetName)}</b>`; return; }
  el.innerHTML = `<label class="row" style="gap:8px">📑 File có ${src.list.length} sheet tính được. Đang tính theo sheet: <select>${src.list.map(x => `<option value="${x.i}">${esc(x.name)} (${x.n.toLocaleString('vi-VN')} mã, cột “${esc(x.qtyCol)}”)</option>`).join('')}</select></label>`;
  const sel = $('select', el);
  sel.value = src.cur;
  sel.onchange = async () => {
    const to = +sel.value;
    if (diffLines(inv.orig, inv.lines).any && !await confirmBox('Đổi sheet sẽ bỏ các chỉnh sửa vừa làm trên hóa đơn này.', 'Đổi sheet')) { sel.value = src.cur; return; }
    loadInvoice(src.sheets, inv.fileName, to);
  };
}
function renderInvoice() {
  renderInvSheet();
  const has = !!S.invoice;
  $('#invResult').classList.toggle('hide', !has);
  $('#invClear').classList.toggle('hide', !has);
  $('#invFileName').textContent = has ? '📄 ' + S.invoice.fileName : '';
  if (!has) return;
  if (!S.invoice.orig) { S.invoice.lines.forEach(l => l.id = l.id || uid()); S.invoice.orig = S.invoice.lines.map(l => ({ id: l.id, code: l.code, qty: l.qty })); }
  // đơn tự tạo: không có bản gốc để so, không báo "đã chỉnh sửa"
  if (S.invoice.manual) { S.invoice.orig = S.invoice.lines.map(l => ({ id: l.id, code: l.code, qty: l.qty })); S.invoice.origFull = JSON.parse(JSON.stringify(S.invoice.lines)); }
  const c = computeInvoice();
  $('#sLines').textContent = c.rows.length;
  $('#sQty').textContent = 'Tổng SL: ' + fmtQ(c.qty);
  $('#sMiss').textContent = c.miss;
  $('#sMissBox').className = 'stat ' + (c.miss ? 'bad' : 'ok');
  $('#sTotal').textContent = fmt(c.total);
  $('#sSell').textContent = fmt(c.sellTotal);
  $('#sSellNote').textContent = c.sellMiss ? `${c.sellMiss} món chưa có giá bán` : '';
  $('#sProfit').textContent = (c.profit >= 0 ? '+' : '') + fmt(c.profit);
  $('#sProfit').style.color = c.profit >= 0 ? 'var(--ok)' : 'var(--bad)';
  const nLoss = c.rows.filter(r => r.profit != null && r.profit < 0).length;
  $('#sLoss').textContent = nLoss ? `⚠️ ${nLoss} món bán lỗ` : '';
  $('#sProfitPct').textContent = (c.profitSell ? 'Tỷ lệ lãi / giá bán: ' + pct(c.profit, c.profitSell) : '') + (c.profitSkip ? ` · chưa tính ${c.profitSkip} món thiếu giá` : '');
  $$('#invFilter button').forEach(b => b.classList.toggle('on', b.dataset.f === S.invFilter));
  renderSell($('#invSell'), 'inv', c.total);
  drawInvTable(c);
  const d = diffLines(S.invoice.orig, S.invoice.lines);
  $('#invNotice').innerHTML = noticeHtml(d, 'Hóa đơn');
  $('#invReset').classList.toggle('hide', !d.any);
}
/** Tồn hiện tại của 1 dòng hóa đơn. Không so với SL: hóa đơn đã xuất thì KiotViet đã trừ kho rồi */
const invStockCell = v => v == null ? '<span class="muted" title="Không thấy mã này trong KiotViet">Không có</span>' : v === 0 ? '<span class="tag out">Hết</span>' : v < 0 ? `<span class="tag out" title="KiotViet đang âm kho">${fmtQ(v)}</span>` : `<b>${fmtQ(v)}</b>`;
function drawInvTable(c) {
  const st = loadStock();
  $('#invStockInfo').innerHTML = st ? `📦 Cột <b>Tồn</b> là tồn kho KiotViet lúc <b>${fmtTime(st.at)}</b>. Muốn số mới nhất, bấm <b>🔄 Cập nhật KiotViet</b> ở trên cùng.` : '📦 Chưa có tồn kho. Bấm <b>Lấy bảng giá &amp; tồn kho KiotViet</b> ở trên cùng để hiện cột Tồn.';
  const m = makeMatcher($('#invSearch').value);
  const rows = c.rows.filter(r => (S.invFilter === 'all' || (S.invFilter === 'loss' ? r.profit != null && r.profit < 0 : (r.status === 'miss' || r.status === 'nocost' || r.status === 'manual')))
    && (!m || m(r.name, [r.l.code])));
  const added = new Set(diffLines(S.invoice.orig, S.invoice.lines).added.map(x => x.id));
  $('#invTable').innerHTML = `<thead><tr><th class="n">#</th><th>Mã hàng</th><th>Tên hàng</th><th class="n">SL</th>${st ? '<th class="n" title="Tồn kho KiotViet hiện tại">Tồn</th>' : ''}<th class="n">Giá vốn</th><th class="n">Giá bán</th><th class="n">Tiền vốn</th><th class="n">Tiền bán</th><th class="n">Chênh lệch</th><th></th><th></th></tr></thead>
  <tbody>${rows.map(r => {
    const bad = r.status === 'miss' || r.status === 'nocost';
    const loss = r.profit != null && r.profit < 0;
    return `<tr class="${bad ? 'miss' : loss ? 'loss' : r.status === 'manual' ? 'manual' : ''}">
      <td class="n muted">${r.i + 1}</td>
      <td class="code">${esc(r.l.code)}${added.has(r.l.id) ? ' <span class="tag info">mới thêm</span>' : ''}${r.it && normCode(r.it.code) !== normCode(r.l.code) ? `<div class="small muted">≈ ${esc(r.it.code)}</div>` : ''}</td>
      <td>${esc(r.name)}</td>
      <td class="n"><input class="qty" data-q="${r.i}" value="${fmtQ(r.l.qty)}"></td>
      ${st ? `<td class="n" style="white-space:nowrap">${invStockCell(r.stock)}</td>` : ''}
      <td class="n">${bad || r.status === 'manual' ? `<input class="cost" data-i="${r.i}" placeholder="gõ giá…" value="${r.l.manual != null ? fmt(r.l.manual) : ''}">` : fmt(r.cost)}</td>
      <td class="n">${r.sellFrom !== 'file' || r.l.sellManual ? `<input class="cost" data-s="${r.i}" placeholder="giá bán…" value="${r.sell != null ? fmt(r.sell) : ''}">${r.sellFrom === 'table' && !r.l.sellManual ? '<div class="small muted">theo bảng giá</div>' : ''}` : fmt(r.sell)}</td>
      <td class="n">${fmt(r.amount)}</td>
      <td class="n">${fmt(r.sellAmt)}</td>
      <td class="n"><b style="color:${r.profit == null ? 'inherit' : r.profit >= 0 ? 'var(--ok)' : 'var(--bad)'}">${r.profit == null ? '—' : (r.profit >= 0 ? '+' : '') + fmt(r.profit)}</b>${r.profit != null && r.sellAmt ? `<div class="small muted">${pct(r.profit, r.sellAmt)}</div>` : ''}</td>
      <td style="white-space:nowrap">${loss ? '<span class="tag loss">Bán lỗ</span> ' : ''}${r.status === 'miss' ? '<span class="tag bad">Không có mã</span>' : r.status === 'nocost' ? '<span class="tag bad">Chưa có giá</span>' : r.status === 'manual' ? '<span class="tag warn">Giá tay</span>' : '<span class="tag ok">✓</span>'}</td>
      <td><button class="btn sm bad" data-del="${r.i}" title="Bớt món này">✕</button></td>
    </tr>`;
  }).join('') || `<tr><td colspan="${st ? 12 : 11}" class="empty">${S.invFilter === 'miss' ? '🎉 Không có mã nào bị thiếu' : S.invFilter === 'loss' ? '🎉 Không có món nào bán lỗ' : 'Không có dòng phù hợp'}</td></tr>`}</tbody>
  <tfoot><tr><td></td><td colspan="2">TỔNG CỘNG</td><td class="n">${fmtQ(c.qty)}</td>${st ? '<td></td>' : ''}<td></td><td></td><td class="n">${fmt(c.total)}</td><td class="n">${fmt(c.sellTotal)}</td><td class="n" style="color:${c.profit >= 0 ? 'var(--ok)' : 'var(--bad)'}">${(c.profit >= 0 ? '+' : '') + fmt(c.profit)}</td><td></td><td></td></tr></tfoot>`;
  $$('#invTable input.cost[data-i]').forEach(inp => inp.onchange = () => {
    S.invoice.lines[+inp.dataset.i].manual = parseNum(inp.value); saveInvoice(); renderInvoice();
  });
  $$('#invTable input[data-s]').forEach(inp => inp.onchange = () => {
    const l = S.invoice.lines[+inp.dataset.s]; l.sell = parseNum(inp.value); l.sellManual = true; saveInvoice(); renderInvoice();
  });
  $$('#invTable input.qty').forEach(inp => inp.onchange = () => {
    const v = parseNum(inp.value); if (!v) { toast('Số lượng không hợp lệ', 'bad'); renderInvoice(); return; }
    S.invoice.lines[+inp.dataset.q].qty = v; saveInvoice(); renderInvoice();
  });
  $$('#invTable [data-del]').forEach(b => b.onclick = () => {
    S.invoice.lines.splice(+b.dataset.del, 1); saveInvoice(); renderInvoice(); toast('Đã bớt 1 món');
  });
}
function exportInvoice() {
  const c = computeInvoice(), st = loadStock();
  const head = ['STT', 'Mã hàng', 'Tên hàng', 'Số lượng', 'Giá vốn', 'Giá bán', 'Tiền vốn', 'Tiền bán', 'Chênh lệch', 'Ghi chú', ...(st ? [`Tồn KiotViet (${fmtTime(st.at)})`] : [])];
  const added = new Set(diffLines(S.invoice.orig, S.invoice.lines).added.map(x => x.id));
  const data = [head, ...c.rows.map(r => [r.i + 1, r.l.code, r.name, r.l.qty, r.cost, r.sell, r.amount, r.sellAmt, r.profit,
  [r.status === 'miss' ? 'Không có mã trong bảng giá' : r.status === 'nocost' ? 'Chưa có giá vốn' : r.status === 'manual' ? 'Giá vốn nhập tay' : '', added.has(r.l.id) ? 'Mới thêm' : ''].filter(Boolean).join('; '), ...(st ? [r.stock == null ? 'Không có' : r.stock] : [])])];
  data.push([], ['', 'TỔNG CỘNG', '', c.qty, '', '', c.total, c.sellTotal, c.profit]);
  const cfg = sellCfg('inv'), sp = sellPrice(c.total, cfg);
  if (sp != null) data.push(['', `GIÁ BÁN THEO CÔNG THỨC (giá vốn ${OP_LABEL[cfg.op]} ${cfg.val})`, '', '', '', '', sp]);
  const notes = noticeText(diffLines(S.invoice.orig, S.invoice.lines), 'Hóa đơn');
  if (notes.length) { data.push([]); notes.forEach(n => data.push(['', n])); }
  const ws = XLSX.utils.aoa_to_sheet(data);
  ws['!cols'] = [{ wch: 5 }, { wch: 20 }, { wch: 40 }, { wch: 9 }, { wch: 12 }, { wch: 12 }, { wch: 14 }, { wch: 14 }, { wch: 13 }, { wch: 26 }, { wch: 26 }];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Gia von');
  XLSX.writeFile(wb, 'GiaVon_' + S.invoice.fileName.replace(/\.[^.]+$/, '') + '.xlsx');
}

/* ================= BỘ NHỰA ================= */
async function importKits(file) {
  let wb;
  try { wb = await readWorkbook(file); } catch (e) { console.error(e); return toast('Không đọc được file: ' + file.name, 'bad'); }
  if (!wb.sheets.length) return toast('File không có dữ liệu', 'bad');
  const r = await mappingDialog({ kind: 'kit', sheets: wb.sheets, fileName: file.name, title: 'Nhập bảng bộ nhựa' });
  if (!r) return;
  busy('Đang xử lý dữ liệu…'); await nextFrame();
  try { await importKits2(file, wb, r); } finally { busy(null); }
}
async function importKits2(file, wb, r) {
  const base = wb.sheets[r.sheetIdx];
  const hdrText = f => r.headerRow >= 0 && r.map[f] != null ? strip((base.txt[r.headerRow] || [])[r.map[f]]) : null;
  const kits = [];
  const ranges = []; // {kit, sheet, from, to}
  const process = (sh, map, hr, kitNameFixed) => {
    let cur = null, ended = false;
    const startKit = (name, row) => {
      ended = false;
      cur = { id: uid(), name, parts: [], images: [] };
      kits.push(cur); ranges.push({ kit: cur, sheet: sh.name, from: row, to: row });
    };
    if (kitNameFixed) startKit(kitNameFixed, hr + 1);
    for (let i = hr + 1; i < sh.raw.length; i++) {
      const code = cellCode(sh, i, map.code);
      if (!kitNameFixed && map.kit != null) {
        const kn = cellTxt(sh, i, map.kit);
        if (kn && isTotalRow(kn)) { if (cur) ranges[ranges.length - 1].to = i; ended = true; continue; }
        if (kn && (!cur || ended || strip(kn) !== strip(cur.name))) startKit(kn, i);
      }
      if (ended) continue;
      if (!cur) startKit(r.name, i);
      ranges[ranges.length - 1].to = i;
      if (!code || isTotalRow(code)) continue;
      let qty = map.qty != null ? cellNum(sh, i, map.qty) : 1; if (qty == null) qty = 1;
      const note = cellTxt(sh, i, map.note), share = isShared(cellTxt(sh, i, map.share));
      cur.parts.push({ id: uid(), code, name: cellTxt(sh, i, map.name), qty, cost: cellNum(sh, i, map.cost), ...(note ? { note } : {}), ...(share ? { share } : {}) });
    }
  };
  if (r.perSheet) {
    for (const sh of wb.sheets) {
      // tìm lại cột theo tên tiêu đề của sheet mẫu
      const fields = ['code', 'name', 'qty', 'cost', 'note', 'share'];
      let hr = detectHeaderRow(sh.raw, fields), map = {};
      if (hr >= 0) {
        const hdr = (sh.txt[hr] || []).map(strip);
        fields.forEach(f => { const t = hdrText(f); const c = t ? hdr.indexOf(t) : -1; if (c >= 0) map[f] = c; });
        const auto = detectMapping(sh.raw[hr], fields);
        fields.forEach(f => { if (map[f] == null && auto[f] != null) map[f] = auto[f]; });
      } else { map = { ...r.map }; hr = r.headerRow; }
      if (map.code == null) continue;
      process(sh, map, hr, sh.name);
    }
  } else process(base, r.map, r.headerRow, null);

  // ảnh
  let nImg = 0;
  if (wb.isZip) {
    try {
      const { zip, bySheet } = await extractImages(wb.buf);
      const cache = {};
      for (const sheetName in bySheet) {
        const kr = ranges.filter(x => x.sheet === sheetName);
        if (!kr.length) continue;
        for (const im of bySheet[sheetName]) {
          let target;
          if (r.perSheet) target = kr[0];
          else {
            target = kr.find(x => im.row >= x.from && im.row <= x.to)
              || kr.find(x => im.rowEnd >= x.from && im.row <= x.to)
              || kr.reduce((b, x) => Math.abs(x.from - im.row) < Math.abs(b.from - im.row) ? x : b, kr[0]);
          }
          if (!zip.file(im.path)) continue;
          if (!(im.path in cache) && Object.keys(cache).length % 20 === 0) { busy(`Đang lấy ảnh xe… ${Object.keys(cache).length} ảnh`); await nextFrame(); }
          if (!(im.path in cache)) cache[im.path] = await compressImage(await zip.file(im.path).async('blob'));
          const b = cache[im.path];
          if (b && !target.kit.images.includes(b)) { target.kit.images.push(b); nImg++; }
        }
      }
    } catch (e) { console.warn('Lỗi đọc ảnh', e); }
  }
  const good = kits.filter(k => k.parts.length);
  if (!good.length) return toast('Không đọc được bộ nhựa nào (thiếu mã hàng?)', 'bad');
  good.forEach(ensureKit);
  if (wb.isZip) { try { busy('Đang đọc mục lục các đời xe…'); await nextFrame(); applyFileGroups(good, await fileGroups(wb.buf)); } catch (e) { console.warn('Lỗi đọc mục lục', e); } }
  const nAlt = applyAltMap(good);
  const sess = { id: uid(), name: r.name, fileName: file.name, createdAt: Date.now(), kits: good, groupsChecked: true, notesChecked: NOTES_V };
  try { await DB.put('kits', sess); } catch (e) { return toast('Lỗi lưu: ' + e.message, 'bad'); }
  S.kits.push(sess);
  good.forEach(ensureKit);
  $('#kitSessSel').value = sess.id;
  toast(`Đã lưu ${good.length} bộ nhựa${nImg ? `, ${nImg} ảnh` : ''} vào phiên “${sess.name}”${nAlt ? `, tự thay ${nAlt} mã theo mã thay thế đã chọn trước` : ''}`, 'ok', 5000);
  renderKits(); if (window.webAuto) window.webAuto();
}

function ensureKit(k) {
  if (k.orig) return;
  k.parts.forEach(p => { if (!p.id) p.id = uid(); });
  k.orig = k.parts.map(p => ({ id: p.id, code: p.code, qty: p.qty }));
  k.origFull = k.parts.map(p => ({ ...p }));
}
/** Chỉ dùng MỘT bảng giá vốn bộ nhựa (bảng giá Honda); chưa có thì dùng giá sẵn trong file bộ nhựa */
function kitPriceTable() {
  const list = S.prices.filter(p => sessKind(p) === 'kit'), cur = LS.get('kitPrice');
  return list.find(p => p.id === cur) || list.find(p => p.id === defaultPriceId('kit')) || list[list.length - 1] || null;
}
function kitPriceSource() { const t = kitPriceTable(); return t ? t.id : 'file'; }
function kitSaleSource() { return defaultPriceId('inv') || ''; }
/* ---- Ghi chú cạnh mã (cột "Ghi chú" trong file bộ nhựa) ----
 * rare: Ít dùng / Ít bán / Không bán → gợi ý gạt bỏ
 * ver : mã theo phiên bản xe (SH 125 / SH 150, đĩa / cơ, CBS / ABS, có tem / không tem…) → file thường liệt kê cả 2 loại, cộng hết là tính tiền 2 lần
 * dup : 2 mã khác nhau cùng một tên chi tiết trong 1 bộ → có thể tính 2 lần
 * info: ghi chú khác, chỉ hiện để biết */
const NOTE_SKIP = /^(0|1|\*|dung chung|s)$/;
const NOTE_RARE = /\b(it dung|it ban|khong ban|ko ban|0 ban)\b/;
const NOTE_VER = /\bsh ?1(25|50|60)\b|\b1(10|25|50|60) ?i\b|\bcbs\b|\babs\b|\bphanh (co|dia)\b|^(dia|co)\b|\bdia (duc|nan)\b|\bco nan\b|\blogo\b|\bchan chong\b|\bchu honda mau\b|\bmui rua\b|\bma thay the cho nhau\b/;
/** Loại phiên bản: chỉ so các nhóm cùng loại (SH 125 với SH 150, CBS với ABS…) */
const VER_FAM = [['sh', /\bsh ?1(25|50|60)\b|\b1(10|25|50|60) ?i\b/, 'Đời máy (125 / 150 / 160)'], ['phanh', /\bcbs\b|\babs\b|\bphanh\b|^(dia|co)\b|\bdia (duc|nan)\b|\bco nan\b/, 'Phanh / vành'], ['tem', /\btem\b/, 'Tem'], ['logo', /\blogo\b/, 'Logo'], ['chan', /\bchan chong\b/, 'Chân chống'], ['chu', /\bchu honda\b/, 'Màu chữ Honda'], ['mui', /\bmui rua\b/, 'Mui rùa'], ['alt', /\bma thay the\b/, 'Mã thay thế']];
const verFam = n => (VER_FAM.find(f => f[1].test(n)) || ['khac', null, 'Phiên bản'])[0];
/** Có tem / không tem: file ghi "Có tem", "Ko tem", "0 tem", "o tem", "Ổ khóa 0 tem", "Ít dùng(Cánh trong 0 tem phải)"…
 * "Không bán, dùng mã … (không tem)" là chỉ mã thay thế, không phải lựa chọn tem. */
const TEM_KO = /\b(ko|khong|0|o) tem\b/, TEM_CO = /\bco tem\b/;
const temOf = n => !n || /\bdung ma\b/.test(n) ? null : TEM_CO.test(n) ? 'co' : TEM_KO.test(n) ? 'ko' : null;
const temSlot = n => n.replace(NOTE_RARE, ' ').replace(/\b(co|ko|khong|0|o) tem\b/g, ' ').replace(/[()]/g, ' ').replace(/\s+/g, ' ').trim();
const TEM_LABEL = { co: 'Có tem', ko: 'Không tem' };
const partBase = name => strip(String(name || '').replace(/\*[^*]*\*?/g, ' ')).replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
function kitNotes(k) {
  const out = new Map(), live = k.parts;
  // nhóm phiên bản: theo nội dung ghi chú (bỏ chữ "ít dùng"…)
  const verKey = n => n.replace(NOTE_RARE, '').replace(/[()]/g, ' ').replace(/\s+/g, ' ').trim();
  const groups = new Map();
  // tem: mã ghi có/không tem + mã cùng vị trí không ghi gì về tem (vd "Cánh trong phải" đi cặp "Cánh trong 0 tem phải")
  const tem = new Map(), temImplied = new Set(), slotSt = new Map();
  live.forEach(p => { const n = strip(p.note), st = temOf(n); if (!st) return; tem.set(p.id, st); const sl = temSlot(n); if (sl) { if (!slotSt.has(sl)) slotSt.set(sl, new Set()); slotSt.get(sl).add(st); } });
  live.forEach(p => {
    const n = strip(p.note); if (!n || tem.has(p.id) || NOTE_SKIP.test(n)) return;
    const ss = slotSt.get(temSlot(n)); if (!ss || ss.size !== 1) return;
    tem.set(p.id, ss.has('ko') ? 'co' : 'ko'); temImplied.add(p.id);
  });
  live.forEach(p => {
    const st = tem.get(p.id); if (!st) return;
    const g = 'tem:' + st; if (!groups.has(g)) groups.set(g, { label: TEM_LABEL[st], fam: 'tem', ids: [] }); groups.get(g).ids.push(p.id);
  });
  live.forEach(p => {
    const n = strip(p.note); if (!n || NOTE_SKIP.test(n)) return;
    if (NOTE_VER.test(n)) { const g = verKey(n); if (!groups.has(g)) groups.set(g, { label: String(p.note).trim(), fam: verFam(n), ids: [] }); groups.get(g).ids.push(p.id); }
  });
  const verAll = [...groups.values()];
  const famN = {}; verAll.forEach(g => famN[g.fam] = (famN[g.fam] || 0) + 1);
  const verList = verAll.filter(g => famN[g.fam] > 1);
  // cùng tên chi tiết, khác mã
  const byName = new Map();
  // mã đã có ghi chú riêng (Cánh trái, SH 150…) thì ghi chú đó nói rõ nó là gì, không tính trùng tên
  // chỉ coi là trùng khi cùng tên VÀ cùng 5 số đầu mã (cùng loại chi tiết). Cặp trái / phải khác 5 số đầu
  // (vd 83410 / 83420, 64302 / 64303) nên không bị báo nhầm, kể cả khi file gõ tên cả hai là "phải".
  live.forEach(p => { const b = partBase(p.name); if (b.length < 4 || (strip(p.note) && !NOTE_SKIP.test(strip(p.note)))) return; const key = b + '|' + looseCode(p.code).slice(0, 5); if (!byName.has(key)) byName.set(key, []); byName.get(key).push(p); });
  const dupOf = new Map();
  byName.forEach(list => { if (new Set(list.map(p => normCode(p.code))).size > 1) list.forEach(p => dupOf.set(p.id, list.filter(x => x !== p).map(x => x.code))); });
  live.forEach(p => {
    const raw = String(p.note || '').trim(), n = strip(raw);
    const has = n && !NOTE_SKIP.test(n);
    const tips = [];
    let kind = has ? 'info' : null;
    if (tem.has(p.id)) {
      kind = 'ver';
      const st = tem.get(p.id), other = st === 'co' ? 'ko' : 'co';
      const pair = groups.has('tem:' + other);
      tips.push(`${TEM_LABEL[st]}${temImplied.has(p.id) ? ' (cùng vị trí với mã ghi ' + TEM_LABEL[other].toLowerCase() + ')' : ''}${pair ? `: bộ có cả mã ${TEM_LABEL[other].toLowerCase()}, chỉ giữ 1 loại.` : '.'}`);
    } else if (has && NOTE_VER.test(n)) {
      kind = 'ver';
      const mine = verAll.find(g => g.ids.includes(p.id));
      const others = verAll.filter(g => g !== mine && g.fam === mine.fam).map(g => g.label);
      tips.push(others.length ? `Theo phiên bản xe, chỉ giữ 1 loại: ${[raw, ...others].join(' / ')}.` : 'Theo phiên bản xe: chỉ giữ nếu đúng xe khách.');
    }
    if (dupOf.has(p.id)) { if (kind !== 'ver') kind = 'dup'; tips.push(`Trùng tên với mã ${dupOf.get(p.id).join(', ')}: có thể tính 2 lần.`); }
    if (has && NOTE_RARE.test(n)) { kind = 'rare'; tips.unshift(/khong ban|ko ban|0 ban/.test(n) ? 'Không bán / ít bán: nên gạt bỏ, trừ khi khách cần.' : 'Ít dùng: nên gạt bỏ, trừ khi khách cần.'); }
    if (!kind && p.share) kind = 'share';
    if (kind) out.set(p.id, { kind, note: has ? raw : '', tem: tem.get(p.id) || null, share: !!p.share, tip: tips.join(' ') });
  });
  return { map: out, verList };
}
const NOTE_TAG = { rare: ['out', '⚠️'], ver: ['warn', '🔀'], dup: ['warn', '⧉'], info: ['info', '📝'], share: ['share', '♻️'] };
/** Ô "Ghi chú" của bảng: ghi chú y như file + lý do cảnh báo */
function noteCell(w) {
  if (!w) return '';
  const [cls, ic] = NOTE_TAG[w.kind];
  const txt = w.note || (w.kind === 'dup' ? 'Trùng tên chi tiết' : '');
  const temTag = w.tem && !temOf(strip(w.note)) ? ` <span class="tag warn pnote">🏷️ ${TEM_LABEL[w.tem]}</span>` : '';
  return `${txt ? `<span class="tag ${cls} pnote" title="${esc(w.tip || w.note)}">${ic} ${esc(txt)}</span>` : ''}${temTag}${w.share ? ' <span class="tag share pnote">♻️ Dùng chung</span>' : ''}${w.tip ? `<div class="pnote-tip">${esc(w.tip)}</div>` : ''}`;
}
function computeKit(kit) {
  ensureKit(kit);
  const src = kitPriceSource();
  const ix = src && src !== 'file' ? priceIndex(src) : null;
  const sx = kitSaleSource() ? priceIndex(kitSaleSource()) : null;
  const kx = sx || priceIndex(defaultPriceId('inv'));
  let total = 0, miss = 0, notSold = 0, short = 0;
  const notes = kitNotes(kit);
  const rows = kit.parts.map((p, i) => {
    const warn = notes.map.get(p.id) || null;
    const off = !!p.off;
    let cost = p.cost, from = 'file', it = null;
    if (ix) { it = lookup(ix, p.code); cost = it && it.cost != null ? it.cost : null; from = 'table'; }
    if (p.manual != null && cost == null) { cost = p.manual; from = 'manual'; }
    const kv = kx ? lookup(kx, p.code) : null;
    const sold = sx ? !!(sx === kx ? kv : lookup(sx, p.code)) : true;
    const stock = stockOf(p.code);
    const amount = cost != null ? cost * p.qty : null;
    if (!off) {
      if (cost == null) miss++;
      if (!sold) notSold++;
      if (loadStock() && (!sold || stock == null || stock < p.qty)) short++;
      if (amount != null) total += amount;
    }
    return { stock,  i, p, cost, amount, from, sold, warn, off, name: (kv && kv.name) || p.name || (it && it.name) || '' };
  });
  const live = rows.filter(r => !r.off);
  return { rows, live, total, miss, notSold, short, notes };
}
/* Dòng xe: nhận từ tên bộ nhựa (chịu được lỗi gõ trong file như "Ari Blade", "Balde", "Visonn", "Wale Alpha") */
const LINES = [
  ['SH Mode', /\bsh ?mode/],
  ['SH 125 / 150 / 160', /\bsh ?\d|\bsh\d|\bsh\b/],
  ['Air Blade', /\ba[ir]{2} ?b[la]{2}de|\bab ?\d/],
  ['Blade (xe số)', /\bb[la]{2}de/],
  ['Lead', /\blead/],
  ['Vision', /\bvis+i?o?n+/],
  ['Future', /\bfuture/],
  ['Wave Alpha', /\bwa[vl]e ?(alpha|anpha|α|a\b)|\balpha\b/],
  ['Wave RSX', /\brsx/],
  ['Wave (110S, RS, ZX…)', /\bwa[vl]e/],
  ['Dream', /dream|\bsuper\b/],
  ['Winner (xe côn tay)', /\bwinner/],
  ['Vario', /\bvario/],
  ['Click', /\bclick/],
  ['PCX', /\bpcx/],
  ['Sonic', /\bsonic/],
  ['CBR / xe côn khác', /\bcbr|\bcb\d|\bmsx/],
];
const OTHER_LINE = 'Dòng khác';
function kitLine(name) {
  const n = String(name || '').normalize('NFC').toLowerCase().replace(/đ/g, 'd');
  for (const [label, re] of LINES) if (re.test(n)) return label;
  return OTHER_LINE;
}
const lineOrder = l => { const i = LINES.findIndex(x => x[0] === l); return i < 0 ? 999 : i; };
/* ---- Mục bộ nhựa theo đúng file gốc ----
 * File Honda có các sheet mục lục (AB110, AB 125 &150, LEAD 125, Wave 110…), mỗi xe có link "Click xem bộ nhựa"
 * trỏ về bộ nhựa ở sheet chính. Mục của 1 bộ = tên các sheet mục lục có link tới bộ đó (giữ nguyên tên như file). */
const xmlUnesc = s => String(s ?? '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n)).replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCharCode(parseInt(n, 16))).replace(/&amp;/g, '&');
const colNum = s => [...s].reduce((a, ch) => a * 26 + ch.charCodeAt(0) - 64, 0);
async function fileGroups(buf) {
  if (typeof JSZip === 'undefined') return null;
  const zip = await JSZip.loadAsync(buf);
  const read = p => zip.file(p) ? zip.file(p).async('string') : Promise.resolve(null);
  const wbXml = await read('xl/workbook.xml'); if (!wbXml) return null;
  const rels = parseRels(await read('xl/_rels/workbook.xml.rels'), 'xl/');
  const sheets = (wbXml.match(/<sheet\b[^>]*>/g) || []).map(t => ({ name: xmlUnesc(attr(t, 'name')), path: rels[attr(t, 'r:id')] })).filter(s => s.path);
  const names = {};
  for (const m of wbXml.matchAll(/<definedName\b([^>]*)>([^<]*)<\/definedName>/g)) {
    const n = attr('<x ' + m[1] + '>', 'name'); if (n) names[n.toLowerCase()] = xmlUnesc(m[2]);
  }
  const parseRef = ref => {
    const m = String(ref || '').match(/^'?(.*?)'?!\$?([A-Z]+)\$?(\d+)/);
    return m ? { sheet: m[1].replace(/''/g, "'"), row: +m[3] } : null;
  };
  // 1) link từ các sheet mục lục
  const links = [];
  for (const s of sheets) {
    const xml = await read(s.path); if (!xml) continue;
    for (const t of xml.match(/<hyperlink\b[^>]*>/g) || []) {
      const loc = attr(t, 'location'); if (!loc) continue;
      const l = xmlUnesc(loc).replace(/^#/, '');
      const p = parseRef(l) || parseRef(names[l.toLowerCase()]);
      if (p && p.sheet !== s.name) links.push({ from: s.name, ...p });
    }
  }
  // không có mục lục vẫn đọc sheet đầu để lấy cột Ghi chú
  const cnt = {}; links.forEach(x => cnt[x.sheet] = (cnt[x.sheet] || 0) + 1);
  const main = sheets.find(s => s.name === Object.keys(cnt).sort((a, b) => cnt[b] - cnt[a])[0]) || sheets[0];
  if (!main) return null;
  // 2) đọc cột tên bộ (Mã loại) ở sheet chính
  const ssXml = await read('xl/sharedStrings.xml');
  const SS = ssXml ? (ssXml.match(/<si>[\s\S]*?<\/si>/g) || []).map(si => xmlUnesc((si.match(/<t\b[^>]*>[^<]*<\/t>/g) || []).map(t => t.replace(/<[^>]+>/g, '')).join(''))) : [];
  const xml = await read(main.path); if (!xml) return null;
  const cellVal = m => {
    const t = attr('<x ' + m[3] + '>', 't');
    if (t === 'inlineStr') return xmlUnesc((m[4].match(/<t\b[^>]*>([^<]*)<\/t>/) || [])[1]);
    const vv = (m[4].match(/<v>([^<]*)<\/v>/) || [])[1]; if (vv == null) return '';
    return String((t === 's' ? SS[+vv] : xmlUnesc(vv)) ?? '');
  };
  const reCell = /<c r="([A-Z]+)(\d+)"([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g;
  // cột tên bộ: tiêu đề giống "Mã loại / Tên xe…" ở 12 dòng đầu, không thấy thì cột A
  let kc = 'A', hdrRow = 1, best = 0;
  const hdrCells = [];
  for (const m of xml.matchAll(reCell)) {
    if (+m[2] > 12) break;
    if (!m[4]) continue;
    const v = cellVal(m); hdrCells.push({ c: m[1], r: +m[2], v });
    const sc = scoreHeader(v, 'kit'); if (sc > best) { best = sc; kc = m[1]; hdrRow = +m[2]; }
  }
  // cột Mã chi tiết + Ghi chú cùng dòng tiêu đề
  const pickCol = f => { let c = null, b = 0; hdrCells.forEach(x => { if (x.r !== hdrRow) return; const sc = scoreHeader(x.v, f); if (sc > b) { b = sc; c = x.c; } }); return c; };
  const codeC = pickCol('code'), noteC = pickCol('note'), shareC = pickCol('share');
  const col = [], codes = new Map(), notes = new Map(), shares = new Set();
  for (const m of xml.matchAll(reCell)) {
    if (!m[4] || +m[2] <= hdrRow) continue;
    if (m[1] === codeC) { const v = cellVal(m).trim(); if (v) codes.set(+m[2], v); continue; }
    if (m[1] === noteC) { const v = cellVal(m).trim(); if (v) notes.set(+m[2], v); continue; }
    if (m[1] === shareC) { if (isShared(cellVal(m))) shares.add(+m[2]); continue; }
    if (m[1] !== kc) continue;
    const v = cellVal(m); if (v.trim()) col.push({ row: +m[2], v });
  }
  const kits = []; let cur = null, ended = false;
  for (const c of col) {
    if (isTotalRow(c.v)) { ended = true; continue; }
    if (!cur || ended || strip(c.v) !== strip(cur.name)) { cur = { name: c.v.trim(), row: c.row, groups: [], notes: [] }; kits.push(cur); ended = false; }
  }
  if (!kits.length) return null;
  const kitAt = row => { let lo = 0, hi = kits.length - 1, k = -1; while (lo <= hi) { const mid = (lo + hi) >> 1; if (kits[mid].row <= row) { k = mid; lo = mid + 1; } else hi = mid - 1; } return k; };
  // ghi chú từng mã: dòng nào thuộc bộ bắt đầu gần nhất phía trên
  for (const row of new Set([...notes.keys(), ...shares])) {
    const code = codes.get(row), k = kitAt(row);
    if (code && k >= 0 && !isTotalRow(code)) kits[k].notes.push({ code, note: notes.get(row) || '', share: shares.has(row) });
  }
  // 3) gắn mục: link trỏ vào dòng nào thì thuộc bộ bắt đầu gần nhất phía trên
  const order = sheets.map(s => s.name);
  for (const l of links) {
    if (l.sheet !== main.name) continue;
    const k = kitAt(l.row);
    if (k >= 0 && !kits[k].groups.includes(l.from)) kits[k].groups.push(l.from);
  }
  kits.forEach(k => k.groups.sort((a, b) => order.indexOf(a) - order.indexOf(b)));
  // 4) bộ không có link trong mục lục: theo bộ có tên giống nhất (cùng dòng xe)
  const toks = s => new Set(strip(s).replace(/[^a-z0-9 ]/g, ' ').split(' ').filter(w => w.length > 1));
  const linked = kits.filter(k => k.groups.length).map(k => ({ k, t: toks(k.name), line: kitLine(k.name) }));
  for (const k of kits) {
    if (k.groups.length) continue;
    const t = toks(k.name), line = kitLine(k.name);
    let bestK = null, bs = 0;
    for (const x of linked) {
      if (x.line !== line) continue;
      let n = 0; t.forEach(w => { if (x.t.has(w)) n++; });
      const sc = n / (t.size + x.t.size - n || 1);
      if (sc > bs) { bs = sc; bestK = x.k; }
    }
    if (bestK) k.groups = [bestK.groups[0]];
  }
  return { order: order.filter(n => kits.some(k => k.groups.includes(n))), kits, hasLinks: links.length > 0, hasNotes: noteC != null || shareC != null };
}
/** Gắn mục cho các bộ nhựa đã có (khớp theo tên bộ, theo thứ tự trong file) */
function applyFileGroups(kits, fg) {
  if (!fg) return 0;
  const q = new Map();
  fg.kits.forEach(x => { const key = strip(x.name); if (!q.has(key)) q.set(key, []); q.get(key).push(x); });
  let n = 0;
  for (const k of kits) {
    const l = q.get(strip(k.name));
    const x = l && (l.length > 1 ? l.shift() : l[0]);
    if (x && x.groups.length) { k.groups = [...x.groups]; n++; }
    if (x && fg.hasNotes) setKitNotes(k, x.notes);
  }
  return n;
}
/** Gắn cột Ghi chú của file gốc vào từng mã (khớp theo mã gốc trong file, kể cả mã đã đổi sang mã thay thế) */
function setKitNotes(k, list) {
  const pool = new Map();
  (list || []).forEach(x => { const c = normCode(x.code); if (!pool.has(c)) pool.set(c, []); pool.get(c).push(x); });
  const origCode = new Map((k.origFull || []).map(p => [p.id, p.code]));
  const take = p => { for (const c of [origCode.get(p.id), p.code]) { const l = c && pool.get(normCode(c)); if (l && l.length) return l.length > 1 ? l.shift() : l[0]; } return null; };
  const put = (p, x) => { if (x && x.note) p.note = x.note; else delete p.note; if (x && x.share) p.share = true; else delete p.share; };
  const got = new Map();
  for (const p of k.parts) { const x = take(p); got.set(p.id, x); put(p, x); }
  (k.origFull || []).forEach(p => put(p, got.has(p.id) ? got.get(p.id) : take(p)));
  k.notesLoaded = NOTES_V;
}
const NOTES_V = 2; // 2 = có thêm cột "Dùng chung"
const isShared = v => strip(v) === 'dung chung';
const kitGroups = k => (k.groups && k.groups.length) ? k.groups : [k.line || (k.line = kitLine(k.name))];
const natCmp = (a, b) => a.localeCompare(b, 'vi', { numeric: true, sensitivity: 'base' });
/** Đời xe lấy từ năm trong tên bộ ("Năm 2015-2016", "Đời 2019", "2026") */
function kitDoi(name) {
  const m = String(name || '').match(/(?:19|20)\d{2}(?!\d)(?:\s*[-–]\s*(?:(?:19|20)\d{2}|\d{2})(?!\d))?/);
  return m ? m[0].replace(/\s+/g, '') : '';
}
const doiKey = d => d ? +d.slice(0, 4) : 99999;
/** Bộ nhựa theo phiên đang chọn (chưa lọc dòng xe) */
function kitsInSession() {
  const f = $('#kitSessSel').value;
  const out = [];
  S.kits.forEach(s => { if (!f || f === s.id) s.kits.forEach(k => { if (!k.line) k.line = kitLine(k.name); out.push({ s, k }); }); });
  return out;
}
/** Nhãn các mục (chip) của phiên đang chọn, đúng tên như file gốc */
function kitChipLabels(list) {
  const all = list || kitsInSession(), set = new Set();
  all.forEach(({ k }) => kitGroups(k).forEach(g => set.add(g)));
  return [...set].sort(natCmp);
}
/** Bộ nhựa có thuộc mục đang chọn không. Mục cũ kiểu "Air Blade" (từ nhận diện ảnh) vẫn lọc theo dòng xe. */
function inKitChip(k, sel, labels) {
  if (!sel) return true;
  if (kitGroups(k).includes(sel)) return true;
  return !labels.includes(sel) && (k.line || kitLine(k.name)) === sel;
}
const kitSortKey = ({ k }) => doiKey(kitDoi(k.name));
/** Bộ nhựa theo phiên + mục đang chọn (dùng cho danh sách và nút Trước/Sau) */
function allKits() {
  const sel = S.kitLine || '';
  const all = kitsInSession(), labels = kitChipLabels(all);
  let list = all.filter(x => inKitChip(x.k, sel, labels));
  if (window.ndApplyFilter) list = window.ndApplyFilter(list);
  const idx = new Map(list.map((x, i) => [x, i]));
  const g0 = x => kitGroups(x.k).filter(g => labels.includes(g))[0] || kitGroups(x.k)[0];
  // trong 1 mục: xếp theo đời (năm), cùng đời giữ thứ tự như file. "Tất cả": theo mục rồi theo đời
  return list.sort((a, b) => (sel ? 0 : natCmp(g0(a), g0(b))) || kitSortKey(a) - kitSortKey(b) || idx.get(a) - idx.get(b));
}
function renderLineChips(q) {
  const all = kitsInSession(), labels = kitChipLabels(all);
  const m = makeMatcher(q || '', 5);
  const hit = ({ k }) => !m || m(k.name + ' ' + kitGroups(k).join(' ') + ' ' + (k.line || ''), k.parts.map(p => p.code));
  const cnt = {}; let nAll = 0;
  all.forEach(x => { if (!hit(x)) return; nAll++; kitGroups(x.k).forEach(g => cnt[g] = (cnt[g] || 0) + 1); });
  if (S.kitLine && !labels.includes(S.kitLine) && !all.some(x => inKitChip(x.k, S.kitLine, labels))) S.kitLine = '';
  const chips = [['', 'Tất cả', nAll], ...labels.map(l => [l, l, cnt[l] || 0])];
  if (S.kitLine && !labels.includes(S.kitLine)) chips.push([S.kitLine, S.kitLine, all.filter(x => hit(x) && inKitChip(x.k, S.kitLine, labels)).length]);
  $('#kitLines').innerHTML = all.length ? chips.map(([v, t, n]) => `<button class="chip ${v === (S.kitLine || '') ? 'on' : ''}${m && !n ? ' dim' : ''}" data-line="${esc(v)}">${esc(t)} <span class="cnt">${n}</span></button>`).join('') : '';
  $$('#kitLines [data-line]').forEach(b => b.onclick = () => { S.kitLine = b.dataset.line; S.ndFilter = null; LS.set('kitLine', S.kitLine); renderKits(); window.scrollTo(0, 0); });
  const ks = $('#kitSearch');
  ks.placeholder = S.kitLine ? `🔍 Tìm trong mục ${S.kitLine}: tên xe, năm, màu, mã…` : '🔍 Tìm tên xe / năm / màu / mã…';
  // phiên nhập từ bản cũ chưa có mục theo file → mời chọn lại file gốc
  const old = S.kits.some(s => !s.groupsChecked && s.kits.some(k => !k.groups));
  const noNote = S.kits.some(s => s.notesChecked !== NOTES_V && s.kits.some(k => k.notesLoaded !== NOTES_V));
  const gb = $('#kitGroupFix');
  if (gb && !gb.dataset.later) {
    gb.classList.toggle('hide', !(old || noNote) || !all.length);
    gb.innerHTML = old || noNote ? `📂 ${old ? 'Các mục đang tự chia theo tên xe. ' : ''}Chọn lại <b>file bộ nhựa gốc</b> (file Excel Honda) để ${old ? 'chia mục đúng như các sheet trong file và ' : ''}lấy cột <b>Ghi chú</b> (mã ít dùng, mã tính 2 lần theo phiên bản xe…) hiện cảnh báo cạnh từng mã. <button class="btn sm pri" id="kitGroupBtn">Chọn file gốc</button> <button class="btn sm" id="kitGroupNo">Để sau</button>` : '';
    const bt = $('#kitGroupBtn'); if (bt) bt.onclick = fixKitGroups;
    const bn = $('#kitGroupNo'); if (bn) bn.onclick = () => { gb.dataset.later = '1'; gb.classList.add('hide'); };
  }
  return { cnt, nAll };
}
/** Lấy mục từ file gốc cho các phiên đã nhập trước đây (không cần nhập lại bộ nhựa) */
async function fixKitGroups() {
  const f = await pickFile('.xlsx,.xlsm'); if (!f) return;
  busy('Đang đọc mục lục và ghi chú trong file ' + f.name + '…'); await nextFrame();
  let fg = null;
  try { fg = await fileGroups(await f.arrayBuffer()); } catch (e) { console.error(e); } finally { busy(null); }
  if (!fg || (!fg.hasLinks && !fg.hasNotes)) return toast('File này không có các sheet mục lục (link “Click xem bộ nhựa”) và không có cột Ghi chú.', 'bad', 6000);
  let n = 0, nk = 0, nn = 0;
  for (const s of S.kits) {
    const c = applyFileGroups(s.kits, fg);
    const cn = fg.hasNotes ? s.kits.filter(k => k.notesLoaded === NOTES_V).length : 0;
    if (c) { n += c; nk += s.kits.length; s.groupsChecked = true; }
    if (cn) { nn += cn; s.notesChecked = NOTES_V; }
    if (c || cn) await DB.put('kits', s);
  }
  if (!n && !nn) return toast('Tên bộ nhựa trong file không khớp với bộ nhựa đã nhập.', 'bad', 6000);
  const nNote = S.kits.reduce((a, s) => a + s.kits.reduce((b, k) => b + k.parts.filter(p => p.note).length, 0), 0);
  toast([n ? `Đã chia ${n}/${nk} bộ nhựa theo ${fg.order.length} mục của file` : '', nn ? `Đã lấy ghi chú cho ${nn} bộ (${nNote} mã có ghi chú)` : ''].filter(Boolean).join('. '), 'ok', 6000);
  if (S.kitView) renderKitDetail(); else renderKits();
}
function renderKitSelects() {
  const ss = $('#kitSessSel'), cur = ss.value;
  ss.innerHTML = `<option value="">Tất cả phiên (${S.kits.reduce((a, s) => a + s.kits.length, 0)} bộ)</option>` + S.kits.map(s => `<option value="${s.id}">${esc(s.name)} (${s.kits.length})</option>`).join('');
  if (S.kits.some(s => s.id === cur)) ss.value = cur;
  const t = kitPriceTable();
  $('#kitNoPrice').classList.toggle('hide', !!t);
  const el = $('#kitPriceInfo');
  el.innerHTML = t ? `💾 Bảng giá vốn bộ nhựa: ${t.items.length.toLocaleString('vi-VN')} mã · ${t.updatedAt ? 'cập nhật' : 'nhập'} lúc <b>${fmtTime(t.updatedAt || t.createdAt)}</b>${t.fileName ? ` · file ${esc(t.fileName)}` : ''}` : '';
  $('#kitPriceUpd').innerHTML = t ? '🔄 Cập nhật bảng giá vốn bộ nhựa' : '➕ Nhập bảng giá vốn bộ nhựa';
}
/** Thay bảng giá bộ nhựa bằng file mới; bảng cũ thừa (nếu từng nhập nhiều) bị gộp bỏ để chỉ còn 1 bảng */
async function updKitPrice() {
  const f = await pickFile(); if (!f) return;
  const t = kitPriceTable();
  const n = await importPrices(f, t ? t.id : null, 'kit');
  if (!n) return;
  const keep = kitPriceTable();
  for (const x of S.prices.filter(p => sessKind(p) === 'kit' && p !== keep)) { await DB.del('prices', x.id); S.idx.delete(x.id); }
  S.prices = S.prices.filter(p => sessKind(p) !== 'kit' || p === keep);
  if (keep) { LS.set('kitPrice', keep.id); LS.set('defPrice.kit', keep.id); }
  refreshAll();
}
function renderKits() {
  renderKitSelects();
  const q = $('#kitSearch').value;
  const m = makeMatcher(q, 5);
  const chipInfo = renderLineChips(q);
  const ndb = $('#ndBanner'); if (ndb) { ndb.innerHTML = window.ndBanner ? window.ndBanner() : ''; window.ndBind && window.ndBind(ndb); }
  const list = allKits().filter(({ k }) => !m || m(k.name + ' ' + kitGroups(k).join(' ') + ' ' + (k.line || ''), k.parts.map(p => p.code)));
  const labels = kitChipLabels();
  const g0 = k => kitGroups(k).filter(g => labels.includes(g))[0] || kitGroups(k)[0];
  const doiLbl = k => { const d = kitDoi(k.name); return d ? 'Đời ' + d : 'Không ghi năm'; };
  const hdrOf = k => S.kitLine ? doiLbl(k) : g0(k);
  const hdrCnt = {}; list.forEach(({ k }) => { const h = hdrOf(k); hdrCnt[h] = (hdrCnt[h] || 0) + 1; });
  let lastLine = null;
  const grid = $('#kitGrid');
  if (!S.kits.length) grid.innerHTML = `<div class="card empty" style="grid-column:1/-1"><div class="ic">🏍️</div>Chưa có bảng bộ nhựa nào.<br>Bấm <b>➕ Nhập bảng bộ nhựa</b> để thêm (có thể kèm ảnh xe trong Excel).</div>`;
  else if (!list.length) grid.innerHTML = `<div class="card empty" style="grid-column:1/-1">Không tìm thấy bộ nhựa phù hợp${S.kitLine ? ` trong mục <b>${esc(S.kitLine)}</b>` : ''}${S.kitLine && q && chipInfo.nAll ? `<br><br>Có <b>${chipInfo.nAll}</b> bộ khớp ở mục khác. <button class="btn sm pri" id="kitSearchAll">Tìm trong tất cả các mục</button>` : ''}</div>`;
  else grid.innerHTML = list.map(({ s, k }) => {
    const c = computeKit(k), img = k.images[0], edited = diffLines(k.orig, k.parts).any;
    let hdr = '';
    const h = hdrOf(k);
    if (h !== lastLine) { lastLine = h; hdr = `<h3 class="linehdr${S.kitLine ? ' sub' : ''}">${esc(h)} <span class="muted small">${hdrCnt[h]} bộ</span></h3>`; }
    return hdr + `<div class="kit" data-s="${s.id}" data-k="${k.id}">
      <div class="img">${img ? `<img loading="lazy" decoding="async" src="${blobUrl(img)}" alt="">` : '🏍️'}</div>
      <div class="b"><div class="nm">${esc(k.name)}</div>
      <div class="small muted">${c.live.length} món${edited ? ' · <span style="color:var(--warn)">đã chỉnh sửa</span>' : ''}<span class="costcol">${c.miss ? ` · <span style="color:var(--bad)">${c.miss} thiếu giá</span>` : ''}${c.notSold ? ` · <span style="color:#7c3aed">${c.notSold} chưa mở bán</span>` : ''}${(() => { const n = c.live.filter(r => r.warn && ['rare', 'ver', 'dup'].includes(r.warn.kind)).length; return n ? ` · <span style="color:#b45309">⚠️ ${n} mã ít dùng / tính 2 lần</span>` : ''; })()}</span>${loadStock() ? (c.short ? ` · <span style="color:#b91c1c;font-weight:600">${c.short} món thiếu hàng</span>` : ' · <span style="color:#15803d">đủ hàng</span>') : ''}</div>
      <div class="tt costcol"><span class="ttk">Giá vốn:</span> ${fmt(c.total)}</div><div class="tt sellcol">${(() => { const v = sellPrice(c.total, sellCfg('kit')); return v == null ? '<span class="ttk">Giá bán: chưa đặt</span>' : '<span class="ttk">Giá bán:</span> ' + fmt(v); })()}</div></div></div>`;
  }).join('');
  $$('.kit', grid).forEach(el => el.onclick = () => openKit(el.dataset.s, el.dataset.k));
  const sa = $('#kitSearchAll'); if (sa) sa.onclick = () => { S.kitLine = ''; LS.set('kitLine', ''); renderKits(); };

  const sl = $('#kitSessList');
  sl.innerHTML = S.kits.length ? [...S.kits].reverse().map(s => `<div class="sesscard" data-id="${s.id}">
    <div class="t">${esc(s.name)}</div>
    <div class="small muted">${s.kits.length} bộ · ${s.kits.reduce((a, k) => a + k.images.length, 0)} ảnh · ${esc(s.fileName || '')}</div>
    <div class="small muted">Nhập ${fmtDate(s.createdAt)}</div>
    <div class="row" style="gap:6px"><button class="btn sm" data-a="ren">✏️ Đổi tên</button><button class="btn sm bad" data-a="del">🗑️ Xóa</button></div></div>`).join('')
    : '<div class="muted small">Chưa có phiên nào.</div>';
  $$('[data-a]', sl).forEach(b => b.onclick = async () => {
    const id = b.closest('[data-id]').dataset.id, s = S.kits.find(x => x.id === id);
    if (b.dataset.a === 'ren') { const n = await promptBox('Đổi tên phiên', 'Tên mới', s.name); if (n) { s.name = n; await DB.put('kits', s); renderKits(); } }
    if (b.dataset.a === 'del' && await confirmBox(`Xóa phiên bộ nhựa “<b>${esc(s.name)}</b>” (${s.kits.length} bộ)?`, 'Xóa')) {
      await DB.del('kits', id); S.kits = S.kits.filter(x => x.id !== id); toast('Đã xóa phiên'); renderKits();
    }
  });
}
let kdImgIdx = 0;
function openKit(sId, kId) {
  S.kitView = { sId, kId }; kdImgIdx = 0;
  $('#kitList').classList.add('hide'); $('#kitDetail').classList.remove('hide');
  renderKitDetail(); window.scrollTo(0, 0);
}
function curKit() {
  if (!S.kitView) return null;
  const s = S.kits.find(x => x.id === S.kitView.sId); if (!s) return null;
  return { s, k: s.kits.find(x => x.id === S.kitView.kId) };
}
async function saveKit(s) { try { await DB.put('kits', s); } catch (e) { toast('Lỗi lưu: ' + e.message, 'bad'); } }
/** Thùng đồ (khoang chứa đồ, mã Honda 81250…): khách ít khi thay nên cần nhắc khi báo giá cả bộ */
const isTrunkCode = code => /^6?81250/.test(looseCode(code || ''));
function renderKitDetail() {
  const ck = curKit(); if (!ck || !ck.k) { closeKit(); return; }
  const { s, k } = ck;
  const c = computeKit(k);
  const kt = kitPriceTable();
  $('#kdSess').textContent = `Phiên: ${s.name} · Giá vốn: ${kt ? 'bảng giá bộ nhựa cập nhật lúc ' + fmtTime(kt.updatedAt || kt.createdAt) : 'giá có sẵn trong file bộ nhựa'}${kitSaleSource() ? ' · Đối chiếu hàng đang bán: KiotViet' : ''}${loadStock() ? ` · Tồn kho lúc ${fmtTime(loadStock().at)}${c.short ? ` (${c.short} món thiếu hàng)` : ' (đủ hàng)'}` : ''}`;
  $('#kdName').textContent = k.name;
  $('#kdLine').textContent = '🏍️ ' + kitGroups(k).join(' · ') + (kitDoi(k.name) ? ' · Đời ' + kitDoi(k.name) : '');
  $('#kdCount').textContent = c.live.length;
  $('#kdMiss').textContent = c.miss; $('#kdMissBox').className = 'stat costcol ' + (c.miss ? 'bad' : 'ok');
  $('#kdNotSold').textContent = kitSaleSource() ? c.notSold : '—';
  $('#kdTotal').textContent = fmt(c.total);
  if (kdImgIdx >= k.images.length) kdImgIdx = 0;
  const img = k.images[kdImgIdx];
  const big = $('#kdImg');
  big.style.backgroundImage = img ? `url('${blobUrl(img)}')` : ''; big.textContent = img ? '' : '🏍️';
  $('#kdCopyPhoto').classList.toggle('hide', !img);
  $('#kdThumbs').innerHTML = k.images.length > 1 ? k.images.map((b, i) => `<div data-i="${i}" class="${i === kdImgIdx ? 'on' : ''}" style="background-image:url('${blobUrl(b)}')"></div>`).join('') : '';
  $$('#kdThumbs div').forEach(d => d.onclick = () => { kdImgIdx = +d.dataset.i; renderKitDetail(); });

  const scfg = sellCfg('kit'), sellTotal = sellPrice(c.total, scfg);
  // giá bán từng món chỉ có nghĩa với phép × ÷ +% (phép + − áp cho cả bộ)
  const perPart = ['*', '/', '%'].includes(scfg.op) && sellTotal != null;
  const ps = r => perPart ? sellPrice(r.cost, scfg) : null;
  $('#kdSellTotal').textContent = sellTotal == null ? 'Chưa đặt' : fmt(sellTotal);
  const sc = perPart ? 'sellcol' : 'hide';
  const added = new Set(diffLines(k.orig, k.parts).added.map(x => x.id));
  $('#kdTable').innerHTML = `<thead><tr><th class="n">#</th><th>Mã hàng</th><th>Tên chi tiết</th><th>Ghi chú</th><th class="n">SL</th>${loadStock() ? '<th class="n" title="Tồn kho KiotViet">Tồn</th>' : ''}<th class="n costcol">Giá vốn</th><th class="n costcol">Thành tiền (vốn)</th><th class="n ${sc}">Giá bán</th><th class="n ${sc}">Thành tiền (bán)</th><th class="costcol"></th><th class="costcol"></th></tr></thead>
  <tbody>${c.rows.map(r => `<tr class="${r.off ? 'off' : r.cost == null ? 'miss' : r.from === 'manual' ? 'manual' : ''}${r.warn && r.warn.kind !== 'info' ? ' pwarn-' + r.warn.kind : ''}">
    <td class="n muted">${r.i + 1}</td>
    <td class="code">${esc(r.p.code)}${added.has(r.p.id) ? ' <span class="tag info costcol">mới thêm</span>' : ''}${isTrunkCode(r.p.code) ? ' <span class="tag warn">thùng đồ</span>' : ''}</td>
    <td>${esc(r.name)}</td>
    <td class="pnc">${noteCell(r.warn)}${r.off ? ' <span class="tag offtag">đã gạt bỏ, không tính tiền</span>' : ''}</td>
    <td class="n"><span class="sellcol">${fmtQ(r.p.qty)}</span><input class="qty costcol" data-q="${r.i}" value="${fmtQ(r.p.qty)}"></td>
    ${loadStock() ? `<td class="n">${stockCell(r)}</td>` : ''}
    <td class="n costcol">${r.cost == null || r.from === 'manual' ? `<input class="cost" data-i="${r.i}" placeholder="gõ giá…" value="${r.p.manual != null ? fmt(r.p.manual) : ''}">` : fmt(r.cost)}</td>
    <td class="n costcol">${r.off ? `<s class="muted">${fmt(r.amount)}</s>` : `<b>${fmt(r.amount)}</b>`}</td>
    <td class="n ${sc}">${r.off ? '' : fmt(ps(r))}</td><td class="n ${sc}"><b>${r.off || ps(r) == null ? '—' : fmt(ps(r) * r.p.qty)}</b></td>
    <td class="costcol" style="white-space:nowrap">${(r.warn && r.warn.kind !== 'share') || r.off ? `<button class="btn sm ${r.off ? 'pri' : ''}" data-off="${r.i}" title="${r.off ? 'Tính lại mã này vào bộ' : 'Không tính mã này vào giá bộ (vẫn giữ trong danh sách)'}">${r.off ? '↩ Giữ lại' : '🚫 Gạt bỏ'}</button> ` : ''}${r.sold || r.off ? '' : `${loadStock() ? '' : '<span class="tag sold" title="Mã này không có trong bảng hàng đang bán: cần tìm mã thay thế">Chưa mở bán</span> '}<button class="btn sm" data-alt="${r.i}" title="Tìm mã thay thế trong hàng đang bán">🔍 Mã thay thế</button>`}</td>
    <td class="costcol"><button class="btn sm bad" data-del="${r.i}" title="Bớt món này">✕</button></td></tr>`).join('')}</tbody>
  <tfoot><tr><td></td><td colspan="3"><span class="costcol">TỔNG GIÁ VỐN BỘ</span><span class="sellcol">TỔNG GIÁ BÁN CẢ BỘ</span></td><td class="n">${fmtQ(c.live.reduce((a, r) => a + r.p.qty, 0))}</td>${loadStock() ? '<td></td>' : ''}<td class="costcol"></td><td class="n costcol">${fmt(c.total)}</td><td class="${sc}"></td><td class="n sellcol">${sellTotal == null ? '' : fmt(sellTotal)}</td><td class="costcol"></td><td class="costcol"></td></tr></tfoot>`;
  $$('#kdTable input.cost').forEach(inp => inp.onchange = async () => {
    k.parts[+inp.dataset.i].manual = parseNum(inp.value); await saveKit(s); renderKitDetail();
  });
  $$('#kdTable input.qty').forEach(inp => inp.onchange = async () => {
    const v = parseNum(inp.value); if (!v) { toast('Số lượng không hợp lệ', 'bad'); renderKitDetail(); return; }
    k.parts[+inp.dataset.q].qty = v; await saveKit(s); renderKitDetail();
  });
  $$('#kdTable [data-alt]').forEach(b => b.onclick = () => pickAltCode(s, k, +b.dataset.alt));
  $$('#kdTable [data-off]').forEach(b => b.onclick = async () => {
    const p = k.parts[+b.dataset.off]; if (p.off) delete p.off; else p.off = true;
    await saveKit(s); renderKitDetail(); toast(p.off ? `Đã gạt bỏ ${p.code} khỏi giá bộ` : `Đã tính lại ${p.code} vào bộ`);
  });
  renderKitNotes(s, k, c);
  $$('#kdTable [data-del]').forEach(b => b.onclick = async () => {
    k.parts.splice(+b.dataset.del, 1); await saveKit(s); renderKitDetail(); toast('Đã bớt 1 món');
  });
  const trunk = c.rows.filter(r => isTrunkCode(r.p.code));
  const tAmt = trunk.reduce((a, r) => a + (r.amount || 0), 0);
  $('#kdTrunk').innerHTML = trunk.length ? `<div class="notice">⚠️ <b>Bộ này có thùng đồ</b> (${trunk.map(r => `<span class="code">${esc(r.p.code)}</span>`).join(', ')}). Thùng đồ khách ít khi thay, anh hỏi khách có cần không trước khi báo giá cả bộ.<span class="costcol">${trunk.every(r => r.cost != null) && c.total ? ` Giá vốn thùng đồ ${fmt(tAmt)}, bỏ thùng đồ thì tổng vốn còn <b>${fmt(c.total - tAmt)}</b>.` : ''} <button class="btn sm" data-trunk>Bớt thùng đồ khỏi bộ</button></span></div>` : '';
  const tb = $('#kdTrunk [data-trunk]');
  if (tb) tb.onclick = async () => {
    const idx = new Set(trunk.map(r => r.i));
    k.parts = k.parts.filter((p, i) => !idx.has(i)); await saveKit(s); renderKitDetail(); toast('Đã bớt thùng đồ khỏi bộ');
  };
  const d = diffLines(k.orig, k.parts);
  $('#kdNotice').innerHTML = noticeHtml(d, 'Bộ nhựa này');
  $('#kdReset').classList.toggle('hide', !d.any);
  renderSell($('#kitSell'), 'kit', c.total, () => { const v = sellPrice(c.total, sellCfg('kit')); $('#kdSellTotal').textContent = v == null ? 'Chưa đặt' : fmt(v); });
  const list = allKits(), pos = list.findIndex(x => x.k.id === k.id);
  $('#kitPrev').disabled = pos <= 0; $('#kitNext').disabled = pos < 0 || pos >= list.length - 1;
  $('#kitPrev').onclick = () => { const x = list[pos - 1]; if (x) openKit(x.s.id, x.k.id); };
  $('#kitNext').onclick = () => { const x = list[pos + 1]; if (x) openKit(x.s.id, x.k.id); };
}
/** Các mã được giữ khi chọn 1 phiên bản. Nhóm "Đĩa nan" vẫn hợp với nhóm "Đĩa nan, cơ nan" (chung 1 vế) → không gạt */
function verKeepIds(vers, keep) {
  const segs = g => new Set(strip(g.label).replace(NOTE_RARE, '').split(/[,+/;]|\bva\b/).map(x => x.replace(/[()]/g, ' ').replace(/\s+/g, ' ').trim()).filter(Boolean));
  const ks = segs(keep);
  return new Set(vers.filter(g => g.fam === keep.fam && (g === keep || [...segs(g)].some(x => ks.has(x)))).flatMap(g => g.ids));
}
/** Khung cảnh báo ghi chú của bộ: mã ít dùng, mã theo phiên bản (tính 2 lần), mã trùng tên, mã đã gạt bỏ */
function renderKitNotes(s, k, c) {
  const box = $('#kdNotes'); if (!box) return;
  const sum = rows => rows.reduce((a, r) => a + (r.amount || 0), 0);
  const codes = rows => rows.map(r => `<span class="code">${esc(r.p.code)}</span>`).join(', ');
  const live = c.live, off = c.rows.filter(r => r.off);
  const rare = live.filter(r => r.warn && r.warn.kind === 'rare');
  const dup = live.filter(r => r.warn && r.warn.kind === 'dup');
  const vers = c.notes.verList.map(g => ({ ...g, rows: c.rows.filter(r => g.ids.includes(r.p.id)) }));
  const parts = [];
  if (rare.length) parts.push(`<div>⚠️ <b>${rare.length} mã ghi “ít dùng / không bán”</b> đang tính vào giá bộ${sum(rare) ? ` (<b>${fmt(sum(rare))}</b>)` : ''}: ${codes(rare)}. <button class="btn sm" data-nrare>🚫 Gạt bỏ hết mã ít dùng</button></div>`);
  const fams = [...new Set(vers.map(g => g.fam))];
  fams.forEach(f => parts.push(`<div>🔀 <b>${esc((VER_FAM.find(x => x[0] === f) || [0, 0, 'Phiên bản'])[2])}: bộ này liệt kê ${vers.filter(g => g.fam === f).length} loại</b>, cộng hết là tính tiền 2 lần. Chỉ giữ loại đúng xe khách:
    <ul>${vers.map((g, j) => g.fam !== f ? '' : (() => { const on = g.rows.filter(r => !r.off); return `<li><b>${esc(g.label)}</b>: ${codes(g.rows)}${sum(g.rows) ? ` · ${fmt(sum(g.rows))}` : ''}${on.length < g.rows.length ? ` <span class="muted">(đang gạt ${g.rows.length - on.length} mã)</span>` : ''} <button class="btn sm" data-nver="${j}">Chỉ giữ loại này</button></li>`; })()).join('')}</ul></div>`));
  if (dup.length) parts.push(`<div>⧉ <b>${dup.length} mã trùng tên chi tiết</b> (khác mã, có thể đang tính 2 lần): ${codes(dup)}. Xem cột Tên chi tiết rồi gạt bỏ mã thừa.</div>`);
  if (off.length) parts.push(`<div>🚫 <b>Đã gạt bỏ ${off.length} mã</b> khỏi giá bộ${sum(off) ? ` (bớt ${fmt(sum(off))})` : ''}: ${codes(off)}. <button class="btn sm" data-nkeep>↩ Giữ lại hết</button></div>`);
  if (k.notesLoaded !== NOTES_V) parts.unshift(`<div>📂 <b>Bộ này chưa lấy ghi chú từ file gốc</b> nên chưa biết mã nào ít dùng, mã nào của SH 125 / 150 / 160, mã nào dùng chung. <button class="btn sm pri" data-nfile>Chọn file gốc</button> <span class="muted">(chọn file Excel bộ nhựa Honda, lấy cho tất cả các bộ một lần)</span></div>`);
  box.innerHTML = parts.length ? `<div class="notice pnotes costcol">${parts.join('')}</div>` : '';
  const bf = $('[data-nfile]', box); if (bf) bf.onclick = fixKitGroups;
  const save = async msg => { await saveKit(s); renderKitDetail(); toast(msg); };
  const b1 = $('[data-nrare]', box); if (b1) b1.onclick = () => { rare.forEach(r => r.p.off = true); save(`Đã gạt bỏ ${rare.length} mã ít dùng`); };
  const b2 = $('[data-nkeep]', box); if (b2) b2.onclick = () => { off.forEach(r => delete r.p.off); save('Đã tính lại tất cả mã vào bộ'); };
  $$('[data-nver]', box).forEach(b => b.onclick = () => {
    const keep = vers[+b.dataset.nver];
    const fam = vers.filter(g => g.fam === keep.fam), keepIds = verKeepIds(vers, keep);
    fam.forEach(g => g.rows.forEach(r => { if (keepIds.has(r.p.id)) delete r.p.off; else r.p.off = true; }));
    save(`Chỉ giữ phiên bản “${keep.label}”`);
  });
}
/** Gợi ý mã thay thế: tìm trong hàng đang bán các mã có phần đầu giống nhất */
function altCandidates(code, max = 30) {
  const sx = priceIndex(kitSaleSource()); if (!sx) return { prefix: '', list: [] };
  const lc = looseCode(code);
  for (let n = lc.length - 1; n >= 5; n--) {
    const pre = lc.slice(0, n), list = [];
    for (const it of sx.sess.items) if (looseCode(it.code).startsWith(pre)) { list.push(it); if (list.length >= max) break; }
    if (list.length) return { prefix: pre, list };
  }
  return { prefix: '', list: [] };
}
async function pickAltCode(s, k, i) {
  const part = k.parts[i];
  const kx = kitPriceSource() !== 'file' ? priceIndex(kitPriceSource()) : null;
  const body = document.createElement('div');
  const first = altCandidates(part.code);
  body.innerHTML = `<p style="margin-top:0">Mã <b class="code">${esc(part.code)}</b> ${esc(part.name || '')} chưa có trong hàng đang bán.</p>
    <input type="search" data-q placeholder="Tìm mã hoặc tên khác…" style="width:100%" value="${esc(first.prefix)}">
    <p class="small muted" data-info></p>
    <div class="tblwrap" style="max-height:50vh"><table data-t></table></div>`;
  const draw = list => {
    $('[data-info]', body).textContent = list.length ? `${list.length} mã gợi ý, bấm “Chọn” để thay vào bộ nhựa:` : 'Không tìm thấy mã gần giống, thử gõ phần đầu mã ngắn hơn hoặc tên hàng.';
    $('[data-t]', body).innerHTML = `<thead><tr><th>Mã đang bán</th><th>Tên hàng</th><th class="n">Giá vốn</th><th></th></tr></thead><tbody>${list.map((it, j) => {
      const kc = kx ? lookup(kx, it.code) : null, cost = kc && kc.cost != null ? kc.cost : it.cost;
      return `<tr><td class="code">${esc(it.code)}</td><td>${esc(it.name || '')}</td><td class="n">${fmt(cost)}</td><td><button class="btn sm pri" data-j="${j}">Chọn</button></td></tr>`;
    }).join('')}</tbody>`;
    $$('[data-j]', body).forEach(b => b.onclick = async () => {
      const it = list[+b.dataset.j], old = part.code;
      $('.modal-bg [data-x]').click();
      await applyAltCode(old, it, s, k, i);
    });
  };
  draw(first.list);
  let t; $('[data-q]', body).oninput = e => { clearTimeout(t); t = setTimeout(() => draw(searchItems([kitSaleSource()], e.target.value, 30)), 150); };
  await modal({ title: '🔍 Tìm mã thay thế', body, wide: true, buttons: [{ text: 'Đóng', value: null }] });
}
/* Mã thay thế dùng chung: thay trong mọi bộ nhựa của mọi phiên, và nhớ lại để áp cho file bộ nhựa nhập sau */
function altMap() { return LS.get('altMap', {}); }
function replacePart(p, it) { p.code = it.code; p.name = it.name || p.name; p.cost = null; p.manual = null; }
async function applyAltCode(oldCode, it, s, k, i) {
  const lo = looseCode(oldCode), hits = [];
  S.kits.forEach(ss => ss.kits.forEach(kk => kk.parts.forEach((p, j) => { if (looseCode(p.code) === lo && !(ss === s && kk === k && j === i)) hits.push({ ss, kk, p }); })));
  const nKit = new Set(hits.map(h => h.kk).concat([k])).size - 1, nSess = new Set(hits.map(h => h.ss)).size;
  let all = true;
  if (hits.length) {
    all = await modal({ title: 'Thay mã ở đâu?', body: `<p style="margin-top:0">Mã <b class="code">${esc(oldCode)}</b> còn xuất hiện ${hits.length} lần trong ${nKit ? `<b>${nKit} bộ nhựa khác</b>` : 'chính bộ này'} (${nSess} phiên). Thay bằng <b class="code">${esc(it.code)}</b>:</p>`,
      buttons: [{ text: 'Chỉ món này', value: false }, { text: `Thay tất cả (khuyên dùng)`, value: true, cls: 'pri' }] });
    if (all == null) return;
  }
  ensureKit(k); replacePart(k.parts[i], it);
  const changed = new Set([s]);
  if (all) {
    hits.forEach(h => { ensureKit(h.kk); replacePart(h.p, it); changed.add(h.ss); });
    const m = altMap(); m[lo] = { code: it.code, name: it.name || '' }; LS.set('altMap', m);
  }
  for (const ss of changed) await saveKit(ss);
  renderKitDetail();
  toast(all ? `Đã thay ${oldCode} → ${it.code}${hits.length ? ` ở ${hits.length + 1} chỗ, trong ${nKit + 1} bộ nhựa` : ''}. Lần nhập bộ nhựa sau cũng tự thay.` : `Đã thay bằng mã ${it.code}`, 'ok', 5000);
}
/** Áp các mã thay thế đã nhớ cho bộ nhựa mới nhập. Trả về số món đã thay. */
function applyAltMap(kits) {
  const m = altMap(); let n = 0;
  if (!Object.keys(m).length) return 0;
  kits.forEach(k => k.parts.forEach(p => { const r = m[looseCode(p.code)]; if (r && looseCode(r.code) !== looseCode(p.code)) { replacePart(p, r); n++; } }));
  return n;
}
/* ===== Tồn kho: lấy từ file Danh sách hàng hóa xuất từ KiotViet (cột Mã hàng + Tồn kho) ===== */
let STOCK = null;
function loadStock() { if (STOCK === null) STOCK = LS.get('stock', null) || false; return STOCK || null; }
function stockOf(code) { const st = loadStock(); if (!st) return null; const v = st.map[looseCode(code)]; return v == null ? null : v; }
const metaDB = () => new Promise((res, rej) => { const r = indexedDB.open('gkm-meta', 1); r.onupgradeneeded = () => r.result.createObjectStore('kv'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
async function metaGet(k) { try { const db = await metaDB(); return await new Promise(res => { const q = db.transaction('kv').objectStore('kv').get(k); q.onsuccess = () => res(q.result); q.onerror = () => res(null); }); } catch { return null; } }
async function metaSet(k, v) { try { const db = await metaDB(); await new Promise(res => { const t = db.transaction('kv', 'readwrite'); t.objectStore('kv').put(v, k); t.oncomplete = res; t.onerror = res; }); } catch { } }
const fmtTime = t => new Date(t).toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' });
/** Tìm file DanhSachSanPham mới nhất trong thư mục Tải về đã chọn */
async function newestStockFile(dir) {
  let best = null;
  for await (const [name, h] of dir.entries()) {
    if (h.kind !== 'file' || !/^danh ?sach ?san ?pham.*\.(xlsx|xls|csv)$/i.test(strip(name).replace(/[^a-z0-9. _-]/g, ''))) continue;
    const f = await h.getFile();
    if (!best || f.lastModified > best.lastModified) best = f;
  }
  return best;
}
/* ===== Lấy tồn kho tự động qua chương trình GKM Tồn kho (thư mục tonkho, chạy nền trên máy) ===== */
const TK = 'http://127.0.0.1:47321';
const TK_MIN = '1.4'; // bản GKM Tồn kho: cửa sổ đăng nhập ra giữa màn hình + tự đăng nhập
const TK_OLD_MSG = 'Chương trình GKM Tồn kho trên máy đang là <b>bản cũ</b> (cửa sổ đăng nhập có thể bị ẩn, chưa tự đăng nhập được). Vào thư mục app → <b>tonkho</b> → bấm đúp <b>cai-dat.bat</b> một lần để chạy bản mới.';
const tkOld = p => !!p && newer(TK_MIN, p.version);
async function tkPing() {
  try { const r = await fetch(TK + '/ping', { cache: 'no-store', signal: AbortSignal.timeout(2500) }); return r.ok ? await r.json() : null; } catch { return null; }
}
const KV_DEFAULT_SHOP = 'ptxmgkk';
const cleanShop = v => String(v || '').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\.kiotviet\.vn.*$/, '').replace(/[^a-z0-9-]/g, '');
const kvShop = () => cleanShop(LS.get('kvShop', '')) || KV_DEFAULT_SHOP;
async function tkCall(path) {
  const r = await fetch(`${TK}/${path}?shop=${encodeURIComponent(kvShop())}`, { cache: 'no-store', signal: AbortSignal.timeout(120000) });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  try { return await r.json(); } catch { return {}; }
}
/* Đăng nhập KiotViet: chương trình tự điền và bấm Đăng nhập nếu đã lưu tài khoản; không được mới hiện cửa sổ giữa màn hình.
   Trả về 'auto' | 'already' | 'window' | 'old' (chương trình bản cũ) */
async function tkLogin(path = 'login') {
  busy('Đang vào KiotViet, tự đăng nhập nếu được… (tối đa khoảng 1 phút)');
  try { const j = await tkCall(path); return j.how || 'old'; }
  finally { busy(null); }
}
const TK_LOGIN_MSG = {
  auto: ['Đã tự đăng nhập KiotViet.', 'ok'],
  already: ['KiotViet vẫn đang đăng nhập, không cần đăng nhập lại.', 'ok'],
  window: ['Cửa sổ đăng nhập KiotViet đã hiện giữa màn hình. Anh đăng nhập xong nó sẽ tự ẩn đi (lần sau chương trình tự đăng nhập giúp anh).', 'ok'],
  old: ['Đã mở cửa sổ KiotViet. Chương trình GKM Tồn kho đang là bản cũ: bấm đúp tonkho\\cai-dat.bat để cửa sổ ra giữa màn hình và tự đăng nhập.', 'bad']
};
/* ===== Cài đặt: cửa hàng KiotViet, đăng nhập / đổi tài khoản ===== */
async function openSettings() {
  const body = `<div style="font-weight:700;margin-bottom:8px">🔗 KiotViet (lấy tồn kho)</div>
    <label class="fld"><span>Địa chỉ cửa hàng KiotViet</span>
      <div style="display:flex;align-items:center;gap:6px"><input type="text" data-shop value="${esc(kvShop())}" style="flex:1"><span class="muted">.kiotviet.vn</span></div></label>
    <div data-st class="small muted" style="margin:10px 0">Đang kiểm tra chương trình GKM Tồn kho…</div>
    <div style="display:flex;gap:8px;flex-wrap:wrap">
      <button class="btn pri" data-login>🔑 Đăng nhập KiotViet</button>
      <button class="btn" data-switch>🔁 Đổi tài khoản</button>
    </div>
    <p class="small muted" style="margin:12px 0 0">Chương trình dùng một cửa sổ Edge <b>riêng</b> (không đụng tới Chrome đang dùng). Bấm <i>Đăng nhập</i>: nếu đã lưu tài khoản thì chương trình <b>tự điền và bấm Đăng nhập</b>; lỗi hoặc chưa lưu thì cửa sổ hiện <b>giữa màn hình</b> để anh tự đăng nhập, xong nó tự ẩn đi. Tài khoản anh đăng nhập được lưu <b>mã hóa</b> trên máy này (chỉ tài khoản Windows này mở được). <i>Đổi tài khoản</i> sẽ đăng xuất, xóa tài khoản đã lưu rồi mở trang đăng nhập.</p>
    <hr style="border:0;border-top:1px solid #e2e8f0;margin:16px 0 12px">
    ${staffLocked() ? `<div style="font-weight:700;margin-bottom:8px">👥 Máy nhân viên</div>
    <p class="small muted" style="margin:0 0 8px">Máy này đang ở chế độ nhân viên: chỉ xem bộ nhựa, giá bán và tồn kho.</p>
    <button class="btn pri" data-sunlock>🔓 Mở khóa quản lý</button>` : `<div style="font-weight:700;margin-bottom:8px">🔒 Mật khẩu hiện giá vốn</div>
    <div data-pwbox></div>
    <hr style="border:0;border-top:1px solid #e2e8f0;margin:16px 0 12px">
    <div style="font-weight:700;margin-bottom:8px">👥 Máy nhân viên</div>
    <div data-staffbox></div>
    <hr style="border:0;border-top:1px solid #e2e8f0;margin:16px 0 12px">
    <div style="font-weight:700;margin-bottom:8px">🌐 Trang khách (chỉ máy chủ)</div>
    <div data-webbox></div>
    <hr style="border:0;border-top:1px solid #e2e8f0;margin:16px 0 10px">
    <div class="row" style="justify-content:space-between"><div><div style="font-weight:700">🔄 Cập nhật app</div><div class="small muted">Đang dùng v${APP_VERSION}</div></div><button class="btn" data-upd>Kiểm tra bản mới</button></div>`}`;
  await modal({
    title: '⚙️ Cài đặt', body, buttons: [{ text: 'Xong', cls: 'pri', value: true }],
    onOpen: async mb => {
      const closeM = () => $('[data-x]', mb.closest('.modal')).click();
      if (staffLocked()) { $('[data-sunlock]', mb).onclick = async () => { closeM(); if (await staffUnlock()) { LS.set('cust', false); applyCust(); rerender(); } }; }
      else {
      $('[data-upd]', mb).onclick = () => { closeM(); checkUpdate(); };
      const sb = $('[data-staffbox]', mb);
      const drawStaff = () => {
        const c = staffCfg();
        sb.innerHTML = c.on ? `<p class="small muted" style="margin:0 0 8px">✅ Đang bật. Khi khóa, nhân viên chỉ thấy tab Bộ nhựa, giá bán (giá vốn × <b>${esc(c.k || '1,3')}</b>) và tồn kho. Tự khóa sau 15 phút không dùng hoặc khi đóng app.</p>
          <div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn" data-sk>✏️ Đổi hệ số</button><button class="btn" data-spw>🔑 Đổi mật khẩu quản lý</button><button class="btn bad" data-soff>Tắt chế độ</button></div>`
          : `<p class="small muted" style="margin:0 0 8px">Dùng cho máy của nhân viên: không có mật khẩu quản lý thì chỉ xem được bộ nhựa, giá bán và tồn kho; không xem được giá vốn, không vào được Hóa đơn, không sửa được bảng giá.</p><button class="btn pri" data-son>👥 Bật chế độ máy nhân viên</button>`;
        if (!c.on) { $('[data-son]', sb).onclick = async () => { if (await staffEnable()) drawStaff(); }; return; }
        $('[data-sk]', sb).onclick = async () => { const k = await promptBox('Hệ số giá bán cho nhân viên xem', 'Giá bán = giá vốn × (vd 1,3)', c.k || '1,3'); if (k == null) return; if (!(parseFactor(k) > 0)) return toast('Hệ số không hợp lệ', 'bad'); LS.set('staff', { ...staffCfg(), k: String(k).trim() }); drawStaff(); toast('Đã lưu hệ số', 'ok'); };
        $('[data-spw]', sb).onclick = async () => { const pw = await askNewStaffPw('Đổi mật khẩu quản lý'); if (!pw) return; LS.set('staff', { ...staffCfg(), h: pwHash(pw) }); toast('Đã đổi mật khẩu quản lý', 'ok'); };
        $('[data-soff]', sb).onclick = async () => { if (!await confirmBox('Tắt chế độ máy nhân viên? Máy này sẽ dùng đủ chức năng như máy quản lý, không cần mật khẩu.', 'Tắt', false)) return; LS.set('staff', { ...staffCfg(), on: false }); setStaffUntil(0); applyCust(); drawStaff(); toast('Đã tắt chế độ máy nhân viên', 'ok'); };
      };
      drawStaff();
      if (window.webSettings) window.webSettings($('[data-webbox]', mb));
      }
      const box = $('[data-pwbox]', mb);
      const drawPw = () => {
        if (isCust() && costPws().length) {
          box.innerHTML = `<p class="small muted" style="margin:0 0 8px">Đang ẩn giá vốn. Muốn xem hoặc sửa mật khẩu thì mở khóa trước.</p><button class="btn" data-unlock>🔓 Mở khóa</button>`;
          $('[data-unlock]', box).onclick = async () => { if (await askCostPw()) { LS.set('cust', false); applyCust(); S.kitView ? renderKitDetail() : renderKits(); drawPw(); } };
          return;
        }
        box.innerHTML = `<label class="fld"><span>Mỗi dòng một mật khẩu (để trống là không cần mật khẩu)</span><textarea data-pw rows="3" style="font:inherit;padding:8px 10px;border:1px solid #cbd5e1;border-radius:8px;resize:vertical" placeholder="ví dụ: 1234">${esc(costPws().join('\n'))}</textarea></label>
          <label class="fld" style="margin-top:8px"><span>Gợi ý khi quên (không bắt buộc)</span><input type="text" data-pwhint value="${esc(LS.get('costPwHint', ''))}" placeholder="ví dụ: năm mở cửa hàng"></label>
          <p class="small muted" style="margin:8px 0 0">Khi đã đặt mật khẩu, bấm <b>👁 Hiện giá vốn</b> sẽ phải nhập một trong các mật khẩu này. Quên mật khẩu: bấm <i>Quên mật khẩu?</i> ở ô nhập, xem gợi ý hoặc chọn thư mục app để xóa mật khẩu.</p>`;
        $('[data-pw]', box).onchange = e => { const l = [...new Set(e.target.value.split(/\r?\n/).map(x => x.trim()).filter(Boolean))]; LS.set('costPw', l); toast(l.length ? `Đã lưu ${l.length} mật khẩu` : 'Đã bỏ mật khẩu', 'ok', 2500); };
        $('[data-pwhint]', box).onchange = e => LS.set('costPwHint', e.target.value.trim());
      };
      if (box) drawPw();
      const inp = $('[data-shop]', mb), st = $('[data-st]', mb);
      const save = () => { const v = cleanShop(inp.value); if (v) { LS.set('kvShop', v); inp.value = v; } else inp.value = kvShop(); };
      inp.onchange = save;
      const ping = await tkPing();
      st.innerHTML = ping ? (tkOld(ping) ? '⚠️ ' + TK_OLD_MSG : `✅ Chương trình GKM Tồn kho v${esc(ping.version)} đang chạy trên máy này.`) : '⚠️ Chương trình GKM Tồn kho <b>chưa chạy</b>. Vào thư mục app → <b>tonkho</b> → bấm đúp <b>cai-dat.bat</b> (cài một lần).';
      const run = async path => {
        save();
        if (!await tkPing()) return toast('Chương trình GKM Tồn kho chưa chạy. Bấm đúp tonkho\\cai-dat.bat trong thư mục app trước.', 'bad', 6000);
        try { const [m, k] = TK_LOGIN_MSG[await tkLogin(path)]; toast(m, k, 8000); }
        catch (e) {
          if (path === 'logout' && /404/.test(e.message)) { try { await tkCall('login'); } catch { } return toast('Chương trình GKM Tồn kho đang là bản cũ, chưa tự đăng xuất được. Trong cửa sổ vừa mở anh bấm Đăng xuất rồi đăng nhập tài khoản khác (hoặc khởi động lại máy để dùng bản mới).', 'bad', 9000); }
          toast('Không mở được cửa sổ đăng nhập: ' + e.message, 'bad', 6000);
        }
      };
      $('[data-login]', mb).onclick = () => run('login');
      $('[data-switch]', mb).onclick = async () => { if (await confirmBox('Đăng xuất tài khoản KiotViet hiện tại trong cửa sổ riêng và đăng nhập tài khoản khác?', 'Đổi tài khoản', false)) run('logout'); };
    }
  });
}
async function stockAuto() {
  const shop = kvShop();
  busy('Đang vào KiotViet lấy tồn kho… (khoảng 20 – 60 giây)');
  let r;
  try { r = await fetch(`${TK}/export?shop=${encodeURIComponent(shop)}`, { cache: 'no-store', signal: AbortSignal.timeout(240000) }); }
  catch (e) { busy(null); return toast('Không lấy được tồn kho: ' + (e.name === 'TimeoutError' ? 'quá lâu không xong' : e.message), 'bad', 5000); }
  if (r.status === 409) {
    busy(null);
    const go = await modal({ title: '🔑 Cần đăng nhập KiotViet', body: `<p style="margin-top:0">Chương trình lấy tồn kho dùng một cửa sổ Edge <b>riêng</b> (không đụng tới Chrome anh đang dùng). Cửa sổ đó chưa đăng nhập KiotViet hoặc đã hết hạn đăng nhập.</p>
      <p>Bấm <b>Đăng nhập</b>: chương trình tự điền tài khoản đã lưu và bấm Đăng nhập, xong tự lấy tồn kho luôn. Nếu chưa lưu hoặc KiotViet báo lỗi, cửa sổ đăng nhập <b>${esc(shop)}</b> hiện giữa màn hình để anh tự đăng nhập; xong nó tự ẩn đi, anh bấm lại nút Lấy tồn kho. Đổi cửa hàng hoặc tài khoản: vào <b>⚙️ Cài đặt</b>.</p>${tkOld(await tkPing()) ? `<p class="small" style="color:#b45309">⚠️ ${TK_OLD_MSG}</p>` : ''}`,
      buttons: [{ text: '⚙️ Cài đặt', value: 'shop' }, { text: '🔑 Đăng nhập', value: 'login', cls: 'pri' }] });
    if (go === 'shop') { await openSettings(); return; }
    if (go === 'login') {
      let how;
      try { how = await tkLogin(); } catch (e) { return toast('Không mở được cửa sổ đăng nhập: ' + e.message, 'bad', 6000); }
      if (how === 'auto' || how === 'already') { toast(TK_LOGIN_MSG[how][0] + ' Đang lấy tồn kho…', 'ok', 4000); return stockAuto(); }
      const [m, k] = TK_LOGIN_MSG[how]; toast(m + (how === 'window' ? ' Xong anh bấm lại Lấy tồn kho.' : ''), k, 9000);
    }
    return;
  }
  if (!r.ok) {
    busy(null);
    let m = 'HTTP ' + r.status; try { m = (await r.json()).message || m; } catch { }
    return toast('Không lấy được tồn kho: ' + m, 'bad', 6000);
  }
  const blob = await r.blob();
  let name = 'DanhSachSanPham.xlsx'; try { name = decodeURIComponent(r.headers.get('X-File-Name') || name); } catch { }
  busy(null);
  await loadStockFile(new File([blob], name, { lastModified: Date.now() }));
}
async function fetchStock() {
  if (await tkPing()) return stockAuto();
  const how = await modal({ title: '📦 Lấy tồn kho', body: `<p style="margin-top:0"><b>Chương trình GKM Tồn kho chưa chạy trên máy này.</b> Chương trình giúp app tự vào KiotViet lấy tồn kho mới nhất (dùng cửa sổ Edge riêng, không đụng Chrome của anh).</p>
    <p>Cài một lần: mở thư mục app, vào thư mục <b>tonkho</b>, bấm đúp file <b>cai-dat.bat</b>. Xong quay lại bấm nút Lấy tồn kho.</p>
    <p class="small muted" style="margin-bottom:0">Hoặc dùng cách cũ: xuất file Danh sách hàng hóa từ KiotViet rồi lấy từ thư mục Tải về.</p>`,
    buttons: [{ text: 'Dùng file trong Tải về', value: 'file' }, { text: 'Đã cài, thử lại', value: 'retry', cls: 'pri' }] });
  if (how === 'retry') { if (await tkPing()) return stockAuto(); return toast('Vẫn chưa thấy chương trình GKM Tồn kho chạy. Hãy bấm đúp tonkho\\cai-dat.bat trong thư mục app.', 'bad', 6000); }
  if (how === 'file') return fetchStockFromDownloads();
}
async function fetchStockFromDownloads() {
  let file = null;
  if (typeof window.showDirectoryPicker === 'function') {
    let dir = await metaGet('dlDir');
    if (dir) { try { if ((await dir.requestPermission({ mode: 'read' })) !== 'granted') dir = null; } catch { dir = null; } }
    if (!dir) {
      const ok = await modal({ title: '📦 Lấy tồn kho', body: `<p style="margin-top:0">Lần đầu, anh chọn thư mục <b>Tải về (Downloads)</b>, nơi máy lưu file xuất từ KiotViet. Lần sau app tự tìm file mới nhất ở đó.</p>`,
        buttons: [{ text: 'Hủy', value: false }, { text: 'Chọn thư mục', value: true, cls: 'pri' }] });
      if (!ok) return;
      try { dir = await window.showDirectoryPicker({ id: 'gkm-downloads', startIn: 'downloads', mode: 'read' }); await metaSet('dlDir', dir); }
      catch (e) { if (e.name !== 'AbortError') toast('Không mở được thư mục: ' + e.message, 'bad'); return; }
    }
    file = await newestStockFile(dir);
    if (!file) { toast('Chưa thấy file DanhSachSanPham trong thư mục ' + dir.name + '. Vào KiotViet → Hàng hóa → Xuất file trước.', 'bad', 6000); return; }
    const ageMin = (Date.now() - file.lastModified) / 60000;
    if (ageMin > 30 && !await confirmBox(`File mới nhất là <b>${esc(file.name)}</b>, xuất lúc <b>${fmtTime(file.lastModified)}</b> (${ageMin > 1440 ? Math.round(ageMin / 1440) + ' ngày' : ageMin > 90 ? Math.round(ageMin / 60) + ' giờ' : Math.round(ageMin) + ' phút'} trước), có thể đã cũ.<br><br>Muốn tồn kho mới nhất: vào KiotViet → <b>Hàng hóa</b> → <b>Xuất file</b>, rồi bấm lại nút này.`, 'Vẫn dùng file này', false)) return;
  } else {
    file = await pickFile(); if (!file) return;
  }
  await loadStockFile(file);
}
async function loadStockFile(file) {
  let r;
  try { r = await readWorkbook(file); } catch (e) { return toast('Không đọc được file: ' + e.message, 'bad'); }
  for (const sh of r.sheets) {
    for (let h = 0; h < Math.min(10, sh.raw.length); h++) {
      const row = sh.raw[h].map(x => strip(x));
      const ci = row.indexOf('ma hang'), ti = row.findIndex(x => x === 'ton kho' || x === 'ton');
      if (ci < 0 || ti < 0) continue;
      const map = {}; let n = 0;
      for (let i = h + 1; i < sh.raw.length; i++) {
        const code = looseCode(sh.raw[i][ci]); if (!code) continue;
        const v = parseNum(sh.raw[i][ti]); map[code] = v == null ? 0 : v; n++;
      }
      STOCK = { at: file.lastModified || Date.now(), fileName: file.name, n, map };
      if (!LS.set('stock', STOCK)) toast('Bộ nhớ trình duyệt đầy, tồn kho chỉ dùng được tới khi đóng app.', 'bad', 6000);
      // cùng file đó có Giá vốn, Giá bán, Tên hàng: thay luôn bảng giá hóa đơn đang dùng
      let np = null;
      try { busy('Đang cập nhật bảng giá…'); np = await importPrices(file, defaultPriceId('inv'), 'inv', { wb: r, auto: true }); } catch (e) { console.error(e); } finally { busy(null); }
      renderStockBtn(); renderInvoice();
      if (S.kitView) renderKitDetail(); else renderKits();
      return toast(`Đã cập nhật từ KiotViet: tồn kho ${n.toLocaleString('vi-VN')} mã${np ? ` và bảng giá ${np.toLocaleString('vi-VN')} sản phẩm` : ' (bảng giá chưa cập nhật được: file thiếu cột Giá vốn)'}. File xuất lúc ${fmtTime(STOCK.at)}.`, np ? 'ok' : 'bad', 6000);
    }
  }
  toast('File này không có cột “Mã hàng” và “Tồn kho”. Hãy dùng file Danh sách hàng hóa xuất từ KiotViet.', 'bad', 6000);
}
function renderStockBtn() {
  const st = loadStock();
  const html = st ? `🔄 Cập nhật KiotViet <span style="font-weight:400;opacity:.8">(lúc ${fmtTime(st.at)})</span>` : '📦 Lấy bảng giá &amp; tồn kho KiotViet';
  const title = st ? `Bảng giá và tồn kho đang dùng lấy lúc ${fmtTime(st.at)}. Bấm để lấy lại mới nhất từ KiotViet.` : 'Lấy bảng giá (giá vốn, giá bán, tên hàng) và tồn kho mới nhất từ KiotViet';
  $$('#kvBtn').forEach(x => { x.innerHTML = html; x.title = title; });
}
const stockCell = r => !loadStock() ? '' : !r.sold ? `<span class="tag out" title="Mã này chưa mở bán">${r.stock > 0 ? fmtQ(r.stock) + ' · ' : ''}Chưa bán</span>` : r.stock == null ? '<span class="tag out" title="Không thấy mã này trong KiotViet">Không có</span>' : r.stock <= 0 ? '<span class="tag out">Hết</span>' : r.stock < r.p.qty ? `<span class="tag out">${fmtQ(r.stock)}</span>` : fmtQ(r.stock);
function kitLookup(code) {
  const src = kitPriceSource();
  return (src && src !== 'file' ? lookup(priceIndex(src), code) : null) || (kitSaleSource() ? lookup(priceIndex(kitSaleSource()), code) : null);
}
/** In phiếu nhặt hàng: danh sách mã để đi nhặt nhựa trong kho (không có giá) */
async function printKitQuote() {
  const ck = curKit(); if (!ck) return;
  const { k, s: sess } = ck, c = computeKit(k), st = loadStock();
  const img = k.images[kdImgIdx] || k.images[0];
  const notes = noticeText(diffLines(k.orig, k.parts), 'Bộ nhựa');
  const totalQty = c.live.reduce((a, r) => a + r.p.qty, 0);
  const stockTd = r => !st ? '' : `<td class="n">${!r.sold ? 'Chưa bán' : r.stock == null ? 'Không có' : r.stock <= 0 ? '<b>HẾT</b>' : r.stock < r.p.qty ? `<b>${fmtQ(r.stock)} (thiếu)</b>` : fmtQ(r.stock)}</td>`;
  $('#printArea').innerHTML = `
    <div class="pq pk">
      <div class="pq-h"><div><div class="pq-brand">GKM</div><div class="pq-sub">PHIẾU NHẶT HÀNG BỘ NHỰA</div></div><div class="pq-date">In lúc ${new Date().toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit', year: 'numeric' })}</div></div>
      <div class="pk-top">
        ${img ? `<img class="pk-img" src="${blobUrl(img)}" alt="">` : ''}
        <div><h1>${esc(k.name)}</h1>
          <div class="pk-meta">${c.live.length} mã · tổng ${fmtQ(totalQty)} món${st ? ` · Tồn kho KiotViet lúc ${fmtTime(st.at)}${c.short ? ` · <b>${c.short} món thiếu hàng</b>` : ' · đủ hàng'}` : ''}</div>
          <div class="pk-sign">Người nhặt: ............................ &nbsp; Ngày: ......../......../........</div>
        </div>
      </div>
      <table><thead><tr><th class="ck">✓</th><th>#</th><th>Mã hàng</th><th>Tên chi tiết</th><th class="n">SL</th>${st ? '<th class="n">Tồn</th>' : ''}<th>Ghi chú</th></tr></thead>
      <tbody>${c.live.map((r, n) => `<tr${st && (!r.sold || r.stock == null || r.stock < r.p.qty) ? ' class="pk-short"' : ''}><td class="ck"><span class="box"></span></td><td>${n + 1}</td><td class="pk-code">${esc(r.p.code)}</td><td>${esc(r.name)}</td><td class="n pk-qty">${fmtQ(r.p.qty)}</td>${stockTd(r)}<td class="pk-note"></td></tr>`).join('')}</tbody></table>
      ${notes.length ? `<div class="pq-note">${notes.map(esc).join('<br>')}</div>` : ''}
    </div>`;
  const im = $('#printArea img');
  const go = () => { document.body.classList.add('printing'); window.print(); };
  if (im && !im.complete) { im.onload = im.onerror = go; } else go();
}
window.addEventListener('afterprint', () => document.body.classList.remove('printing'));
/* ===== Phiếu nhặt hàng dạng ảnh: chép rồi dán thẳng vào Zalo ===== */
function loadImg(src) { return new Promise(res => { if (!src) return res(null); const im = new Image(); im.onload = () => res(im); im.onerror = () => res(null); im.src = src; }); }
function wrapText(ctx, text, maxW) {
  const words = String(text || '').split(/\s+/).filter(Boolean), lines = []; let cur = '';
  for (const w of words) { const t = cur ? cur + ' ' + w : w; if (ctx.measureText(t).width <= maxW || !cur) cur = t; else { lines.push(cur); cur = w; } }
  if (cur) lines.push(cur); return lines.length ? lines : [''];
}
const pickStockText = (r, st) => !st ? '' : !r.sold ? 'Chưa bán' : r.stock == null ? 'Không có' : r.stock <= 0 ? 'HẾT' : r.stock < r.p.qty ? fmtQ(r.stock) + ' (thiếu)' : fmtQ(r.stock);
/** Vẽ phiếu nhặt hàng lên canvas (không có giá). Chạy 2 lần: lần đầu đo chiều cao, lần sau vẽ thật. */
function drawPick(ctx, q, img) {
  const W = 1080, P = 40, F = 'Arial, Helvetica, sans-serif', M = 'Consolas, "Courier New", monospace', BLUE = '#1565c0';
  let y = 0;
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, W, 99999);
  ctx.fillStyle = BLUE; ctx.fillRect(0, 0, W, 96);
  ctx.fillStyle = '#fff'; ctx.textAlign = 'left'; ctx.font = `900 46px ${F}`; ctx.fillText('GKM', P, 60);
  ctx.font = `700 19px ${F}`; ctx.fillText('PHIẾU NHẶT HÀNG BỘ NHỰA', P, 85);
  ctx.textAlign = 'right'; ctx.font = `400 20px ${F}`; ctx.fillText(new Date().toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit', year: 'numeric' }), W - P, 60); ctx.textAlign = 'left';
  y = 96 + 24;
  // ảnh nhỏ + tên bộ
  let tx = P, top = y;
  if (img) { const r = Math.min(200 / img.width, 140 / img.height), iw = img.width * r, ih = img.height * r; ctx.drawImage(img, P, y, iw, ih); tx = P + 220; }
  ctx.fillStyle = '#0f172a'; ctx.font = `700 32px ${F}`;
  let ty = y + 34;
  for (const l of wrapText(ctx, q.k.name, W - P - tx)) { ctx.fillText(l, tx, ty); ty += 40; }
  ctx.fillStyle = '#475569'; ctx.font = `400 21px ${F}`;
  ctx.fillText(`${q.rows.length} mã · tổng ${fmtQ(q.totalQty)} món${q.st ? ` · ${q.short ? q.short + ' món thiếu hàng' : 'đủ hàng'}` : ''}`, tx, ty + 4);
  y = Math.max(ty + 20, img ? top + 150 : 0) + 10;
  // bảng
  const cols = [['#', 50, 'c'], ['Mã hàng', 290, 'l'], ['Tên chi tiết', 0, 'l'], ['SL', 70, 'r']];
  if (q.st) cols.push(['Tồn', 140, 'r']);
  const fixed = cols.reduce((a, c) => a + c[1], 0); cols.find(c => !c[1])[1] = W - 2 * P - fixed;
  const xs = []; cols.reduce((x, c) => { xs.push(x); return x + c[1]; }, P);
  const cell = (txt, i, yy, font) => {
    const [, w, al] = cols[i], pad = 10;
    ctx.textAlign = al === 'r' ? 'right' : al === 'c' ? 'center' : 'left'; ctx.font = font;
    const lines = i === 2 ? wrapText(ctx, txt, w - 2 * pad) : [String(txt)];
    const x = al === 'r' ? xs[i] + w - pad : al === 'c' ? xs[i] + w / 2 : xs[i] + pad;
    lines.forEach((l, j) => ctx.fillText(l, x, yy + 32 + j * 28));
  };
  ctx.fillStyle = '#e3f0ff'; ctx.fillRect(P, y, W - 2 * P, 48);
  ctx.fillStyle = '#0f172a'; cols.forEach((c, i) => cell(c[0], i, y + 1, `700 21px ${F}`));
  y += 48;
  q.rows.forEach((r, n) => {
    ctx.font = `400 21px ${F}`;
    const h = Math.max(50, 22 + 28 * wrapText(ctx, r.name, cols[2][1] - 20).length);
    const short = q.st && (!r.sold || r.stock == null || r.stock < r.p.qty);
    if (short) { ctx.fillStyle = '#fee2e2'; ctx.fillRect(P, y, W - 2 * P, h); } else if (n % 2) { ctx.fillStyle = '#f8fafc'; ctx.fillRect(P, y, W - 2 * P, h); }
    ctx.fillStyle = '#0f172a';
    cell(n + 1, 0, y, `400 21px ${F}`);
    cell(r.p.code, 1, y, `700 25px ${M}`);
    cell(r.name, 2, y, `400 21px ${F}`);
    cell(fmtQ(r.p.qty), 3, y, `700 25px ${F}`);
    if (q.st) { ctx.fillStyle = short ? '#b91c1c' : '#0f172a'; cell(pickStockText(r, q.st), 4, y, `${short ? 700 : 400} 21px ${F}`); ctx.fillStyle = '#0f172a'; }
    ctx.strokeStyle = '#e2e8f0'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(P, y + h); ctx.lineTo(W - P, y + h); ctx.stroke();
    y += h;
  });
  ctx.textAlign = 'left'; y += 20;
  if (q.st) { ctx.fillStyle = '#64748b'; ctx.font = `400 18px ${F}`; ctx.fillText(`Tồn kho KiotViet lúc ${fmtTime(q.st.at)}. Dòng đỏ: hết, thiếu hoặc chưa mở bán.`, P, y + 18); y += 30; }
  if (q.notes.length) {
    ctx.fillStyle = '#7c2d12'; ctx.font = `400 19px ${F}`;
    for (const n of q.notes) for (const l of wrapText(ctx, n, W - 2 * P)) { ctx.fillText(l, P, y + 20); y += 27; }
  }
  return y + 30;
}
function pickData() {
  const ck = curKit(); if (!ck) return null;
  const { k } = ck, c = computeKit(k), st = loadStock();
  return { k, c, rows: c.live, st, short: c.short, totalQty: c.live.reduce((a, r) => a + r.p.qty, 0), notes: noticeText(diffLines(k.orig, k.parts), 'Bộ nhựa') };
}
async function quoteImage() {
  const q = pickData(); if (!q) return;
  const { k } = q;
  const img = await loadImg(blobUrl(k.images[kdImgIdx] || k.images[0]));
  const cv = document.createElement('canvas'); cv.width = 1080; cv.height = 4000;
  const H = drawPick(cv.getContext('2d'), q, img);
  cv.height = H; drawPick(cv.getContext('2d'), q, img);
  const blob = await new Promise(r => cv.toBlob(r, 'image/png'));
  const url = URL.createObjectURL(blob);
  const fname = 'PhieuNhat_' + strip(k.name).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) + '.png';
  const text = `${k.name}\n` + q.rows.map((r, n) => `${n + 1}. ${r.p.code} x${fmtQ(r.p.qty)}${q.st ? ` (tồn ${pickStockText(r, q.st)})` : ''} - ${r.name}`).join('\n');
  const copyImg = async () => {
    try { await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]); toast('Đã chép ảnh phiếu nhặt. Mở Zalo, bấm vào ô chat rồi nhấn Ctrl+V.', 'ok', 5000); return true; }
    catch { toast('Máy không cho chép ảnh tự động, hãy bấm Tải ảnh rồi gửi file.', 'bad', 5000); return false; }
  };
  const copyText = async () => {
    try { await navigator.clipboard.writeText(text); toast('Đã chép danh sách mã dạng chữ. Dán vào Zalo bằng Ctrl+V.', 'ok', 4500); }
    catch { toast('Không chép được, thử lại.', 'bad'); }
  };
  const copied = await copyImg();
  for (;;) {
    const go = await modal({ title: '🖼️ Phiếu nhặt hàng (gửi Zalo)', wide: true,
      body: `<p class="small" style="margin-top:0">${copied ? '✅ <b>Đã chép ảnh.</b> Mở Zalo, bấm vào ô chat rồi nhấn <kbd>Ctrl</kbd>+<kbd>V</kbd> để gửi.' : 'Bấm <b>Tải ảnh</b> rồi gửi file ảnh qua Zalo.'} Muốn gửi dạng chữ (chép từng mã được) thì bấm <b>Chép mã dạng chữ</b>.</p>
        <div style="max-height:62vh;overflow:auto;border:1px solid var(--line);border-radius:10px;background:#f8fafc;text-align:center"><img src="${url}" style="max-width:100%;display:block;margin:0 auto"></div>`,
      buttons: [{ text: '⬇️ Tải ảnh', value: 'dl' }, { text: '📝 Chép mã dạng chữ', value: 'txt' }, { text: '📋 Chép lại ảnh', value: 'copy' }, { text: 'Xong', cls: 'pri', value: null }] });
    if (go === 'copy') await copyImg();
    else if (go === 'txt') await copyText();
    else if (go === 'dl') { const a = document.createElement('a'); a.href = url; a.download = fname; document.body.appendChild(a); a.click(); a.remove(); }
    else break;
  }
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}
/* ===== Mật khẩu hiện giá vốn (đặt ở Cài đặt, có thể nhiều mật khẩu) ===== */
const costPws = () => (LS.get('costPw', []) || []).filter(Boolean);
async function askCostPw() {
  const pws = costPws(); if (!pws.length) return true;
  for (;;) {
    const v = await modal({ title: '🔒 Nhập mật khẩu', body: `<label class="fld"><span>Mật khẩu để hiện giá vốn</span><input type="password" autofocus autocomplete="off"></label><div data-err class="small" style="color:var(--bad);margin-top:6px"></div>`,
      buttons: [{ text: 'Quên mật khẩu?', value: 'forgot' }, { text: 'Hủy', value: null }, { text: 'Mở', cls: 'pri', value: mb => ({ pw: $('input', mb).value }) }] });
    if (v == null) return false;
    if (v === 'forgot') { if (await forgotCostPw()) return true; continue; }
    if (pws.includes(v.pw.trim())) return true;
    toast('Sai mật khẩu', 'bad', 2500);
  }
}
/** Quên mật khẩu: xem gợi ý, hoặc chọn thư mục app (chứng tỏ là người quản lý máy) để xóa hết mật khẩu */
async function forgotCostPw() {
  const hint = LS.get('costPwHint', '');
  const go = await modal({ title: '🔑 Quên mật khẩu', body: `${hint ? `<p style="margin-top:0">Gợi ý: <b>${esc(hint)}</b></p>` : ''}
    <p${hint ? '' : ' style="margin-top:0"'}>Vẫn không nhớ: bấm <b>Xóa mật khẩu</b> rồi chọn <b>thư mục app</b> (thư mục chứa <code>index.html</code>) để xác nhận anh là người quản lý máy. App sẽ xóa hết mật khẩu và hiện giá vốn, anh vào <b>⚙️ Cài đặt</b> đặt lại.</p>`,
    buttons: [{ text: 'Quay lại', value: false }, { text: 'Xóa mật khẩu', cls: 'pri', value: true }] });
  if (!go) return false;
  if (typeof window.showDirectoryPicker !== 'function') { toast('Trình duyệt này không hỗ trợ, hãy dùng Chrome hoặc Edge.', 'bad', 5000); return false; }
  let dir;
  try { dir = await window.showDirectoryPicker({ id: 'gkm-app', mode: 'read' }); } catch { return false; }
  try {
    const txt = await (await (await dir.getFileHandle('app.js')).getFile()).text();
    await dir.getFileHandle('index.html');
    if (!txt.includes('APP_VERSION')) throw 0;
  } catch { toast('Đây không phải thư mục app GKM.', 'bad', 4000); return false; }
  LS.set('costPw', []);
  toast('Đã xóa hết mật khẩu. Vào ⚙️ Cài đặt để đặt lại.', 'ok', 5000);
  return true;
}
async function toggleCust() {
  if (staffLocked()) { if (await staffUnlock()) { LS.set('cust', false); applyCust(); rerender(); } return; }
  const on = !!LS.get('cust', false);
  if (on && !await askCostPw()) return;
  LS.set('cust', !on); applyCust(); rerender();
}
const rerender = () => { S.kitView ? renderKitDetail() : renderKits(); };
const isCust = () => staffLocked() || !!LS.get('cust', false);
function applyCust() {
  const on = isCust(), lk = staffLocked();
  document.body.classList.toggle('cust', on);
  document.body.classList.toggle('staff', lk);
  $('#lockBtn').classList.toggle('hide', !(staffCfg().on && !lk));
  if (lk) showTab('kits');
  if (window.webRenderBtn) window.webRenderBtn();
  $$('[data-cust]').forEach(b => {
    b.classList.toggle('on', on);
    b.textContent = lk ? '🔓 Quản lý' : on ? '👁 Hiện giá vốn' : '🙈 Ẩn giá vốn';
    b.title = lk ? 'Máy nhân viên: nhập mật khẩu quản lý để xem giá vốn và dùng đủ chức năng' : on ? 'Đang ở chế độ cho khách xem: giá vốn bị ẩn' : 'Ẩn giá vốn để đưa màn hình cho khách xem (chỉ hiện giá bán)';
  });
}

/* ===== Chế độ máy nhân viên: không mật khẩu chỉ xem bộ nhựa, giá bán và tồn kho ===== */
const STAFF_IDLE = 15 * 60 * 1000;
const staffCfg = () => LS.get('staff', {}) || {};
function pwHash(t) { // băm đơn giản để không lưu mật khẩu dạng chữ
  let h1 = 0x811c9dc5, h2 = 0x1234567;
  const str = 'gkm|' + String(t).trim();
  for (let i = 0; i < str.length; i++) { const c = str.charCodeAt(i); h1 = Math.imul(h1 ^ c, 16777619); h2 = Math.imul(h2 + c, 2654435761) ^ (h2 >>> 13); }
  return (h1 >>> 0).toString(36) + '.' + (h2 >>> 0).toString(36);
}
const staffUntil = () => { try { return +sessionStorage.getItem('gkm.staffUntil') || 0; } catch { return 0; } };
const setStaffUntil = v => { try { v ? sessionStorage.setItem('gkm.staffUntil', String(v)) : sessionStorage.removeItem('gkm.staffUntil'); } catch { } };
function staffLocked() { return !!staffCfg().on && staffUntil() < Date.now(); }
function staffLock() { setStaffUntil(0); applyCust(); rerender(); renderInvoice(); toast('Đã khóa. Máy đang ở chế độ nhân viên.', 'ok', 3000); }
function staffTouch() { if (staffCfg().on && !staffLocked()) setStaffUntil(Date.now() + STAFF_IDLE); }
const newRecCode = () => { const a = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; let r = ''; const b = crypto.getRandomValues(new Uint8Array(8)); b.forEach((x, i) => { r += a[x % a.length]; if (i === 3) r += '-'; }); return r; };
async function showRecCode(code) {
  await modal({ title: '🗝️ Mã khôi phục', body: `<p style="margin-top:0">Chụp lại hoặc ghi ra giấy, <b>cất riêng, không để ở máy nhân viên</b>. Khi quên mật khẩu quản lý, dùng mã này để đặt lại.</p>
    <div style="font:700 30px Consolas,monospace;letter-spacing:.08em;text-align:center;padding:14px;border:2px dashed var(--pri);border-radius:12px">${code}</div>`, buttons: [{ text: 'Đã ghi lại', cls: 'pri', value: true }] });
}
/** Hỏi mật khẩu mới (2 lần) */
async function askNewStaffPw(title) {
  for (;;) {
    const v = await modal({ title, body: `<label class="fld"><span>Mật khẩu quản lý</span><input type="password" data-npa autocomplete="new-password" autofocus></label>
      <label class="fld" style="margin-top:8px"><span>Nhập lại</span><input type="password" data-npb autocomplete="new-password"></label>`,
      buttons: [{ text: 'Hủy', value: null }, { text: 'Lưu', cls: 'pri', value: mb => [$('[data-npa]', mb).value.trim(), $('[data-npb]', mb).value.trim()] }] });
    if (!v) return null;
    if (!v[0]) { toast('Chưa nhập mật khẩu', 'bad'); continue; }
    if (v[0] !== v[1]) { toast('Hai lần nhập không giống nhau', 'bad'); continue; }
    return v[0];
  }
}
async function staffEnable() {
  const pw = await askNewStaffPw('👥 Bật chế độ máy nhân viên'); if (!pw) return false;
  const k = await promptBox('Hệ số giá bán cho nhân viên xem', 'Giá bán = giá vốn × (vd 1,3)', staffCfg().k || '1,3');
  if (k == null) return false;
  if (!(parseFactor(k) > 0)) { toast('Hệ số không hợp lệ', 'bad'); return false; }
  const rec = newRecCode();
  LS.set('staff', { on: true, h: pwHash(pw), r: pwHash(rec.replace('-', '')), k: String(k).trim() });
  await showRecCode(rec);
  setStaffUntil(Date.now() + STAFF_IDLE); applyCust();
  toast('Đã bật chế độ máy nhân viên. Bấm 🔒 Khóa hoặc đóng app là nhân viên chỉ xem được giá bán và tồn kho.', 'ok', 6000);
  return true;
}
async function staffUnlock() {
  const c = staffCfg();
  for (;;) {
    const v = await modal({ title: '🔓 Mở khóa quản lý', body: `<label class="fld"><span>Mật khẩu quản lý</span><input type="password" autocomplete="off" autofocus></label>`,
      buttons: [{ text: 'Quên mật khẩu?', value: 'forgot' }, { text: 'Hủy', value: null }, { text: 'Mở', cls: 'pri', value: mb => ({ pw: $('input', mb).value }) }] });
    if (v == null) return false;
    if (v === 'forgot') {
      const code = await promptBox('Đặt lại bằng mã khôi phục', 'Mã khôi phục (vd ABCD-1234)', '');
      if (!code) continue;
      if (pwHash(code.toUpperCase().replace(/[^A-Z0-9]/g, '')) !== c.r) { toast('Mã khôi phục không đúng', 'bad', 3000); continue; }
      const pw = await askNewStaffPw('Đặt mật khẩu quản lý mới'); if (!pw) continue;
      const rec = newRecCode();
      LS.set('staff', { ...c, h: pwHash(pw), r: pwHash(rec.replace('-', '')) });
      await showRecCode(rec);
      setStaffUntil(Date.now() + STAFF_IDLE); applyCust(); renderInvoice(); return true;
    }
    if (pwHash(v.pw) === c.h) { setStaffUntil(Date.now() + STAFF_IDLE); applyCust(); renderInvoice(); toast('Đã mở khóa. Tự khóa lại sau 15 phút không dùng hoặc khi đóng app.', 'ok', 4000); return true; }
    toast('Sai mật khẩu', 'bad', 2500);
  }
}
/** Làm mới: đưa mọi bộ nhựa về bản gốc (bỏ mã thay thế, thêm/bớt/SL), quên mã thay thế đã nhớ, xóa hóa đơn đang làm.
 *  Giữ nguyên bảng giá vốn, các phiên bộ nhựa gốc, ảnh xe và giá vốn tự điền tay. */
async function resetWork() {
  let nKit = 0;
  const dirty = [];
  S.kits.forEach(ss => { let ch = false; ss.kits.forEach(k => { if (k.origFull && diffLines(k.orig, k.parts).any) { nKit++; ch = true; } }); if (ch) dirty.push(ss); });
  const nAlt = Object.keys(altMap()).length, hasInv = !!S.invoice;
  if (!nKit && !nAlt && !hasInv) return toast('Không có gì cần làm mới: bộ nhựa đang là bản gốc và chưa có hóa đơn.', 'ok', 3500);
  const li = [];
  if (nKit) li.push(`<li>Đưa <b>${nKit} bộ nhựa</b> đã sửa (mã thay thế, gạt bỏ, thêm / bớt món, số lượng) về bản gốc trong file</li>`);
  if (nAlt) li.push(`<li>Quên <b>${nAlt} mã thay thế</b> đã nhớ (lần nhập sau không tự thay nữa)</li>`);
  if (hasInv) li.push(`<li>Xóa hóa đơn đang làm</li>`);
  const ok = await modal({ title: '🧹 Làm mới', body: `<p style="margin-top:0">App sẽ:</p><ul>${li.join('')}</ul>
    <p class="small muted" style="margin-bottom:0">Giữ nguyên: bảng giá vốn, các phiên bộ nhựa, ảnh xe, giá vốn anh tự điền tay.</p>`,
    buttons: [{ text: 'Hủy', value: false }, { text: 'Làm mới', value: true, cls: 'pri' }] });
  if (!ok) return;
  S.kits.forEach(ss => ss.kits.forEach(k => {
    if (!k.origFull || !diffLines(k.orig, k.parts).any) return;
    const manual = new Map(k.parts.map(p => [p.id, p.manual]));
    k.parts = k.origFull.map(p => ({ ...p, manual: manual.get(p.id) ?? p.manual }));
  }));
  for (const ss of dirty) await saveKit(ss);
  LS.set('altMap', {});
  S.invoice = null; try { sessionStorage.removeItem('gkm.invoice'); } catch { }
  renderInvoice();
  if (S.kitView) renderKitDetail(); else renderKits();
  toast('Đã làm mới. Bộ nhựa về bản gốc, hóa đơn đã xóa.', 'ok', 4000);
}
function closeKit() { S.kitView = null; $('#kitDetail').classList.add('hide'); $('#kitList').classList.remove('hide'); renderKits(); }

/* ================= KHỞI ĐỘNG ================= */
function renderPriceSelects() {
  const ps = S.prices.find(p => p.id === defaultPriceId('inv'));
  $('#invNoPrice').classList.toggle('hide', !!ps);
  const at = ps ? (ps.updatedAt || ps.createdAt) : null;
  $('#invPriceInfo').innerHTML = ps ? `💾 Giá vốn KiotViet cập nhật lúc <b>${fmtTime(at)}</b> · ${ps.items.length.toLocaleString('vi-VN')} sản phẩm` : '';
}
function refreshAll() {
  renderPriceSelects(); renderPrices(); renderInvoice();
  if (S.kitView) { renderKitSelects(); renderKitDetail(); } else renderKits();
  if (window.webAuto) window.webAuto(); // bảng giá bộ nhựa đổi thì tự đưa lên trang khách
}
async function loadAll() {
  S.prices = (await DB.all('prices')).sort((a, b) => a.createdAt - b.createdAt);
  S.kits = (await DB.all('kits')).sort((a, b) => a.createdAt - b.createdAt);
  S.idx.clear();
  // chuyển dữ liệu phiên bản cũ
  if (LS.get('defPrice') && !LS.get('defPrice.inv')) { LS.set('defPrice.inv', LS.get('defPrice')); LS.set('defPrice', null); }
  refreshAll();
}
function showTab(t) {
  if (!$('#tab-' + t)) t = 'invoice';
  if (staffLocked()) t = 'kits';
  $$('#nav button').forEach(b => b.classList.toggle('on', b.dataset.tab === t));
  $$('section.tab').forEach(s => s.classList.toggle('on', s.id === 'tab-' + t));
  LS.set('tab', t);
}

async function init() {
  if (typeof XLSX === 'undefined') { document.body.innerHTML = '<p style="padding:20px">Thiếu file lib/xlsx.full.min.js. Hãy giữ nguyên thư mục <b>lib</b> cạnh index.html.</p>'; return; }
  try { await DB.open(); } catch (e) { toast('Trình duyệt không cho lưu dữ liệu: ' + e.message, 'bad', 8000); }
  try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist(); } catch { }
  try { const inv = sessionStorage.getItem('gkm.invoice'); if (inv) S.invoice = JSON.parse(inv); } catch { }

  $$('#nav button').forEach(b => b.onclick = () => showTab(b.dataset.tab));
  $('#lockBtn').onclick = staffLock;
  ['pointerdown', 'keydown'].forEach(ev => document.addEventListener(ev, staffTouch, { capture: true, passive: true }));
  setInterval(() => { if (staffCfg().on && staffLocked() && !document.body.classList.contains('staff')) { $$('.modal-bg').forEach(m => m.remove()); applyCust(); rerender(); renderInvoice(); toast('Đã tự khóa sau 15 phút không dùng', 'ok', 4000); } }, 20000);
  showTab(LS.get('tab', 'invoice'));

  // hóa đơn
  setupDrop($('#invDrop'), async f => {
    try { const wb = await readWorkbook(f); if (!wb.sheets.length) return toast('File không có dữ liệu', 'bad'); loadInvoice(wb.sheets, f.name); }
    catch (e) { console.error(e); toast('Không đọc được file: ' + f.name, 'bad'); }
  });
  $('#invPaste').onclick = async () => {
    const t = await modal({
      title: 'Dán hóa đơn từ Excel', body: `<p class="small muted" style="margin-top:0">Bôi đen các cột (gồm cả dòng tiêu đề nếu có) trong Excel, bấm <kbd>Ctrl</kbd>+<kbd>C</kbd>, rồi dán vào đây.</p><textarea autofocus rows="12" style="width:100%;font-family:monospace" placeholder="Mã hàng&#9;Số lượng&#10;64301-K1N-V00&#9;2"></textarea>`,
      buttons: [{ text: 'Hủy', value: null }, { text: 'Tiếp tục', cls: 'pri', value: mb => $('textarea', mb).value }]
    });
    if (t && t.trim()) loadInvoice(textToSheets(t), 'Dữ liệu dán');
  };
  $('#invClear').onclick = () => { S.invoice = null; try { sessionStorage.removeItem('gkm.invoice'); } catch { } renderInvoice(); };
  $$('#invFilter button').forEach(b => b.onclick = () => { S.invFilter = b.dataset.f; renderInvoice(); });
  $('#invSearch').oninput = () => drawInvTable(computeInvoice());
  $('#invExport').onclick = exportInvoice;
  $('#invCopyMiss').onclick = async () => {
    const codes = computeInvoice().rows.filter(r => r.status === 'miss' || r.status === 'nocost').map(r => r.l.code);
    if (!codes.length) return toast('Không có mã thiếu 🎉', 'ok');
    const text = codes.join('\n');
    try { await navigator.clipboard.writeText(text); toast(`Đã chép ${codes.length} mã thiếu`, 'ok'); }
    catch { modal({ title: 'Mã thiếu', body: `<textarea rows="10" style="width:100%">${esc(text)}</textarea>`, buttons: [{ text: 'Đóng', cls: 'pri' }] }); }
  };
  const invAddItem = (code, qty) => {
    const it = lookup(priceIndex(defaultPriceId('inv')), code);
    if (!S.invoice) S.invoice = { fileName: 'Đơn tạo tay', manual: true, lines: [], orig: [], origFull: [] };
    const ex = S.invoice.lines.find(l => looseCode(l.code) === looseCode(it ? it.code : code));
    if (ex) ex.qty += qty; else S.invoice.lines.push({ id: uid(), code: it ? it.code : code, name: it ? it.name : '', qty, sell: null, manual: null });
    saveInvoice(); renderInvoice(); toast(`Đã thêm ${it ? it.code : code} × ${fmtQ(qty)}`, 'ok');
  };
  const invLookup = code => lookup(priceIndex(defaultPriceId('inv')), code), invSearch = q => searchItems([defaultPriceId('inv')], q);
  renderAddRow($('#invAdd'), invLookup, invAddItem, invSearch);
  renderAddRow($('#invQuickAdd'), invLookup, invAddItem, invSearch);
  $('#invQuickAdd b').textContent = '🔍 Tìm sản phẩm thêm vào đơn';
  $('#invReset').onclick = async () => {
    if (!S.invoice || !S.invoice.origFull) return toast('Không còn bản gốc, hãy kéo thả lại file hóa đơn', 'bad');
    if (!await confirmBox('Bỏ hết các thay đổi (thêm / bớt / đổi số lượng) và quay về hóa đơn gốc?', 'Khôi phục', false)) return;
    S.invoice.lines = JSON.parse(JSON.stringify(S.invoice.origFull)); saveInvoice(); renderInvoice(); toast('Đã khôi phục hóa đơn gốc', 'ok');
  };

  // bảng giá
  $$('[data-import]').forEach(b => b.onclick = async () => { const f = await pickFile(); if (f) importPrices(f, null, b.dataset.import); });

  // bộ nhựa
  $('#resetBtn').onclick = resetWork;
  $('#setBtn').onclick = openSettings;
  const toTop = () => window.scrollTo({ top: 0, behavior: 'smooth' });
  $('.brand').onclick = toTop; $('#topBtn').onclick = toTop;
  const onScroll = () => $('#topBtn').classList.toggle('show', window.scrollY > 400);
  window.addEventListener('scroll', onScroll, { passive: true }); onScroll();
  $('#kvBtn').onclick = fetchStock; renderStockBtn();
  $('#kitImport').onclick = async () => { const f = await pickFile(); if (f) importKits(f); };
  S.kitLine = LS.get('kitLine', '');
  $('#kitSessSel').onchange = renderKits;
  $('#kitPriceUpd').onclick = updKitPrice;
  let kt; $('#kitSearch').oninput = () => { clearTimeout(kt); kt = setTimeout(renderKits, 120); };
  // dán nguyên tin khách gửi từ trang khách (tên xe + link): mở đúng bộ đó, không có thì tìm theo tên
  $('#kitSearch').addEventListener('paste', e => {
    const t = (e.clipboardData || window.clipboardData).getData('text'), m = t.match(/\/xe\/([\w-]{4,40})/); if (!m) return;
    e.preventDefault(); e.target.value = t.trim().split(/\r?\n/)[0].replace(/https?:\S+/g, '').trim(); renderKits();
    const x = window.webFindKit && window.webFindKit(m[1]); if (x) openKit(x.s.id, x.k.id);
  });
  $('#kitBack').onclick = closeKit;
  $('#kdPrint').onclick = printKitQuote;
  $('#kdImgQuote').onclick = quoteImage;
  $('#kdCopyPhoto').onclick = copyKitPhoto;
  $$('[data-cust]').forEach(b => b.onclick = toggleCust);
  applyCust();
  renderAddRow($('#kdAdd'), kitLookup, async (code, qty) => {
    const ck = curKit(); if (!ck) return;
    ensureKit(ck.k);
    const it = kitLookup(code);
    ck.k.parts.push({ id: uid(), code: it ? it.code : code, name: it ? it.name : '', qty, cost: null });
    await saveKit(ck.s); renderKitDetail(); toast('Đã thêm ' + code, 'ok');
  }, q => searchItems([kitPriceSource(), kitSaleSource()].filter(x => x && x !== 'file'), q));
  $('#kdReset').onclick = async () => {
    const ck = curKit(); if (!ck) return;
    if (!await confirmBox('Bỏ hết các thay đổi và quay về bộ nhựa gốc?', 'Khôi phục', false)) return;
    const { k } = ck;
    const manual = new Map(k.parts.map(p => [p.id, p.manual]));
    k.parts = k.origFull.map(p => ({ ...p, manual: manual.get(p.id) ?? p.manual }));
    await saveKit(ck.s); renderKitDetail(); toast('Đã khôi phục bộ gốc', 'ok');
  };
  document.addEventListener('keydown', e => {
    if (!S.kitView || $('.modal-bg') || /INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) return;
    if (e.key === 'ArrowLeft') $('#kitPrev').click();
    if (e.key === 'ArrowRight') $('#kitNext').click();
    if (e.key === 'Escape') closeKit();
  });

  if (DB.db) await loadAll(); else refreshAll();

  if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) navigator.serviceWorker.register('sw.js').catch(() => { });
}
init();
