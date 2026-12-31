import { readFile } from 'node:fs/promises'
import ts from 'typescript'
import { checkProfile } from './free-profile.mjs'

try {
  const file = 'wrangler.staging.local.jsonc'
  const result = ts.parseConfigFileTextToJson(file, await readFile(new URL('../' + file, import.meta.url), 'utf8'))
  if (result.error || !checkProfile(result.config)) throw new Error()
  console.log('私人站設定符合允許清單。仍須核對免費方案、帳單、目標資料庫、選配 KV 與提醒排程。')
} catch {
  console.error('停止發布：找不到私人站設定，或發現未核准的服務、環境或路由。')
  process.exitCode = 1
}
