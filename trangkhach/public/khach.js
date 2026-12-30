/* Trang khách tra bộ nhựa Honda – Gia Khánh Motor. Giá từng món không có ở đây, máy chủ chỉ trả giá tổng. */
'use strict';
const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const strip = s => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[đĐ]/g, 'd').toLowerCase().replace(/\s+/g, ' ').trim();
const money = n => Math.round(n).toLocaleString('vi-VN') + ' đ';
const PAGE = 24;
const st = { me: null, kits: [], group: '', shown: PAGE, scroll: 0, kit: null };

let tt; function toast(m, ms = 3500) { const t = $('#toast'); t.textContent = m; t.classList.add('on'); clearTimeout(tt); tt = setTimeout(() => t.classList.remove('on'), ms); }
async function api(path, data) {
  let r, o;
  try { r = await fetch('/api/' + path, data ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) } : {}); o = await r.json(); }
  catch { throw new Error('Mạng đang yếu, vui lòng thử lại.'); }
  if (!r.ok) { if (r.status === 401) showLogin(st.me ? o.error : ''); throw Object.assign(new Error(o.error), { status: r.status }); }
  return o;
}
const view = id => { for (const v of ['login', 'list', 'kit']) $('#' + v).hidden = v !== id; $('#back').hidden = id !== 'kit'; $('#notes').hidden = id === 'login'; };

/* ---------- đăng nhập ---------- */
function showLogin(msg) { st.me = null; $('#left').textContent = ''; view('login'); $('#loginErr').textContent = msg || ''; }
$('#loginForm').onsubmit = async e => {
  e.preventDefault(); const b = $('#loginForm button'); b.disabled = true; $('#loginErr').textContent = '';
  try { await api('login', { code: $('#code').value }); $('#code').value = ''; $('#code').blur(); await start(); }
  catch (x) { $('#loginErr').textContent = x.message; }
  b.disabled = false;
};
function tick() {
  if (!st.me) return;
  const m = Math.ceil((st.me.expires - Date.now()) / 60000);
  if (m <= 0) return showLogin('Mã đã hết hạn. Vui lòng nhắn Gia Khánh Motor để lấy mã mới.');
  $('#left').textContent = 'Mã còn ' + (m > 90 ? Math.round(m / 60) + ' giờ' : m + ' phút');
}
setInterval(tick, 30000);
async function start() {
  st.me = await api('me');
  st.kits = (await api('list')).map(k => ({ ...k, s: strip(k.name + ' ' + k.groups.join(' ')) }));
  $('#upd').textContent = st.me.at ? 'Giá tham khảo cập nhật ' + new Date(st.me.at).toLocaleDateString('vi-VN') : '';
  tick(); chips(); route();
}

/* ---------- danh sách ---------- */
const natCmp = (a, b) => a.localeCompare(b, 'vi', { numeric: true, sensitivity: 'base' });
function chips() {
  const gs = [...new Set(st.kits.flatMap(k => k.groups))].sort(natCmp);
  if (!gs.includes(st.group)) st.group = '';
  $('#chips').innerHTML = ['', ...gs].map(g => `<button data-g="${esc(g)}" aria-pressed="${g === st.group}">${esc(g || 'Tất cả')}</button>`).join('');
}
$('#chips').onclick = e => { const b = e.target.closest('button'); if (!b) return; st.group = b.dataset.g; st.shown = PAGE; $$('#chips button').forEach(x => x.setAttribute('aria-pressed', x === b)); draw(); scrollTo(0, 0); };
let qt; $('#q').oninput = () => { clearTimeout(qt); qt = setTimeout(() => { st.shown = PAGE; draw(); scrollTo(0, 0); }, 150); };
$('#q').onkeydown = e => { if (e.key === 'Enter') e.target.blur(); };
$('#more').onclick = () => { st.shown += PAGE; draw(); };
function draw() {
  const toks = strip($('#q').value).split(' ').filter(Boolean);
  const hit = st.kits.filter(k => (!st.group || k.groups.includes(st.group)) && toks.every(t => k.s.includes(t)));
  $('#count').textContent = hit.length ? `${hit.length} bộ nhựa. Bấm vào xe để xem giá.` : st.kits.length ? 'Không thấy xe này. Thử gõ ngắn hơn, ví dụ “vision” hoặc “2021”, hoặc chọn “Tất cả”.' : 'Trang đang được cập nhật dữ liệu, vui lòng quay lại sau.';
  $('#grid').innerHTML = hit.slice(0, st.shown).map(k => `<button class="card" data-id="${esc(k.id)}"><div class="pic">${k.img ? `<img loading="lazy" decoding="async" src="/img/${k.img}t" alt="">` : 'Chưa có ảnh'}</div><span>${esc(k.name)}</span></button>`).join('');
  $('#more').hidden = hit.length <= st.shown;
}
$('#grid').onclick = e => { const b = e.target.closest('.card'); if (b) { st.scroll = scrollY; location.hash = 'xe=' + encodeURIComponent(b.dataset.id); } };
$('#back').onclick = () => { location.hash = ''; };
addEventListener('hashchange', route);
function route() {
  if (!st.me) return;
  const m = location.hash.match(/^#xe=(.+)$/);
  if (m) return openKit(decodeURIComponent(m[1]));
  st.kit = null; view('list'); draw(); scrollTo(0, st.scroll);
}

/* ---------- chi tiết ---------- */
async function openKit(id) {
  const base = st.kits.find(k => k.id === id);
  view('kit'); scrollTo(0, 0); $('#kit').innerHTML = `<p>Đang mở ${esc(base ? base.name : 'bộ nhựa')}…</p>`;
  let k;
  try { k = await api('kit?id=' + encodeURIComponent(id)); }
  catch (e) { if (st.me) $('#kit').innerHTML = `<p>${esc(e.message)}</p>`; return; }
  if (location.hash !== '#xe=' + encodeURIComponent(id)) return;
  k.on = new Set(k.opts.filter(o => o.on).map(o => o.id)); k.pic = 0; k.seq = 0; st.kit = k; k.png = null;
  const zalo = st.me.zalo ? `<a class="btn wide" href="https://zalo.me/${esc(st.me.zalo)}" target="_blank" rel="noopener">Nhắn Zalo Gia Khánh Motor</a>` : '';
  $('#kit').innerHTML = `<div><div class="pic big" id="bigPic"></div>${k.imgs.length > 1 ? `<div class="thumbs">${k.imgs.map((h, i) => `<button data-pic="${i}" aria-label="Ảnh ${i + 1}"><img src="/img/${h}t" alt=""></button>`).join('')}</div>` : ''}</div>
  <div><h1>${esc(k.name)}</h1><p class="sub">${esc([k.groups.join(', '), k.doi && 'Đời ' + k.doi].filter(Boolean).join(' · '))}</p>
    <div class="price" aria-live="polite"><small>Giá bán cả bộ (tham khảo)</small><b></b><p></p></div>
    <div class="acts"><button class="btn pri wide" id="copy">Copy tên và ảnh xe</button>${navigator.canShare ? '<button class="btn wide" id="share">Chia sẻ sang Zalo</button>' : ''}${zalo}</div>
    <p class="tip">Các xe cùng đời, giống nhau có thể lắp sang các màu khác.</p>
    ${k.opts.length ? `<section class="opts"><h2>Chọn đúng xe của bạn để giá chuẩn hơn</h2><p>Bỏ tích món bạn không cần hoặc không đúng phiên bản xe.</p>
      ${k.fams.map((f, i) => `<div class="fam"><b>${esc(f.label)}</b><div>${f.choices.map((c, j) => `<button data-f="${i}" data-c="${j}">${esc(c.label)}</button>`).join('')}</div></div>`).join('')}
      <div>${k.opts.map(o => `<label class="opt"><input type="checkbox" value="${esc(o.id)}"><span>${esc(o.name)}${o.qty > 1 ? ' × ' + o.qty : ''}<small>${esc([o.kind === 'rare' ? 'Ít dùng' : o.kind === 'trunk' ? 'Thùng đồ, ít khi thay' : 'Theo đời / phiên bản xe', o.note].filter(Boolean).join(' · '))}</small></span></label>`).join('')}</div></section>` : ''}</div>`;
  showPic(); paint(k.total, k.miss);
  $('#kit').onclick = e => {
    const p = e.target.closest('[data-pic]'), f = e.target.closest('[data-f]');
    if (p) { k.pic = +p.dataset.pic; showPic(); }
    if (f) { const c = k.fams[+f.dataset.f].choices[+f.dataset.c]; c.off.forEach(x => k.on.delete(x)); c.on.forEach(x => k.on.add(x)); recalc(); }
  };
  $('#kit').onchange = e => { if (e.target.type === 'checkbox') { e.target.checked ? k.on.add(e.target.value) : k.on.delete(e.target.value); recalc(); } };
  $('#copy').onclick = copyKit; if ($('#share')) $('#share').onclick = shareKit;
}
function showPic() {
  const k = st.kit, h = k.imgs[k.pic]; k.png = null;
  $('#bigPic').innerHTML = h ? `<img src="/img/${h}f" alt="${esc(k.name)}">` : 'Chưa có ảnh';
  $$('[data-pic]').forEach((b, i) => b.setAttribute('aria-pressed', i === k.pic));
  makePng().catch(() => { });
}
function marks() {
  const k = st.kit;
  $$('.opt').forEach(l => { const on = k.on.has($('input', l).value); $('input', l).checked = on; l.classList.toggle('off', !on); });
  $$('[data-f]').forEach(b => { const c = k.fams[+b.dataset.f].choices[+b.dataset.c]; b.setAttribute('aria-pressed', c.on.every(x => k.on.has(x)) && !c.off.some(x => k.on.has(x))); });
}
/** Còn mục phiên bản chưa chọn thì giá đang cộng nhiều loại: nhắc khách chọn */
const unpicked = () => st.kit.fams.filter(f => f.choices.filter(c => c.on.some(x => st.kit.on.has(x))).length > 1 && !f.choices.some(c => c.on.every(x => st.kit.on.has(x)) && !c.off.some(x => st.kit.on.has(x))));
function paint(total, miss) {
  const b = $('#kit .price'); b.classList.remove('wait');
  $('b', b).textContent = total > 0 ? money(total) : 'Nhắn Zalo để có giá';
  const up = total > 0 ? unpicked() : [];
  $('p', b).textContent = [up.length && `Giá đang cộng nhiều loại (${up.map(f => f.choices.map(c => c.label).join(', ')).join('; ')}). Chọn đúng loại xe của bạn ở dưới.`, miss && total > 0 && `Chưa gồm ${miss} món đang cập nhật giá. Nhắn Zalo để có giá đủ bộ.`].filter(Boolean).join(' ');
  marks();
}
let rt;
function recalc() {
  const k = st.kit, seq = ++k.seq; marks(); $('#kit .price').classList.add('wait');
  clearTimeout(rt);
  rt = setTimeout(async () => {
    try { const r = await api('total', { id: k.id, on: [...k.on] }); if (st.kit === k && seq === k.seq) paint(r.total, r.miss); }
    catch (e) { if (st.kit === k && st.me) { $('#kit .price b').textContent = 'Chưa tính được giá'; toast(e.message); } }
  }, 250);
}

/* ---------- copy tên + ảnh: ảnh có in sẵn tên xe, nên dán 1 lần là đủ cả hai ---------- */
function makePng() {
  const k = st.kit; if (k.png) return k.png;
  return k.png = (async () => {
    const h = k.imgs[k.pic]; let im = null;
    if (h) { im = new Image(); im.src = `/img/${h}f`; await im.decode(); }
    const W = 1000, ih = im ? Math.round(W * im.naturalHeight / im.naturalWidth) : 0, cv = document.createElement('canvas'), c = cv.getContext('2d');
    const F = '700 42px system-ui,-apple-system,"Segoe UI",Roboto,sans-serif'; c.font = F;
    const lines = []; let ln = '';
    for (const w of k.name.split(/\s+/)) { if (ln && c.measureText(ln + ' ' + w).width > W - 60) { lines.push(ln); ln = w; } else ln = ln ? ln + ' ' + w : w; }
    lines.push(ln);
    cv.width = W; cv.height = ih + lines.length * 54 + 96;
    c.fillStyle = '#fff'; c.fillRect(0, 0, W, cv.height); if (im) c.drawImage(im, 0, 0, W, ih);
    c.fillStyle = '#0d47a1'; c.fillRect(0, ih, W, cv.height - ih);
    c.fillStyle = '#fff'; c.font = F; c.textBaseline = 'top'; lines.forEach((t, i) => c.fillText(t, 30, ih + 22 + i * 54));
    c.font = '28px system-ui,-apple-system,"Segoe UI",Roboto,sans-serif'; c.fillText('Gia Khánh Motor', 30, ih + 28 + lines.length * 54);
    return new Promise((ok, no) => cv.toBlob(b => b ? ok(b) : no(new Error('canvas')), 'image/png'));
  })().catch(e => { k.png = null; throw e; });
}
async function copyKit() {
  const k = st.kit;
  try {
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': makePng(), 'text/plain': new Blob([k.name], { type: 'text/plain' }) })]);
    toast('Đã copy tên và ảnh xe. Mở Zalo, giữ ô chat rồi bấm Dán.');
  } catch { manual(); }
}
async function shareKit() {
  const k = st.kit;
  try {
    const f = new File([await makePng()], 'xe-' + strip(k.name).replace(/[^a-z0-9]+/g, '-').slice(0, 50) + '.png', { type: 'image/png' });
    if (!navigator.canShare({ files: [f] })) return manual();
    await navigator.share({ files: [f], text: k.name });
  } catch (e) { if (e.name !== 'AbortError') manual(); }
}
/** Trình duyệt không cho copy ảnh (vd mở ngay trong Zalo): hiện ảnh để khách giữ tay lưu / gửi, tên xe vẫn copy được */
async function manual() {
  let b; try { b = await makePng(); } catch { return toast('Chưa tải được ảnh, vui lòng thử lại.'); }
  let named = false; try { await navigator.clipboard.writeText(st.kit.name); named = true; } catch { }
  const u = URL.createObjectURL(b), d = document.createElement('div'); d.className = 'sheet';
  d.innerHTML = `<div>${named ? 'Đã copy tên xe. ' : ''}Giữ tay vào ảnh rồi chọn “Lưu” hoặc “Chia sẻ” để gửi qua Zalo.</div><img src="${u}" alt="${esc(st.kit.name)}"><button class="btn">Đóng</button>`;
  $('button', d).onclick = () => { d.remove(); URL.revokeObjectURL(u); }; document.body.append(d); $('button', d).focus();
}
start().catch(e => { if (e.status !== 401) showLogin(e.message); });
