import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtemp, readdir, realpath, rename, rm, stat, symlink } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

async function sandbox(t) {
  const dir = await mkdtemp(join(tmpdir(), 'archive-runtime-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  return dir
}

function run(cwd, ...args) {
  return spawnSync(process.execPath, args, {
    cwd, encoding: 'utf8', timeout: 30_000,
    env: {
      CI: 'true', XDG_CONFIG_HOME: cwd, XDG_CACHE_HOME: cwd,
      WRANGLER_LOG_PATH: cwd, WRANGLER_SEND_METRICS: 'false', WRANGLER_HIDE_BANNER: 'true',
    },
  })
}

const build = (...args) => run(import.meta.dirname, 'runtime.mjs', ...args)

test('拒絕覆寫舊版、相對路徑或透過連結安裝回專案', async t => {
  const dir = await sandbox(t)
  const link = join(dir, 'project')
  await symlink(import.meta.dirname, link)
  for (const target of [dir, 'relative', join(link, 'release')]) {
    const result = build(target)
    assert.equal(result.status, 1)
    assert.match(result.stderr, /目錄/)
  }
  assert.deepEqual(await readdir(dir), ['project'])
})

test('搬移後不依賴開發目錄，可解析設定、處理 JPEG 並啟動 D1、KV 及授權工具', async t => {
  const dir = await sandbox(t)
  const target = join(dir, 'build')
  const result = build(target)
  assert.equal(result.status, 0, result.stderr)
  assert.equal((await stat(target)).mode & 0o077, 0)
  const release = join(dir, '移動 後')
  await rename(target, release)
  const app = join(release, 'frontend')
  assert.deepEqual(await readdir(release), ['frontend'])
  assert.deepEqual((await readdir(app)).sort(), ['node_modules', 'scripts'])
  assert.deepEqual((await readdir(join(app, 'scripts'))).sort(), ['archive', 'free-profile.mjs'])
  const files = await readdir(join(app, 'scripts/archive'))
  assert.ok(files.includes('cli.mjs'))
  assert.ok(files.every(file => file.endsWith('.mjs') && !file.endsWith('.test.mjs')))
  const modules = await readdir(join(app, 'node_modules'))
  assert.ok(!modules.some(name => ['next', 'vite', 'react', 'vitest', 'eslint'].includes(name)))
  for (const entry of await readdir(app, { recursive: true, withFileTypes: true })) {
    if (entry.isSymbolicLink()) {
      assert.ok((await realpath(join(entry.parentPath, entry.name))).startsWith(await realpath(app) + '/'))
    }
  }
  const smoke = run(app, '--input-type=module', '-e', `
    import './scripts/archive/workflow.mjs'
    import './scripts/archive/drive.mjs'
    import './scripts/archive/cloudflare.mjs'
    import { checkProfile } from './scripts/free-profile.mjs'
    import ts from 'typescript'
    import sharp from 'sharp'
    const settings = ts.parseConfigFileTextToJson('test.json', '{ /* settings */ }')
    if (settings.error || checkProfile(settings.config)) process.exit(1)
    const jpeg = await sharp({create: {width: 2, height: 2, channels: 3, background: 'red'}}).jpeg().toBuffer()
    if ((await sharp(jpeg).metadata()).format !== 'jpeg') process.exit(1)
  `)
  assert.equal(smoke.status, 0, smoke.stderr)
  for (const command of ['d1 export', 'd1 execute', 'kv key get', 'kv key delete', 'whoami']) {
    const help = run(app, 'node_modules/wrangler/bin/wrangler.js', ...command.split(' '), '--help')
    assert.equal(help.status, 0, help.stderr)
    assert.ok(help.stdout.includes(command))
  }
})
