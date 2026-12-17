const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const root = path.resolve(__dirname, '..');

function run(command, args, env, shell = false) {
  const result = spawnSync(command, args, {
    cwd: root,
    env,
    shell,
    stdio: 'inherit',
  });
  if (result.error) throw result.error;
  return result.status ?? 1;
}

function runChecked(command, args, env, shell = false) {
  const status = run(command, args, env, shell);
  if (status !== 0) process.exit(status);
}

function runPnpm(args, env) {
  runChecked(
    process.platform === 'win32' ? 'pnpm.cmd' : 'pnpm',
    args,
    env,
    process.platform === 'win32',
  );
}

function generatePrismaClient(env) {
  const command = process.platform === 'win32' ? 'pnpm.cmd' : 'pnpm';
  const args = ['--filter', '@adhocx/api', 'exec', 'prisma', 'generate'];
  for (let attempt = 1; attempt <= 3; attempt++) {
    const status = run(command, args, env, process.platform === 'win32');
    if (status === 0) return;
    if (attempt < 3) {
      console.warn('Prisma Client generation failed; retrying for a transient Windows file lock.');
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 1000);
    } else {
      console.error(
        'Prisma Client generation failed after 3 attempts. If an earlier API/Prisma Node process is still running on port 7001, stop it to release the Windows query engine DLL lock.',
      );
      process.exit(status);
    }
  }
}

function isDockerEnabled(env) {
  return String(env.USE_DOCKER || 'false').trim().toLowerCase() === 'true';
}

function prepare() {
  runChecked(process.execPath, ['scripts/ensure-deps.js'], process.env);

  const dotenv = require(require.resolve('dotenv', {
    paths: [path.join(root, 'apps', 'api')],
  }));
  const envFile = path.join(root, '.env');
  const fileEnv = fs.existsSync(envFile) ? dotenv.parse(fs.readFileSync(envFile)) : {};
  const env = { ...fileEnv, ...process.env };
  const useDocker = isDockerEnabled(env);

  if (useDocker) {
    const existingDatabaseUrl = env.DATABASE_URL;
    let useRemoteDatabase = false;
    if (existingDatabaseUrl) {
      try {
        const hostname = new URL(existingDatabaseUrl).hostname;
        useRemoteDatabase = !['localhost', '127.0.0.1', '::1', '0.0.0.0'].includes(hostname);
      } catch {
        // Malformed URL: fall through and rebuild the local Compose URL.
      }
    }

    if (!useRemoteDatabase) {
      const postgresPassword = env.POSTGRES_PASSWORD || env.DB_PASSWORD;
      if (!postgresPassword) {
        throw new Error('Set POSTGRES_PASSWORD or DB_PASSWORD in the repository-root .env for local Compose.');
      }

      const postgresUser = env.POSTGRES_USER || env.DB_USER || 'adhocx_user';
      const postgresDatabase = env.POSTGRES_DB || env.DB_NAME || 'adhocx';
      const postgresPort = env.DB_PORT || '5432';

      env.DATABASE_URL =
        `postgresql://${encodeURIComponent(postgresUser)}:${encodeURIComponent(postgresPassword)}` +
        `@127.0.0.1:${encodeURIComponent(postgresPort)}/${encodeURIComponent(postgresDatabase)}?schema=public`;
    }
    const redisPort = env.REDIS_PORT || '6379';
    env.REDIS_URL = `redis://127.0.0.1:${encodeURIComponent(redisPort)}`;
    env.REDIS_HOST = '127.0.0.1';
    env.REDIS_PORT = redisPort;
    env.REDIS_TLS = 'false';

    runChecked('docker', ['compose', 'up', '-d', '--wait', 'postgres', 'redis'], env);
  } else {
    console.log('USE_DOCKER is false; skipping Docker Compose and prisma db push, using .env configuration.');
  }
  runPnpm(['--filter', '@adhocx/contracts', 'run', 'build'], env);
  runPnpm(['--filter', '@adhocx/domain-core', 'run', 'build'], env);
  generatePrismaClient(env);

  if (useDocker) {
    runPnpm(['--filter', '@adhocx/api', 'exec', 'prisma', 'db', 'push'], env);
  }

  return env;
}

function getWorkspaceDevConcurrency() {
  const workspaceDirs = [
    path.join(root, 'packages', 'contracts'),
    path.join(root, 'packages', 'domain-core'),
  ];
  const appsDir = path.join(root, 'apps');
  if (fs.existsSync(appsDir)) {
    for (const entry of fs.readdirSync(appsDir, { withFileTypes: true })) {
      if (entry.isDirectory()) {
        workspaceDirs.push(path.join(appsDir, entry.name));
      }
    }
  }

  let persistentCount = 0;
  for (const dir of workspaceDirs) {
    const pkgPath = path.join(dir, 'package.json');
    if (!fs.existsSync(pkgPath)) continue;
    try {
      const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
      if (pkg.scripts && typeof pkg.scripts.dev === 'string') {
        persistentCount += 1;
      }
    } catch {
      // Ignore invalid JSON; turbo will report workspace errors separately.
    }
  }

  // Turborepo requires concurrency to exceed the number of persistent tasks.
  return Math.max(16, persistentCount + 1);
}

const mode = process.argv[2] || 'workspace';
if (mode === 'prepare') {
  prepare();
} else if (mode === 'api') {
  runPnpm(['--filter', '@adhocx/api', 'run', 'dev'], prepare());
} else if (mode === 'workspace') {
  const concurrency = getWorkspaceDevConcurrency();
  runPnpm(
    [
      'exec',
      'turbo',
      'run',
      'dev',
      '--env-mode=loose',
      '--filter=./apps/*',
      '--filter=@adhocx/contracts',
      '--filter=@adhocx/domain-core',
      '--continue=always',
      `--concurrency=${concurrency}`,
      '--log-prefix=task',
      '--log-order=stream',
    ],
    prepare(),
  );
} else {
  throw new Error(`Unknown development mode: ${mode}`);
}
