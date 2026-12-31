import { z } from 'zod'
import { solarToLunar } from '@/lib/lunar'
import { addCivilDays, taipeiToday } from '@/lib/hosted/civil-date'
import { eventDates } from '@/lib/hosted/family-dates'
import { expandCalendarEvent } from '@/lib/hosted/event-recurrence'
import { memberInput } from '@/lib/hosted/family-records'
import { preferences, type Preferences } from '@/lib/hosted/reminders'
import { worshipInput, type WorshipInput } from '@/lib/hosted/worship-contract'
import type { CalendarEvent } from '@/types/event'
import { readEvent } from './records'
import { portalResponse, readJson, requireVersion } from './http'

const birthday = memberInput.pick({ birthday: true, lunarBirthday: true }).strip()
interface Sources {
  events: CalendarEvent[]
  members: { birthday: string; lunarBirthday?: { month: number; day: number; isLeapMonth: boolean } | null }[]
  worship: Pick<WorshipInput, 'lunarMonth' | 'lunarDay' | 'leapMonthPolicy'>[]
  household: string[]
  itineraries: string[]
}

export function countReminders(source: Sources, today: string) {
  const tomorrow = addCivilDays(today, 1)
  const week = addCivilDays(today, 7)
  // 只換算三個相關日期；家人共用同一輪計算，農曆缺日不補。
  const lunar = new Map<string, ReturnType<typeof solarToLunar>>()
  function match(date: string, month: number | null, day: number, leap?: boolean) {
    let info = lunar.get(date)
    if (!info) {
      const [y, m, d] = date.split('-').map(Number)
      info = solarToLunar(y, m, d)
      lunar.set(date, info)
    }
    return (month === null || info.month === month) && info.day === day && (leap === undefined || info.isLeapMonth === leap)
  }
  const worship = source.worship.filter(rule => [tomorrow, addCivilDays(today, 3)].some(date =>
    match(date, rule.lunarMonth, rule.lunarDay, rule.leapMonthPolicy === 'Both' ? undefined : rule.leapMonthPolicy === 'LeapOnly'))).length
  const birthdays = source.members.filter(({ birthday: born, lunarBirthday: b }) =>
    [tomorrow, week].some(date => date >= born && (date.slice(4) === born.slice(4) || (b && match(date, b.month, b.day, b.isLeapMonth))))).length
  const itineraries = source.itineraries.filter(start => start === tomorrow || start === week).length
  const events = source.events.filter(event =>
    expandCalendarEvent(event, today + 'T16:00:00.000Z', tomorrow + 'T23:59:59.999Z')
      .some(item => eventDates(item).start === tomorrow)).length
  const due = new Map<string, number>()
  let overdue = 0
  for (const date of source.household) {
    if (date < today && (Date.parse(today) - Date.parse(date)) % 604800000 === 0) overdue++
    due.set(date, (due.get(date) ?? 0) + 1)
  }
  return (leadDays: number) => ({
    worship, birthdays, itineraries, events,
    household: overdue + (due.get(today) ?? 0) + (leadDays ? due.get(addCivilDays(today, leadDays)) ?? 0 : 0),
  })
}

interface Stored { preferences: string; version: number }
const decode = (row: Stored) => preferences.parse(JSON.parse(row.preferences))

export async function handlePreferences(request: Request, db: D1Database, self: string) {
  if (request.method === 'PUT') {
    const version = requireVersion(request)
    if (!version) return portalResponse(428, '請先讀取目前的訂閱設定')
    const body = await readJson(request, 512)
    if (!body.ok) return body.response
    const parsed = preferences.safeParse(body.value)
    if (!parsed.success) return portalResponse(400, '請檢查提醒類別與提前天數')
    const saved = await db.prepare(`INSERT INTO portal_reminders (user_id, version, preferences)
      SELECT ?, ? + 1, ? WHERE ? = 1 OR EXISTS (SELECT 1 FROM portal_reminders WHERE user_id = ? AND version = ?)
      ON CONFLICT(user_id) DO UPDATE SET version = excluded.version, preferences = excluded.preferences
      WHERE portal_reminders.version = ? RETURNING version`)
      .bind(self, version, JSON.stringify(parsed.data), version, self, version, version).first()
    if (!saved) return portalResponse(409, '提醒已在其他裝置更新，請重新確認')
  } else if (request.method !== 'GET') return portalResponse(405, '不支援此操作')
  const row = await db.prepare('SELECT preferences, version FROM portal_reminders WHERE user_id = ?').bind(self).first<Stored>()
  return portalResponse(200, '已取得個人提醒', row ? { ...decode(row), version: row.version } : { categories: [], leadDays: 7, version: 1 })
}

async function sources(db: D1Database, day: string, selected: Set<Preferences['categories'][number]>) {
  const items: Sources = { members: [], events: [], itineraries: [], worship: [], household: [] }
  const tomorrow = addCivilDays(day, 1)
  const rows = await db.batch<Record<string, unknown>>([
    db.prepare(`SELECT id, version, kind, payload, created_by, created_at, updated_at FROM portal_records
      WHERE active = 1 AND ((kind = 'members' AND ?) OR (kind = 'worship' AND ?) OR
        (kind = 'events' AND ? AND ((event_start BETWEEN ? AND ?) OR repeat_from IS NOT NULL))) LIMIT 501`)
      .bind(+selected.has('birthdays'), +selected.has('worship'), +selected.has('events'), day + 'T16:00:00.000Z', tomorrow + 'T23:59:59.999Z'),
    db.prepare("SELECT itinerary_date AS day FROM portal_records WHERE ? AND kind = 'itineraries' AND itinerary_date IN (?, ?) LIMIT 501")
      .bind(+selected.has('itineraries'), tomorrow, addCivilDays(day, 7)),
    db.prepare('SELECT due_on AS day FROM portal_household_notes WHERE ? AND due_on <= ? LIMIT 501')
      .bind(+selected.has('household'), addCivilDays(day, 30)),
  ])
  if (rows.some(query => query.results.length > 500)) throw new Error('提醒資料超過單次安全上限')
  for (const row of rows[0].results) {
    if (row.kind === 'events') items.events.push(readEvent(row))
    else if (row.kind === 'members') items.members.push(birthday.parse(JSON.parse(String(row.payload))))
    else items.worship.push(worshipInput.parse(JSON.parse(String(row.payload))))
  }
  items.itineraries = rows[1].results.map(row => z.iso.date().parse(row.day))
  items.household = rows[2].results.map(row => z.iso.date().parse(row.day))
  return items
}

export async function digest(db: D1Database) {
  const day = taipeiToday()
  const { results } = await db.prepare(`SELECT a.email, r.preferences, r.version FROM portal_reminders r
    JOIN portal_access a ON a.id = r.user_id WHERE a.active = 1 AND a.access_subject IS NOT NULL
    AND json_array_length(r.preferences,'$.categories') > 0 LIMIT 51`).all<Stored & { email: string }>()
  if (results.length > 50) return portalResponse(503, '超過家庭寄信上限')
  const users = results.map(row => ({ ...decode(row), email: z.email().parse(row.email) }))
  const selected = new Set(users.flatMap(user => user.categories))
  const count = selected.size ? countReminders(await sources(db, day, selected), day) : null
  const recipients = users.flatMap(({ email, categories, leadDays }) => {
    if (!count) return []
    const all = count(leadDays)
    const hits = categories.filter(key => all[key] > 0)
    return hits.length ? [{ email, counts: Object.fromEntries(hits.map(key => [key, all[key]])) }] : []
  })
  return portalResponse(200, '每日提醒', { day, recipients })
}
