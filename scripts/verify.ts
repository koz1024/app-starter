/**
 * Throwaway verification environment: a disposable MySQL container, migrated and seeded,
 * plus the compiled app. Never touches the database on port 3306 and never reads .env.
 *
 * The schema comes from the migrations in drizzle/ when there are any. The kit ships none,
 * so without them the schema files are pushed straight to the throwaway database instead.
 *
 *   npm run verify:up        (re)create everything and print how to reach it
 *   npm run verify:down      stop the app and remove the container
 *   npm run verify:status    say whether it is up (exit 1 when it is not)
 *
 * State and logs live in .verify/ (app.log, app.pid, up.log).
 */
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import {
  ADMIN_EMAIL,
  ADMIN_PASSWORD,
  APP_PORT,
  BASE_URL,
  CONTAINER,
  DATABASE_URL,
  DB_NAME,
  DB_PORT,
  ROOT,
  STATE_DIR,
  appEnv,
} from './lib/verifyEnv';

const upLog = path.join(STATE_DIR, 'up.log');
const appLog = path.join(STATE_DIR, 'app.log');
const pidFile = path.join(STATE_DIR, 'app.pid');

class Failure extends Error {
  constructor(
    message: string,
    readonly logFile?: string,
  ) {
    super(message);
  }
}

const docker = (...args: string[]) => spawnSync('docker', args, { encoding: 'utf8' });

/** Run a command to completion, appending its output to .verify/up.log. */
function runLogged(label: string, cmd: string, args: string[]): void {
  const fd = fs.openSync(upLog, 'a');
  const res = spawnSync(cmd, args, { cwd: ROOT, env: appEnv(), stdio: ['ignore', fd, fd] });
  fs.closeSync(fd);
  if (res.status !== 0) throw new Failure(`${label} failed.`, upLog);
}

function readPid(): number | null {
  try {
    const pid = Number(fs.readFileSync(pidFile, 'utf8').trim());
    return Number.isInteger(pid) && pid > 0 ? pid : null;
  } catch {
    return null;
  }
}

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

async function stopApp(): Promise<void> {
  const pid = readPid();
  if (pid !== null && alive(pid)) {
    process.kill(pid, 'SIGTERM');
    for (let i = 0; i < 20 && alive(pid); i++) await sleep(500);
    if (alive(pid)) process.kill(pid, 'SIGKILL');
  }
  fs.rmSync(pidFile, { force: true });
}

const stopDb = () => void docker('rm', '-f', CONTAINER);

/** True when drizzle/ holds at least one generated migration. */
function hasMigrations(): boolean {
  try {
    const journal = JSON.parse(fs.readFileSync(path.join(ROOT, 'drizzle', 'meta', '_journal.json'), 'utf8'));
    return Array.isArray(journal.entries) && journal.entries.length > 0;
  } catch {
    return false;
  }
}

/** True when something accepts connections on the port (IPv4 or IPv6 loopback). */
function portBusy(port: number): Promise<boolean> {
  const probe = (host: string) =>
    new Promise<boolean>((resolve) => {
      const socket = net.connect({ port, host });
      socket.once('connect', () => (socket.destroy(), resolve(true)));
      socket.once('error', () => resolve(false));
    });
  return Promise.all([probe('127.0.0.1'), probe('::1')]).then((r) => r.some(Boolean));
}

async function up(): Promise<void> {
  fs.mkdirSync(STATE_DIR, { recursive: true });
  fs.writeFileSync(upLog, '');
  if (docker('info').status !== 0) {
    throw new Failure('Docker is not running. Start it and try again; do not fall back to another database.');
  }
  await stopApp();
  stopDb();
  if (await portBusy(DB_PORT)) throw new Failure(`port ${DB_PORT} is in use by something other than this script's container.`);
  if (await portBusy(APP_PORT)) throw new Failure(`port ${APP_PORT} is in use.`);

  console.log(`starting MySQL (${CONTAINER} on ${DB_PORT})...`);
  const started = docker(
    'run', '-d', '--rm', '--name', CONTAINER,
    '-e', 'MYSQL_ROOT_PASSWORD=verify', '-e', `MYSQL_DATABASE=${DB_NAME}`,
    '-p', `127.0.0.1:${DB_PORT}:3306`, 'mysql:8.4',
  );
  if (started.status !== 0) {
    fs.appendFileSync(upLog, `${started.stdout}${started.stderr}`);
    throw new Failure('could not start the container.', upLog);
  }
  // Ping over TCP (-h127.0.0.1): the image starts a temporary server first, and a socket
  // ping succeeds while it is still initialising.
  let ready = false;
  for (let i = 0; i < 60 && !ready; i++) {
    ready = docker('exec', CONTAINER, 'mysqladmin', 'ping', '-h127.0.0.1', '-uroot', '-pverify', '--silent').status === 0;
    if (!ready) await sleep(2000);
  }
  if (!ready) throw new Failure('MySQL did not become ready in 120s.');

  if (hasMigrations()) {
    console.log('migrating and seeding...');
    runLogged('db:migrate', 'npm', ['run', 'db:migrate']);
  } else {
    console.log('no migrations in drizzle/: pushing the schema and seeding...');
    runLogged('drizzle-kit push', 'npx', ['drizzle-kit', 'push', '--force']);
  }
  runLogged('db:seed', 'npm', ['run', 'db:seed']);

  console.log('building...');
  runLogged('build', 'npm', ['run', 'build']);

  console.log(`booting the compiled app on ${APP_PORT}...`);
  const log = fs.openSync(appLog, 'w');
  const app = spawn(process.execPath, ['dist/main.js'], {
    cwd: ROOT,
    env: appEnv(),
    stdio: ['ignore', log, log],
    detached: true,
  });
  app.unref();
  fs.writeFileSync(pidFile, String(app.pid));

  let answered = false;
  for (let i = 0; i < 60 && !answered; i++) {
    if (!alive(app.pid!)) throw new Failure('the app exited during startup.', appLog);
    // Any HTTP answer counts; only a refused connection throws.
    answered = await fetch(`${BASE_URL}/`, { redirect: 'manual', signal: AbortSignal.timeout(2000) }).then(
      () => true,
      () => false,
    );
    if (!answered) await sleep(1000);
  }
  if (!answered) throw new Failure(`the app did not answer on ${BASE_URL} in 60s.`, appLog);
  if (/nest can.t resolve|UnknownDependencies|ERROR \[/i.test(fs.readFileSync(appLog, 'utf8'))) {
    console.error(`WARNING: the app log contains errors, read ${path.relative(ROOT, appLog)}`);
  }

  console.log(`
verify environment is UP
  BASE_URL=${BASE_URL}
  DATABASE_URL=${DATABASE_URL}   (export it before running *.integration.ts files)
  ADMIN_EMAIL=${ADMIN_EMAIL}
  ADMIN_PASSWORD=${ADMIN_PASSWORD}
  app log: .verify/app.log     setup log: .verify/up.log
  stop with: npm run verify:down`);
}

function status(): boolean {
  const pid = readPid();
  const container = docker('ps', '--format', '{{.Names}}').stdout.split('\n').includes(CONTAINER);
  const up = container && pid !== null && alive(pid);
  console.log(up ? `up: ${BASE_URL} (database ${DATABASE_URL})` : 'down');
  return up;
}

async function main(): Promise<void> {
  switch (process.argv[2]) {
    case 'up':
      return up();
    case 'down':
      await stopApp();
      stopDb();
      console.log('verify environment is down.');
      return;
    case 'status':
      if (!status()) process.exitCode = 1;
      return;
    default:
      console.error('usage: npm run verify:up | verify:down | verify:status');
      process.exitCode = 2;
  }
}

main().catch(async (err: unknown) => {
  if (err instanceof Failure) {
    console.error(`verify up FAILED: ${err.message}`);
    if (err.logFile && fs.existsSync(err.logFile)) {
      const tail = fs.readFileSync(err.logFile, 'utf8').trimEnd().split('\n').slice(-30);
      console.error(`--- last lines of ${path.relative(ROOT, err.logFile)} ---\n${tail.join('\n')}`);
    }
    await stopApp();
  } else {
    console.error(err);
  }
  process.exitCode = 1;
});
