import { build, context } from 'esbuild'
import { mkdir, copyFile, readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

process.chdir(fileURLToPath(new URL('../', import.meta.url)))
const watch = process.argv.includes('--watch')
await mkdir('dist', { recursive: true })

const packages = [
  '@bwip-js/generic',
  'zxing-wasm',
  'react',
  'react-dom',
  'scheduler',
  'lucide-react',
  'gifuct-js',
  'gifenc',
  'js-binary-schema-parser',
  '@fontsource-variable/dm-sans',
  '@fontsource/ibm-plex-mono',
]
const notices = await Promise.all(
  packages.map(async name => {
    const pkg = resolve('node_modules', name)
    for (const file of ['LICENSE', 'LICENSE.txt', 'LICENSE.md', 'LICENSE-MIT']) {
      try {
        return name + '\n' + (await readFile(resolve(pkg, file), 'utf8'))
      } catch (e) {
        if (e.code !== 'ENOENT') throw e
      }
    }
    throw Error('License missing for ' + name)
  }),
)
notices.push(
  'Barcode Writer in Pure PostScript, copyright (c) 2004–2024 Terry Burton, MIT as in bwip-js above.',
)
notices.push(
  'ZXing-C++ and ZXingWasm.cpp (Apache-2.0)\n' +
    (await readFile('node_modules/typescript/LICENSE.txt', 'utf8')),
)
try {
  notices.push(await readFile('build/native/NOTICES.txt', 'utf8'))
} catch (e) {
  if (e.code !== 'ENOENT') throw e
}
const noticeText = notices.join('\n\n')
const { version } = JSON.parse(await readFile('package.json', 'utf8'))
await writeFile('dist/NOTICES.txt', noticeText)
for (const name of ['index.html', 'icon.svg']) await copyFile('src/' + name, 'dist/' + name)

const options = {
  entryPoints: ['src/studio.tsx'],
  bundle: true,
  minify: !watch,
  target: ['chrome100'],
  charset: 'utf8',
  loader: { '.woff2': 'dataurl', '.wasm': 'binary' },
  outfile: 'dist/studio.js',
  logLevel: 'info',
  define: {
    'process.env.NODE_ENV': JSON.stringify(watch ? 'development' : 'production'),
    DOTWAVE_NOTICES: JSON.stringify(noticeText),
    DOTWAVE_VERSION: JSON.stringify(version),
  },
}
if (watch) {
  const ctx = await context(options)
  await ctx.watch()
  const { port } = await ctx.serve({ host: '127.0.0.1', servedir: 'dist', port: 5173 })
  console.log('Offline editor on http://127.0.0.1:' + port)
} else {
  await build(options)
}
