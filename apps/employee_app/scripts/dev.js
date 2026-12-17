const { spawn, execSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const http = require('http');
const configureGoogleMaps = require('./configure-google-maps');

// Use EMPLOYEE_APP_PORT instead of generic PORT so root .env (PORT=7001 for the API) cannot hijack port 7001.
const PORT = parseInt(process.env.EMPLOYEE_APP_PORT || '7005', 10);
const RELOAD_PORT = parseInt(process.env.RELOAD_PORT || '7015', 10);
const APP_DIR = path.resolve(__dirname, '..');
const LIB_DIR = path.join(APP_DIR, 'lib');
const ASSETS_DIR = path.join(APP_DIR, 'assets');

console.log('⚡ Initializing AdhocX Employee Mobile App with Instant Hot Reload...');

let sseClients = [];
let activeFlutterChild = null;
let fallbackBuildProcess = null;
let fallbackBuildQueued = false;

function startLiveReloadServer() {
  try {
    const server = http.createServer((req, res) => {
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', '*');

      if (req.method === 'OPTIONS') {
        res.writeHead(200);
        res.end();
        return;
      }

      const parsedUrl = new URL(req.url, `http://localhost:${RELOAD_PORT}`);
      const pathname = parsedUrl.pathname;

      // 1. Hot Load API Trigger (Triggered by user clicking "Hot Load")
      if (pathname === '/api/hot-load' || pathname === '/api/hot-reload') {
        console.log('\n⚡ [Click Trigger] User clicked "Hot Load" button on Web!');
        if (activeFlutterChild && activeFlutterChild.stdin && !activeFlutterChild.stdin.destroyed) {
          activeFlutterChild.stdin.write('r\n');
          console.log('⚡ Sent "r" (Hot Reload) command to Flutter process.');
        } else {
          console.log('⚡ Hot load triggered (no direct child process stdin, broadcasting reload)...');
          broadcastReload();
        }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true, message: 'Hot Load triggered successfully!' }));
        return;
      }

      // 2. Total Load API Trigger (Triggered by user clicking "Total Load")
      if (pathname === '/api/total-load' || pathname === '/api/total-reload') {
        console.log('\n🔄 [Click Trigger] User clicked "Total Load" button on Web!');
        if (activeFlutterChild && activeFlutterChild.stdin && !activeFlutterChild.stdin.destroyed) {
          activeFlutterChild.stdin.write('R\n');
          console.log('🔄 Sent "R" (Hot Restart) command to Flutter process.');
        }
        setTimeout(() => {
          broadcastReload();
        }, 600);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true, message: 'Total Load triggered successfully!' }));
        return;
      }

      if (pathname === '/live-reload') {
        res.writeHead(200, {
          'Content-Type': 'text/event-stream',
          'Cache-Control': 'no-cache',
          'Connection': 'keep-alive',
          'Access-Control-Allow-Origin': '*',
        });
        res.write('retry: 2000\n');
        res.write('data: connected\n\n');

        sseClients.push(res);
        req.on('close', () => {
          sseClients = sseClients.filter((c) => c !== res);
        });
        return;
      }

      res.writeHead(404);
      res.end();
    });

    server.on('error', (err) => {
      if (err.code !== 'EADDRINUSE') {
        console.warn(`[Live Reload Server] Notice: ${err.message}`);
      }
    });

    server.listen(RELOAD_PORT, '0.0.0.0', () => {
      console.log(`📡 [Instant Hot Reload] SSE Live-Reload Server active on http://localhost:${RELOAD_PORT}/live-reload`);
    });
  } catch (err) {
    console.warn('[Live Reload Server Notice]', err.message);
  }
}

function broadcastReload() {
  if (sseClients.length === 0) return;
  console.log(`🌐 [Live Reload] Notifying ${sseClients.length} connected browser client(s) to refresh...`);
  sseClients.forEach((client) => {
    try {
      client.write('data: reload\n\n');
    } catch (_) {}
  });
}

function startFlutterWatcher(onReload) {
  const watchDirs = [LIB_DIR, ASSETS_DIR].filter((d) => fs.existsSync(d));
  let debounceTimer = null;

  watchDirs.forEach((dir) => {
    try {
      fs.watch(dir, { recursive: true }, (eventType, filename) => {
        if (!filename) return;
        const ext = path.extname(filename).toLowerCase();
        if (['.dart', '.json', '.yaml', '.png', '.jpg', '.svg'].includes(ext)) {
          if (debounceTimer) clearTimeout(debounceTimer);
          debounceTimer = setTimeout(() => {
            onReload(path.join(dir, filename));
          }, 200);
        }
      });
    } catch (e) {
      console.warn(`[Watcher Warning for ${dir}]`, e.message);
    }
  });

  const pubspecPath = path.join(APP_DIR, 'pubspec.yaml');
  if (fs.existsSync(pubspecPath)) {
    try {
      fs.watch(pubspecPath, () => {
        if (debounceTimer) clearTimeout(debounceTimer);
        debounceTimer = setTimeout(() => onReload(pubspecPath), 200);
      });
    } catch (_) {}
  }

  console.log('👀 [Instant Hot Reload] Active: saves in lib/ automatically reload web!');
}

function findFlutterExecutable() {
  const isWindows = process.platform === 'win32';
  const flutterName = isWindows ? 'flutter.bat' : 'flutter';
  const userProfile = process.env.USERPROFILE || process.env.HOME || '';
  const localAppData = process.env.LOCALAPPDATA || path.join(userProfile, 'AppData', 'Local');

  // 1. Check environment variables
  if (process.env.FLUTTER_ROOT && fs.existsSync(path.join(process.env.FLUTTER_ROOT, 'bin', flutterName))) {
    return path.join(process.env.FLUTTER_ROOT, 'bin', flutterName);
  }
  if (process.env.FLUTTER_HOME && fs.existsSync(path.join(process.env.FLUTTER_HOME, 'bin', flutterName))) {
    return path.join(process.env.FLUTTER_HOME, 'bin', flutterName);
  }

  // 2. Check PATH via system command
  try {
    const checkCmd = isWindows ? `where.exe ${flutterName}` : `which ${flutterName}`;
    const res = execSync(checkCmd, { stdio: 'pipe' }).toString().trim();
    if (res) {
      const firstLine = res.split(/\r?\n/)[0].trim();
      if (firstLine && fs.existsSync(firstLine)) return firstLine;
    }
  } catch (e) {}

  // 3. Check common installation directories
  const candidates = [
    path.join(userProfile, 'flutter', 'bin', flutterName),
    path.join(userProfile, 'flutter_sdk', 'bin', flutterName),
    path.join(userProfile, 'AppData', 'Local', 'flutter', 'bin', flutterName),
    path.join(userProfile, 'development', 'flutter', 'bin', flutterName),
    path.join(userProfile, 'Documents', 'flutter', 'bin', flutterName),
    path.join(localAppData, 'Programs', 'flutter', 'bin', flutterName),
    path.join('C:', 'flutter', 'bin', flutterName),
    path.join('C:', 'src', 'flutter', 'bin', flutterName),
    path.join('C:', 'tools', 'flutter', 'bin', flutterName),
    path.join('D:', 'flutter', 'bin', flutterName),
    path.join('D:', 'src', 'flutter', 'bin', flutterName),
  ];

  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }

  return null;
}

const flutterCmd = findFlutterExecutable();
const args = process.argv.slice(2);
const runOnAndroid = args.includes('--android');
const runOnChrome = args.includes('--chrome');

if (flutterCmd) {
  configureGoogleMaps();

  const flutterBinDir = path.dirname(flutterCmd);
  const dartSdkBinDir = path.join(flutterBinDir, 'cache', 'dart-sdk', 'bin');
  const pathSeparator = process.platform === 'win32' ? ';' : ':';
  const extraPaths = [flutterBinDir, dartSdkBinDir].filter(Boolean).join(pathSeparator);
  const childPath = extraPaths ? `${extraPaths}${pathSeparator}${process.env.PATH || ''}` : (process.env.PATH || '');

  const userProfile = process.env.USERPROFILE || process.env.HOME || '';
  const localAppData = process.env.LOCALAPPDATA || path.join(userProfile, 'AppData', 'Local');
  const androidHome = process.env.ANDROID_HOME || path.join(localAppData, 'Android', 'Sdk');

  const childEnv = {
    ...process.env,
    USERPROFILE: userProfile,
    LOCALAPPDATA: localAppData,
    ANDROID_HOME: androidHome,
    PATH: childPath,
  };

  const isWindows = process.platform === 'win32';
  const execFile = isWindows ? 'cmd.exe' : flutterCmd;
  
  let targetDevice = 'web-server';
  if (runOnAndroid) targetDevice = 'android';
  else if (runOnChrome) targetDevice = 'chrome';

  const execArgs = runOnAndroid
    ? (isWindows ? ['/c', flutterCmd, 'run', '--dart-define=API_URL=http://10.0.2.2:7001/api/v1'] : ['run', '--dart-define=API_URL=http://10.0.2.2:7001/api/v1'])
    : (isWindows ? ['/c', flutterCmd, 'run', '-d', targetDevice, '--web-port', String(PORT), '--web-hostname', 'localhost'] : ['run', '-d', targetDevice, '--web-port', String(PORT), '--web-hostname', 'localhost']);

  console.log(`🚀 Found Flutter at: ${flutterCmd}`);
  console.log(runOnAndroid ? '📱 Running on Android...' : `🌐 Starting Flutter Web (${targetDevice}) on http://localhost:${PORT}...`);
  
  const child = spawn(execFile, execArgs, {
    cwd: APP_DIR,
    stdio: ['pipe', 'inherit', 'inherit'],
    shell: false,
    env: childEnv,
  });
  activeFlutterChild = child;

  // Start real-time SSE live-reload server for browser auto-refresh
  startLiveReloadServer();

  // Watch for any changes in lib/ and trigger instant hot reload & browser refresh
  startFlutterWatcher((changedPath) => {
    try {
      const relPath = path.relative(APP_DIR, changedPath);
      console.log(`\n🔥 [Instant Hot Reload] Detected change in: ${relPath}`);
      console.log('⚡ Reloading Flutter Web...');
      if (child.stdin && !child.stdin.destroyed) {
        child.stdin.write('r\n');
      }
      setTimeout(() => {
        broadcastReload();
      }, 850);
    } catch (e) {}
  });

  // Forward keyboard commands in terminal (r = hot reload, R = hot restart, q = quit)
  if (process.stdin.isTTY) {
    try {
      process.stdin.setRawMode?.(false);
      process.stdin.on('data', (data) => {
        if (child.stdin && !child.stdin.destroyed) {
          child.stdin.write(data);
        }
        const str = data.toString().trim();
        if (str === 'r' || str === 'R') {
          setTimeout(broadcastReload, 850);
        }
      });
    } catch (_) {}
  }

  child.on('error', (err) => {
    console.log('Employee App Process Notice:', err.message);
    startAppServer();
  });
  child.on('exit', (code) => {
    if (code !== 0 && code !== null) {
      console.warn(`Flutter process stopped with code ${code}. Launching standalone preview server on port ${PORT}...`);
      startAppServer();
    }
  });
} else {
  console.warn(`========================================================================`);
  console.warn(`⚠️  NOTICE: FLUTTER SDK WAS NOT DETECTED ON THIS COMPUTER!`);
  console.warn(`------------------------------------------------------------------------`);
  console.warn(`Node.js is running the static fallback preview on http://localhost:${PORT}`);
  console.warn(`To run the REAL native Flutter app (with all 108 screens):`);
  console.warn(`  1. Install Flutter: https://docs.flutter.dev/get-started/install`);
  console.warn(`  2. Add Flutter's bin directory to your environment PATH`);
  console.warn(`  3. Run: pnpm --filter @adhocx/employee-app run dev:chrome`);
  console.warn(`     or: cd apps/employee_app && flutter run -d chrome`);
  console.warn(`========================================================================\n`);
  startAppServer();
}

function getFallbackPreviewData() {
  return {};
}

function startAppServer() {
  startLiveReloadServer();
  const buildWebDir = path.join(APP_DIR, 'build', 'web');
  const webDir = path.join(APP_DIR, 'web');
  const hasBuild = fs.existsSync(path.join(buildWebDir, 'index.html'));
  const staticRoot = hasBuild ? buildWebDir : (fs.existsSync(path.join(webDir, 'index.html')) ? webDir : null);

  const mimeTypes = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'application/javascript; charset=utf-8',
    '.mjs': 'application/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.json': 'application/json',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.gif': 'image/gif',
    '.svg': 'image/svg+xml',
    '.ico': 'image/x-icon',
    '.wasm': 'application/wasm',
    '.ttf': 'font/ttf',
    '.otf': 'font/otf',
    '.woff': 'font/woff',
    '.woff2': 'font/woff2',
    '.map': 'application/json',
  };

  const server = http.createServer((req, res) => {
    const url = new URL(req.url, `http://localhost:${PORT}`);

    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

    if (req.method === 'OPTIONS') {
      res.writeHead(200);
      res.end();
      return;
    }

    if (url.pathname === '/healthz') {
      res.writeHead(200, { 'Content-Type': 'text/plain' });
      res.end('healthy\n');
      return;
    }

    if (staticRoot) {
      let relativePath = decodeURIComponent(url.pathname.replace(/^\/+/, ''));
      if (!relativePath || relativePath === '') relativePath = 'index.html';
      const filePath = path.normalize(path.join(staticRoot, relativePath));

      if (filePath.startsWith(staticRoot) && fs.existsSync(filePath) && fs.statSync(filePath).isFile()) {
        const ext = path.extname(filePath).toLowerCase();
        const contentType = mimeTypes[ext] || 'application/octet-stream';
        res.writeHead(200, { 'Content-Type': contentType });
        fs.createReadStream(filePath).pipe(res);
        return;
      }
    }

    const html = generateAppHtml(getFallbackPreviewData());
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(html);
  });

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`======================================================`);
    console.log(`ℹ️  ADHOCX STATIC FALLBACK PREVIEW RUNNING ON PORT ${PORT}`);
    console.log(`🌐 Fallback URL: http://localhost:${PORT}`);
    console.log(`======================================================`);
  });

  if (flutterCmd) {
    startFlutterWatcher(() => {
      rebuildFallbackWeb();
    });
  } else {
    startWatcher();
  }
}

function rebuildFallbackWeb() {
  if (!flutterCmd) {
    broadcastReload();
    return;
  }
  if (fallbackBuildProcess) {
    fallbackBuildQueued = true;
    return;
  }

  console.log('\n🔄 [Auto-Watcher] Rebuilding Flutter web preview...');
  const isWindows = process.platform === 'win32';
  const buildProcess = spawn(
    isWindows ? 'cmd.exe' : flutterCmd,
    isWindows ? ['/c', flutterCmd, 'build', 'web'] : ['build', 'web'],
    { cwd: APP_DIR, stdio: 'inherit' },
  );
  fallbackBuildProcess = buildProcess;
  let finished = false;
  const finishBuild = (code, error) => {
    if (finished) return;
    finished = true;
    fallbackBuildProcess = null;
    if (error) {
      console.error('[Auto-Watcher] Flutter web rebuild failed:', error.message);
    } else if (code === 0) {
      console.log('[Auto-Watcher] Flutter web preview rebuilt.');
      broadcastReload();
    } else {
      console.error(`[Auto-Watcher] Flutter web rebuild exited with code ${code}.`);
    }
    if (fallbackBuildQueued) {
      fallbackBuildQueued = false;
      rebuildFallbackWeb();
    }
  };
  buildProcess.on('error', (err) => finishBuild(null, err));
  buildProcess.on('exit', (code) => finishBuild(code));
}

function startWatcher() {
  if (!fs.existsSync(LIB_DIR)) return;
  try {
    fs.watch(LIB_DIR, { recursive: true }, (eventType, filename) => {
      if (filename) {
        console.log(`🔥 [Auto-Watcher] Change detected in: lib/${filename}`);
        broadcastReload();
      }
    });
  } catch (err) {}
}

function generateAppHtml(mockData) {
  const emp = mockData.employee || {};
  const trips = mockData.trips || {};
  const up = trips.upcoming_pickup || {};
  const drv = up.driver || {};

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>AdhocX Employee — Fallback Preview (Port ${PORT})</title>
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800;900&display=swap" rel="stylesheet">
  <style>
    :root {
      --primary: #1167EE;
      --secondary: #FF5F09;
      --navy: #010D2D;
      --surface: #F8FAFC;
      --card: #FFFFFF;
      --text: #0F172A;
      --muted: #64748B;
      --border: #E2E8F0;
      --success: #10B981;
    }
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      font-family: 'Inter', -apple-system, sans-serif;
      background: #080D1A;
      color: #FFFFFF;
      min-height: 100vh;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      padding: 20px;
    }
    .warning-banner {
      background: #DC2626;
      color: #FFFFFF;
      padding: 12px 20px;
      border-radius: 12px;
      margin-bottom: 20px;
      max-width: 440px;
      text-align: center;
      font-size: 13px;
      line-height: 1.4;
      box-shadow: 0 4px 20px rgba(220,38,38,0.4);
    }
    .phone-frame {
      width: 390px;
      height: 780px;
      max-height: 85vh;
      background: var(--surface);
      border-radius: 44px;
      box-shadow: 0 25px 60px rgba(0,0,0,0.7), 0 0 0 10px #1E293B;
      display: flex;
      flex-direction: column;
      overflow: hidden;
      color: var(--text);
      position: relative;
    }
    .status-bar {
      height: 44px;
      padding: 12px 24px 0;
      display: flex;
      align-items: center;
      justify-content: space-between;
      font-size: 13px;
      font-weight: 700;
    }
    .app-bar {
      padding: 12px 20px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      border-bottom: 1px solid var(--border);
      background: #FFFFFF;
    }
    .brand-logo {
      font-size: 18px;
      font-weight: 900;
      letter-spacing: -0.5px;
    }
    .brand-logo span { color: var(--secondary); }
    .content {
      flex: 1;
      padding: 20px;
      overflow-y: auto;
    }
    .card {
      background: var(--card);
      border-radius: 16px;
      padding: 16px;
      border: 1px solid var(--border);
      margin-bottom: 14px;
      box-shadow: 0 2px 8px rgba(0,0,0,0.04);
    }
    .btn {
      width: 100%;
      background: var(--primary);
      color: #FFFFFF;
      border: none;
      padding: 14px;
      border-radius: 9999px;
      font-weight: 700;
      font-size: 14px;
      cursor: pointer;
      text-align: center;
    }
    .badge {
      font-size: 11px;
      font-weight: 700;
      padding: 4px 10px;
      border-radius: 9999px;
      background: #DBEAFE;
      color: #1E40AF;
    }
    .bottom-nav {
      height: 60px;
      background: #FFFFFF;
      border-top: 1px solid var(--border);
      display: flex;
      align-items: center;
      justify-content: space-around;
      font-size: 11px;
      font-weight: 700;
      color: var(--muted);
    }
    .nav-active { color: var(--primary); }
  </style>
</head>
<body>
  <div class="warning-banner">
    <strong>⚠️ Flutter SDK Not Detected</strong><br>
    This is a static HTML fallback preview.<br>
    To run the real Flutter application with all 108 screens, install Flutter and run:
    <div style="background:rgba(0,0,0,0.25);margin-top:6px;padding:4px 8px;border-radius:6px;font-family:monospace;font-size:11px;">flutter run -d chrome --web-port ${PORT}</div>
  </div>

  <div class="phone-frame">
    <div class="status-bar">
      <span>9:41</span>
      <span style="font-size:11px;">100% 🔋</span>
    </div>
    <div class="app-bar">
      <div class="brand-logo">Adhoc<span>X</span></div>
      <span class="badge">Preview</span>
    </div>

    <div class="content">
      <div style="margin-bottom:16px;">
        <div style="font-size:12px;color:var(--muted);">Welcome,</div>
        <h2 style="font-size:20px;font-weight:800;">${emp.name || 'Employee Commuter'}</h2>
        <div style="font-size:12px;color:var(--muted);">${emp.organization || 'Sign in via Flutter app for live data'}</div>
      </div>

      <div class="card" style="border-left:4px solid var(--primary);">
        <div style="display:flex;justify-content:space-between;margin-bottom:8px;">
          <span class="badge">Live Data Mode</span>
        </div>
        <div style="font-weight:800;font-size:16px;margin-bottom:4px;">${up.type || 'Run Flutter to connect to API'}</div>
        <div style="font-size:12px;color:var(--muted);margin-bottom:12px;">Install Flutter SDK to view live commute trips, schedule, and tracking.</div>
      </div>

      <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;">
        <div class="card" style="margin:0;text-align:center;">
          <div style="font-size:22px;margin-bottom:4px;">📅</div>
          <div style="font-weight:700;font-size:13px;">Schedule</div>
          <div style="font-size:11px;color:var(--muted);">5 shifts this week</div>
        </div>
        <div class="card" style="margin:0;text-align:center;">
          <div style="font-size:22px;margin-bottom:4px;">🛡️</div>
          <div style="font-weight:700;font-size:13px;">Safety SOS</div>
          <div style="font-size:11px;color:var(--muted);">24/7 Desk</div>
        </div>
      </div>
    </div>

    <div class="bottom-nav">
      <span class="nav-active">Home</span>
      <span>Schedule</span>
      <span>Safety</span>
      <span>Profile</span>
    </div>
  </div>

  <!-- Development Instant Hot / Live Reload Bridge -->
  <script>
    (function() {
      if (location.hostname !== 'localhost' && location.hostname !== '127.0.0.1') return;
      var reloadPort = ${RELOAD_PORT};
      var sseUrl = 'http://' + location.hostname + ':' + reloadPort + '/live-reload';
      
      function connect() {
        try {
          var es = new EventSource(sseUrl);
          es.onopen = function() {
            console.log('⚡ [Hot Reload Bridge] Connected to dev auto-reload server on port ' + reloadPort);
          };
          es.onmessage = function(event) {
            if (event.data === 'reload') {
              console.log('🔥 [Hot Reload Bridge] Change detected. Refreshing page...');
              window.location.reload();
            }
          };
          es.onerror = function() {
            es.close();
            setTimeout(connect, 3000);
          };
        } catch (e) {}
      }
      connect();
    })();
  </script>
</body>
</html>`;
}
