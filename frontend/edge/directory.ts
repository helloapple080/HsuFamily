import { z } from 'zod'
import { exportInput, exportPage, searchInput, searchResults } from '@/lib/hosted/directory-contract'
import { householdColumns, parseHouseholdRow } from './household'
import { portalResponse, readJson } from './http'
import { bodySchemas } from './records'

// 關鍵字放在 POST 內文，避免進入網址和瀏覽紀錄。只傳標題及定位用的識別碼。
export async function searchDirectory(request: Request, db: D1Database, admin: boolean) {
  const body = await readJson(request, 1024)
  if (!body.ok) return body.response
  const input = searchInput.safeParse(body.value)
  if (!input.success) return portalResponse(400, '請輸入 1 到 80 字的關鍵字')
  const { term, offset } = input.data
  const { results } = await db.prepare(`WITH directory AS (
    SELECT id, kind, coalesce(json_extract(payload, '$.name'), json_extract(payload, '$.title')) AS title,
      updated_at, coalesce(search_text, '') || ' ' || coalesce(json_extract(payload, '$.title'), '') ||
      ' ' || coalesce(json_extract(payload, '$.description'), '') || ' ' || coalesce(json_extract(payload, '$.notes'), '') ||
      ' ' || coalesce(json_extract(payload, '$.bio'), '') AS supplement
    FROM portal_records WHERE active = 1 OR ? = 1
    UNION ALL
    SELECT id, 'household', title, updated_at, location || ' ' || details FROM portal_household_notes
  )
  SELECT kind, id, title FROM directory WHERE instr(lower(title || ' ' || supplement), lower(?)) > 0
  ORDER BY updated_at DESC, kind, id LIMIT 21 OFFSET ?`).bind(admin ? 1 : 0, term, offset).all()
  return portalResponse(200, '查詢成功', searchResults.parse({ items: results.slice(0, 20), more: results.length > 20 }))
}

const stored = z.object({
  id: z.uuid(), kind: z.enum(['itineraries', 'members', 'events', 'worship']), version: z.int().positive(),
  updated_at: z.iso.datetime(), payload: z.string(),
})

// 只讀應用資料。不可匯出 Access 對照、建立者、儲存物件或衍生索引。
export async function exportDirectory(request: Request, db: D1Database) {
  const body = await readJson(request, 512)
  if (!body.ok) return body.response
  const input = exportInput.safeParse(body.value)
  if (!input.success) return portalResponse(400, '匯出範圍不正確')
  const { area, after } = input.data
  const query = area === 'household'
    ? 'SELECT ' + householdColumns + ' FROM portal_household_notes'
    : 'SELECT id, kind, version, updated_at, payload FROM portal_records'
  const { results } = await db.prepare(query + ' WHERE id > ? ORDER BY id LIMIT 26').bind(after ?? '').all()
  const items = results.slice(0, 25).map(row => {
    if (area === 'household') {
      const { id, version, updatedAt, ...fields } = parseHouseholdRow(row)
      return { id, version, updatedAt, kind: 'household', fields }
    }
    const { id, version, updated_at: updatedAt, kind, payload } = stored.parse(row)
    return { id, version, updatedAt, kind, fields: bodySchemas[kind].parse(JSON.parse(payload)) }
  })
  return portalResponse(200, '匯出成功', exportPage.parse({ items, after: results.length > 25 ? items[24].id : null }))
}
