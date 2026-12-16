/**
 * Build for both halves of the plugin.
 *
 * - Host half (`lib/index.js`): ESM for Node. `@deepseek-ai/*` stays an import
 *   for the host installation to answer; this plugin currently has none.
 * - Browser half (`lib/client.js`): a single CommonJS file wrapped in the
 *   Module Loader factory contract. `react` is left to the page's frozen module
 *   table; everything else is inlined, and a purity gate rejects Node builtins
 *   and non-platform `@deepseek-ai/*` value imports.
 *
 * Declarations come from `tsc -p tsconfig.build.json` into `lib/types/` (the
 * tsdown `clean` runs first and wipes `lib/`). Run `npm run build` before using
 * the package: the profile installs this directory, whose exports point at
 * `lib/`.
 */
import { readFileSync } from 'node:fs'
import { builtinModules } from 'node:module'
import { defineConfig } from 'tsdown'

/** The client entry id the module loader looks up must equal the package name. */
const PKG_NAME = (JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as { name: string }).name

/**
 * Modules the host page's frozen module table provides to `require`. Only the
 * React family is needed: the UI is built with the classic JSX transform, so
 * `react/jsx-runtime` is not requested.
 */
export const PLATFORM_MODULES: readonly string[] = ['react']

const isPlatformModule = (spec: string): boolean => PLATFORM_MODULES.includes(spec)

const NODE_BUILTINS = new Set([...builtinModules, ...builtinModules.map((id) => `node:${id}`)])

/**
 * Purity gate for the browser bundle: `require` reaches only the platform
 * table. A Node builtin or a cross-plugin value import would fail at runtime in
 * the page and must fail the build instead.
 */
export function gateClientImport(source: string): null {
  if (NODE_BUILTINS.has(source)) {
    throw new Error(`client bundle purity: Node builtin "${source}" cannot enter the browser bundle`)
  }
  if (source.startsWith('@deepseek-ai/') && !isPlatformModule(source)) {
    throw new Error(`client bundle purity: "${source}" is not in the platform module table`)
  }
  return null
}

export default defineConfig([
  {
    // Host half: ESM for Node. Node builtins stay external.
    entry: { index: 'src/server/index.ts' },
    outDir: 'lib',
    format: ['esm'],
    platform: 'node',
    target: 'es2024',
    fixedExtension: false,
    // Declarations are emitted by `tsc -p tsconfig.build.json` into lib/types/;
    // a root lib/index.d.ts generated here would be stale by definition.
    dts: false,
    clean: true,
    sourcemap: false,
    deps: {
      onlyBundle: false,
      neverBundle: (s: string) => s.startsWith('@deepseek-ai/'),
      alwaysBundle: (s: string) => !s.startsWith('@deepseek-ai/'),
    },
  },
  {
    // Browser half: one CJS file wrapped in the Module Loader factory.
    entry: { client: 'src/client/index.tsx' },
    outDir: 'lib',
    format: ['cjs'],
    platform: 'browser',
    target: 'es2022',
    dts: false,
    // The host build already cleaned lib/; both halves write into it.
    clean: false,
    sourcemap: false,
    deps: {
      onlyBundle: false,
      neverBundle: isPlatformModule,
      alwaysBundle: (s: string) => !isPlatformModule(s),
    },
    define: {
      'process.env': '{}',
      'process.env.NODE_ENV': JSON.stringify('production'),
      'import.meta.env.MODE': JSON.stringify('production'),
      'import.meta.env': JSON.stringify({ MODE: 'production' }),
      'import.meta.resolve': 'undefined',
    },
    // CJS input defaults to Node resolution; this half runs in the Chromium page.
    inputOptions: {
      platform: 'browser',
      resolve: { conditionNames: ['browser', 'import', 'require', 'default'] },
    },
    plugins: [
      {
        name: 'session-delete-client-purity',
        resolveId(source: string) {
          return gateClientImport(source)
        },
      },
    ],
    outputOptions: {
      entryFileNames: 'client.js',
      // The loader contract for `./client`: id equals package name, closing factory.
      banner: `window.__ModuleLoader__.load({ id: ${JSON.stringify(PKG_NAME)}, factory: (require) => {`,
      intro: 'var module = { exports: {} }; var exports = module.exports;',
      footer: 'return module.exports; } });',
    },
  },
])
