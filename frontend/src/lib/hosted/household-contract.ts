import { z } from 'zod'

export const householdCategories = {
  water: '供水', store: '店務', equipment: '設備', other: '其他',
} as const
export const householdLimit = 200
export const householdDatesHeader = 'portal-household-dates'
export const householdMaintenanceHeader = 'portal-household-maintenance'
export const householdHistoryLimit = 240
export const repeatIntervals = [1, 3, 6, 12] as const
export const repeatInterval = z.literal(repeatIntervals).nullable()
export const householdFieldLimits = { title: 100, location: 120, details: 2000 } as const
export const householdCategory = z.enum(['water', 'store', 'equipment', 'other'])

// 詳細說明可換行；名稱和位置只能是單行純文字。
const singleLine = /^[^\u0000-\u001f\u007f]*$/u
const multiline = /^[^\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]*$/u

const noteFields = z.strictObject({
  category: householdCategory,
  title: z.string().regex(singleLine).trim().min(1).max(householdFieldLimits.title),
  location: z.string().regex(singleLine).trim().max(householdFieldLimits.location),
  details: z.string().regex(multiline).trim().min(1).max(householdFieldLimits.details),
})
const day = z.iso.date().refine((date) => date >= '1901-01-01' && date <= '2100-12-31')
const calendarDay = day.nullable()
const history = z.array(day).max(householdHistoryLimit)
  .refine((dates) => dates.every((value, index) => index === 0 || value > dates[index - 1]))
export const householdCompletion = z.strictObject({ action: z.literal('complete'), completedOn: day })
export const householdInput = noteFields.extend({
  completedOn: calendarDay.optional(), dueOn: calendarDay.optional(),
  repeatMonths: repeatInterval.optional(),
}).refine(({ completedOn, dueOn }) => (completedOn === undefined) === (dueOn === undefined))
  .refine(({ completedOn, dueOn }) => !completedOn || !dueOn || dueOn >= completedOn,
    { message: '到期日不能早於上次處理日', path: ['dueOn'] })
export const householdNote = noteFields.extend({
  id: z.uuid(), version: z.int().positive(), updatedAt: z.iso.datetime(),
  completedOn: calendarDay.default(null), dueOn: calendarDay.default(null),
  repeatMonths: repeatInterval.default(null), completionHistory: history.default([]),
})
export type HouseholdInput = z.infer<typeof householdInput>
export type HouseholdNote = z.infer<typeof householdNote>
export type HouseholdCategory = z.infer<typeof householdCategory>

type CompletionPlan = { ok: true; dueOn: string | null; completionHistory: string[] } | { ok: false; message: string }

// 依實際完成日排程，不用原到期日推算。先取得目標月份最後一天，避免 1/31 加一個月跨到 3 月。
export function planCompletion(note: HouseholdNote, today: string): CompletionPlan {
  if (!day.safeParse(today).success) return { ok: false, message: '請確認今天的日期。' }
  if (!note.dueOn && !note.repeatMonths) return { ok: false, message: '請先設定到期日或保養週期。' }
  if (note.completionHistory.includes(today)) return { ok: false, message: '今天已完成。' }
  if ((note.completedOn && note.completedOn > today) || note.completionHistory.some((value) => value > today)) {
    return { ok: false, message: '上次處理日在今天之後，請先核對日期。' }
  }
  const dates = new Set(note.completionHistory)
  if (note.completedOn) dates.add(note.completedOn)
  dates.add(today)
  if (dates.size > householdHistoryLimit) {
    return { ok: false, message: '處理紀錄已滿，請保留這筆備忘，另建一筆繼續記錄。' }
  }
  let dueOn: string | null = null
  if (note.repeatMonths) {
    const [year, month, date] = today.split('-').map(Number)
    const next = new Date(Date.UTC(year, month + note.repeatMonths, 0))
    next.setUTCDate(Math.min(date, next.getUTCDate()))
    dueOn = next.toISOString().slice(0, 10)
    if (!day.safeParse(dueOn).success) return { ok: false, message: '下次到期日超過 2100 年，請先調整週期。' }
  }
  return { ok: true, dueOn, completionHistory: [...dates].sort() }
}
