/* Trang khách tra bộ nhựa Honda – phần chạy trên máy chủ (Cloudflare Pages + D1).
 * - Khách: đăng nhập bằng mã bí mật, xem tên xe, ảnh và GIÁ TỔNG. Giá từng món không bao giờ được gửi về máy khách.
 * - Quản trị: chỉ máy chủ của Gia Khánh Motor (có ADMIN_KEY, và đúng máy đã nhận quyền) được đẩy dữ liệu, phát mã.
 * - Giá vốn và mã phụ tùng không được đẩy lên đây, nên trang này có bị lộ cũng không lộ giá vốn. */
const DAY = 24 * 3600 * 1000;
const LIFE = 12 * 3600 * 1000; // mỗi mã dùng được 12 giờ kể từ lúc phát
const FAIL_WINDOW = 15 * 60 * 1000, FAIL_MAX = 20, FAIL_ALL = 300; // số lần nhập sai mã cho mỗi địa chỉ mạng, và cho cả trang (mã chỉ có 6 số nên phải chặn dò)
const ZALO = '0398478910'; // Zalo của shop nhận tin khách
const KIT_MAX = 10; // mỗi mã xem giá được bấy nhiêu xe khác nhau, trừ khi lúc phát chọn số khác hoặc không giới hạn
const VIEW_MAX = 600; // số lượt tính giá tối đa của 1 thiết bị (mã không giới hạn thì không áp dụng)
const COOKIE = 'gkm_s';

const SCHEMA = [
  'CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT)',
  'CREATE TABLE IF NOT EXISTS kits (ver TEXT, id TEXT, json TEXT, PRIMARY KEY (ver, id)) WITHOUT ROWID',
  'CREATE TABLE IF NOT EXISTS lists (ver TEXT PRIMARY KEY, json TEXT)',
  'CREATE TABLE IF NOT EXISTS img (h TEXT PRIMARY KEY, d TEXT)',
  'CREATE TABLE IF NOT EXISTS codes (code TEXT PRIMARY KEY, note TEXT, created INTEGER, expires INTEGER, max_dev INTEGER, revoked INTEGER DEFAULT 0)',
  'CREATE TABLE IF NOT EXISTS sess (t TEXT PRIMARY KEY, code TEXT, created INTEGER, views INTEGER DEFAULT 0)',
  'CREATE INDEX IF NOT EXISTS sess_code ON sess (code)',
  'CREATE TABLE IF NOT EXISTS fails (ip TEXT, at INTEGER)',
  'CREATE INDEX IF NOT EXISTS fails_ip ON fails (ip, at)',
  'CREATE INDEX IF NOT EXISTS fails_at ON fails (at)',
  // giới hạn số xe được xem giá của từng mã (0 = không giới hạn) và các xe mã đó đã xem
  'CREATE TABLE IF NOT EXISTS lim (code TEXT PRIMARY KEY, max INTEGER)',
  'CREATE TABLE IF NOT EXISTS seen (code TEXT, kit TEXT, PRIMARY KEY (code, kit)) WITHOUT ROWID',
  // mỗi ngày mỗi xe có bao nhiêu mã xem giá, để cửa hàng biết xe nào được hỏi nhiều
  'CREATE TABLE IF NOT EXISTS pop (kit TEXT, day TEXT, name TEXT, n INTEGER, PRIMARY KEY (kit, day)) WITHOUT ROWID',
];
const vnDay = t => new Date(t + 7 * 3600 * 1000).toISOString().slice(0, 10); // ngày theo giờ Việt Nam
/** Trang đang chạy từ bản cũ thì tự thêm bảng còn thiếu, 1 lần cho mỗi lần máy chủ khởi động */
let ready;
const ensure = db => ready ||= db.batch(SCHEMA.map(q => db.prepare(q)))
  .then(() => db.prepare('ALTER TABLE seen ADD COLUMN at INTEGER').run().catch(e => { if (!/duplicate column/i.test(e.message)) throw e; })) // từ 4.3: giờ xem
  .catch(e => { ready = null; throw e; });

class Err extends Error { constructor(status, msg, extra) { super(msg); this.status = status; this.extra = extra; } }
const SEC = { 'X-Content-Type-Options': 'nosniff', 'X-Robots-Tag': 'noindex, nofollow', 'Referrer-Policy': 'no-referrer', 'X-Frame-Options': 'DENY' };
const CSP = "default-src 'self'; img-src 'self' blob: data:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'";
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Authorization, Content-Type, X-Machine', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', 'Access-Control-Max-Age': '86400' };
const json = (o, status = 200, h = {}) => new Response(typeof o === 'string' ? o : JSON.stringify(o), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...SEC, ...h } });
const sha = async s => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))].map(b => b.toString(16).padStart(2, '0')).join('');
const body = async rq => { try { const o = await rq.json(); if (o && typeof o === 'object') return o; } catch { } throw new Err(400, 'Dữ liệu gửi lên không đúng'); };
const metaAll = async db => Object.fromEntries((await db.prepare('SELECT k, v FROM meta').all()).results.map(r => [r.k, r.v]));
const setMeta = (db, k, v) => db.prepare('INSERT INTO meta (k, v) VALUES (?, ?) ON CONFLICT (k) DO UPDATE SET v = excluded.v').bind(k, String(v));
const cleanCode = s => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
function newCode() {
  let r = '';
  while (r.length < 6) for (const b of crypto.getRandomValues(new Uint8Array(12))) if (b < 250 && r.length < 6) r += b % 10; // 6 chữ số
  return r;
}

/* ---------------- khách ---------------- */
const cookieOf = rq => { const m = (rq.headers.get('Cookie') || '').match(new RegExp('(?:^|;\\s*)' + COOKIE + '=([a-f0-9]{64})')); return m ? m[1] : null; };
async function session(rq, db) {
  const t = cookieOf(rq);
  const s = t && await db.prepare('SELECT s.t, s.views, c.code, c.expires, l.max, (SELECT COUNT(*) FROM seen WHERE code = c.code) seen FROM sess s JOIN codes c ON c.code = s.code LEFT JOIN lim l ON l.code = c.code WHERE s.t = ? AND c.revoked = 0 AND c.expires > ?').bind(await sha(t), Date.now()).first();
  if (!s) throw new Err(401, 'Mã đã hết hạn hoặc chưa nhập mã. Vui lòng nhập mã mới.');
  return s;
}
async function login(rq, db) {
  const ip0 = rq.headers.get('CF-Connecting-IP') || '?', ip = ip0.includes(':') ? ip0.split(':').slice(0, 4).join(':') : ip0, now = Date.now();
  const code = cleanCode((await body(rq)).code);
  const f = await db.prepare('SELECT COUNT(*) a, COALESCE(SUM(ip = ?), 0) n FROM fails WHERE at > ?').bind(ip, now - FAIL_WINDOW).first();
  if (f.a >= FAIL_ALL) throw new Err(429, 'Trang đang tạm khóa nhập mã vì có quá nhiều lần nhập sai. Vui lòng thử lại sau 15 phút.');
  if (f.n >= FAIL_MAX) throw new Err(429, 'Nhập sai quá nhiều lần. Vui lòng đợi 15 phút rồi thử lại.');
  const c = code && await db.prepare('SELECT * FROM codes WHERE code = ?').bind(code).first();
  if (!c || c.revoked) {
    await db.batch([db.prepare('INSERT INTO fails (ip, at) VALUES (?, ?)').bind(ip, now), db.prepare('DELETE FROM fails WHERE at < ?').bind(now - DAY)]);
    throw new Err(403, 'Mã không đúng. Vui lòng kiểm tra lại mã Gia Khánh Motor đã gửi.');
  }
  if (c.expires <= now) throw new Err(403, 'Mã này đã hết hạn (mỗi mã dùng trong 12 giờ). Vui lòng nhắn Gia Khánh Motor để lấy mã mới.');
  const l = await db.prepare('SELECT max, (SELECT COUNT(*) FROM seen WHERE code = lim.code) n FROM lim WHERE code = ?').bind(code).first();
  if (l && l.max && l.n >= l.max) throw full(l.max);
  // máy đã đăng nhập mã này rồi thì vào lại, không tính thêm thiết bị
  const old = cookieOf(rq);
  if (old && await db.prepare('SELECT 1 x FROM sess WHERE t = ? AND code = ?').bind(await sha(old), code).first()) return json({ ok: true, expires: c.expires });
  const t = [...crypto.getRandomValues(new Uint8Array(32))].map(b => b.toString(16).padStart(2, '0')).join('');
  // đếm và thêm trong cùng 1 câu lệnh để hai máy bấm cùng lúc cũng không vượt số thiết bị
  const ins = await db.prepare('INSERT INTO sess (t, code, created) SELECT ?1, ?2, ?3 WHERE (SELECT COUNT(*) FROM sess WHERE code = ?2) < ?4').bind(await sha(t), code, now, c.max_dev).run();
  if (!ins.meta.changes) throw new Err(403, 'Mã này đã được dùng trên thiết bị khác. Vui lòng nhắn Gia Khánh Motor để lấy mã mới.');
  return json({ ok: true, expires: c.expires }, 200, { 'Set-Cookie': `${COOKIE}=${t}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${Math.floor((c.expires - now) / 1000)}` });
}
const full = max => new Err(401, `Mã này đã xem đủ ${max} xe nên đã khóa. Vui lòng nhắn Gia Khánh Motor để lấy mã mới.`, { done: true });
/** Đếm theo số XE khác nhau: mở lại xe đã xem hoặc gạt món trong xe đó không mất thêm lượt. Trả về số xe đã xem.
 * Đủ lượt thì mã khóa, chỉ còn xe xem sau cùng là dùng tiếp được (để khách kịp chọn món, copy). */
const countView = async (db, s, { id, name }) => {
  const now = Date.now(), add = await db.prepare('INSERT OR IGNORE INTO seen (code, kit, at) SELECT ?1, ?2, ?4 WHERE ?3 = 0 OR (SELECT COUNT(*) FROM seen WHERE code = ?1) < ?3').bind(s.code, id, s.max || 0, now).run();
  if (add.meta.changes) await db.prepare('INSERT INTO pop (kit, day, name, n) VALUES (?, ?, ?, 1) ON CONFLICT (kit, day) DO UPDATE SET n = n + 1, name = excluded.name').bind(id, vnDay(now), name).run();
  if (!add.meta.changes) {
    const k = await db.prepare('SELECT at, (SELECT MAX(at) FROM seen WHERE code = ?1) last, (SELECT COUNT(*) FROM seen WHERE code = ?1) n FROM seen WHERE code = ?1 AND kit = ?2').bind(s.code, id).first();
    if (!k || (s.max && k.n >= s.max && k.at !== k.last)) throw full(s.max);
  }
  const r = await db.prepare('UPDATE sess SET views = views + 1 WHERE t = ? AND views < ?').bind(s.t, s.max === 0 ? 1e9 : VIEW_MAX).run();
  if (!r.meta.changes) throw new Err(429, 'Đã xem quá nhiều lượt với mã này. Vui lòng nhắn Gia Khánh Motor.');
  return s.seen + (add.meta.changes ? 1 : 0);
};
async function loadKit(db, id) {
  const r = await db.prepare("SELECT ver, json FROM kits WHERE ver = (SELECT v FROM meta WHERE k = 'ver') AND id = ?").bind(String(id || '')).first();
  if (!r) throw new Err(404, 'Không tìm thấy bộ nhựa này. Vui lòng tải lại trang.');
  return { ...JSON.parse(r.json), v: r.ver };
}
/** Giá tổng = phần cố định + các món tùy chọn đang giữ. Chỉ trả về tổng. */
function total(k, on) {
  let sum = k.base, miss = k.miss, n = k.n;
  for (const o of k.opts) if (on.has(o.id)) { if (o.amt == null) miss++; else sum += o.amt; } else n--;
  return { total: Math.round(sum), miss, n };
}
async function kitView(db, s, id) {
  const k = await loadKit(db, id), seen = await countView(db, s, k);
  return json({
    seen, v: k.v, id: k.id, name: k.name, groups: k.groups, doi: k.doi, imgs: k.imgs,
    opts: k.opts.map(({ id, name, note, kind, on, qty }) => ({ id, name, note, kind, on, qty })), fams: k.fams,
    ...total(k, new Set(k.opts.filter(o => o.on).map(o => o.id)))
  });
}
/** Trang xem ảnh công khai của 1 xe: chỉ có tên và ảnh, KHÔNG có giá. Khách gửi link này qua Zalo để hiện kèm ảnh xe. */
const h = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
async function sharePage(db, u, p) {
  const m = p.match(/^\/xe\/([\w-]{4,40})(\.jpg)?$/); let k = null;
  if (m) try { k = await loadKit(db, m[1]); } catch (e) { if (!(e instanceof Err)) throw e; }
  if (m && m[2]) { if (!k || !k.imgs[0]) throw new Err(404, 'Không có ảnh'); return image(db, k.imgs[0] + 's', 'public, max-age=86400').catch(() => image(db, k.imgs[0] + 'f', 'public, max-age=86400')); }
  const url = u.origin + '/xe/' + (m ? m[1] : ''), pic = k && k.imgs[0] ? url + '.jpg' : u.origin + '/icon-192.png', name = k ? k.name : 'Không tìm thấy xe này';
  return new Response(`<!doctype html><html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${h(name)}</title>
<meta property="og:type" content="website"><meta property="og:site_name" content="Gia Khánh Motor"><meta property="og:title" content="${h(name)}"><meta property="og:description" content="Bộ nhựa Honda chính hãng | Gia Khánh Motor"><meta property="og:url" content="${h(url)}"><meta property="og:image" content="${h(pic)}"><meta property="og:image:type" content="image/${pic.endsWith('.jpg') ? 'jpeg' : 'png'}">
<link rel="icon" href="/icon-192.png"><link rel="stylesheet" href="/style.css"></head><body class="share"><header class="shop"><div class="top"><a class="logo" href="/" aria-label="Gia Khánh Motor, về trang chủ"><img src="/logo-trang.webp" alt="" width="664" height="124"></a><span class="tel"><b>0398 478 910</b></span></div></header><main>${k && k.imgs[0] ? `<img src="${h(pic)}" alt="">` : ''}<div><h1>${h(name)}</h1><a class="btn pri" href="/${k ? '#xe=' + k.id : ''}">${k ? 'Xem giá xe này' : 'Về trang tra giá'}</a></div></main></body></html>`,
    { status: k ? 200 : 404, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'public, max-age=300', 'Content-Security-Policy': CSP, ...SEC } });
}
async function image(db, h, cache = 'private, max-age=86400, immutable') {
  const r = await db.prepare('SELECT d FROM img WHERE h = ?').bind(h).first();
  if (!r) throw new Err(404, 'Không có ảnh');
  const bin = atob(r.d), u = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
  return new Response(u, { headers: { 'Content-Type': 'image/jpeg', 'Cache-Control': cache, ...SEC } });
}

/* ---------------- quản trị (chỉ máy chủ) ---------------- */
async function admin(rq, env, path) {
  const db = env.DB;
  if (!env.ADMIN_KEY || env.ADMIN_KEY.length < 24) throw new Err(503, 'Máy chủ chưa đặt khóa quản trị ADMIN_KEY');
  const key = (rq.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
  if (await sha('k|' + key) !== await sha('k|' + env.ADMIN_KEY)) throw new Err(401, 'Khóa kết nối không đúng');
  const mid = rq.headers.get('X-Machine') || '';
  if (!/^[\w-]{8,60}$/.test(mid)) throw new Err(400, 'Thiếu mã máy');
  if (path === 'claim') {
    const b = await body(rq);
    await db.batch(SCHEMA.map(q => db.prepare(q)));
    const m = await metaAll(db);
    if (m.machine && m.machine !== mid && !b.force) throw new Err(409, 'Đã có một máy khác đang là máy chủ', { machineName: m.machineName || '' });
    await db.batch([setMeta(db, 'machine', mid), setMeta(db, 'machineName', String(b.name || '').slice(0, 60))]);
    return { ok: true };
  }
  let m;
  try { m = await metaAll(db); } catch { throw new Err(409, 'Chưa kết nối máy chủ. Vào Cài đặt để kết nối.'); }
  if (m.machine !== mid) throw new Err(409, 'Máy này không phải máy chủ của trang khách', { machineName: m.machineName || '' });
  const now = Date.now();
  switch (path) {
    case 'status': return { ok: true, at: +m.at || 0, count: +m.count || 0, zalo: m.zalo || '', codes: await listCodes(db, now), old: await oldCodes(db, now) };
    /* xe đã được xem: theo từng mã, hoặc các xe được xem nhiều nhất trong mấy ngày qua */
    case 'views': return { ok: true, list: (await db.prepare('SELECT kit id, at, (SELECT name FROM pop WHERE kit = seen.kit ORDER BY day DESC LIMIT 1) name FROM seen WHERE code = ? ORDER BY at DESC').bind(cleanCode((await body(rq)).code)).all()).results };
    case 'top': { const d = Math.max(1, Math.min(365, Math.floor(+(await body(rq)).days) || 30)); return { ok: true, list: (await db.prepare('SELECT kit id, MAX(name) name, SUM(n) n, MAX(day) last FROM pop WHERE day > ? GROUP BY kit ORDER BY n DESC, last DESC LIMIT 50').bind(vnDay(now - d * DAY)).all()).results }; }
    case 'tg': return await tgAdmin(rq, env, m);
    case 'settings': { const b = await body(rq); await setMeta(db, 'zalo', String(b.zalo || '').replace(/[^0-9]/g, '').slice(0, 15)).run(); return { ok: true }; }
    case 'codes': {
      const b = await body(rq);
      return { ok: true, ...await issueCode(db, b.maxKit === undefined ? KIT_MAX : Math.floor(+b.maxKit) || 0, Math.floor(+b.maxDev) || 1) };
    }
    case 'revoke': { const c = cleanCode((await body(rq)).code); await db.batch([db.prepare('UPDATE codes SET revoked = 1 WHERE code = ?').bind(c), db.prepare('DELETE FROM sess WHERE code = ?').bind(c)]); return { ok: true }; }
    case 'reset': { const c = cleanCode((await body(rq)).code); await db.prepare('DELETE FROM sess WHERE code = ?').bind(c).run(); return { ok: true }; }
    /* đẩy dữ liệu: gửi hết vào một bản mới, đủ rồi mới đổi sang; lỗi giữa chừng thì khách vẫn xem bản cũ */
    case 'begin': {
      await db.prepare('DELETE FROM kits WHERE ver <> ?').bind(m.ver || '').run();
      return { ok: true, ver: now.toString(36), have: (await db.prepare("SELECT h FROM img WHERE h LIKE '%f'").all()).results.map(r => r.h.slice(0, -1)) };
    }
    case 'images': { await db.prepare("INSERT OR REPLACE INTO img (h, d) SELECT json_extract(value, '$.h'), json_extract(value, '$.d') FROM json_each(?)").bind(await rq.text()).run(); return { ok: true }; }
    case 'kits': {
      const ver = new URL(rq.url).searchParams.get('ver') || '';
      if (!ver || ver === m.ver) throw new Err(400, 'Sai phiên bản dữ liệu');
      await db.prepare("INSERT OR REPLACE INTO kits (ver, id, json) SELECT ?1, json_extract(value, '$.id'), value FROM json_each(?2)").bind(ver, await rq.text()).run();
      return { ok: true };
    }
    case 'commit': {
      const b = await body(rq), hs = JSON.stringify(b.list.flatMap(k => k.imgs.flatMap(h => [h + 'f', h + 't'])));
      const n = await db.prepare('SELECT COUNT(*) n FROM kits WHERE ver = ?').bind(String(b.ver)).first();
      if (!b.list.length || n.n !== b.list.length) throw new Err(400, `Dữ liệu lên chưa đủ (${n.n}/${b.list.length} bộ). Trang khách vẫn dùng bản cũ.`);
      const im = await db.prepare('SELECT COUNT(*) n FROM (SELECT DISTINCT value FROM json_each(?)) j WHERE NOT EXISTS (SELECT 1 FROM img WHERE h = j.value)').bind(hs).first();
      if (im.n) throw new Err(400, `Thiếu ${im.n} ảnh. Trang khách vẫn dùng bản cũ.`);
      const list = JSON.stringify(b.list.map(k => ({ id: k.id, name: k.name, groups: k.groups, doi: k.doi, img: k.imgs[0] || '' })));
      await db.batch([
        db.prepare('INSERT OR REPLACE INTO lists (ver, json) VALUES (?, ?)').bind(b.ver, list),
        setMeta(db, 'ver', b.ver), setMeta(db, 'at', now), setMeta(db, 'count', b.list.length),
        db.prepare('DELETE FROM kits WHERE ver <> ?').bind(b.ver), db.prepare('DELETE FROM lists WHERE ver <> ?').bind(b.ver),
        db.prepare('DELETE FROM img WHERE h NOT IN (SELECT value FROM json_each(?))').bind(JSON.stringify(b.list.flatMap(k => k.imgs.flatMap(h => [h + 'f', h + 't', h + 's']))))]);
      return { ok: true, at: now, count: b.list.length };
    }
  }
  throw new Err(404, 'Không có chức năng này');
}
const listCodes = async (db, now) => (await db.prepare('SELECT c.code, c.note, c.created, c.expires, c.max_dev maxDev, COUNT(s.t) dev, COALESCE(SUM(s.views), 0) views, (SELECT max FROM lim WHERE code = c.code) max, (SELECT COUNT(*) FROM seen WHERE code = c.code) seen FROM codes c LEFT JOIN sess s ON s.code = c.code WHERE c.revoked = 0 AND c.expires > ? GROUP BY c.code ORDER BY c.created DESC').bind(now).all()).results;

/** Phát 1 mã mới. max: số xe được xem giá, 0 là không giới hạn */
async function issueCode(db, max, dev = 1) {
  const now = Date.now(); max = Math.max(0, Math.min(9999, max)); dev = Math.max(1, Math.min(20, dev));
  await db.batch([ // dọn mã đã hết hạn quá 7 ngày
    db.prepare('DELETE FROM sess WHERE code IN (SELECT code FROM codes WHERE expires < ?)').bind(now - 7 * DAY),
    db.prepare('DELETE FROM lim WHERE code IN (SELECT code FROM codes WHERE expires < ?)').bind(now - 7 * DAY),
    db.prepare('DELETE FROM seen WHERE code IN (SELECT code FROM codes WHERE expires < ?)').bind(now - 7 * DAY),
    db.prepare('DELETE FROM pop WHERE day < ?').bind(vnDay(now - 365 * DAY)),
    db.prepare('DELETE FROM codes WHERE expires < ?').bind(now - 7 * DAY)]);
  for (let i = 0; i < 5; i++) {
    const code = newCode();
    const r = await db.prepare('INSERT OR IGNORE INTO codes (code, note, created, expires, max_dev) VALUES (?, ?, ?, ?, ?)').bind(code, '', now, now + LIFE, dev).run();
    if (!r.meta.changes) continue;
    await db.prepare('INSERT OR REPLACE INTO lim (code, max) VALUES (?, ?)').bind(code, max).run();
    return { code, expires: now + LIFE, max };
  }
  throw new Err(500, 'Chưa tạo được mã, thử lại');
}
/* ---------------- bot Telegram: gửi /bnhd vào nhóm thì bot trả tin nhắn có mã mới ---------------- */
const TG_KEYS = "('tgToken', 'tgSecret', 'tgBot', 'tgChats', 'tgPend', 'tgLast')";
async function tg(env, token, method, data) {
  let o; try { o = await (await fetch(`${env.TG_API || 'https://api.telegram.org'}/bot${token}/${method}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data || {}) })).json(); } catch { throw new Err(502, 'Không gọi được Telegram, thử lại sau ít phút.'); }
  if (!o.ok) throw new Err(o.error_code === 401 || o.error_code === 404 ? 400 : 502, o.error_code === 401 || o.error_code === 404 ? 'Mã bot (token) không đúng. Copy lại từ BotFather.' : 'Telegram báo lỗi: ' + String(o.description || '').slice(0, 150));
  return o.result;
}
const tgList = v => { try { return JSON.parse(v || '[]'); } catch { return []; } };
const tgState = m => ({ bot: m.tgBot || '', chats: tgList(m.tgChats), pend: tgList(m.tgPend) });
async function tgAdmin(rq, env, m) {
  const db = env.DB, b = await body(rq), say = (id, text) => tg(env, m.tgToken, 'sendMessage', { chat_id: id, text }).catch(() => { });
  if (b.token) {
    const token = String(b.token).trim(); if (!/^\d{5,15}:[\w-]{30,60}$/.test(token)) throw new Err(400, 'Mã bot (token) không đúng dạng. Copy lại từ BotFather.');
    const me = await tg(env, token, 'getMe'), url = new URL(rq.url).origin + '/api/tg', old = await tg(env, token, 'getWebhookInfo');
    // bot của app đặt hàng nhận lệnh kiểu khác, gắn vào đây thì /layhang ngừng chạy
    if (/^dathanggiakhanhbot$/i.test(me.username) || (old.url && old.url !== url)) throw new Err(409, `Bot @${me.username} đang dùng cho chương trình khác. Hãy tạo một bot mới riêng cho trang khách.`);
    const secret = (await sha(crypto.randomUUID() + crypto.randomUUID())).slice(0, 48);
    await db.batch([db.prepare(`DELETE FROM meta WHERE k IN ('tgLast'${m.tgBot === me.username ? '' : ", 'tgChats', 'tgPend'"})`), setMeta(db, 'tgToken', token), setMeta(db, 'tgSecret', secret), setMeta(db, 'tgBot', me.username)]);
    await tg(env, token, 'setWebhook', { url, secret_token: secret, allowed_updates: ['message'], drop_pending_updates: true });
    await tg(env, token, 'setMyCommands', { commands: [{ command: 'bnhd', description: 'Lấy link và mã xem giá bộ nhựa Honda gửi khách' }] });
  } else if (b.allow || b.drop) {
    const st = tgState(m), id = +(b.allow || b.drop), c = st.pend.find(x => x.id === id);
    if (b.allow && !c) throw new Err(404, 'Không thấy nhóm này. Gửi lại /bnhd trong nhóm rồi thử lại.');
    const chats = st.chats.filter(x => x.id !== id); if (b.allow) chats.push(c);
    await db.batch([setMeta(db, 'tgChats', JSON.stringify(chats)), setMeta(db, 'tgPend', JSON.stringify(st.pend.filter(x => x.id !== id)))]);
    if (b.allow) await say(id, 'Nhóm đã được kết nối. Gửi /bnhd để lấy link và mã gửi khách.');
  } else if (b.off) {
    if (m.tgToken) await tg(env, m.tgToken, 'deleteWebhook').catch(() => { });
    await db.prepare(`DELETE FROM meta WHERE k IN ${TG_KEYS}`).run();
  }
  return { ok: true, tg: tgState(await metaAll(db)) };
}
async function tgHook(rq, env) {
  const db = env.DB, m = await metaAll(db), done = json({ ok: true });
  if (!m.tgSecret || await sha('t|' + (rq.headers.get('X-Telegram-Bot-Api-Secret-Token') || '')) !== await sha('t|' + m.tgSecret)) throw new Err(401, 'Không hợp lệ');
  const up = await body(rq), g = up.message, c = g && g.chat, q = g && typeof g.text === 'string' && g.text.trim().match(/^\/bnhd(?:@(\w+))?(?:\s+(\d{1,4}))?\s*$/i);
  if (!q || !c || (q[1] && q[1].toLowerCase() !== m.tgBot.toLowerCase())) return done;
  if (Date.now() / 1000 - g.date > 600) return done; // lệnh cũ (Telegram gửi bù) thì bỏ qua
  // Telegram có thể gửi lại cùng 1 tin: chỉ phát mã 1 lần
  const one = await db.prepare("INSERT INTO meta (k, v) VALUES ('tgLast', ?) ON CONFLICT (k) DO UPDATE SET v = excluded.v WHERE v <> excluded.v").bind(String(up.update_id)).run();
  if (!one.meta.changes) return done;
  const st = tgState(m), send = d => tg(env, m.tgToken, 'sendMessage', { chat_id: c.id, ...d });
  try {
    if (!st.chats.some(x => x.id === c.id)) {
      const name = String(c.title || [c.first_name, c.last_name].filter(Boolean).join(' ') || c.id).slice(0, 80);
      await setMeta(db, 'tgPend', JSON.stringify([...st.pend.filter(x => x.id !== c.id), { id: c.id, name }].slice(-5))).run();
      await send({ text: 'Nhóm này chưa được phép lấy mã. Mở app GKM Tính giá vốn trên máy chủ, vào Cài đặt, mục Trang khách, bấm Cho phép.' }); return done;
    }
    const r = await issueCode(db, q[2] === undefined ? KIT_MAX : +q[2]), t = new Date(r.expires + 7 * 3600 * 1000).toISOString();
    const text = `Gia Khánh Motor gửi bạn link tự tra giá bộ nhựa Honda:\n${new URL(rq.url).origin}\nMã bí mật: ${r.code.slice(0, 3)} ${r.code.slice(3)}\nMã dùng đến ${t.slice(11, 16)} ${t.slice(8, 10)}-${t.slice(5, 7)}, chỉ dùng trên 1 điện thoại${r.max ? `, xem giá được ${r.max} xe` : ''}.`;
    const plain = { text, link_preview_options: { is_disabled: true } };
    // nút copy của Telegram nhận tối đa 256 ký tự; máy chủ Telegram không nhận nút thì vẫn gửi tin chữ
    await send({ ...plain, ...(text.length <= 256 ? { reply_markup: { inline_keyboard: [[{ text: '📋 Copy tin gửi khách', copy_text: { text } }]] } } : {}) }).catch(() => send(plain));
  } catch (e) { console.error('tg', e.message); }
  return done;
}
const oldCodes = async (db, now) => (await db.prepare('SELECT c.code, c.created, c.expires, c.revoked, (SELECT COUNT(*) FROM seen WHERE code = c.code) seen FROM codes c WHERE (c.revoked = 1 OR c.expires <= ?1) AND c.expires > ?2 ORDER BY c.created DESC LIMIT 200').bind(now, now - 7 * DAY).all()).results;

export default {
  async fetch(rq, env) {
    const u = new URL(rq.url), p = u.pathname, db = env.DB, isAdmin = p.startsWith('/api/admin/');
    try {
      if (isAdmin) {
        if (rq.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
        await ensure(db); return json(await admin(rq, env, p.slice(11)), 200, CORS);
      }
      if (p.startsWith('/api/')) await ensure(db);
      if (p === '/api/login' && rq.method === 'POST') return await login(rq, db);
      if (p === '/api/tg' && rq.method === 'POST') return await tgHook(rq, env);
      if (p.startsWith('/api/') || p.startsWith('/img/')) {
        const s = await session(rq, db);
        if (p.startsWith('/img/')) return await image(db, p.slice(5));
        if (p === '/api/me') { const m = await metaAll(db), done = !!s.max && s.seen >= s.max, last = done && await db.prepare('SELECT kit FROM seen WHERE code = ? ORDER BY at DESC LIMIT 1').bind(s.code).first(); return json({ ok: true, last: last ? last.kit : '', now: Date.now(), expires: s.expires, code: s.code, max: s.max || 0, seen: s.seen, zalo: m.zalo || ZALO, at: +m.at || 0 }); }
        if (p === '/api/list') { if (s.max && s.seen >= s.max) return json('[]'); const r = await db.prepare("SELECT json FROM lists WHERE ver = (SELECT v FROM meta WHERE k = 'ver')").first(); return json(r ? r.json : '[]'); }
        if (p === '/api/kit') return await kitView(db, s, u.searchParams.get('id'));
        if (p === '/api/total' && rq.method === 'POST') { const b = await body(rq), k = await loadKit(db, b.id); if (b.v && b.v !== k.v) throw new Err(409, 'Bảng giá vừa được cập nhật, trang đã tải lại xe này. Vui lòng chọn lại.'); await countView(db, s, k); return json(total(k, new Set(Array.isArray(b.on) ? b.on : []))); }
        throw new Err(404, 'Không có trang này');
      }
      if (p.startsWith('/xe/')) return await sharePage(db, u, p);
      const r = await env.ASSETS.fetch(rq), h = new Headers(r.headers);
      for (const k in SEC) h.set(k, SEC[k]);
      h.set('Content-Security-Policy', CSP);
      return new Response(r.body, { status: r.status, headers: h });
    } catch (e) {
      const known = e instanceof Err;
      if (!known) console.error(p, e && e.message);
      const status = known ? e.status : /no such table/.test(e && e.message) ? 503 : 500;
      const msg = known ? e.message : status === 503 ? 'Trang chưa có dữ liệu. Vui lòng quay lại sau.' : 'Máy chủ đang bận, vui lòng thử lại sau ít phút.';
      return json({ error: msg, ...(known && e.extra) }, status, isAdmin ? CORS : {});
    }
  }
};
