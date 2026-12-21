# GKM Tồn kho: chương trình nhỏ chạy nền, giúp app GKM lấy tồn kho từ KiotViet.
# - Chỉ dùng PowerShell và Edge có sẵn trên Windows 10/11, không cần cài thêm gì.
# - Dùng trình duyệt Edge với hồ sơ RIÊNG, tách hẳn khỏi trình duyệt anh đang dùng.
# - Chỉ nhận lệnh từ chính máy này (127.0.0.1), không mở ra mạng ngoài.
# - Anh đăng nhập KiotViet một lần trong cửa sổ riêng; tài khoản được lưu MÃ HÓA bằng Windows (chỉ máy này,
#   tài khoản Windows này mở được) để lần sau hết hạn đăng nhập thì chương trình tự điền và bấm Đăng nhập.
#   Bấm "Đổi tài khoản" trong app là xóa tài khoản đã lưu.
$ErrorActionPreference = 'Stop'
$Version = '1.4'
$Port = 47321
$DebugPort = 9333
$Base = Join-Path $env:LOCALAPPDATA 'GKM-TonKho'
$ProfileDir = Join-Path $Base 'profile'
$DlDir = Join-Path $Base 'downloads'
$LogFile = Join-Path $Base 'log.txt'
New-Item -ItemType Directory -Force -Path $DlDir | Out-Null

function Log([string]$m) {
  $line = (Get-Date -Format 'yyyy-MM-dd HH:mm:ss') + ' ' + $m
  Write-Host $line
  try { Add-Content -Path $LogFile -Value $line -Encoding UTF8 } catch { }
}

function Find-Browser {
  $c = @(
    "${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe",
    "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe",
    "$env:ProgramFiles\Google\Chrome\Application\chrome.exe",
    "${env:ProgramFiles(x86)}\Google\Chrome\Application\chrome.exe",
    "$env:LOCALAPPDATA\Google\Chrome\Application\chrome.exe"
  )
  foreach ($p in $c) { if ($p -and (Test-Path $p)) { return $p } }
  return $null
}

function Get-DebugInfo {
  try { return Invoke-RestMethod -Uri "http://127.0.0.1:$DebugPort/json/version" -TimeoutSec 2 } catch { return $null }
}

function Products-Url([string]$shop) { return "https://$shop.kiotviet.vn/man/#/Products" }

# Edge riêng còn sót (bị treo hoặc chạy nền) mà không mở cổng điều khiển: tắt đi, nếu không lần bật sau sẽ "nuốt" mất cửa sổ.
function Stop-StrayBrowser {
  try {
    $key = $ProfileDir.ToLower()
    $ps = Get-CimInstance Win32_Process -Filter "Name='msedge.exe' OR Name='chrome.exe'" -ErrorAction SilentlyContinue |
      Where-Object { $_.CommandLine -and $_.CommandLine.ToLower().Contains($key) }
    foreach ($p in $ps) { try { Stop-Process -Id $p.ProcessId -Force -ErrorAction SilentlyContinue } catch { } }
    if ($ps) { Log 'Tắt Edge riêng bị treo'; Start-Sleep -Milliseconds 800 }
  } catch { }
}

# Bật Edge riêng nếu chưa bật. $visible = $false: cửa sổ nằm ngoài màn hình, anh không thấy.
# $script:justStarted = $true nếu vừa bật mới.
function Ensure-Browser([bool]$visible, [string]$url) {
  $script:justStarted = $false
  $info = Get-DebugInfo
  if ($info) { return $info }
  $exe = Find-Browser
  if (-not $exe) { throw 'Không tìm thấy Edge hoặc Chrome trên máy' }
  Stop-StrayBrowser
  $a = @("--remote-debugging-port=$DebugPort", "--user-data-dir=`"$ProfileDir`"", '--no-first-run', '--no-default-browser-check', '--disable-features=Translate', '--disable-background-mode')
  if ($visible) { $a += '--window-position=40,20'; $a += '--window-size=1200,820' } else { $a += '--window-position=-2400,-2400'; $a += '--window-size=1280,860' }
  $a += $url
  if ($visible) { Log 'Mở cửa sổ đăng nhập KiotViet' } else { Log 'Bật Edge riêng (ẩn)' }
  if ($visible) { Start-Process -FilePath $exe -ArgumentList $a -WindowStyle Normal | Out-Null }
  else { Start-Process -FilePath $exe -ArgumentList $a -WindowStyle Minimized | Out-Null }
  for ($i = 0; $i -lt 40; $i++) { Start-Sleep -Milliseconds 500; $info = Get-DebugInfo; if ($info) { $script:justStarted = $true; return $info } }
  throw 'Edge riêng không bật được'
}

# ---------- Đưa cửa sổ ra giữa màn hình bằng lệnh của Windows (không phụ thuộc Edge nhớ vị trí cũ) ----------
$script:hasWin = $false
try {
  Add-Type -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;
public static class GkmWin {
  public delegate bool EnumProc(IntPtr h, IntPtr l);
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int L; public int T; public int R; public int B; }
  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumProc f, IntPtr l);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] public static extern int GetWindowTextLength(IntPtr h);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetClassName(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int c);
  [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr h, IntPtr after, int x, int y, int w, int hh, uint f);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern bool BringWindowToTop(IntPtr h);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern bool AttachThreadInput(uint a, uint b, bool attach);
  [DllImport("kernel32.dll")] public static extern uint GetCurrentThreadId();
  [DllImport("user32.dll")] public static extern bool SystemParametersInfo(uint a, uint b, ref RECT r, uint c);
  public static List<IntPtr> Find(int[] pids) {
    var res = new List<IntPtr>();
    var set = new HashSet<uint>();
    foreach (var p in pids) set.Add((uint)p);
    EnumWindows((h, l) => {
      uint pid;
      GetWindowThreadProcessId(h, out pid);
      if (set.Contains(pid) && IsWindowVisible(h) && GetWindowTextLength(h) > 0) {
        var sb = new StringBuilder(256);
        GetClassName(h, sb, 256);
        if (sb.ToString() == "Chrome_WidgetWin_1") res.Add(h);
      }
      return true;
    }, IntPtr.Zero);
    return res;
  }
  // Hiện lại, đặt giữa vùng làm việc của màn hình chính, đưa lên trên cùng. Trả về số cửa sổ đã đưa ra.
  public static int Center(int[] pids, int w, int h) {
    var r = new RECT();
    SystemParametersInfo(0x30, 0, ref r, 0);
    int W = r.R - r.L, H = r.B - r.T;
    if (W <= 0 || H <= 0) { r.L = 0; r.T = 0; W = 1280; H = 800; }
    w = Math.Min(w, W - 20); h = Math.Min(h, H - 20);
    int x = r.L + (W - w) / 2, y = r.T + (H - h) / 2;
    var list = Find(pids);
    foreach (var hw in list) {
      ShowWindow(hw, 9);
      SetWindowPos(hw, new IntPtr(-1), x, y, w, h, 0x40);
      SetWindowPos(hw, new IntPtr(-2), 0, 0, 0, 0, 0x43);
      uint tmp;
      uint fg = GetWindowThreadProcessId(GetForegroundWindow(), out tmp);
      uint me = GetCurrentThreadId();
      if (fg != 0 && fg != me) AttachThreadInput(me, fg, true);
      BringWindowToTop(hw);
      SetForegroundWindow(hw);
      if (fg != 0 && fg != me) AttachThreadInput(me, fg, false);
    }
    return list.Count;
  }
}
'@
  $script:hasWin = $true
} catch { Log ('Không nạp được lệnh cửa sổ Windows: ' + $_.Exception.Message) }

# Tiến trình chính của Edge riêng (dòng lệnh có thư mục hồ sơ riêng, không phải tiến trình con --type=)
function Get-BrowserPids {
  $key = $ProfileDir.ToLower()
  [int[]]$ids = @(Get-CimInstance Win32_Process -Filter "Name='msedge.exe' OR Name='chrome.exe'" -ErrorAction SilentlyContinue |
    Where-Object { $_.CommandLine -and $_.CommandLine.ToLower().Contains($key) -and $_.CommandLine -notmatch '--type=' } |
    ForEach-Object { [int]$_.ProcessId })
  return ,$ids
}

# ---------- Lưu tài khoản KiotViet (mã hóa bằng Windows, chỉ tài khoản Windows này trên máy này mở được) ----------
Add-Type -AssemblyName System.Security
$CredFile = Join-Path $Base 'dang-nhap.dat'
function Save-Cred([string]$shop, [string]$u, [string]$p) {
  try {
    $json = @{ shop = $shop; u = $u; p = $p } | ConvertTo-Json -Compress
    $enc = [Security.Cryptography.ProtectedData]::Protect([Text.Encoding]::UTF8.GetBytes($json), $null, [Security.Cryptography.DataProtectionScope]::CurrentUser)
    [IO.File]::WriteAllBytes($CredFile, $enc)
    Log 'Đã lưu tài khoản KiotViet (mã hóa) để lần sau tự đăng nhập'
  } catch { Log ('Không lưu được tài khoản: ' + $_.Exception.Message) }
}
function Load-Cred([string]$shop) {
  if (-not (Test-Path $CredFile)) { return $null }
  try {
    $raw = [Security.Cryptography.ProtectedData]::Unprotect([IO.File]::ReadAllBytes($CredFile), $null, [Security.Cryptography.DataProtectionScope]::CurrentUser)
    $c = [Text.Encoding]::UTF8.GetString($raw) | ConvertFrom-Json
    if ($c.shop -eq $shop -and $c.u -and $c.p) { return $c }
  } catch { }
  return $null
}
function Clear-Cred { Remove-Item $CredFile -Force -ErrorAction SilentlyContinue }

# ---------- Kết nối điều khiển Edge (Chrome DevTools Protocol) ----------
$script:ws = $null; $script:cid = 0; $script:rt = $null
$script:buf = New-Object byte[] 262144
$script:ms = New-Object System.IO.MemoryStream
$script:dlNames = @{}; $script:doneGuid = $null; $script:dlFail = $null

function Cdp-Connect([string]$url) {
  $script:ws = New-Object System.Net.WebSockets.ClientWebSocket
  $script:ws.ConnectAsync([Uri]$url, [Threading.CancellationToken]::None).Wait(10000) | Out-Null
  if ($script:ws.State -ne 'Open') { throw 'Không kết nối được Edge riêng' }
  $script:rt = $null; $script:ms.SetLength(0)
}
function Cdp-Close { try { $script:ws.Abort(); $script:ws.Dispose() } catch { }; $script:ws = $null; $script:rt = $null }

# Đọc 1 tin nhắn, chờ tối đa $timeoutMs. Trả về $null nếu chưa có.
function Cdp-ReadOne([int]$timeoutMs) {
  while ($true) {
    if (-not $script:rt) {
      $seg = New-Object 'System.ArraySegment[byte]' -ArgumentList (, $script:buf)
      $script:rt = $script:ws.ReceiveAsync($seg, [Threading.CancellationToken]::None)
    }
    if (-not $script:rt.Wait($timeoutMs)) { return $null }
    $r = $script:rt.Result; $script:rt = $null
    $script:ms.Write($script:buf, 0, $r.Count)
    if ($r.EndOfMessage) {
      $txt = [Text.Encoding]::UTF8.GetString($script:ms.ToArray()); $script:ms.SetLength(0)
      return ($txt | ConvertFrom-Json)
    }
  }
}
function Cdp-Event($m) {
  if ($m.method -eq 'Browser.downloadWillBegin') { $script:dlNames[$m.params.guid] = $m.params.suggestedFilename }
  elseif ($m.method -eq 'Browser.downloadProgress') {
    if ($m.params.state -eq 'completed') { $script:doneGuid = $m.params.guid }
    elseif ($m.params.state -eq 'canceled') { $script:dlFail = 'Tải file bị hủy' }
  }
}
function Cdp-Send([string]$method, $params, [string]$sid) {
  $script:cid++; $id = $script:cid
  if ($null -eq $params) { $params = @{} }
  $msg = @{ id = $id; method = $method; params = $params }
  if ($sid) { $msg.sessionId = $sid }
  $bytes = [Text.Encoding]::UTF8.GetBytes(($msg | ConvertTo-Json -Depth 10 -Compress))
  $seg = New-Object 'System.ArraySegment[byte]' -ArgumentList (, $bytes)
  $script:ws.SendAsync($seg, [System.Net.WebSockets.WebSocketMessageType]::Text, $true, [Threading.CancellationToken]::None).Wait() | Out-Null
  $deadline = (Get-Date).AddSeconds(60)
  while ((Get-Date) -lt $deadline) {
    $m = Cdp-ReadOne 1000
    if ($null -eq $m) { continue }
    if ($m.id -eq $id) {
      if ($m.error) { throw ("Lỗi điều khiển Edge: " + $m.error.message) }
      return $m.result
    }
    if ($m.method) { Cdp-Event $m }
  }
  throw "Hết giờ chờ: $method"
}
function Cdp-Pump([int]$ms) {
  $end = (Get-Date).AddMilliseconds($ms)
  while ((Get-Date) -lt $end) { $m = Cdp-ReadOne 200; if ($m -and $m.method) { Cdp-Event $m } }
}
function Eval-In([string]$sid, [string]$expr) {
  $r = Cdp-Send 'Runtime.evaluate' @{ expression = $expr; awaitPromise = $true; returnByValue = $true } $sid
  if ($r.exceptionDetails) { throw ('Lỗi trên trang: ' + $r.exceptionDetails.text) }
  return $r.result.value
}

# ---------- Các đoạn chạy trên trang KiotViet ----------
$JS_STATE = @'
(() => {
  const vis = e => !!(e && (e.offsetWidth || e.offsetHeight || e.getClientRects().length));
  if (/login|dang-nhap/i.test(location.href) || vis(document.querySelector('input[type=password]'))) return 'login';
  if (vis(document.querySelector('a.kv2BtnExport'))) return 'ready';
  return 'loading';
})()
'@
# Trạng thái cửa sổ đăng nhập: 'login' (đang ở trang đăng nhập), 'ready' (đã vào trang hàng hóa),
# 'in' (đã vào trang quản lý KiotViet khác, vd Tổng quan), 'loading' (chưa rõ)
$JS_LOGIN_STATE = @'
(() => {
  const vis = e => !!(e && (e.offsetWidth || e.offsetHeight || e.getClientRects().length));
  if (/login|dang-nhap/i.test(location.href) || vis(document.querySelector('input[type=password]'))) return 'login';
  if (vis(document.querySelector('a.kv2BtnExport'))) return 'ready';
  if (/\.kiotviet\.vn\/man\//i.test(location.href) && document.readyState === 'complete' && document.querySelectorAll('a,button').length > 20) return 'in';
  return 'loading';
})()
'@
# Bộ hàm dùng chung trên trang đăng nhập KiotViet: tìm ô tài khoản, ô mật khẩu, nút đăng nhập, dòng báo lỗi
$JS_LIB = @'
const vis = e => !!(e && (e.offsetWidth || e.offsetHeight || e.getClientRects().length));
const gkmForm = () => {
  const p = [...document.querySelectorAll('input[type=password]')].find(vis);
  if (!p) return null;
  const all = [...document.querySelectorAll('input')].filter(i => vis(i) && /^(text|email|tel|)$/i.test(i.getAttribute('type') || ''));
  const u = all.filter(i => i.compareDocumentPosition(p) & Node.DOCUMENT_POSITION_FOLLOWING).pop() || null;
  return { u, p };
};
const gkmBtn = () => {
  const t = e => (e.textContent || e.value || '').replace(/\s+/g, ' ').trim();
  const bs = [...document.querySelectorAll('button, input[type=submit], input[type=button], a')].filter(vis);
  return bs.find(e => /^Quản lý$/i.test(t(e))) || bs.find(e => /^Đăng nhập$/i.test(t(e))) || bs.find(e => e.type === 'submit') || null;
};
const gkmErr = () => [...document.querySelectorAll('.error, .alert, .text-danger, .field-validation-error, .validation-summary-errors, [role=alert], .k-notification, .noty_body, .toast-message')]
  .filter(vis).map(e => e.textContent.trim()).filter(Boolean).join(' | ').slice(0, 200);
'@
# Tự điền tài khoản + mật khẩu đã lưu, tích "Duy trì đăng nhập", bấm nút Quản lý / Đăng nhập
$JS_FILL = '(u, p) => { ' + $JS_LIB + @'
  const f = gkmForm(); if (!f) return 'noform';
  const d = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
  const set = (el, v) => { el.focus(); d.set.call(el, v); ['input', 'change', 'keyup', 'blur'].forEach(n => el.dispatchEvent(new Event(n, { bubbles: true }))); };
  if (f.u) set(f.u, u);
  set(f.p, p);
  const keep = [...document.querySelectorAll('input[type=checkbox]')].find(c => /Duy trì|Ghi nhớ|Remember/i.test((c.closest('label') || c.parentElement || {}).textContent || ''));
  if (keep && !keep.checked) keep.click();
  const b = gkmBtn();
  if (b) { b.click(); return 'clicked'; }
  if (f.p.form) { f.p.form.requestSubmit ? f.p.form.requestSubmit() : f.p.form.submit(); return 'submitted'; }
  return 'nobutton';
}
'@
# Khi cửa sổ đăng nhập đang hiện: ghi lại tài khoản anh gõ (để lưu sau khi đăng nhập được),
# xem Edge có tự điền sẵn mật khẩu không và vị trí nút đăng nhập.
$JS_CAPTURE = '(() => { ' + $JS_LIB + @'
  if (!window.__gkmHook) {
    window.__gkmHook = 1;
    const save = () => { const f = gkmForm(); if (f && f.u && f.u.value && f.p.value) { const c = { u: f.u.value, p: f.p.value }; window.__gkmCred = c; try { sessionStorage.setItem('__gkm', JSON.stringify(c)); } catch (e) { } } };
    ['input', 'change', 'keydown', 'mousedown', 'submit'].forEach(n => document.addEventListener(n, save, true));
  }
  let c = window.__gkmCred || null;
  if (!c) { try { c = JSON.parse(sessionStorage.getItem('__gkm') || 'null'); } catch (e) { } }
  const f = gkmForm(), b = gkmBtn();
  let auto = false;
  if (f) { try { auto = f.p.matches(':-webkit-autofill'); } catch (e) { } if (!auto) { try { auto = f.p.matches(':autofill'); } catch (e) { } } }
  const r = b ? b.getBoundingClientRect() : null;
  return { cred: c, auto: auto, bx: r ? r.left + r.width / 2 : 0, by: r ? r.top + r.height / 2 : 0 };
})()
'@
$JS_ERR = '(() => { ' + $JS_LIB + ' return gkmErr(); })()'
$JS_FORGET = "(() => { try { sessionStorage.removeItem('__gkm'); } catch (e) { } window.__gkmCred = null; return true; })()"
$JS_EXPORT = "(() => { const a = document.querySelector('a.kv2BtnExport'); if (!a) return false; a.click(); return true; })()"
$JS_CONFIRM = @'
(() => {
  const vis = e => !!(e.offsetWidth || e.offsetHeight || e.getClientRects().length);
  const b = [...document.querySelectorAll('.k-window-content button, [role=dialog] button, .modal button')].find(e => e.textContent.trim() === 'Xuất file' && vis(e));
  if (!b) return false; b.click(); return true;
})()
'@
# Bỏ ô tìm kiếm còn sót (nếu có) để xuất đủ tất cả hàng hóa
$JS_CLEAR = @'
(() => {
  const vis = e => !!(e.offsetWidth || e.offsetHeight || e.getClientRects().length);
  const inp = [...document.querySelectorAll('input')].find(i => /Theo mã, tên hàng/.test(i.placeholder || ''));
  const box = inp && inp.closest('.k-multiselect, .k-widget');
  const x = box && [...box.querySelectorAll('.k-clear-value, .k-i-close, .k-delete, .k-select')].find(vis);
  if (x) { x.click(); return true; } return false;
})()
'@

# Vào KiotViet, bấm Xuất file danh sách hàng hóa, chờ tải xong. Trả về @{ name; bytes }
function Export-Products([string]$shop) {
  $info = Ensure-Browser $false 'about:blank'
  Cdp-Connect $info.webSocketDebuggerUrl
  $targetId = $null
  try {
    Get-ChildItem -Path $DlDir -File -ErrorAction SilentlyContinue | Remove-Item -Force -ErrorAction SilentlyContinue
    $script:dlNames = @{}; $script:doneGuid = $null; $script:dlFail = $null
    Cdp-Send 'Browser.setDownloadBehavior' @{ behavior = 'allowAndName'; downloadPath = $DlDir; eventsEnabled = $true } $null | Out-Null
    $targetId = (Cdp-Send 'Target.createTarget' @{ url = (Products-Url $shop); background = $true } $null).targetId
    # Thu nhỏ cửa sổ xuống thanh tác vụ để không chèn lên màn hình (bấm biểu tượng Edge là hiện lại)
    try {
      $win = Cdp-Send 'Browser.getWindowForTarget' @{ targetId = $targetId } $null
      if ($win.windowId) { Cdp-Send 'Browser.setWindowBounds' @{ windowId = $win.windowId; bounds = @{ windowState = 'minimized' } } $null | Out-Null }
    } catch { Log ('Không thu nhỏ được cửa sổ: ' + $_.Exception.Message) }
    $sid = (Cdp-Send 'Target.attachToTarget' @{ targetId = $targetId; flatten = $true } $null).sessionId
    $st = 'loading'
    for ($i = 0; $i -lt 60 -and $st -eq 'loading'; $i++) {
      Cdp-Pump 1000
      try { $st = Eval-In $sid $JS_STATE } catch { $st = 'loading' }
    }
    if ($st -eq 'login') {
      # Hết hạn đăng nhập: thử tự đăng nhập bằng tài khoản đã lưu, được thì vào lại trang hàng hóa
      if (-not (Try-AutoLogin $sid $shop)) { throw 'NEED_LOGIN' }
      Cdp-Send 'Page.navigate' @{ url = (Products-Url $shop) } $sid | Out-Null
      $st = 'loading'
      for ($i = 0; $i -lt 60 -and $st -ne 'ready'; $i++) {
        Cdp-Pump 1000
        try { $st = Eval-In $sid $JS_STATE } catch { $st = 'loading' }
        if ($st -eq 'login') { throw 'NEED_LOGIN' }
      }
    }
    if ($st -ne 'ready') { throw 'Trang hàng hóa KiotViet không mở được (quá 60 giây)' }
    Cdp-Pump 1500
    if (Eval-In $sid $JS_CLEAR) { Log 'Đã bỏ ô tìm kiếm cũ'; Cdp-Pump 2500 }
    if (-not (Eval-In $sid $JS_EXPORT)) { throw 'Không thấy nút Xuất file' }
    $ok = $false
    for ($i = 0; $i -lt 20 -and -not $ok; $i++) { Cdp-Pump 500; $ok = Eval-In $sid $JS_CONFIRM }
    if (-not $ok) { throw 'Không thấy hộp xác nhận Xuất file' }
    Log 'Đã bấm Xuất file, chờ KiotViet tạo file...'
    $end = (Get-Date).AddSeconds(150)
    while (-not $script:doneGuid -and -not $script:dlFail -and (Get-Date) -lt $end) { Cdp-Pump 500 }
    if ($script:dlFail) { throw $script:dlFail }
    if (-not $script:doneGuid) { throw 'Chờ quá 2 phút mà KiotViet chưa xuất xong file' }
    $name = $script:dlNames[$script:doneGuid]; if (-not $name) { $name = 'DanhSachSanPham.xlsx' }
    $fp = Join-Path $DlDir $script:doneGuid
    for ($i = 0; $i -lt 20 -and -not (Test-Path $fp); $i++) { Start-Sleep -Milliseconds 250 }
    $bytes = [IO.File]::ReadAllBytes($fp)
    Remove-Item $fp -Force -ErrorAction SilentlyContinue
    Log ("Đã tải $name, " + $bytes.Length + ' byte')
    return @{ name = $name; bytes = $bytes }
  } finally {
    if ($targetId) { try { Cdp-Send 'Target.closeTarget' @{ targetId = $targetId } $null | Out-Null } catch { } }
    Cdp-Close
  }
}

# Bấm chuột thật (Edge chỉ cho dùng mật khẩu tự điền sau khi có cú bấm thật)
function Click-At([string]$sid, [double]$x, [double]$y) {
  Cdp-Send 'Input.dispatchMouseEvent' @{ type = 'mouseMoved'; x = $x; y = $y; button = 'none' } $sid | Out-Null
  Cdp-Send 'Input.dispatchMouseEvent' @{ type = 'mousePressed'; x = $x; y = $y; button = 'left'; clickCount = 1 } $sid | Out-Null
  Cdp-Send 'Input.dispatchMouseEvent' @{ type = 'mouseReleased'; x = $x; y = $y; button = 'left'; clickCount = 1 } $sid | Out-Null
}

# Tự đăng nhập bằng tài khoản đã lưu, ngay trong cửa sổ ẩn. Trả về $true nếu vào được.
# Lỗi (sai mật khẩu, mã xác nhận...) thì trả về $false và 15 phút không tự thử lại, để không bị khóa tài khoản.
$script:autoFailUntil = Get-Date
function Try-AutoLogin([string]$sid, [string]$shop) {
  if ((Get-Date) -lt $script:autoFailUntil) { return $false }
  $c = Load-Cred $shop
  if (-not $c) { return $false }
  $expr = '(' + $JS_FILL + ')(' + (ConvertTo-Json ([string]$c.u)) + ', ' + (ConvertTo-Json ([string]$c.p)) + ')'
  $r = 'noform'
  for ($i = 0; $i -lt 10 -and $r -eq 'noform'; $i++) {
    try { $r = Eval-In $sid $expr } catch { $r = 'noform' }
    if ($r -eq 'noform') { Cdp-Pump 1000 }
  }
  if ($r -eq 'noform') { Log 'Không thấy ô đăng nhập để tự điền'; return $false }
  Log "Tự điền tài khoản và bấm Đăng nhập KiotViet ($r)"
  $t0 = Get-Date
  while (((Get-Date) - $t0).TotalSeconds -lt 25) {
    Cdp-Pump 1000
    $st = 'loading'; try { $st = Eval-In $sid $JS_LOGIN_STATE } catch { }
    if ($st -eq 'ready' -or $st -eq 'in') { Log 'Tự đăng nhập KiotViet thành công'; return $true }
    if ($st -eq 'login' -and ((Get-Date) - $t0).TotalSeconds -gt 5) {
      $err = ''; try { $err = Eval-In $sid $JS_ERR } catch { }
      if ($err) { Log ('KiotViet báo lỗi khi tự đăng nhập: ' + $err); break }
    }
  }
  $script:autoFailUntil = (Get-Date).AddMinutes(15)
  Log 'Tự đăng nhập không được, mở cửa sổ để anh tự đăng nhập'
  return $false
}

# Đưa cửa sổ chứa tab $targetId ra GIỮA màn hình và lên trên cùng.
function Show-Window([string]$targetId) {
  $wid = $null
  try { $wid = (Cdp-Send 'Browser.getWindowForTarget' @{ targetId = $targetId } $null).windowId } catch { }
  if ($wid) { try { Cdp-Send 'Browser.setWindowBounds' @{ windowId = $wid; bounds = @{ windowState = 'normal' } } $null | Out-Null } catch { } }
  $n = 0
  if ($script:hasWin) {
    try { $n = [GkmWin]::Center((Get-BrowserPids), 1200, 820) } catch { Log ('Không đưa được cửa sổ ra giữa: ' + $_.Exception.Message) }
  }
  if (-not $n -and $wid) {
    # Dự phòng: nhờ Edge tự dời cửa sổ về góc trên bên trái màn hình
    try { Cdp-Send 'Browser.setWindowBounds' @{ windowId = $wid; bounds = @{ left = 60; top = 30; width = 1200; height = 820 } } $null | Out-Null } catch { }
  }
  try { Cdp-Send 'Target.activateTarget' @{ targetId = $targetId } $null | Out-Null } catch { }
}
# Giấu cửa sổ đi lại (ra ngoài màn hình rồi thu nhỏ) sau khi đăng nhập xong.
function Hide-Window([string]$targetId) {
  $wid = (Cdp-Send 'Browser.getWindowForTarget' @{ targetId = $targetId } $null).windowId
  try { Cdp-Send 'Browser.setWindowBounds' @{ windowId = $wid; bounds = @{ windowState = 'normal' } } $null | Out-Null } catch { }
  try { Cdp-Send 'Browser.setWindowBounds' @{ windowId = $wid; bounds = @{ left = -2400; top = -2400; width = 1280; height = 860 } } $null | Out-Null } catch { }
  try { Cdp-Send 'Browser.setWindowBounds' @{ windowId = $wid; bounds = @{ windowState = 'minimized' } } $null | Out-Null } catch { }
}

# Bấm "Đăng nhập KiotViet" trong app:
# 1. Vào KiotViet trong cửa sổ ẩn. Còn đăng nhập thì thôi ('already').
# 2. Có tài khoản đã lưu thì tự điền và bấm Đăng nhập ('auto').
# 3. Không được thì đưa cửa sổ ra giữa màn hình cho anh đăng nhập ('window'); xong tự ẩn (xem Watch-Login).
$script:loginTarget = $null; $script:loginUntil = Get-Date; $script:loginNext = Get-Date
$script:loginSeen = $false; $script:inCount = 0; $script:loginShop = ''; $script:capCred = $null; $script:autoClicked = $false
function Open-Login([string]$shop, [bool]$fresh) {
  $url = Products-Url $shop
  if ($fresh) { Clear-Cred; $script:autoFailUntil = Get-Date }
  $script:loginTarget = $null
  $info = Ensure-Browser $false 'about:blank'
  Cdp-Connect $info.webSocketDebuggerUrl
  try {
    if ($fresh) { Cdp-Send 'Storage.clearCookies' @{} $null | Out-Null; Log 'Đã đăng xuất KiotViet (xóa cookie và tài khoản đã lưu)' }
    # Chỉ giữ một cửa sổ, để không còn cửa sổ nào khác nằm khuất
    $pages = @((Cdp-Send 'Target.getTargets' @{} $null).targetInfos | Where-Object { $_.type -eq 'page' })
    if ($pages.Count) {
      $tid = $pages[0].targetId
      for ($k = 1; $k -lt $pages.Count; $k++) { try { Cdp-Send 'Target.closeTarget' @{ targetId = $pages[$k].targetId } $null | Out-Null } catch { } }
    } else { $tid = (Cdp-Send 'Target.createTarget' @{ url = 'about:blank'; newWindow = $true } $null).targetId }
    $sid = (Cdp-Send 'Target.attachToTarget' @{ targetId = $tid; flatten = $true } $null).sessionId
    Cdp-Send 'Page.navigate' @{ url = $url } $sid | Out-Null
    $st = 'loading'
    for ($i = 0; $i -lt 30 -and $st -eq 'loading'; $i++) { Cdp-Pump 1000; try { $st = Eval-In $sid $JS_LOGIN_STATE } catch { $st = 'loading' } }
    if ($st -eq 'ready' -or $st -eq 'in') { Log 'KiotViet vẫn đang đăng nhập'; return 'already' }
    if ($st -eq 'login' -and (Try-AutoLogin $sid $shop)) { return 'auto' }
    try { Cdp-Send 'Target.detachFromTarget' @{ sessionId = $sid } $null | Out-Null } catch { }
    Show-Window $tid
    $script:loginTarget = $tid
    $script:loginShop = $shop
    $script:capCred = $null
    $script:autoClicked = $false
    $script:loginSeen = $false; $script:inCount = 0
    $script:loginUntil = (Get-Date).AddMinutes(20)
    $script:loginNext = (Get-Date).AddSeconds(2)
    Log 'Đã đưa cửa sổ đăng nhập KiotViet ra giữa màn hình'
    return 'window'
  } finally { Cdp-Close }
}

# Khi cửa sổ đăng nhập đang hiện: vài giây xem một lần.
# - Edge đã tự điền sẵn mật khẩu thì tự bấm Đăng nhập giúp anh (một lần).
# - Ghi lại tài khoản anh gõ; đăng nhập được thì lưu (mã hóa) và giấu cửa sổ đi.
function Watch-Login {
  if (-not $script:loginTarget -or (Get-Date) -lt $script:loginNext) { return }
  $script:loginNext = (Get-Date).AddSeconds(2)
  if ((Get-Date) -gt $script:loginUntil) { $script:loginTarget = $null; return }
  $info = Get-DebugInfo
  if (-not $info) { $script:loginTarget = $null; return }
  try {
    Cdp-Connect $info.webSocketDebuggerUrl
    $alive = @((Cdp-Send 'Target.getTargets' @{} $null).targetInfos | Where-Object { $_.targetId -eq $script:loginTarget })
    if (-not $alive.Count) { $script:loginTarget = $null; return }   # anh đã tự đóng cửa sổ
    $sid = (Cdp-Send 'Target.attachToTarget' @{ targetId = $script:loginTarget; flatten = $true } $null).sessionId
    $st = 'loading'; try { $st = Eval-In $sid $JS_LOGIN_STATE } catch { }
    if ($st -eq 'login') {
      $script:loginSeen = $true; $script:inCount = 0
      $cap = $null; try { $cap = Eval-In $sid $JS_CAPTURE } catch { }
      if ($cap) {
        if ($cap.cred -and $cap.cred.u -and $cap.cred.p) { $script:capCred = $cap.cred }
        if (-not $script:autoClicked -and $cap.auto -and $cap.bx -gt 0) {
          $script:autoClicked = $true
          Log 'Edge đã điền sẵn mật khẩu, tự bấm Đăng nhập'
          try { Click-At $sid $cap.bx $cap.by } catch { }
        }
      }
    }
    elseif ($st -eq 'in') { $script:inCount++ } else { $script:inCount = 0 }
    # Đã vào trang hàng hóa, hoặc vừa đăng nhập xong và đứng ở trang quản lý khác 2 lần liền
    if ($st -eq 'ready' -or ($script:loginSeen -and $script:inCount -ge 2)) {
      if (-not $script:capCred) { try { $cap = Eval-In $sid $JS_CAPTURE; if ($cap.cred -and $cap.cred.u -and $cap.cred.p) { $script:capCred = $cap.cred } } catch { } }
      if ($script:capCred) { Save-Cred $script:loginShop ([string]$script:capCred.u) ([string]$script:capCred.p) }
      try { Eval-In $sid $JS_FORGET | Out-Null } catch { }
      $script:capCred = $null
      $script:autoFailUntil = Get-Date
      Hide-Window $script:loginTarget
      $script:loginTarget = $null
      Log 'Đã đăng nhập KiotViet, giấu cửa sổ đi'
    }
    try { Cdp-Send 'Target.detachFromTarget' @{ sessionId = $sid } $null | Out-Null } catch { }
  } catch {
    Log ('Lỗi khi theo dõi đăng nhập: ' + $_.Exception.Message)
  } finally { Cdp-Close }
}

# ---------- Máy chủ nhỏ trên 127.0.0.1 để app gọi ----------
function Send-Resp($stream, [int]$code, [string]$ctype, [byte[]]$body, [string]$fileName) {
  $reason = @{ 200 = 'OK'; 204 = 'No Content'; 400 = 'Bad Request'; 404 = 'Not Found'; 409 = 'Conflict'; 500 = 'Internal Server Error' }[$code]
  $h = "HTTP/1.1 $code $reason`r`n" +
       "Access-Control-Allow-Origin: *`r`nAccess-Control-Allow-Methods: GET, OPTIONS`r`nAccess-Control-Allow-Headers: *`r`n" +
       "Access-Control-Allow-Private-Network: true`r`nAccess-Control-Expose-Headers: X-File-Name`r`n" +
       "Cache-Control: no-store`r`nConnection: close`r`n"
  if ($ctype) { $h += "Content-Type: $ctype`r`n" }
  if ($fileName) { $h += 'X-File-Name: ' + [Uri]::EscapeDataString($fileName) + "`r`n" }
  if ($null -eq $body) { $body = New-Object byte[] 0 }
  $h += 'Content-Length: ' + $body.Length + "`r`n`r`n"
  $hb = [Text.Encoding]::ASCII.GetBytes($h)
  $stream.Write($hb, 0, $hb.Length)
  if ($body.Length) { $stream.Write($body, 0, $body.Length) }
  $stream.Flush()
}
function Send-Json($stream, [int]$code, $obj) {
  Send-Resp $stream $code 'application/json; charset=utf-8' ([Text.Encoding]::UTF8.GetBytes(($obj | ConvertTo-Json -Compress))) $null
}

$listener = New-Object System.Net.Sockets.TcpListener ([Net.IPAddress]::Loopback, $Port)
try { $listener.Start() } catch {
  # Đã có bản đang chạy. Nếu đó là bản cũ thì tắt nó để bản mới này thay vào.
  $old = $null
  try { $old = Invoke-RestMethod -Uri "http://127.0.0.1:$Port/ping" -TimeoutSec 3 } catch { }
  $isOld = $true
  try { if ($old -and $old.version -and ([version]$old.version -ge [version]$Version)) { $isOld = $false } } catch { }
  if (-not $isOld) { Log 'GKM Tồn kho đã chạy sẵn rồi.'; exit 0 }
  Log ('Thay bản cũ ' + $(if ($old) { $old.version } else { '?' }) + " bằng bản $Version")
  try {
    $pids = @(Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue | Select-Object -ExpandProperty OwningProcess -Unique)
    foreach ($p in $pids) {
      $pr = Get-Process -Id $p -ErrorAction SilentlyContinue
      if ($pr -and $p -ne $PID -and $pr.ProcessName -match '^(powershell|pwsh)$') { Stop-Process -Id $p -Force -ErrorAction SilentlyContinue }
    }
  } catch { }
  $ok = $false
  for ($i = 0; $i -lt 10 -and -not $ok; $i++) {
    Start-Sleep -Milliseconds 500
    try { $listener = New-Object System.Net.Sockets.TcpListener ([Net.IPAddress]::Loopback, $Port); $listener.Start(); $ok = $true } catch { }
  }
  if (-not $ok) { Log 'Không thay được bản cũ đang chạy. Khởi động lại máy để dùng bản mới.'; exit 0 }
}
Log "GKM Tồn kho v$Version đang chạy ở http://127.0.0.1:$Port"

while ($true) {
  # Chưa có yêu cầu nào thì tranh thủ xem anh đăng nhập xong chưa
  if (-not $listener.Pending()) {
    Watch-Login
    Start-Sleep -Milliseconds 300
    continue
  }
  $client = $listener.AcceptTcpClient()
  try {
    $client.ReceiveTimeout = 5000
    $stream = $client.GetStream()
    $reader = New-Object System.IO.StreamReader($stream, [Text.Encoding]::ASCII, $false, 4096, $true)
    $first = $reader.ReadLine()
    while ($true) { $l = $reader.ReadLine(); if ($null -eq $l -or $l -eq '') { break } }
    if (-not $first) { continue }
    $parts = $first.Split(' ')
    $method = $parts[0]; $target = $parts[1]
    $pathOnly = $target.Split('?')[0]
    $shop = ''
    if ($target -match '[?&]shop=([A-Za-z0-9-]{2,60})(&|$)') { $shop = $Matches[1].ToLower() }
    if ($method -eq 'OPTIONS') { Send-Resp $stream 204 $null $null $null; continue }
    if ($pathOnly -eq '/ping') { Send-Json $stream 200 @{ ok = $true; version = $Version; browser = [bool](Find-Browser); waitingLogin = [bool]$script:loginTarget; autoLogin = [bool](Test-Path $CredFile) }; continue }
    if (-not $shop) { Send-Json $stream 400 @{ error = 'bad_shop'; message = 'Tên cửa hàng KiotViet không hợp lệ' }; continue }
    try {
      if ($pathOnly -eq '/login') { $how = Open-Login $shop $false; Send-Json $stream 200 @{ ok = $true; how = $how } }
      elseif ($pathOnly -eq '/logout') { $how = Open-Login $shop $true; Send-Json $stream 200 @{ ok = $true; how = $how } }
      elseif ($pathOnly -eq '/export') {
        $r = Export-Products $shop
        Send-Resp $stream 200 'application/octet-stream' $r.bytes $r.name
      }
      else { Send-Json $stream 404 @{ error = 'not_found' } }
    } catch {
      $msg = $_.Exception.Message
      if ($msg -eq 'NEED_LOGIN') { Log 'Cần đăng nhập KiotViet'; Send-Json $stream 409 @{ error = 'need_login'; message = 'Cần đăng nhập KiotViet' } }
      else { Log ('Lỗi: ' + $msg); Send-Json $stream 500 @{ error = 'error'; message = $msg } }
    }
  } catch {
    Log ('Lỗi kết nối: ' + $_.Exception.Message)
  } finally {
    try { $client.Close() } catch { }
  }
}
