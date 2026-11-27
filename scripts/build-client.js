// Builds two browser bundles:
//   sealed.js  file encryption, Shamir parts, signing with app-created holder keys, public reads, QR codes
//   wallet.js  Phantom or Solflare for people using their own wallet (loaded only when needed)
import { build } from 'esbuild';

const common = { bundle: true, format: 'esm', platform: 'browser', target: 'es2022', minify: true, drop: ['debugger'],
  define: { global: 'globalThis', 'process.env.NODE_ENV': '"production"' }, inject: ['client/browser-globals.js'] };
await build({ ...common, entryPoints: ['client/sealed.js'], outfile: 'public/assets/sealed.js' });
await build({ ...common, entryPoints: ['client/wallet.js'], outfile: 'public/assets/wallet.js' });
