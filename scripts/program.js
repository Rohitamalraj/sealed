// Test or build the on-chain program. Usage: node scripts/program.js build|test
import path from 'node:path';
import { bash, quote, root, shellPath } from './toolchain.js';

const mode = process.argv[2];
const dir = quote(shellPath(path.join(root, 'solana')));
if (mode === 'build') bash(`bash ${dir}/build.sh`);
else if (mode === 'test') bash(`cd ${dir} && CARGO_TARGET_DIR="$HOME/.cache/sealed-target" cargo test --release`);
else throw new Error('Expected: build or test');
