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
    return { kits, blobs, edited, skip, sum: kits.reduce((a, d) => a + tot(d), 0), noPrice: kits.filter(d => !(tot(d) > 0)).length, k: cfg().k || '1,3', part: kits.filter(d => tot(d) > 0 && d.miss + d.opts.filter(o => o.on && o.amt == null).length).length };
  }
  /* ---------- ảnh gửi đi: đóng sẵn logo và số điện thoại của shop vào file ảnh ---------- */
  // logo chữ trắng của shop, để sẵn trong mã vì trình duyệt không cho vẽ file ảnh cạnh app khi mở bằng file://
  const LOGO = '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';
  const MARK = 'b1'; // đổi kiểu đóng dấu thì đổi số này, lần cập nhật sau app tự làm lại toàn bộ ảnh
  let logo; const logoImg = () => logo ||= createImageBitmap(new Blob([Uint8Array.from(atob(LOGO), c => c.charCodeAt(0))], { type: 'image/webp' }));
  /** Dải tên shop dưới chân ảnh: logo bên trái, số điện thoại bên phải */
  async function band(x, w, y, h) {
    const lg = await logoImg(), pad = h * .42, lh = h * .56;
    x.fillStyle = '#1f2a7a'; x.fillRect(0, y, w, h); x.imageSmoothingQuality = 'high';
    x.drawImage(lg, pad, y + (h - lh) / 2, lh * lg.width / lg.height, lh);
    x.fillStyle = '#fff'; x.font = `700 ${Math.round(h * .44)}px "Segoe UI", system-ui, Arial, sans-serif`; x.textBaseline = 'middle'; x.textAlign = 'right'; x.fillText('0398 478 910', w - pad, y + h * .53);
  }
  const canvas = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d', { willReadFrequently: w < 100 }); x.fillStyle = '#fff'; x.fillRect(0, 0, w, h); return [c, x]; };
  const jpg = (c, q) => new Promise(r => c.toBlob(r, 'image/jpeg', q)).then(b64);
  const fit = (x, bmp, bx, by, w, h, cover) => { const k = Math[cover ? 'max' : 'min'](w / bmp.width, h / bmp.height), a = bmp.width * k, b = bmp.height * k; x.drawImage(bmp, bx + (w - a) / 2, by + (h - b) / 2, a, b); };
  /** Viền ảnh gần như trắng hết: ảnh chụp phòng, trang khách cho xe nằm thẳng trên nền ô */
  function whiteEdge(bmp) {
    const [, x] = canvas(40, 40); x.drawImage(bmp, 0, 0, 40, 40); const d = x.getImageData(0, 0, 40, 40).data; let n = 0, ok = 0;
    for (let i = 0; i < 40; i++) for (const [a, b] of [[i, 1], [i, 38], [1, i], [38, i]]) { const p = (b * 40 + a) * 4; n++; if (Math.min(d[p], d[p + 1], d[p + 2]) > 236) ok++; }
    return ok / n > .93;
  }
  /** f: ảnh lớn có dải tên shop; t: ảnh nhỏ trong danh sách; s: ảnh ngang hiện kèm link khi gửi qua Zalo */
  async function makePics(blob) {
    let bmp; try { bmp = await createImageBitmap(blob); } catch { return null; }
    const white = whiteEdge(bmp), k = Math.min(900, Math.max(640, bmp.width)) / bmp.width, kk = Math.min(k, 1100 / bmp.height), w = Math.round(bmp.width * kk), ph = Math.round(bmp.height * kk), bh = Math.round(w * .09);
    const [f, fx] = canvas(w, ph + bh); fx.imageSmoothingQuality = 'high'; fx.drawImage(bmp, 0, 0, w, ph); await band(fx, w, ph, bh);
    const tk = Math.min(1, 360 / Math.max(bmp.width, bmp.height)), [t, tx] = canvas(Math.round(bmp.width * tk), Math.round(bmp.height * tk)); tx.imageSmoothingQuality = 'high'; tx.drawImage(bmp, 0, 0, t.width, t.height);
    const [s, sx] = canvas(1200, 630); sx.imageSmoothingQuality = 'high';
    if (!white) { sx.filter = 'blur(28px)'; fit(sx, bmp, -40, -40, 1280, 620, 1); sx.filter = 'none'; }
    fit(sx, bmp, 40, white ? 14 : 0, 1120, white ? 506 : 534); await band(sx, 1200, 534, 96);
    return { white, f: await jpg(f, .82), t: await jpg(t, .8), s: await jpg(s, .8) };
  }
  const b64 = b => new Promise((ok, no) => { const f = new FileReader(); f.onload = () => ok(f.result.split(',')[1]); f.onerror = () => no(f.error); f.readAsDataURL(b); });

  /** Những điểm bất thường so với lần cập nhật trước: khi tự cập nhật mà gặp thì dừng lại hỏi anh */
  function oddities(d, last) {
    const o = [];
    if (!last) return o;
    if (d.kits.length < last.count * .9) o.push(`<b style="color:var(--bad)">Số bộ giảm từ ${last.count} còn ${d.kits.length}.</b> Kiểm tra lại trước khi cập nhật.`);
    if (last.sum && last.count && Math.abs((d.sum / d.kits.length) / (last.sum / last.count) - 1) > .2) o.push('<b style="color:var(--bad)">Giá trung bình lệch hơn 20% so với lần trước.</b> Kiểm tra lại bảng giá và hệ số.');
    if (last.k && last.k !== d.k) o.push(`Hệ số giá bán đổi từ <b>${esc(last.k)}</b> thành <b>${esc(d.k)}</b>.`);
    if (last.noPrice != null && d.noPrice > last.noPrice + 10) o.push(`<b style="color:var(--bad)">Số bộ không có giá tăng từ ${last.noPrice} lên ${d.noPrice}.</b> Kiểm tra lại bảng giá.`);
    return o;
  }
  let working = false;
  /** auto: chạy ngầm sau khi đổi bảng giá, không hỏi; gặp điểm bất thường thì mới hiện bảng hỏi */
  async function publish(auto) {
    if (working) { if (!auto) toast('Đang tự đưa giá mới lên trang khách, xem tiến độ trên nút Trang khách.', 'ok', 4500); return false; } working = true;
    const say = m => auto ? chip(m) : busy(m), t0 = Date.now(); // đổi bảng giá trong lúc đang gửi thì lần này chưa tính là mới nhất
    try {
      say('Đang chuẩn bị dữ liệu…'); const d = await buildAll(say); say(null);
      if (!d.kits.length) { if (!auto) toast('Máy này chưa có bộ nhựa nào để đưa lên', 'bad', 4500); return false; }
      const last = cfg().last, odd = oddities(d, last), moreEdit = d.edited > ((last && last.edited) || 0), warn = [];
      if (d.noPrice) warn.push(`${d.noPrice} bộ chưa có giá, khách sẽ thấy “Nhắn Zalo để có giá”.`);
      if (d.part) warn.push(`${d.part} bộ còn món thiếu giá, khách sẽ thấy dòng nhắc giá chưa đủ bộ.`);
      if (d.skip) warn.push(`${d.skip} bộ trùng tên ở phiên nhập cũ được bỏ qua, chỉ lấy bản ở phiên nhập sau cùng.`);
      if (d.edited) warn.push(`${d.edited} bộ đang có chỉnh sửa trên máy này (gạt bỏ, thêm, bớt, đổi số lượng); khách sẽ thấy giá theo bản đã sửa.`);
      warn.push(...odd);
      if (auto && (odd.length || moreEdit) && staffLocked()) return false; // máy đang khóa thì chờ mở khóa mới hỏi
      if ((!auto || odd.length || moreEdit) && !await modal({ title: '⬆️ Cập nhật trang khách', body: `<p style="margin-top:0">${auto ? 'Bảng giá vừa đổi. ' : ''}Đưa <b>${d.kits.length}</b> bộ nhựa lên trang khách, giá bán = giá vốn × <b>${esc(cfg().k || '1,3')}</b>.</p>${warn.length ? `<ul style="padding-left:18px">${warn.map(w => `<li>${w}</li>`).join('')}</ul>` : ''}<p class="small muted" style="margin-bottom:0">Chỉ gửi tên xe, ảnh và giá bán. Không gửi giá vốn, mã phụ tùng.</p>`, buttons: [{ text: 'Để sau', value: false }, { text: 'Cập nhật', cls: 'pri', value: true }] })) { if (auto) snooze = newest(); return false; }
      say('Đang kết nối trang khách…');
      const { ver, have } = await call('begin', {}), got = new Set(have), name = new Map(); // mã ảnh gốc → mã ảnh trên trang
      for (const h of d.blobs.keys()) { const n = [h + MARK + 'w', h + MARK].find(x => got.has(x)); if (n) name.set(h, n); }
      const need = [...d.blobs].filter(([h]) => !name.has(h));
      for (let i = 0; i < need.length; i += 4) {
        say(`Đang gửi ảnh ${Math.min(i + 4, need.length)}/${need.length}…`);
        const out = await Promise.all(need.slice(i, i + 4).map(async ([h, b]) => {
          const p = await makePics(b); if (!p) return [];
          const n = h + MARK + (p.white ? 'w' : ''); name.set(h, n); return ['s', 't', 'f'].map(k => ({ h: n + k, d: p[k] }));
        }));
        const l = out.flat(); if (l.length) await call('images', JSON.stringify(l), true);
      }
      d.kits.forEach(k => { k.imgs = k.imgs.map(h => name.get(h)).filter(Boolean); });
      for (let i = 0; i < d.kits.length; i += 100) { say(`Đang gửi giá ${Math.min(i + 100, d.kits.length)}/${d.kits.length} bộ…`); await call('kits?ver=' + ver, JSON.stringify(d.kits.slice(i, i + 100)), true); }
      say('Đang hoàn tất…');
      const r = await call('commit', { ver, list: d.kits.map(({ id, name, groups, doi, imgs }) => ({ id, name, groups, doi, imgs })) });
      setCfg({ last: { at: r.at, from: t0, count: r.count, sum: d.sum, edited: d.edited, noPrice: d.noPrice, k: d.k, mark: MARK } }); renderBtn();
      toast(auto ? `Trang khách đã tự cập nhật giá mới cho ${r.count} bộ nhựa` : `Đã cập nhật ${r.count} bộ nhựa lên trang khách`, 'ok', 5000); return true;
    } catch (e) { toast((auto ? 'Trang khách chưa tự cập nhật được: ' : 'Chưa cập nhật được: ') + e.message + ' Khách vẫn xem bản cũ.', 'bad', 8000); return false; }
    finally { say(null); working = false; }
  }
  /** Báo tiến độ chạy ngầm ngay trên nút Trang khách, không che màn hình */
  const chip = m => { const b = $('#webBtn'); if (b) b.textContent = m ? '🌐 ' + m : '🌐 Trang khách'; };
  /* ---------- tự cập nhật khi bảng giá đổi ---------- */
  /** Lần đổi gần nhất của bảng giá BỘ NHỰA và file bộ nhựa (lấy tồn kho, giá hóa đơn từ KiotViet thì không tính) */
  const newest = () => Math.max(0, ...S.prices.filter(p => sessKind(p) === 'kit').map(p => p.updatedAt || p.createdAt || 0), ...S.kits.map(s => s.createdAt || 0));
  const changed = () => { const l = cfg().last; return !l || newest() > (l.from || l.at) || l.mark !== MARK; };
  let snooze = 0, at, retry = 0;
  function auto(wait = 3000) {
    clearTimeout(at);
    if (!isServer() || cfg().auto === false || !cfg().last || !changed() || newest() <= snooze) return;
    at = setTimeout(async () => {
      if (working || document.querySelector('.modal-bg')) return auto(4000); // đang mở bảng khác thì chờ đóng
      const run = async () => { if (changed()) { if (await publish(true)) retry = 0; else if (newest() > snooze && ++retry <= 5) auto(retry * 60000); } };
      // app mở ở 2 tab thì chỉ 1 tab gửi
      if (navigator.locks) await navigator.locks.request('gkm-web', { ifAvailable: true }, l => l && run()); else await run();
    }, wait);
  }
  window.webAuto = () => auto();

  /* ---------- cửa sổ Trang khách ---------- */
  const show = c => c.slice(0, 3) + ' ' + c.slice(3);
  const msgOf = (code, exp, max) => `Gia Khánh Motor gửi bạn link tự tra giá bộ nhựa Honda:\n${cfg().url || DEF_URL}\nMã bí mật: ${show(code)}\nMã dùng đến ${fmtTime(exp)}, chỉ dùng trên 1 điện thoại${max ? `, xem giá được ${max} xe` : ''}.`;
  const copyMsg = async (code, exp, max) => {
    try { await navigator.clipboard.writeText(msgOf(code, exp, max)); toast('Đã chép link và mã. Mở Zalo rồi nhấn Ctrl+V.', 'ok', 4000); }
    catch { modal({ title: 'Tin nhắn gửi khách', body: `<textarea rows="5" style="width:100%">${esc(msgOf(code, exp, max))}</textarea>`, buttons: [{ text: 'Đóng', cls: 'pri' }] }); }
  };
  const stale = () => changed() || (cfg().last.k || cfg().k) !== cfg().k;
  async function open() {
    if (staffLocked()) return;
    let again = false;
    await modal({
      title: '🌐 Trang khách', wide: true, buttons: [{ text: 'Đóng', value: null }],
      body: `<div class="row"><label class="row" style="gap:8px">Xem giá tối đa <input type="number" data-max min="1" max="9999" step="1" value="10" style="width:80px"> xe</label><label class="row" style="gap:6px;margin-left:12px"><input type="checkbox" data-unl> Không giới hạn</label><span class="grow"></span><button class="btn pri" data-new>🎫 Phát mã mới</button></div>
        <div data-out></div>
        <div class="row" style="margin-top:14px;gap:6px" data-tabs><button class="btn sm pri" data-t="now">Mã còn hạn</button><button class="btn sm" data-t="old">Mã đã hết hạn</button><button class="btn sm" data-t="top">Xe được xem nhiều</button></div>
        <div data-list style="margin-top:10px" class="small muted">Đang tải…</div>
        <hr style="border:0;border-top:1px solid #e2e8f0;margin:16px 0 12px">
        <div class="row" style="justify-content:space-between"><div><b>Dữ liệu trên trang khách</b><div class="small muted" data-info></div></div><button class="btn" data-pub>⬆️ Cập nhật trang khách</button></div>
        <div class="row" style="margin-top:12px;align-items:flex-end"><label class="fld"><span>Hệ số giá bán</span><input type="text" inputmode="decimal" data-k style="width:110px" value="${esc(cfg().k || '1,3')}"></label></div>
        <p class="small muted" style="margin:6px 0 0">Đổi hệ số xong bấm Cập nhật trang khách thì khách mới thấy giá mới.</p>
        <label class="row" style="gap:8px;margin-top:10px"><input type="checkbox" data-auto ${cfg().auto === false ? '' : 'checked'}> Tự đưa giá mới lên trang khách khi bảng giá bộ nhựa đổi</label>`,
      onOpen: async mb => {
        const q = s => $(s, mb), fail = e => toast(e.message, 'bad', 6000);
        let st, tab = 'now', days = 30;
        const table = (head, rows) => `<div class="tblwrap" style="max-height:40vh"><table><thead><tr>${head.map(x => `<th>${x}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table></div>`;
        const seenBtn = (c, max) => c.seen ? `<button class="btn sm" data-sv="${c.code}" aria-expanded="false">Đã xem ${max ? `${c.seen}/${max}` : c.seen} xe ▾</button>` : '';
        const kitRow = v => { const x = window.webFindKit(v.id); return `<a href="#" data-go="${esc(v.id)}">${esc(x ? x.k.name : v.name || 'Xe không còn trong danh sách')}</a>`; };
        const draw = async () => {
          const box = q('[data-list]'), t = tab; $$('[data-t]', mb).forEach(b => b.classList.toggle('pri', b.dataset.t === tab));
          q('[data-info]').innerHTML = (st.at ? `${st.count} bộ, cập nhật lúc ${fmtTime(st.at)}.` : 'Chưa đưa dữ liệu lên.') + (st.at && stale() ? ' <b style="color:var(--warn)">Bảng giá hoặc bộ nhựa trên máy đã đổi, nên cập nhật lại.</b>' : '');
          if (tab === 'now') box.innerHTML = st.codes.length ? table(['Mã', 'Hạn đến', 'Đã dùng', ''], st.codes.map((c, i) => `<tr><td class="code">${show(c.code)}</td><td>${fmtTime(c.expires)}</td><td>${seenBtn(c, c.max) || (c.dev ? 'Đã vào, chưa xem xe nào' : 'Chưa vào')}${c.dev && !c.max ? ' (không giới hạn)' : ''}</td><td style="white-space:nowrap"><button class="btn sm" data-cp="${i}">📋 Chép</button> ${c.dev ? `<button class="btn sm" data-rs="${i}" title="Khách đổi điện thoại hoặc đổi trình duyệt: cho mã này đăng nhập lại từ đầu">🔁 Cho đổi máy</button> ` : ''}<button class="btn sm bad" data-rv="${i}">Khóa mã</button></td></tr>`)) : 'Chưa có mã nào còn hạn.';
          else if (tab === 'old') box.innerHTML = (st.old || []).length ? table(['Mã', 'Phát lúc', 'Đã dùng'], st.old.map(c => `<tr><td class="code">${show(c.code)}</td><td>${fmtTime(c.created)}</td><td>${seenBtn(c) || 'Chưa xem xe nào'}${c.revoked ? ' · đã khóa' : ''}</td></tr>`)) : 'Chưa có mã nào hết hạn trong 7 ngày qua.';
          else {
            box.textContent = 'Đang tải…'; let l; try { l = (await call('top', { days })).list; } catch (e) { box.innerHTML = `<span style="color:var(--bad)">${esc(e.message)}</span>`; return; } if (tab !== t) return;
            box.innerHTML = `<div class="row" style="gap:6px;margin-bottom:8px">${[7, 30, 90].map(n => `<button class="btn sm ${n === days ? 'pri' : ''}" data-dy="${n}">${n} ngày qua</button>`).join('')}</div>` + (l.length ? table(['', 'Xe', 'Số mã đã xem'], l.map((v, i) => `<tr><td>${i + 1}</td><td>${kitRow(v)}</td><td><b>${v.n}</b></td></tr>`)) : 'Chưa có lượt xem nào trong thời gian này.');
          }
          const on = (s, f) => $$(`[data-${s}]`, box).forEach(b => b.onclick = e => { e.preventDefault(); f(b.dataset[s], b); });
          on('dy', v => { days = +v; draw(); });
          on('cp', i => { const c = st.codes[i]; copyMsg(c.code, c.expires, c.max); });
          on('rs', i => call('reset', { code: st.codes[i].code }).then(() => { toast('Khách nhập lại mã này trên máy mới được rồi', 'ok', 4000); return load(); }).catch(fail));
          on('rv', i => call('revoke', { code: st.codes[i].code }).then(() => { toast('Đã khóa mã', 'ok'); return load(); }).catch(fail));
          const goKit = () => $$('[data-go]', box).forEach(a => a.onclick = e => { e.preventDefault(); const x = window.webFindKit(a.dataset.go); if (!x) return toast('Xe này không còn trong danh sách bộ nhựa', 'bad'); $('[data-x]', mb.closest('.modal')).click(); showTab('kits'); openKit(x.s.id, x.k.id); });
          on('sv', async (code, b) => {
            const tr = b.closest('tr'), nx = tr.nextElementSibling; if (nx && nx.dataset.det) { nx.remove(); b.setAttribute('aria-expanded', 'false'); return; }
            try { const { list } = await call('views', { code }); if (!tr.isConnected || (tr.nextElementSibling && tr.nextElementSibling.dataset.det)) return; b.setAttribute('aria-expanded', 'true'); tr.insertAdjacentHTML('afterend', `<tr data-det="1"><td></td><td colspan="${tr.children.length - 1}">${list.map(v => `<div style="padding:2px 0">${v.at ? `<span class="muted">${fmtTime(v.at)}</span> ` : ''}${kitRow(v)}</div>`).join('')}</td></tr>`); goKit(); } catch (e) { fail(e); }
          });
          goKit();
        };
        const load = async () => { try { st = await call('status'); await draw(); } catch (e) { q('[data-list]').innerHTML = `<span style="color:var(--bad)">${esc(e.message)}</span>`; } };
        $$('[data-t]', mb).forEach(b => b.onclick = () => { tab = b.dataset.t; if (st) draw(); });
        q('[data-auto]').onchange = e => { setCfg({ auto: e.target.checked }); toast(e.target.checked ? 'Đã bật tự cập nhật trang khách' : 'Đã tắt. Giá mới chỉ lên khi anh bấm Cập nhật trang khách.', 'ok', 4000); };
        q('[data-unl]').onchange = e => { q('[data-max]').disabled = e.target.checked; };
        q('[data-new]').onclick = async () => {
          const maxKit = q('[data-unl]').checked ? 0 : Math.floor(+q('[data-max]').value);
          if (!q('[data-unl]').checked && !(maxKit >= 1 && maxKit <= 9999)) { toast('Nhập số xe được xem giá từ 1 trở lên, hoặc tích Không giới hạn', 'bad', 4500); q('[data-max]').focus(); return; }
          const b = q('[data-new]'); b.disabled = true;
          try {
            const r = await call('codes', { maxDev: 1, maxKit }); q('[data-max]').value = 10; q('[data-max]').disabled = q('[data-unl]').checked = false;
            q('[data-out]').innerHTML = `<div class="row" style="margin-top:12px;padding:12px;border-radius:12px;background:var(--pri-soft)"><b style="font:700 30px Consolas,monospace;letter-spacing:.06em">${show(r.code)}</b><span class="small muted grow">Dùng đến ${fmtTime(r.expires)}, trên 1 điện thoại, xem giá ${r.max ? `tối đa ${r.max} xe` : 'không giới hạn'}</span><button class="btn pri" data-cpn>📋 Chép link và mã gửi khách</button></div>`;
            q('[data-cpn]').onclick = () => copyMsg(r.code, r.expires, r.max); tab = 'now'; await load();
          } catch (e) { fail(e); }
          b.disabled = false;
        };
        q('[data-k]').onchange = e => { const v = e.target.value.trim(); if (!(parseFactor(v) > 0 && parseFactor(v) < 20)) { toast('Hệ số không hợp lệ (ví dụ 1,3)', 'bad'); e.target.value = cfg().k || '1,3'; return; } setCfg({ k: v }); toast('Đã lưu hệ số. Bấm Cập nhật trang khách để áp dụng.', 'ok', 4000); };
        q('[data-pub]').onclick = () => { again = true; $('[data-x]', mb.closest('.modal')).click(); };
        await load();
      }
    });
    if (again) { await publish(); open(); } else auto();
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
  /** Bot Telegram: gửi /bnhd vào nhóm là có tin nhắn kèm mã để chép cho khách */
  async function tgBox(el, data = {}) {
    let t; try { t = (await call('tg', data)).tg; } catch (e) { if (Object.keys(data).length) { toast(e.message, 'bad', 7000); return tgBox(el); } el.innerHTML = `Bot Telegram: <span style="color:var(--bad)">${esc(e.message)}</span>`; return; }
    if (!el.isConnected) return;
    const li = (c, b) => `<div class="row" style="gap:8px;margin-top:6px"><span class="grow">${esc(c.name)}</span>${b}</div>`;
    el.innerHTML = `<b style="color:var(--ink)">🤖 Lấy mã bằng Telegram</b>` + (t.bot ? `<p style="margin:4px 0">Bot <b>@${esc(t.bot)}</b> đang chạy. Gửi <b>/bnhd</b> trong nhóm được phép là có mã.</p>
      ${t.chats.map(c => li(c, `<button class="btn sm" data-tdrop="${c.id}">Bỏ nhóm này</button>`)).join('')}${t.pend.map(c => li(c, `<button class="btn sm pri" data-tallow="${c.id}">Cho phép</button>`)).join('')}
      ${t.chats.length ? '' : '<p style="margin:6px 0">Thêm bot vào nhóm, đặt bot làm <b>quản trị viên</b>, gửi <b>/bnhd</b> trong nhóm rồi bấm Kiểm tra lại và Cho phép.</p>'}
      <div class="row" style="gap:6px;margin-top:8px"><button class="btn sm" data-tre>Kiểm tra lại</button><button class="btn sm bad" data-toff>Gỡ bot</button></div>`
      : `<p style="margin:4px 0">Mở Telegram, nhắn <b>@BotFather</b> lệnh <b>/newbot</b> để tạo bot mới, rồi dán mã bot (token) vào đây. Không dùng lại bot của app đặt hàng.</p>
      <div class="row" style="gap:6px"><input type="password" data-tk autocomplete="off" class="grow" placeholder="Mã bot (token)"><button class="btn" data-tset>Kết nối bot</button></div>`);
    const on = (a, f) => $$(`[data-${a}]`, el).forEach(b => b.onclick = () => { const d = f(b); if (d) { b.disabled = true; tgBox(el, d); } });
    on('tdrop', b => ({ drop: +b.dataset.tdrop })); on('tallow', b => ({ allow: +b.dataset.tallow })); on('tre', () => ({}));
    on('tset', () => { const token = $('[data-tk]', el).value.trim(); if (!token) { toast('Chưa dán mã bot', 'bad'); return null; } return { token }; });
    $$('[data-toff]', el).forEach(b => b.onclick = async () => { if (await confirmBox('Gỡ bot thì lệnh /bnhd sẽ không trả lời nữa.', 'Gỡ bot', false)) tgBox(el, { off: true }); });
  }
  window.webSettings = box => {
    const draw = () => {
      box.innerHTML = isServer() ? `<p class="small muted" style="margin:0 0 8px">✅ Máy này là <b>máy chủ</b> của trang <b>${esc(cfg().url)}</b>. Phát mã và cập nhật ở nút 🌐 Trang khách trên cùng.</p><button class="btn bad" data-off>Ngắt kết nối máy này</button><div data-tg style="margin-top:16px;padding-top:12px;border-top:1px solid var(--line)" class="small muted">Đang tải phần bot Telegram…</div>`
        : `<p class="small muted" style="margin:0 0 8px">Chỉ dùng cho <b>một máy chủ duy nhất</b>. Các máy khác để trống.</p>
          <label class="fld"><span>Địa chỉ trang khách</span><input type="text" data-wu value="${esc(cfg().url || DEF_URL)}"></label>
          <label class="fld" style="margin-top:8px"><span>Khóa kết nối</span><input type="password" data-wk autocomplete="off"></label><button class="btn" data-wc style="margin-top:8px">Kết nối máy chủ</button>`;
      if (isServer()) tgBox($('[data-tg]', box));
      if (isServer()) $('[data-off]', box).onclick = async () => { if (await confirmBox('Máy này sẽ không phát mã và cập nhật trang khách được nữa. Trang khách vẫn chạy với dữ liệu hiện có.', 'Ngắt kết nối', false)) { setCfg({ key: '', ok: false }); renderBtn(); draw(); } };
      else $('[data-wc]', box).onclick = async () => { const k = $('[data-wk]', box).value; if (!k.trim()) return toast('Chưa nhập khóa kết nối', 'bad'); if (await connect($('[data-wu]', box).value, k)) draw(); };
    };
    draw();
  };
  function renderBtn() { const b = $('#webBtn'); if (b) b.classList.toggle('hide', !isServer() || staffLocked()); }
  window.webRenderBtn = renderBtn; window.webBuild = buildAll; // webBuild: dùng khi kiểm thử
  $('#webBtn').onclick = open; renderBtn();
})();
