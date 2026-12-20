import assert from 'node:assert/strict'
import { readFile, readdir } from 'node:fs/promises'

const assets = new URL('../dist-spa/assets/', import.meta.url)
const files = (await readdir(assets)).filter((name) => name.endsWith('.css'))
assert.ok(files.length, 'Cloudflare SPA 缺少編譯後的 CSS')
const css = (await Promise.all(files.map((name) => readFile(new URL(name, assets), 'utf8')))).join('\n')

// 避免 Tailwind 靜默略過 shadcn/ui 必需的語義類別。
const required = [
  ['bg-primary', 'background-color', 'primary'],
  ['text-primary-foreground', 'color', 'primary-foreground'],
  ['bg-secondary', 'background-color', 'secondary'],
  ['bg-card', 'background-color', 'card'],
  ['bg-popover', 'background-color', 'popover'],
  ['border-border', 'border-color', 'border'],
  ['border-input', 'border-color', 'input'],
  ['text-muted-foreground', 'color', 'muted-foreground'],
]
for (const [name, property, token] of required) {
  const rule = new RegExp(`\\.${name}\\s*(?=[,{])[^{}]*\\{[^}]*${property}:\\s*var\\(--${token}\\)`)
  assert.ok(rule.test(css), `SPA 缺少主題樣式 .${name}`)
}
assert.ok(/:where\(\.dark,\s*\.dark \*\)/.test(css), '深色變體必須跟隨使用者選擇的 class')
console.log('Cloudflare SPA 主題樣式檢查通過。')

const root = new URL('../dist-spa/', import.meta.url)
const index = await readFile(new URL('index.html', root), 'utf8')
assert.match(index, /rel="manifest"/, '缺少手機主畫面設定')
const manifest = JSON.parse(await readFile(new URL('manifest.webmanifest', root), 'utf8'))
assert.equal(manifest.start_url, '/')
assert.equal(manifest.display, 'standalone')
for (const size of [192, 512]) {
  const icon = manifest.icons.find(item => item.sizes === size + 'x' + size)
  const png = await readFile(new URL('.' + icon.src, root))
  assert.equal(png.readUInt32BE(16), size)
  assert.equal(png.readUInt32BE(20), size)
}
assert.match(await readFile(new URL('_headers', root), 'utf8'), /manifest-src 'self'/)
