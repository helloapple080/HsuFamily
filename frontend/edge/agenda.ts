import { agendaItems, agendaLimit, agendaRange } from '@/lib/hosted/agenda-contract'
import { portalResponse } from './http'

// 查詢不建立月曆副本，只回預覽必要欄位；呼叫端已確認登入與家人資格。
export async function handleAgenda(request: Request, db: D1Database) {
  const params = new URL(request.url).searchParams
  const range = agendaRange.safeParse({ start: params.get('start'), end: params.get('end') })
  if (params.size !== 2 || !range.success) return portalResponse(400, '請選擇不超過六週的日期區間')
  const { start, end } = range.data
  const { results } = await db.prepare(`SELECT 'itinerary' AS kind, id, json_extract(payload, '$.title') AS title,
      itinerary_date AS start, coalesce(json_extract(payload, '$.endDate'), itinerary_date) AS end
    FROM portal_records WHERE kind = 'itineraries' AND itinerary_date <= ?
      AND coalesce(json_extract(payload, '$.endDate'), itinerary_date) >= ?
    UNION ALL
    SELECT 'household', id, title, due_on, due_on
    FROM portal_household_notes WHERE due_on BETWEEN ? AND ?
    ORDER BY start, kind, id LIMIT ?`)
    .bind(end, start, start, end, agendaLimit + 1).all()
  if (results.length > agendaLimit) return portalResponse(413, '本期行程或家務過多，請到原頁面查看')
  return portalResponse(200, '查詢成功', agendaItems.parse(results))
}
