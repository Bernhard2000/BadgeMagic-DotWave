import { build, context } from 'esbuild';
import { mkdir, copyFile, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

process.chdir(fileURLToPath(new URL('../', import.meta.url)));
const watch = process.argv.includes('--watch');
await mkdir('dist', { recursive: true });

const packages = ['react', 'react-dom', 'scheduler', 'lucide-react', 'gifuct-js',
  'gifenc', 'js-binary-schema-parser', '@fontsource-variable/dm-sans', '@fontsource/ibm-plex-mono'];
const notices = await Promise.all(packages.map(async name => {
  const pkg = resolve('node_modules', name);
  for (const file of ['LICENSE', 'LICENSE.txt', 'LICENSE.md', 'LICENSE-MIT']) {
    try { return name + '\n' + await readFile(resolve(pkg, file), 'utf8'); }
    catch (e) { if (e.code !== 'ENOENT') throw e; }
  }
  throw Error('License missing for ' + name);
}));
await writeFile('dist/NOTICES.txt', notices.join('\n\n'));
for (const name of ['index.html', 'icon.svg']) await copyFile('src/' + name, 'dist/' + name);

const options = {
  entryPoints: ['src/studio.tsx'],
  bundle: true, minify: !watch, target: ['chrome100'], charset: 'utf8',
  loader: { '.woff2': 'dataurl' },
  outfile: 'dist/studio.js', logLevel: 'info',
  define: { 'process.env.NODE_ENV': JSON.stringify(watch ? 'development' : 'production') },
};
if (watch) {
  const ctx = await context(options);
  await ctx.watch();
  const { port } = await ctx.serve({ host: '127.0.0.1', servedir: 'dist', port: 5173 });
  console.log('Offline editor on http://127.0.0.1:' + port);
} else {
  await build(options);
}
