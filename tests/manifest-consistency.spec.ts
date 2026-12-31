/**
 * Locks the cross-file identities that must never drift: the npm version,
 * the plugin-manifest version, the host's advertised PLUGIN_VERSION, the two
 * client bundle ids, and the files whitelist that ships every README asset.
 */
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const read = (rel: string): string => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8')

const pkg = JSON.parse(read('package.json')) as {
  version: string
  name: string
  main: string
  icon?: string
  files: string[]
  exports: Record<string, { default?: string } | string | undefined>
  engines?: { node?: string, dsh?: string }
  dsh?: { bundle?: { patch?: string }, client?: { platform?: string, inject?: string[] } }
  peerDependencies?: Record<string, string | undefined>
}
const manifest = JSON.parse(read('dsh.plugin.json')) as {
  id: string
  version: string
  description: string
  engines?: { dsh?: string }
  client: { main: string }
}

describe('manifest consistency', () => {
  it('package.json, dsh.plugin.json and PLUGIN_VERSION agree', () => {
    expect(manifest.version).toBe(pkg.version)
    const routes = read('src/routes.ts')
    const match = routes.match(/export const PLUGIN_VERSION = '([^']+)'/)
    expect(match).not.toBeNull()
    expect(match?.[1]).toBe(pkg.version)
  })

  it('the two client bundles register under package name and manifest id', () => {
    expect(manifest.client.main).toBe('./lib/client-registry.js')
    const tsdown = read('tsdown.config.ts')
    expect(tsdown).toContain("'" + pkg.name + "'")
    expect(tsdown).toContain("'" + manifest.id + "'")
  })

  it('the npm files whitelist ships every README-referenced asset', () => {
    const files = pkg.files
    expect(files).toContain('README.md')
    expect(files).toContain('README_EN.md')
    expect(files).toContain('docs/images/account-details-panel.png')
    expect(files).toContain('dsh.plugin.json')
    expect(files).toContain('cordis.patch.yml')
    expect(pkg.main).toBe('lib/index.js')
  })

  it('declares the plugin-card display metadata (icon + exported locale dictionaries)', () => {
    // The Host reads this metadata WITHOUT evaluating plugin code
    // (packages/boot/app-boot/src/package-meta.ts): it resolves
    // `${name}/locale/en.json` as the discovery entry through the package
    // `exports`, reads each sibling dictionary's meta.title/description, and
    // turns package.json's relative `icon` into a data URL for the card. A
    // resource the package does not export and publish is invisible.
    expect(pkg.icon).toBe('./icon.svg')
    expect(pkg.exports?.['./locale/*.json']).toBe('./locale/*.json')
    expect(pkg.files).toContain('icon.svg')
    expect(pkg.files).toContain('locale/*.json')

    // The icon must be a self-contained SVG inside the manifest directory:
    // the Host rejects absolute paths, URLs, other extensions, symlinks that
    // escape the directory, and anything above 256 KiB.
    const icon = read('icon.svg')
    expect(icon.startsWith('<svg')).toBe(true)
    expect(Buffer.byteLength(icon, 'utf8')).toBeLessThan(256 * 1024)

    // File names must be language ids (the Host's LANGUAGE_ID pattern), and
    // `en` is the discovery baseline: without it the Host reads no dictionary
    // and the card falls back to the package name.
    for (const language of ['en', 'zh', 'zh-TW']) {
      expect(language).toMatch(/^[A-Za-z]{2,8}(?:-[A-Za-z0-9]{1,8})*$/u)
      const dictionary = JSON.parse(read(`locale/${language}.json`)) as {
        meta?: { title?: unknown, description?: unknown }
      }
      expect(typeof dictionary.meta?.title).toBe('string')
      expect(dictionary.meta?.title).not.toBe('')
      expect(typeof dictionary.meta?.description).toBe('string')
      expect(dictionary.meta?.description).not.toBe('')
    }
  })

  it('keeps the rc.1+ client assembly channel coherent (dsh.client / exports)', () => {
    // The client-modules entry resolves package.json dsh.client plus
    // exports["./client"] ever since 0.1.1-rc.1 (verified against the tag);
    // no kernel ever read dsh.plugin.json.
    expect(pkg.dsh?.client?.platform).toBe('web')
    expect(pkg.dsh?.bundle?.patch).toBe('./cordis.patch.yml')
    expect(pkg.exports?.['./client']).toMatchObject({ default: './lib/client.js' })
    const inject = pkg.dsh?.client?.inject ?? []
    // dsh-client-runtime is retired since alpha.1 (slots moved to ui-renderer).
    expect(inject).not.toContain('@deepseek-ai/dsh-client-runtime')
    expect(inject).toContain('@deepseek-ai/dsh-client-ui-renderer')
  })

  it('keeps peer ranges on the 0.1.5 + 0.1.6 + 0.2.0 + 0.3.0 + 0.4.0 lines (node-semver pre-release rule)', () => {
    // node-semver admits a pre-release only when a comparator shares its
    // [major, minor, patch] tuple — so each kernel line needs its own arm:
    // the 0.1.5-alpha.x kernels need ^0.1.5-alpha.1 (which also covers 0.1.5
    // stable), the 0.1.6-alpha.x kernels need ^0.1.6-alpha.1, and the
    // 0.2.0-rc.x kernels need ^0.2.0-rc.1 (which also covers 0.2.0 stable).
    // A caret with a pre-release floor expands its upper bound to
    // <next-minor.0-0, so no 0.1.x arm admits a 0.2.0 pre-release — and
    // ^0.2.0 alone would reject the rcs as well. One codebase serves all
    // five lines. 0.3.0 moved persistent trusted hosts to webStartup, made
    // React 19 the client runtime, and changed the WebServer auth default;
    // the code handles the first with a legacy fallback, uses no removed
    // React API, and lets the authenticated Web client reach its protected
    // route. 0.4.0-rc.2 leaves the plugin's used surfaces unchanged; the
    // code typechecks and builds against its contracts without source edits.
    // The 0.4.0-rc.2 floor is the running build baseline.
    // Older lines (0.1.2-rc.x / 0.1.3-alpha.x and earlier) are intentionally
    // rejected: their users stay on this plugin's older releases. The older
    // arms keep their first-pre-release floor; the 0.3.0 arm starts at
    // rc.5 and the 0.4.0 arm at rc.2, the current audited build baseline.
    // Pre-releases in one line share its tuple, so each arm also admits
    // the remaining pre-releases of that 0.x.0 kernel.
    const PEER_RANGE = '^0.1.5-alpha.1 || ^0.1.6-alpha.1 || ^0.2.0-rc.1 || ^0.3.0-rc.5 || ^0.4.0-rc.2'
    const names = [
      '@deepseek-ai/dsh-client-locale',
      '@deepseek-ai/dsh-client-ui-conversation',
      '@deepseek-ai/dsh-client-ui-renderer',
      '@deepseek-ai/dsh-client-ui-settings',
      '@deepseek-ai/dsh-client-ui-slots',
      '@deepseek-ai/dsh-storage-domain',
    ]
    for (const name of names) expect(pkg.peerDependencies?.[name]).toBe(PEER_RANGE)
    // The bare 'cordis' package is retired upstream (rc.1 peers on
    // @deepseek-ai/cordis); it must not come back into the manifest.
    expect(pkg.peerDependencies?.['cordis']).toBeUndefined()
    expect(pkg.peerDependencies?.['@deepseek-ai/cordis']).toBe('^4.0.1')
  })

  it('marks every client package the shell must load as an inject entry', () => {
    // dsh.client.inject is the browser-side dependency list: the shell loads
    // each entry before this plugin's client bundle runs. Every CLIENT half
    // belongs there...
    const CLIENT_PACKAGES = [
      '@deepseek-ai/dsh-client-locale',
      '@deepseek-ai/dsh-client-ui-conversation',
      '@deepseek-ai/dsh-client-ui-renderer',
      '@deepseek-ai/dsh-client-ui-settings',
      '@deepseek-ai/dsh-client-ui-slots',
    ]
    const inject = new Set(pkg.dsh?.client?.inject ?? [])
    for (const name of CLIENT_PACKAGES) {
      expect(inject.has(name)).toBe(true)
      expect(pkg.peerDependencies?.[name]).toBeDefined()
    }
    // ...while a HOST service stays out of it. @deepseek-ai/dsh-storage-domain
    // is the one peer the client half never touches: it resolves host-side and
    // publishes no `./client` export, so injecting it would ask the browser to
    // load a Node package.
    expect(pkg.peerDependencies?.['@deepseek-ai/dsh-storage-domain']).toBeDefined()
    expect(inject.has('@deepseek-ai/dsh-storage-domain')).toBe(false)
    // A package here is NOT expected to appear in this plugin's imports:
    // ui-renderer is the provider of the `slots` service and dsh-client-locale
    // of `locale`, and a cordis SERVICE is consumed through the contract, not
    // through an import. (Upstream calls these edges "informational".) Do not
    // evict one just because `grep` finds no import for it.
    expect(pkg.dsh?.client?.inject).toContain('@deepseek-ai/dsh-client-ui-renderer')
  })

  it('declares the five-line kernel range in package.json engines.dsh (the field DSH reads)', () => {
    // DSH checks package.json engines.dsh first and ignores every dsh peer
    // when it is present. The 0.3.0 gate already proved that a declaration
    // only in the legacy dsh.plugin.json is not seen.
    const SUPPORT_RANGE = '^0.1.5-alpha.1 || ^0.1.6-alpha.1 || ^0.2.0-rc.1 || ^0.3.0-rc.5 || ^0.4.0-rc.2'
    expect(pkg.engines?.dsh).toBe(SUPPORT_RANGE)
    expect(manifest.engines?.dsh).toBe(SUPPORT_RANGE)
  })

  it('keeps CLIENT_EXTERNALS covering the shell platform table', () => {
    // tsdown.config.ts mirrors the shell PLATFORM_MODULES from dsh-client-web.
    // A dropped entry silently inlines or trips the purity gate, so lock the
    // known-good set here; when the shell adds a module, mirror it there
    // and extend this list.
    const PLATFORM_MODULES = [
      'react',
      'react/jsx-runtime',
      'react-dom',
      'react-dom/client',
      '@deepseek-ai/cordis',
      '@deepseek-ai/dsh-client-store',
      '@deepseek-ai/dsh-client-ui-slots',
      '@deepseek-ai/dsh-client-ui-primitives',
      '@deepseek-ai/dsh-client-ui-dockkit',
    ]
    const tsdown = read('tsdown.config.ts')
    for (const mod of PLATFORM_MODULES) expect(tsdown).toContain(`\'${mod}\'`)
  })

  it('keeps minimumReleaseAgeExclude entries well-formed', () => {
    // pnpm once auto-merged a bump into `@x@old || new` selectors, which are
    // not valid exclude syntax — lock the shape so a bad merge fails loudly.
    const workspace = read('pnpm-workspace.yaml')
    const entries = [...workspace.matchAll(/^\s*- '([^']+)'\s*$/gm)].map(m => m[1])
    expect(entries.length).toBeGreaterThan(0)
    for (const entry of entries) {
      expect(entry).not.toContain('||')
      expect(entry.trim()).toBe(entry)
      expect(entry).not.toMatch(/\s/)
    }
  })

  it('the manifest description never re-advertises a retired surface', () => {
    // The composer.dock stats band was removed in f26a4ef; the description
    // drifted for one release. Lock the replacement wording instead.
    expect(manifest.description).not.toMatch(/统计带|stats band|composer\.dock/)
    expect(manifest.description).toMatch('conversation.input.right')
  })
})
