import { build } from 'esbuild'
import { mkdir, copyFile } from 'node:fs/promises'
import path from 'node:path'
const worker = process.argv[2] === 'rooms'
const root = path.resolve('node_modules/@dimforge/rapier3d')
const wasm = 'rapier_wasm3d_bg.wasm'
await mkdir('.artifacts', { recursive: true })
await copyFile(path.join(root, wasm), '.artifacts/' + wasm)
await build({
  entryPoints: [worker ? 'server/room.ts' : 'tests/drive.ts'],
  outfile: '.artifacts/' + (worker ? 'room' : 'drive') + '.mjs',
  platform: worker ? 'browser' : 'node',
  format: 'esm',
  target: 'es2022',
  mainFields: ['module', 'main'],
  bundle: true,
  minify: worker,
  plugins: [
    {
      name: 'rapier-static-wasm',
      setup(b) {
        b.onLoad({ filter: /rapier_wasm3d\.js$/ }, () => ({
          contents:
            (worker
              ? 'import mod from "./' + wasm + '";'
              : 'import fs from "node:fs"; const mod=new WebAssembly.Module(fs.readFileSync(new URL("./' +
                wasm +
                '",import.meta.url)));') +
            'import * as bindings from "./rapier_wasm3d_bg.js"; export * from "./rapier_wasm3d_bg.js"; const inst=new WebAssembly.Instance(mod,{"./rapier_wasm3d_bg.js":bindings});bindings.__wbg_set_wasm(inst.exports);',
          resolveDir: root,
        }))
        b.onResolve({ filter: /\.wasm$/ }, (args) => ({ path: args.path, external: true }))
      },
    },
  ],
})
