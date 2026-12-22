import { build } from 'esbuild';
import { mkdirSync, writeFileSync } from 'node:fs';

const entry = 'src/client/index.ts';
const outfile = 'lib/client.js';
const moduleId = 'dsh-ccteamtask';

const result = await build({
  entryPoints: [entry],
  bundle: true,
  write: false,
  format: 'cjs',
  platform: 'browser',
  target: ['es2020'],
  jsx: 'automatic',
  jsxImportSource: 'react',
  external: ['react', 'react/*', 'react-dom', 'react-dom/*', 'cordis', 'cordis/*', '@deepseek-ai/*'],
  loader: { '.json': 'json' },
  sourcemap: false,
  logLevel: 'info',
  define: { 'process.env.NODE_ENV': '"production"' },
});

const code = result.outputFiles[0].text;
const wrapped =
  `window.__ModuleLoader__.load({ id: ${JSON.stringify(moduleId)}, factory: function (require) {\n` +
  `var module = { exports: {} };\n` +
  `var exports = module.exports;\n` +
  code +
  `\nreturn module.exports;\n} });\n`;

mkdirSync('lib', { recursive: true });
writeFileSync(outfile, wrapped, 'utf8');
console.log(`built ${outfile} (${wrapped.length} bytes)`);
