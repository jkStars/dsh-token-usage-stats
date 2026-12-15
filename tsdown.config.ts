/**
 * tsdown build for `dsh-token-usage-stats`: the Node host half (bundled into
 * lib/index.js) and the browser client half (emitted as a
 * module-table closure at lib/client.js). CSS Modules are compiled by
 * lightningcss and injected at factory execution, mirroring the harness's
 * client bundle format.
 */
import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { basename, dirname, resolve, sep } from 'node:path'
import { transform } from 'lightningcss'
import type { UserConfig } from 'tsdown'

const ID = 'dsh-token-usage-stats'

/** Module-table specifiers the host provides at runtime for the client half. */
const CLIENT_EXTERNALS = new Set([
  'react',
  'react/jsx-runtime',
  'react/jsx-dev-runtime',
  'react-dom',
  'react-dom/client',
  '@deepseek-ai/cordis',
  '@deepseek-ai/dsh-client-locale',
  '@deepseek-ai/dsh-client-locale/client',
  '@deepseek-ai/dsh-client-ui-primitives',
  '@deepseek-ai/dsh-client-ui-renderer',
  '@deepseek-ai/dsh-client-ui-renderer/client',
  '@deepseek-ai/dsh-client-ui-sidebar',
  '@deepseek-ai/dsh-client-ui-sidebar/client',
  '@deepseek-ai/dsh-client-ui-slots',
])

/** Host half: every @deepseek-ai package and node builtin stays an import. */
const HOST_EXTERNAL = /^(@deepseek-ai\/|node:)/

const CSS_VIRTUAL_PREFIX = '\0dsh-css:'
const CSS_VIRTUAL_SUFFIX = '.mjs'
const TYPES_MARKER = `${sep}lib${sep}types${sep}`
const SOURCE_MARKER = `${sep}src${sep}`

/** Resolve an emitted lib/types import back to its src counterpart. */
function sourceAssetPath(source: string, importer: string): string {
  const emitted = resolve(dirname(importer), source)
  if (existsSync(emitted)) return emitted
  const boundary = emitted.indexOf(TYPES_MARKER)
  if (boundary < 0) return emitted
  return resolve(emitted.slice(0, boundary), 'src', emitted.slice(boundary + TYPES_MARKER.length))
}

/**
 * One style injector: tag a <style> on load and refresh its text when the
 * module factory runs again, so a live-replaced client bundle also replaces
 * the CSS it injected the first time. Each stylesheet gets its own tag id —
 * a shared id lets the second module overwrite the first module's CSS.
 */
function styleInjectionModule(css: string, classMap: Record<string, string>, tagId: string): string {
  return [
    `const css = ${JSON.stringify(css)};`,
    `const tagId = ${JSON.stringify(tagId)};`,
    "if (typeof document !== 'undefined') {",
    // Pre-split bundles tagged every stylesheet with the bare client id.
    `  const legacy = document.querySelector('style[data-plugin-css="${ID}/client.js"]');`,
    '  if (legacy !== null) legacy.remove();',
    "  let tag = document.querySelector('style[data-plugin-css=\"' + tagId + '\"]');",
    '  if (tag === null) {',
    '    tag = document.createElement(\'style\');',
    '    tag.dataset.pluginCss = tagId;',
    '    document.head.appendChild(tag);',
    '  }',
    '  if (tag.textContent !== css) tag.textContent = css;',
    '}',
    `export default ${JSON.stringify(classMap)};`,
  ].join('\n')
}

const cssModulePlugin = {
  name: 'dsh-css-modules-inline',
  resolveId(source: string, importer: string | undefined) {
    if (!source.endsWith('.module.css')) return null
    const abs = importer !== undefined ? sourceAssetPath(source, importer) : source
    return CSS_VIRTUAL_PREFIX + abs + CSS_VIRTUAL_SUFFIX
  },
  async load(this: { addWatchFile(file: string): void }, virtualId: string) {
    if (!virtualId.startsWith(CSS_VIRTUAL_PREFIX)) return null
    const fileId = virtualId.slice(CSS_VIRTUAL_PREFIX.length, -CSS_VIRTUAL_SUFFIX.length)
    this.addWatchFile(fileId)
    const source = await readFile(fileId)
    const { code, exports: cssExports } = transform({
      filename: fileId,
      code: source,
      cssModules: { pattern: '[hash]_[local]' },
      minify: true,
    })
    const classMap: Record<string, string> = {}
    for (const [local, exp] of Object.entries(cssExports ?? {}).sort(([left], [right]) => left < right ? -1 : 1)) {
      classMap[local] = exp.name
    }
    return styleInjectionModule(code.toString(), classMap, `${ID}/client.js:${basename(fileId)}`)
  },
}

export default [
  {
    name: ID,
    entry: ['lib/types/index.js'],
    outDir: 'lib',
    format: ['esm'],
    platform: 'node',
    target: 'es2024',
    dts: false,
    clean: false,
    deps: {
      neverBundle: (specifier: string) => HOST_EXTERNAL.test(specifier),
      alwaysBundle: (specifier: string) => !HOST_EXTERNAL.test(specifier),
    },
    outputOptions: {
      entryFileNames: '[name].js',
    },
  },
  {
    name: `${ID}/client`,
    entry: { client: 'lib/types/client/index.js' },
    outDir: 'lib',
    format: 'cjs',
    platform: 'browser',
    target: 'es2024',
    dts: false,
    clean: false,
    sourcemap: true,
    deps: {
      neverBundle: (specifier: string) => CLIENT_EXTERNALS.has(specifier),
      alwaysBundle: (specifier: string) => !CLIENT_EXTERNALS.has(specifier),
    },
    define: {
      'process.env.NODE_ENV': JSON.stringify(process.env.NODE_ENV ?? 'production'),
    },
    plugins: [cssModulePlugin],
    outputOptions: {
      entryFileNames: 'client.js',
      banner: `window.__ModuleLoader__.load({ id: ${JSON.stringify(ID)}, factory: (require) => {`,
      footer: 'return module.exports; } });',
      intro: 'var module = { exports: {} }; var exports = module.exports;',
    },
  },
] satisfies UserConfig[]
