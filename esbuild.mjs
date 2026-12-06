import { context, build } from 'esbuild';

const common = { bundle: true, sourcemap: true, logLevel: 'info' };
const configs = [
  { ...common, entryPoints: ['src/extension.ts'], outfile: 'dist/extension.js', platform: 'node', format: 'cjs', external: ['vscode'] },
  { ...common, entryPoints: ['webview/main.ts'], outfile: 'dist/webview.js', platform: 'browser', format: 'iife' },
];

if (process.argv.includes('--watch')) {
  for (const c of configs) await (await context(c)).watch();
} else {
  for (const c of configs) await build(c);
}
