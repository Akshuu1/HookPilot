// Runs the API and the delivery worker in one container, for hosts where a
// separate background worker is not free. If either process exits, the other is
// stopped too, so the host restarts both.
import { spawn } from 'node:child_process';
import process from 'node:process';
import { setTimeout } from 'node:timers';

const children = ['apps/api/dist/index.js', 'apps/worker/dist/index.js'].map((entry) =>
  spawn(process.execPath, [entry], { stdio: 'inherit' }),
);

let stopping = false;

function stop(signal, code) {
  if (stopping) return;
  stopping = true;
  process.exitCode = code;
  for (const child of children) child.kill(signal);
  setTimeout(() => {
    for (const child of children) child.kill('SIGKILL');
  }, 12000).unref();
}

for (const child of children) {
  child.on('exit', (code) => stop('SIGTERM', code ?? 1));
}

process.on('SIGTERM', () => stop('SIGTERM', 0));
process.on('SIGINT', () => stop('SIGINT', 0));
