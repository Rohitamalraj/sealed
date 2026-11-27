// Runs the Solana command-line tools: directly on Linux and macOS, through WSL on Windows.
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const root = fileURLToPath(new URL('..', import.meta.url));
const windows = process.platform === 'win32';
/** A Windows path as WSL sees it (C:\x -> /mnt/c/x). Other platforms are unchanged. */
export const shellPath = (p) => (windows ? path.resolve(p).replace(/^([A-Za-z]):/, (_, d) => `/mnt/${d.toLowerCase()}`).replace(/\\/g, '/') : path.resolve(p));
const quote = (s) => `'${String(s).replace(/'/g, `'\\''`)}'`;

/** Run a bash script with the Solana tools on PATH. Exits the process if it fails. */
export function bash(script) {
  const full = `set -e; export PATH="$HOME/.local/share/solana/install/active_release/bin:$HOME/.cargo/bin:$PATH"; ${script}`;
  const [command, args] = windows ? ['wsl', ['-e', 'bash', '-s']] : ['bash', ['-s']];
  const r = spawnSync(command, args, { input: full + '\n', stdio: ['pipe', 'inherit', 'inherit'], windowsHide: true });
  if (r.error) { console.error(`Could not start ${command}: ${r.error.message}`); process.exit(1); }
  if (r.status !== 0) process.exit(r.status || 1);
}
export { quote };
