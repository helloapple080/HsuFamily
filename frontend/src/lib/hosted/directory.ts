import api from '@/lib/api'
import type { ApiResponse } from '@/types/api'
import { areas, exportPage, type ExportRow, type SearchHit } from './directory-contract'

export function resultHref(hit: SearchHit) {
  if (hit.kind === 'events') return '/calendar#event-' + hit.id
  if (hit.kind === 'worship') return '/calendar#worship'
  return '/' + hit.kind + '#' + hit.id
}

export async function collectRecords(signal: AbortSignal) {
  const rows: ExportRow[] = []
  let bytes = 0
  for (const area of ['records', 'household']) {
    let after: string | null = null
    do {
      const res = await api.post<ApiResponse<unknown>>('/api/hosted/export', { area, ...(after ? { after } : {}) }, { signal })
      if (!res.data.success) throw new Error('讀取失敗')
      const page = exportPage.parse(res.data.data)
      if (page.after && (page.after <= (after ?? '') || page.after !== page.items.at(-1)?.id)) throw new Error('分頁不完整')
      bytes += new Blob([JSON.stringify(page.items)]).size
      if (bytes > 16 * 1024 * 1024 || rows.length + page.items.length > 5000) throw new RangeError('請使用完整備份')
      rows.push(...page.items)
      after = page.after
    } while (after)
  }
  return rows
}

function quote(value: string) {
  // 試算表可能把使用者填寫的標題當成公式；JSON 保留未更動的內容。
  const text = /^[\s\uFEFF]*[=+\-@＝＋－＠]/u.test(value) ? "'" + value : value
  return '"' + text.replaceAll('"', '""') + '"'
}

export function toCsv(rows: ExportRow[]) {
  const table = [['分類', '名稱', '日期', '位置', '說明', '更新時間', '版本', '識別碼', '完整欄位（JSON）']]
  for (const { kind, fields, updatedAt, version, id } of rows) {
    table.push([areas[kind], String(fields.name ?? fields.title ?? ''),
      String(fields.dueOn ?? fields.date ?? fields.birthday ?? fields.startDate ?? ''),
      String(fields.location ?? ''), String(fields.details ?? fields.description ?? fields.notes ?? fields.bio ?? ''),
      updatedAt, String(version), id, JSON.stringify(fields)])
  }
  return '\uFEFF' + table.map(line => line.map(quote).join(',')).join('\r\n')
}
