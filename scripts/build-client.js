// Builds two browser bundles:
//   sealed.js  file encryption, Shamir parts, holder signing with app-created keys, QR codes
//   wallet.js  Solana wallet (Phantom, Solflare, Backpack) for people using their own address (loaded only when needed)
import { build } from 'esbuild';
const common = { bundle: true, format: 'esm', platform: 'browser', target: 'es2022', minify: true,
  define: { global: 'globalThis', 'process.env.NODE_ENV': '"production"' }, inject: ['client/browser-globals.js'] };
await build({ ...common, entryPoints: ['client/sealed.js'], outfile: 'public/assets/sealed.js', drop: ['debugger'] });
await build({ ...common, entryPoints: ['client/wallet.js'], outfile: 'public/assets/wallet.js', drop: ['debugger'] });
