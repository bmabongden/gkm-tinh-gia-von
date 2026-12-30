/* GKM – Trang khách: phát mã bí mật và đẩy dữ liệu bộ nhựa lên trang cho khách tự tra.
   Chỉ MỘT máy (máy chủ) có khóa kết nối mới thấy phần này; các máy khác không gửi gì ra ngoài.
   Chỉ gửi: tên xe, ảnh xe, GIÁ BÁN, tên món ít dùng / theo đời. KHÔNG gửi giá vốn, mã phụ tùng, tồn kho. */
(() => {
  const cfg = () => LS.get('web', {}) || {};
  const setCfg = p => LS.set('web', { ...cfg(), ...p });
  const DEF_URL = 'https://bonhuahonda.giakhanhmotor.com';
  const isServer = () => !!(cfg().key && cfg().ok);
  const newMid = () => 'm' + [...crypto.getRandomValues(new Uint8Array(12))].map(b => b.toString(16).padStart(2, '0')).join('');

  async function call(path, body, raw) {
    const c = cfg(); let r;
    try {
      r = await fetch(`${c.url || DEF_URL}/api/admin/${path}`, {
        method: body === undefined ? 'GET' : 'POST', cache: 'no-store',
        headers: { Authorization: 'Bearer ' + c.key, 'X-Machine': c.mid, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
        body: body === undefined ? undefined : raw ? body : JSON.stringify(body)
      });
    } catch { throw new Error('Không kết nối được trang khách. Kiểm tra mạng hoặc địa chỉ trang.'); }
    const o = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(o.error || 'Trang khách báo lỗi ' + r.status), { status: r.status, info: o });
    return o;
  }

  /* ---------- dữ liệu gửi đi ---------- */
  /** Tên món cho khách xem: bỏ mã màu *NHB25*, bỏ mã phụ tùng */
  function cleanName(s, code) {
    const lc = looseCode(code || '');
    return String(s || '').replace(/\*[^*]*\*?/g, ' ').replace(/([()])/g, ' $1 ').split(/\s+/).filter(t => {
      const l = looseCode(t), dig = (l.match(/\d/g) || []).length;
      if (/^\D*((19|20)\d\d\D*)+$/.test(t)) return true; // năm: 2021-2023
      if (l.length >= 7 && dig >= 3) return false;
      return !(l.length >= 5 && dig >= 2 && lc && (lc.includes(l) || l.includes(lc)));
    }).join(' ').replace(/\(\s*\)|\[\s*\]/g, ' ').replace(/\(\s+/g, '(').replace(/\s+\)/g, ')').replace(/\s+/g, ' ').replace(/^[\s,;:/-]+|[\s,;:/-]+$/g, '').trim();
  }
  /** Ghi chú cho khách xem: bỏ chữ "ít dùng / không bán" (đã có nhãn riêng), "0 tem / o tem / ko tem" đọc là "không tem" */
  const cleanNote = (s, code) => cleanName(String(s || '').normalize('NFC').replace(/(ít|không|ko|0)\s*(dùng|bán)|dùng mã|(mã )?thay thế(?= )/gi, ' ').replace(/(^|[\s(,])(0|o|ko)\s+tem/gi, '$1không tem').replace(/^[\s,(]+|[\s,]+$/g, '').replace(/^([^(]*)\)$/, '$1'), code);
  const sig = async b => [...new Uint8Array(await crypto.subtle.digest('SHA-256', await b.arrayBuffer()))].slice(0, 12).map(x => x.toString(16).padStart(2, '0')).join('');

  /** Mã bộ trên trang khách, tính từ TÊN bộ: nhập lại file bộ nhựa thì link khách đã gửi vẫn đúng xe */
  const nameKey = n => String(n || '').normalize('NFC').toLowerCase().replace(/\s+/g, ' ').trim();
  function nameId(s) {
    let a = 0xdeadbeef, b = 0x41c6ce57;
    for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677); }
    a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909); b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
    return 'x' + (4294967296 * (2097151 & b) + (a >>> 0)).toString(36).padStart(11, '0');
  }
  /** Các bộ đưa lên trang khách. Nhiều phiên có cùng tên bộ thì chỉ lấy ở phiên nhập sau cùng, để khách không thấy 2 giá */
  function pubKits() {
    const out = [], from = new Map(), cnt = new Map(); let skip = 0;
    for (const s of [...S.kits].reverse()) for (const k of s.kits) {
      const key = nameKey(k.name); if (!from.has(key)) from.set(key, s); if (from.get(key) !== s) { skip++; continue; }
      const n = (cnt.get(key) || 0) + 1; cnt.set(key, n);
      out.push({ s, k, id: nameId(key) + (n > 1 ? '-' + n : '') });
    }
    return { list: out, skip };
  }
  /** Tìm bộ theo link khách gửi (link phát trước bản 4.2 dùng mã trong máy) */
  window.webFindKit = id => pubKits().list.find(x => x.id === id || x.k.id === id) || null;

  /** Dữ liệu 1 bộ. Giá tổng ban đầu bằng đúng giá bán bộ mà máy nhân viên đang thấy (giá vốn × hệ số). */
  function kitData(k, factor) {
    const c = computeKit(k), sell = r => r.amount == null ? null : r.amount * factor;
    const verIds = new Set(c.notes.verList.flatMap(g => g.ids)); // 125 / 150, có tem / không tem…
    const opts = [], optOf = new Map(); let base = 0, miss = 0, n = 0;
    c.rows.forEach(r => {
      const wk = r.warn && r.warn.kind, kind = wk === 'rare' || wk === 'ver' ? wk : verIds.has(r.p.id) ? 'ver' : isTrunkCode(r.p.code) ? 'trunk' : null;
      if (r.off && !kind) return; // món anh đã gạt hẳn, khách không cần biết
      n++;
      if (!kind) { if (r.amount == null) miss++; else base += sell(r); return; }
      const id = 'o' + opts.length; optOf.set(r.p.id, id);
      opts.push({ id, kind, name: cleanName(r.p.name, r.p.code) || cleanName(r.name, r.p.code) || 'Chi tiết khác', note: r.warn ? cleanNote(r.warn.note, r.p.code) : '', qty: r.p.qty, on: !r.off, amt: sell(r) });
    });
    const vers = c.notes.verList, ids = l => l.map(x => optOf.get(x)).filter(Boolean);
    const fams = [...new Set(vers.map(g => g.fam))].map(f => {
      const fam = vers.filter(g => g.fam === f), all = fam.flatMap(g => g.ids);
      return {
        label: (VER_FAM.find(x => x[0] === f) || [0, 0, 'Phiên bản'])[2],
        choices: fam.map(g => { const keep = verKeepIds(vers, g); return { label: cleanName(g.label) || g.label, on: ids(all.filter(i => keep.has(i))), off: ids(all.filter(i => !keep.has(i))) }; })
      };
    });
    return { id: k.id, name: String(k.name || '').replace(/\s+/g, ' ').trim(), groups: kitGroups(k), doi: kitDoi(k.name), n, base, miss, opts, fams };
  }
  async function buildAll(progress) {
    const factor = parseFactor(cfg().k || '1,3');
    if (!(factor > 0)) throw new Error('Hệ số giá bán không hợp lệ');
    const kits = [], blobs = new Map(); let edited = 0, i = 0;
    const { list: all, skip } = pubKits();
    for (const { k, id } of all) {
      if (i++ % 40 === 0) { progress && progress(`Đang tính giá ${i}/${all.length} bộ…`); await nextFrame(); }
      const d = { ...kitData(k, factor), id }; d.imgs = [];
      for (const b of k.images.slice(0, 4)) { const h = await sig(b); if (!d.imgs.includes(h)) d.imgs.push(h); blobs.set(h, b); }
      if (diffLines(k.orig, k.parts).any) edited++;
      kits.push(d);
    }
    const tot = d => d.opts.reduce((a, o) => a + (o.on && o.amt || 0), d.base);
    return { kits, blobs, edited, skip, sum: kits.reduce((a, d) => a + tot(d), 0), noPrice: kits.filter(d => !(tot(d) > 0)).length, part: kits.filter(d => tot(d) > 0 && d.miss + d.opts.filter(o => o.on && o.amt == null).length).length };
  }
  const b64 = b => new Promise((ok, no) => { const f = new FileReader(); f.onload = () => ok(f.result.split(',')[1]); f.onerror = () => no(f.error); f.readAsDataURL(b); });

  let working = false;
  async function publish() {
    if (working) return false; working = true;
    try {
      busy('Đang chuẩn bị dữ liệu…'); const d = await buildAll(busy); busy(null);
      if (!d.kits.length) { toast('Máy này chưa có bộ nhựa nào để đưa lên', 'bad', 4500); return false; }
      const last = cfg().last, warn = [];
      if (d.noPrice) warn.push(`${d.noPrice} bộ chưa có giá, khách sẽ thấy “Nhắn Zalo để có giá”.`);
      if (d.part) warn.push(`${d.part} bộ còn món thiếu giá, khách sẽ thấy dòng nhắc giá chưa đủ bộ.`);
      if (d.skip) warn.push(`${d.skip} bộ trùng tên ở phiên nhập cũ được bỏ qua, chỉ lấy bản ở phiên nhập sau cùng.`);
      if (d.edited) warn.push(`${d.edited} bộ đang có chỉnh sửa trên máy này (gạt bỏ, thêm, bớt, đổi số lượng); khách sẽ thấy giá theo bản đã sửa.`);
      if (last && d.kits.length < last.count * .9) warn.push(`<b style="color:var(--bad)">Số bộ giảm từ ${last.count} còn ${d.kits.length}.</b> Kiểm tra lại trước khi cập nhật.`);
      if (last && last.sum && last.count && Math.abs((d.sum / d.kits.length) / (last.sum / last.count) - 1) > .2) warn.push('<b style="color:var(--bad)">Giá trung bình lệch hơn 20% so với lần trước.</b> Kiểm tra lại bảng giá và hệ số.');
      if (!await modal({ title: '⬆️ Cập nhật trang khách', body: `<p style="margin-top:0">Đưa <b>${d.kits.length}</b> bộ nhựa lên trang khách, giá bán = giá vốn × <b>${esc(cfg().k || '1,3')}</b>.</p>${warn.length ? `<ul style="padding-left:18px">${warn.map(w => `<li>${w}</li>`).join('')}</ul>` : ''}<p class="small muted" style="margin-bottom:0">Chỉ gửi tên xe, ảnh và giá bán. Không gửi giá vốn, mã phụ tùng.</p>`, buttons: [{ text: 'Để sau', value: false }, { text: 'Cập nhật', cls: 'pri', value: true }] })) return false;
      busy('Đang kết nối trang khách…');
      const { ver, have } = await call('begin', {}), got = new Set(have);
      const need = [...d.blobs].filter(([h]) => !got.has(h));
      for (let i = 0; i < need.length; i += 6) {
        busy(`Đang gửi ảnh ${Math.min(i + 6, need.length)}/${need.length}…`);
        const out = await Promise.all(need.slice(i, i + 6).map(async ([h, b]) => {
          const f = await compressImage(b, 900), t = await compressImage(b, 320);
          return f && t ? [{ h: h + 'f', d: await b64(f) }, { h: h + 't', d: await b64(t) }] : (d.kits.forEach(k => { k.imgs = k.imgs.filter(x => x !== h); }), []);
        }));
        const l = out.flat(); if (l.length) await call('images', JSON.stringify(l), true);
      }
      for (let i = 0; i < d.kits.length; i += 100) { busy(`Đang gửi giá ${Math.min(i + 100, d.kits.length)}/${d.kits.length} bộ…`); await call('kits?ver=' + ver, JSON.stringify(d.kits.slice(i, i + 100)), true); }
      busy('Đang hoàn tất…');
      const r = await call('commit', { ver, list: d.kits.map(({ id, name, groups, doi, imgs }) => ({ id, name, groups, doi, imgs })) });
      setCfg({ last: { at: r.at, count: r.count, sum: d.sum } }); renderBtn();
      toast(`Đã cập nhật ${r.count} bộ nhựa lên trang khách`, 'ok', 5000); return true;
    } catch (e) { toast('Chưa cập nhật được: ' + e.message + ' Khách vẫn xem bản cũ.', 'bad', 8000); return false; }
    finally { busy(null); working = false; }
  }

  /* ---------- cửa sổ Trang khách ---------- */
  const show = c => c.slice(0, 3) + '-' + c.slice(3);
  const msgOf = (code, exp, max) => `Gia Khánh Motor gửi bạn link tự tra giá bộ nhựa Honda:\n${cfg().url || DEF_URL}\nMã bí mật: ${show(code)}\nMã dùng đến ${fmtTime(exp)}, chỉ dùng trên 1 điện thoại${max ? `, xem giá được ${max} xe` : ''}.`;
  const copyMsg = async (code, exp, max) => {
    try { await navigator.clipboard.writeText(msgOf(code, exp, max)); toast('Đã chép link và mã. Mở Zalo rồi nhấn Ctrl+V.', 'ok', 4000); }
    catch { modal({ title: 'Tin nhắn gửi khách', body: `<textarea rows="5" style="width:100%">${esc(msgOf(code, exp, max))}</textarea>`, buttons: [{ text: 'Đóng', cls: 'pri' }] }); }
  };
  const stale = () => { const t = Math.max(0, ...S.prices.map(p => p.updatedAt || p.createdAt || 0), ...S.kits.map(s => s.createdAt || 0)), l = cfg().last; return !l || t > l.at; };
  async function open() {
    if (staffLocked()) return;
    let again = false;
    await modal({
      title: '🌐 Trang khách', wide: true, buttons: [{ text: 'Đóng', value: null }],
      body: `<div class="row"><label class="row" style="gap:8px">Xem giá tối đa <input type="number" data-max min="1" max="9999" step="1" value="10" style="width:80px"> xe</label><label class="row" style="gap:6px;margin-left:12px"><input type="checkbox" data-unl> Không giới hạn</label><span class="grow"></span><button class="btn pri" data-new>🎫 Phát mã mới</button></div>
        <div data-out></div><div data-list style="margin-top:12px" class="small muted">Đang tải…</div>
        <hr style="border:0;border-top:1px solid #e2e8f0;margin:16px 0 12px">
        <div class="row" style="justify-content:space-between"><div><b>Dữ liệu trên trang khách</b><div class="small muted" data-info></div></div><button class="btn" data-pub>⬆️ Cập nhật trang khách</button></div>
        <div class="row" style="margin-top:12px;align-items:flex-end"><label class="fld"><span>Hệ số giá bán</span><input type="text" inputmode="decimal" data-k style="width:110px" value="${esc(cfg().k || '1,3')}"></label></div>
        <p class="small muted" style="margin:6px 0 0">Đổi hệ số xong bấm Cập nhật trang khách thì khách mới thấy giá mới.</p>`,
      onOpen: async mb => {
        const q = s => $(s, mb), fail = e => toast(e.message, 'bad', 6000);
        const draw = st => {
          q('[data-info]').innerHTML = (st.at ? `${st.count} bộ, cập nhật lúc ${fmtTime(st.at)}.` : 'Chưa đưa dữ liệu lên.') + (st.at && stale() ? ' <b style="color:var(--warn)">Bảng giá hoặc bộ nhựa trên máy đã đổi, nên cập nhật lại.</b>' : '');
          q('[data-list]').innerHTML = st.codes.length ? `<div class="tblwrap" style="max-height:40vh"><table><thead><tr><th>Mã</th><th>Hạn đến</th><th>Đã dùng</th><th></th></tr></thead><tbody>${st.codes.map((c, i) => `<tr><td class="code">${show(c.code)}</td><td>${fmtTime(c.expires)}</td><td>${c.dev ? `Đã xem ${c.max ? `${c.seen}/${c.max}` : c.seen} xe${c.max ? '' : ' (không giới hạn)'}` : 'Chưa vào'}</td><td style="white-space:nowrap"><button class="btn sm" data-cp="${i}">📋 Chép</button> ${c.dev ? `<button class="btn sm" data-rs="${i}" title="Khách đổi điện thoại hoặc đổi trình duyệt: cho mã này đăng nhập lại từ đầu">🔁 Cho đổi máy</button> ` : ''}<button class="btn sm bad" data-rv="${i}">Khóa mã</button></td></tr>`).join('')}</tbody></table></div>` : 'Chưa có mã nào còn hạn.';
          $$('[data-cp]', mb).forEach(b => b.onclick = () => { const c = st.codes[+b.dataset.cp]; copyMsg(c.code, c.expires, c.max); });
          $$('[data-rs]', mb).forEach(b => b.onclick = () => call('reset', { code: st.codes[+b.dataset.rs].code }).then(() => { toast('Khách nhập lại mã này trên máy mới được rồi', 'ok', 4000); return load(); }).catch(fail));
          $$('[data-rv]', mb).forEach(b => b.onclick = () => call('revoke', { code: st.codes[+b.dataset.rv].code }).then(() => { toast('Đã khóa mã', 'ok'); return load(); }).catch(fail));
        };
        const load = async () => { try { draw(await call('status')); } catch (e) { q('[data-list]').innerHTML = `<span style="color:var(--bad)">${esc(e.message)}</span>`; } };
        q('[data-unl]').onchange = e => { q('[data-max]').disabled = e.target.checked; };
        q('[data-new]').onclick = async () => {
          const maxKit = q('[data-unl]').checked ? 0 : Math.floor(+q('[data-max]').value);
          if (!q('[data-unl]').checked && !(maxKit >= 1 && maxKit <= 9999)) { toast('Nhập số xe được xem giá từ 1 trở lên, hoặc tích Không giới hạn', 'bad', 4500); q('[data-max]').focus(); return; }
          const b = q('[data-new]'); b.disabled = true;
          try {
            const r = await call('codes', { maxDev: 1, maxKit }); q('[data-max]').value = 10; q('[data-max]').disabled = q('[data-unl]').checked = false;
            q('[data-out]').innerHTML = `<div class="row" style="margin-top:12px;padding:12px;border-radius:12px;background:var(--pri-soft)"><b style="font:700 30px Consolas,monospace;letter-spacing:.06em">${show(r.code)}</b><span class="small muted grow">Dùng đến ${fmtTime(r.expires)}, trên 1 điện thoại, xem giá ${r.max ? `tối đa ${r.max} xe` : 'không giới hạn'}</span><button class="btn pri" data-cpn>📋 Chép link và mã gửi khách</button></div>`;
            q('[data-cpn]').onclick = () => copyMsg(r.code, r.expires, r.max); await load();
          } catch (e) { fail(e); }
          b.disabled = false;
        };
        q('[data-k]').onchange = e => { const v = e.target.value.trim(); if (!(parseFactor(v) > 0 && parseFactor(v) < 20)) { toast('Hệ số không hợp lệ (ví dụ 1,3)', 'bad'); e.target.value = cfg().k || '1,3'; return; } setCfg({ k: v }); toast('Đã lưu hệ số. Bấm Cập nhật trang khách để áp dụng.', 'ok', 4000); };
        q('[data-pub]').onclick = () => { again = true; $('[data-x]', mb.closest('.modal')).click(); };
        await load();
      }
    });
    if (again) { await publish(); open(); }
  }

  /* ---------- kết nối (trong Cài đặt) ---------- */
  async function connect(url, key) {
    url = url.trim().replace(/\/+$/, ''); if (!/^https?:\/\//.test(url)) url = 'https://' + url;
    const old = cfg(); setCfg({ url, key: key.trim(), mid: old.mid || newMid(), ok: false });
    const claim = force => call('claim', { name: '', force });
    try {
      try { await claim(false); }
      catch (e) {
        if (e.status !== 409) throw e;
        if (!await confirmBox('Đã có <b>một máy khác</b> đang là máy chủ của trang khách. Chuyển quyền sang máy này? Máy kia sẽ không phát mã và cập nhật được nữa.', 'Chuyển sang máy này', false)) { LS.set('web', old); return false; }
        await claim(true);
      }
      setCfg({ ok: true, k: cfg().k || staffCfg().k || '1,3' }); renderBtn(); toast('Đã kết nối. Máy này là máy chủ của trang khách.', 'ok', 5000); return true;
    } catch (e) { LS.set('web', old); toast('Chưa kết nối được: ' + e.message, 'bad', 7000); return false; }
  }
  window.webSettings = box => {
    const draw = () => {
      box.innerHTML = isServer() ? `<p class="small muted" style="margin:0 0 8px">✅ Máy này là <b>máy chủ</b> của trang <b>${esc(cfg().url)}</b>. Phát mã và cập nhật ở nút 🌐 Trang khách trên cùng.</p><button class="btn bad" data-off>Ngắt kết nối máy này</button>`
        : `<p class="small muted" style="margin:0 0 8px">Chỉ dùng cho <b>một máy chủ duy nhất</b>. Các máy khác để trống.</p>
          <label class="fld"><span>Địa chỉ trang khách</span><input type="text" data-wu value="${esc(cfg().url || DEF_URL)}"></label>
          <label class="fld" style="margin-top:8px"><span>Khóa kết nối</span><input type="password" data-wk autocomplete="off"></label><button class="btn" data-wc style="margin-top:8px">Kết nối máy chủ</button>`;
      if (isServer()) $('[data-off]', box).onclick = async () => { if (await confirmBox('Máy này sẽ không phát mã và cập nhật trang khách được nữa. Trang khách vẫn chạy với dữ liệu hiện có.', 'Ngắt kết nối', false)) { setCfg({ key: '', ok: false }); renderBtn(); draw(); } };
      else $('[data-wc]', box).onclick = async () => { const k = $('[data-wk]', box).value; if (!k.trim()) return toast('Chưa nhập khóa kết nối', 'bad'); if (await connect($('[data-wu]', box).value, k)) draw(); };
    };
    draw();
  };
  function renderBtn() { const b = $('#webBtn'); if (b) b.classList.toggle('hide', !isServer() || staffLocked()); }
  window.webRenderBtn = renderBtn; window.webBuild = buildAll; // webBuild: dùng khi kiểm thử
  $('#webBtn').onclick = open; renderBtn();
})();
