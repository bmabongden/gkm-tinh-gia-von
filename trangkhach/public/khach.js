/* Trang khách tra bộ nhựa Honda – Gia Khánh Motor. Giá từng món không có ở đây, máy chủ chỉ trả giá tổng. */
'use strict';
const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const strip = s => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[đĐ]/g, 'd').toLowerCase().replace(/\s+/g, ' ').trim();
const money = n => Math.round(n).toLocaleString('vi-VN') + ' đ';
const PAGE = 24;
const st = { me: null, kits: [], group: '', shown: PAGE, scroll: 0, skew: 0, kit: null };

let tt; function toast(m, ms = 3500) { const t = $('#toast'); t.textContent = m; t.classList.add('on'); clearTimeout(tt); tt = setTimeout(() => t.classList.remove('on'), ms); }
async function api(path, data) {
  let r, o;
  try { r = await fetch('/api/' + path, data ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) } : {}); o = await r.json(); }
  catch { throw new Error('Mạng đang yếu, vui lòng thử lại.'); }
  if (!r.ok) { if (r.status === 401) showLogin(st.me ? o.error : ''); throw Object.assign(new Error(o.error), { status: r.status }); }
  return o;
}
const view = id => { for (const v of ['login', 'list', 'kit']) $('#' + v).hidden = v !== id; $('#back').hidden = id !== 'kit'; $('#notes').hidden = $('#bar').hidden = id === 'login'; $('#buy').hidden = true; document.body.dataset.v = id; };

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
  const m = Math.ceil((st.me.expires - st.skew - Date.now()) / 60000);
  if (m <= 0) return showLogin('Mã đã hết hạn. Vui lòng nhắn Gia Khánh Motor để lấy mã mới.');
  $('#left').textContent = `Đã xem ${st.me.seen}${st.me.max ? '/' + st.me.max : ''} xe · còn ` + (m > 90 ? Math.round(m / 60) + ' giờ' : m + ' phút');
  $('#meter').hidden = !st.me.max; if (st.me.max) $('#meter i').style.width = Math.min(100, st.me.seen / st.me.max * 100) + '%';
}
setInterval(tick, 30000);
async function start() {
  st.me = await api('me'); st.skew = st.me.now - Date.now(); // đồng hồ điện thoại sai giờ vẫn tính đúng hạn mã
  st.kits = (await api('list')).map(k => ({ ...k, s: strip(k.name + ' ' + k.groups.join(' ')) }));
  $('#upd').textContent = st.me.at ? 'Giá tham khảo cập nhật ' + new Date(st.me.at).toLocaleDateString('vi-VN') : '';
  const c = st.me.code; $('#who').innerHTML = `Mã <b>${esc(c.slice(0, 3) + '-' + c.slice(3))}</b>`;
  tick(); chips(); route();
}

/* ---------- danh sách ---------- */
const natCmp = (a, b) => a.localeCompare(b, 'vi', { numeric: true, sensitivity: 'base' });
function chips() {
  const gs = [...new Set(st.kits.flatMap(k => k.groups))].sort(natCmp);
  if (!gs.includes(st.group)) st.group = '';
  // ảnh đại diện mỗi nhóm: xe đời mới nhất có ảnh
  const pic = g => { const l = st.kits.filter(k => k.img && k.groups.includes(g)).sort((a, b) => (parseInt(b.doi) || 0) - (parseInt(a.doi) || 0)); return l[0] && l[0].img; };
  $('#chips').innerHTML = ['', ...gs].map(g => { const p = g && pic(g), n = g ? st.kits.filter(k => k.groups.includes(g)).length : st.kits.length; return `<button data-g="${esc(g)}" aria-pressed="${g === st.group}">${g ? `<span class="gp">${p ? `<img src="/img/${p}t" alt="">` : ''}</span>` : ''}<b>${esc(g || 'Tất cả các xe')}</b><small>${n} bộ</small></button>`; }).join('');
}
const toResults = () => { const y = $('#count').getBoundingClientRect().top + scrollY - $('.find').offsetHeight - $('#bar').offsetHeight - 8; scrollTo(0, Math.max(0, y)); };
function pick(g) { st.group = g; st.shown = PAGE; $$('#chips button').forEach(x => x.setAttribute('aria-pressed', x.dataset.g === g)); draw(); }
$('#chips').onclick = e => { const b = e.target.closest('button'); if (b) { pick(b.dataset.g); toResults(); } };
$('#picked').onclick = () => { pick(''); scrollTo(0, 0); };
let qt; $('#q').oninput = () => { clearTimeout(qt); qt = setTimeout(() => { st.shown = PAGE; draw(); if ($('#q').value.trim()) toResults(); }, 150); };
$('#q').onkeydown = e => { if (e.key === 'Enter') e.target.blur(); };
$('#more').onclick = () => { st.shown += PAGE; draw(); };
function draw() {
  const toks = strip($('#q').value).split(' ').filter(Boolean);
  const hit = st.kits.filter(k => (!st.group || k.groups.includes(st.group)) && toks.every(t => k.s.includes(t)));
  $('#picked').hidden = !st.group; $('#picked').innerHTML = `${esc(st.group)} <span aria-label="Bỏ chọn nhóm">✕</span>`;
  $('#count').textContent = hit.length ? `${hit.length} bộ nhựa${st.group ? ' ' + st.group : ''}` : st.kits.length ? 'Không thấy xe này. Thử gõ ngắn hơn, ví dụ “vision” hoặc “2021”, hoặc chọn “Tất cả”.' : 'Trang đang được cập nhật dữ liệu, vui lòng quay lại sau.';
  $('#grid').innerHTML = hit.slice(0, st.shown).map(k => `<button class="card" data-id="${esc(k.id)}"><div class="pic">${k.img ? `<img loading="lazy" decoding="async" src="/img/${k.img}t" alt="">` : 'Chưa có ảnh'}</div><span>${esc(k.name)}</span><em>Xem giá</em></button>`).join('');
  $('#more').hidden = hit.length <= st.shown;
}
$('#grid').onclick = e => { const b = e.target.closest('.card'); if (b) { st.scroll = scrollY; location.hash = 'xe=' + encodeURIComponent(b.dataset.id); } };
$('#back').onclick = () => { location.hash = ''; };
addEventListener('hashchange', route);
function route() {
  if (!st.me) return;
  const m = location.hash.match(/^#xe=(.+)$/);
  if (m) { let id = m[1]; try { id = decodeURIComponent(id); } catch { } return openKit(id); }
  st.kit = null; view('list'); draw(); scrollTo(0, st.scroll);
}

/* ---------- chi tiết ---------- */
async function openKit(id) {
  const base = st.kits.find(k => k.id === id);
  view('kit'); scrollTo(0, 0); $('#kit').innerHTML = `<p>Đang mở ${esc(base ? base.name : 'bộ nhựa')}…</p>`;
  let k;
  try { k = await api('kit?id=' + encodeURIComponent(id)); }
  catch (e) { if (st.me) $('#kit').innerHTML = `<div class="stop"><p>${esc(e.message)}</p>${e.status === 429 ? `<a class="btn pri" href="https://zalo.me/${esc(st.me.zalo)}" target="_blank" rel="noopener">Nhắn Zalo Gia Khánh Motor</a>` : ''}</div>`; return; }
  if (st.me) { st.me.seen = k.seen; tick(); }
  if (location.hash !== '#xe=' + encodeURIComponent(id)) return;
  k.on = new Set(k.opts.filter(o => o.on).map(o => o.id)); k.pic = 0; k.seq = 0; st.kit = k;
  const I = { copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>', ok: '<path d="M5 12.5l4.500 4.500L19 7.500"/>', go: '<path d="M4 12h15M13 6l6 6-6 6"/>', chat: '<path d="M21 11.500a8.500 8 0 0 1-12.400 7.100L3.500 20l1.500-4.200A8 8 0 1 1 21 11.500z"/>' };
  const ic = n => `<svg viewBox="0 0 24 24" aria-hidden="true">${I[n]}</svg>`;
  $('#kit').innerHTML = `<div><div class="pic big" id="bigPic"></div>${k.imgs.length > 1 ? `<div class="thumbs">${k.imgs.map((h, i) => `<button data-pic="${i}" aria-label="Ảnh ${i + 1}"><img src="/img/${h}t" alt=""></button>`).join('')}</div>` : ''}</div>
  <div><h1>${esc(k.name)}</h1><p class="sub">${esc([k.groups.join(', '), k.doi && 'Đời ' + k.doi].filter(Boolean).join(' · '))}</p>
    ${k.opts.length ? `<section class="opts"><h2>Chọn đúng xe của bạn</h2><p>Bỏ tích món không cần hoặc không đúng phiên bản để giá chuẩn hơn.</p>
      ${k.fams.map((f, i) => `<div class="fam"><b>${esc(f.label)}</b><div>${f.choices.map((c, j) => `<button data-f="${i}" data-c="${j}">${esc(c.label)}</button>`).join('')}</div></div>`).join('')}
      <div>${k.opts.map(o => `<label class="opt"><input type="checkbox" value="${esc(o.id)}"><span>${esc(o.name)}${o.qty > 1 ? ' × ' + o.qty : ''}<small>${esc([o.kind === 'rare' ? 'Ít dùng' : o.kind === 'trunk' ? 'Thùng đồ, ít khi thay' : 'Theo đời / phiên bản xe', o.note].filter(Boolean).join(' · '))}</small></span></label>`).join('')}</div></section>` : ''}
</div>`;
  $('#buy').innerHTML = `<div class="price" aria-live="polite"><p></p><small>Giá tham khảo</small><b></b><span></span></div>
    <div id="steps"><button id="copy" aria-label="Bước 1: copy tên xe"><i>1</i>${ic('copy')}${ic('ok')}<span>Copy</span></button><div class="arrow">${ic('go')}</div><a id="zalo" href="https://zalo.me/${esc(st.me.zalo)}" target="_blank" rel="noopener" aria-label="Bước 2: mở Zalo Gia Khánh Motor và dán"><i>2</i>${ic('chat')}<span>Zalo</span></a></div>`;
  $('#buy').hidden = false;
  showPic(); paint(k.total, k.miss, k.n);
  $('#kit').onclick = e => {
    const p = e.target.closest('[data-pic]'), f = e.target.closest('[data-f]');
    if (p) { k.pic = +p.dataset.pic; showPic(); }
    if (f) { const c = k.fams[+f.dataset.f].choices[+f.dataset.c]; c.off.forEach(x => k.on.delete(x)); c.on.forEach(x => k.on.add(x)); recalc(); }
  };
  $('#kit').onchange = e => { if (e.target.type === 'checkbox') { e.target.checked ? k.on.add(e.target.value) : k.on.delete(e.target.value); recalc(); } };
  $('#copy').onclick = copyKit;
  // khách bấm thẳng Zalo mà chưa copy thì copy luôn giúp
  if ($('#zalo')) $('#zalo').addEventListener('click', () => { const t = copyText(); if (k.copied !== t) toClip(t).then(ok => { if (ok) { k.copied = t; steps(); } }); });
}
function showPic() {
  const k = st.kit, h = k.imgs[k.pic];
  $('#bigPic').innerHTML = h ? `<img src="/img/${h}f" alt="${esc(k.name)}"><span class="wm" aria-hidden="true">GIA KHÁNH MOTOR<br>0398 478 910</span>` : 'Chưa có ảnh';
  $$('[data-pic]').forEach((b, i) => b.setAttribute('aria-pressed', i === k.pic));
}
const chosen = c => c.on.length > 0 && c.on.every(x => st.kit.on.has(x)) && !c.off.some(x => st.kit.on.has(x));
function marks() {
  const k = st.kit;
  $$('.opt').forEach(l => { const on = k.on.has($('input', l).value); $('input', l).checked = on; l.classList.toggle('off', !on); });
  $$('[data-f]').forEach(b => { const c = k.fams[+b.dataset.f].choices[+b.dataset.c]; b.setAttribute('aria-pressed', chosen(c)); });
  steps();
}
/** Còn mục phiên bản chưa chọn thì giá đang cộng nhiều loại: nhắc khách chọn */
const unpicked = () => st.kit.fams.filter(f => f.choices.filter(c => c.on.some(x => st.kit.on.has(x))).length > 1 && !f.choices.some(chosen));
function paint(total, miss, n) {
  const b = $('#buy .price'); b.classList.remove('wait');
  $('b', b).textContent = total > 0 ? money(total) : 'Nhắn Zalo để có giá';
  $('span', b).textContent = `khoảng ${n} chi tiết`;
  const up = total > 0 ? unpicked() : [];
  $('p', b).textContent = [up.length && `Giá đang cộng nhiều loại (${up.map(f => f.choices.map(c => c.label).join(', ')).join('; ')}). Chọn đúng loại xe của bạn ở trên.`, miss && total > 0 && `Chưa gồm ${miss} món đang cập nhật giá. Nhắn Zalo để có giá đủ bộ.`].filter(Boolean).join(' ');
  marks();
}
let rt;
function recalc() {
  const k = st.kit, seq = ++k.seq; marks(); $('#buy .price').classList.add('wait');
  clearTimeout(rt);
  rt = setTimeout(async () => {
    try { const r = await api('total', { id: k.id, v: k.v, on: [...k.on] }); if (st.kit === k && seq === k.seq) paint(r.total, r.miss, r.n); }
    catch (e) { if (e.status === 409 && st.kit === k) { toast(e.message, 5000); return openKit(k.id); } if (st.kit === k && st.me) { $('#buy .price b').textContent = 'Chưa tính được giá'; toast(e.message); } }
  }, 250);
}

/* ---------- bước 1: copy tên (dạng chữ) kèm link có ảnh xe; bước 2: mở Zalo shop rồi dán ---------- */
function copyText() {
  const k = st.kit, off = k.opts.filter(o => !k.on.has(o.id)), inFam = new Set(k.fams.flatMap(f => f.choices.flatMap(c => c.on)));
  const ver = k.fams.flatMap(f => f.choices.filter(c => chosen(c))).map(c => c.label), no = off.filter(o => !inFam.has(o.id)).map(o => o.name);
  return [k.name, ver.length && 'Loại: ' + ver.join(', '), no.length && 'Không lấy: ' + [...new Set(no)].join(', '), location.origin + '/xe/' + k.id].filter(Boolean).join('\n');
}
async function toClip(t) {
  try { await navigator.clipboard.writeText(t); return true; } catch { }
  // trình duyệt trong Zalo có thể chặn cách trên: dùng cách cũ
  const a = document.createElement('textarea'); a.value = t; a.readOnly = true; a.style.cssText = 'position:fixed;top:0;opacity:0;font-size:16px'; document.body.append(a); a.select(); a.setSelectionRange(0, t.length);
  let ok = false; try { ok = document.execCommand('copy'); } catch { } a.remove(); return ok;
}
async function copyKit() {
  const k = st.kit, t = copyText();
  if (await toClip(t)) { k.copied = t; steps(); toast('Đã copy. Bấm Zalo rồi dán vào ô chat.'); return; }
  const d = document.createElement('div'); d.className = 'sheet';
  d.innerHTML = '<div>Giữ tay vào chữ bên dưới, chọn Copy</div><textarea rows="6" readonly></textarea><button class="btn">Đóng</button>';
  $('textarea', d).value = t; $('button', d).onclick = () => d.remove(); document.body.append(d); $('textarea', d).select();
}
/** Đã copy đúng lựa chọn hiện tại chưa: xong bước 1 thì ô 1 hiện dấu tích, ô 2 sáng lên */
function steps() { const el = $('#steps'); if (el && st.kit) el.classList.toggle('done', st.kit.copied === copyText()); }
start().catch(e => { if (e.status !== 401) showLogin(e.message); });
