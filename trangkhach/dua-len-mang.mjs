/* Đưa trang khách lên Cloudflare (chạy trên máy chủ, cần Node.js):
 *   node dua-len-mang.mjs [số Zalo nhận tin khách]
 * Lần đầu: mở trình duyệt để anh bấm cho phép, tạo cơ sở dữ liệu, tạo khóa kết nối.
 * Lần sau: chỉ đưa bản mới lên, giữ nguyên dữ liệu và khóa. Khóa lưu ở máy này, không in ra màn hình. */
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
const NAME = 'gkm-bonhuahonda', here = dirname(fileURLToPath(import.meta.url));
const work = mkdtempSync(join(tmpdir(), 'gkm-trangkhach-'));
const keyDir = join(process.env.LOCALAPPDATA || homedir(), 'GKM-TrangKhach'), keyFile = join(keyDir, 'khoa-ket-noi.txt');
const zalo = (process.argv[2] || '').replace(/\D/g, '');
function wr(args, { input, quiet, ok, hint } = {}) {
  const r = spawnSync('npx', ['--yes', 'wrangler@4', ...args], { cwd: work, shell: process.platform === 'win32', encoding: 'utf8', input, stdio: [input == null ? 'inherit' : 'pipe', quiet ? 'pipe' : 'inherit', quiet ? 'pipe' : 'inherit'] });
  if (r.status !== 0 && !ok) { if (quiet) console.error(r.stdout, r.stderr); if (hint) { console.error('\n' + hint); process.exit(1); } throw new Error('Lỗi ở bước: wrangler ' + args.slice(0, 3).join(' ')); }
  return r;
}
cpSync(join(here, 'public'), join(work, 'public'), { recursive: true });
if (/not authenticated/i.test((r => r.stdout + r.stderr)(wr(['whoami'], { quiet: true, ok: true })))) wr(['login', '--scopes', 'account:read', 'user:read', 'pages:write', 'd1:write'], { hint: 'Chưa được cấp quyền Cloudflare. Trang xin quyền chỉ chờ 2 phút: chạy lại lệnh này rồi bấm Authorize ở trang vừa mở.' }); // chỉ xin đúng quyền cần, không xin quyền thanh toán
const list = () => { const o = wr(['d1', 'list', '--json'], { quiet: true }).stdout; return JSON.parse(o.slice(o.indexOf('['))).find(d => d.name === NAME); };
let db = list();
if (!db) { wr(['d1', 'create', NAME, '--location', 'apac']); db = list(); }
if (!db) throw new Error('Không tạo được cơ sở dữ liệu');
const projects = wr(['pages', 'project', 'list'], { quiet: true }).stdout;
if (!projects.includes(NAME)) wr(['pages', 'project', 'create', NAME, '--production-branch', 'main']);
writeFileSync(join(work, 'wrangler.toml'), readFileSync(join(here, 'wrangler.toml'), 'utf8').replace('DIEN-SAU-KHI-TAO', db.uuid));
if (!existsSync(keyFile)) {
  const key = 'gkm_' + randomBytes(24).toString('base64url');
  wr(['pages', 'secret', 'put', 'ADMIN_KEY', '--project-name', NAME], { input: key });
  mkdirSync(keyDir, { recursive: true }); writeFileSync(keyFile, key);
}
wr(['d1', 'execute', NAME, '--remote', '--yes', '--command', `"CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT);${zalo ? ` INSERT INTO meta (k, v) VALUES ('zalo', '${zalo}') ON CONFLICT (k) DO UPDATE SET v = excluded.v;` : ''}"`.slice(process.platform === 'win32' ? 0 : 1, process.platform === 'win32' ? undefined : -1)]);
wr(['pages', 'deploy', 'public', '--project-name', NAME, '--branch', 'main', '--commit-dirty=true']);
console.log(`\nXONG. Khóa kết nối nằm trong file:\n${keyFile}\nMở file đó, chép khóa rồi dán vào app: Cài đặt > Trang khách.`);
