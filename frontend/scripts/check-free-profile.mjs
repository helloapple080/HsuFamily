import { readFile } from 'node:fs/promises'
import ts from 'typescript'
import { checkProfile } from './free-profile.mjs'

try {
  const file = 'wrangler.staging.local.jsonc'
  const result = ts.parseConfigFileTextToJson(file, await readFile(new URL('../' + file, import.meta.url), 'utf8'))
  if (result.error || !checkProfile(result.config)) throw new Error()
  console.log('私人站設定：單一 Worker、靜態檔與 D1。仍須核對雲端方案、帳單與目標資料庫。')
} catch {
  console.error('停止發布：找不到私人站設定，或發現未核准的服務、環境或路由。')
  process.exitCode = 1
}
