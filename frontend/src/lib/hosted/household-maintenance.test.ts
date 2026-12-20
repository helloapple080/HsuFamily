import { expect, it } from 'vitest'
import { householdInput, householdNote, planCompletion } from './household-contract'

const fields = { title: '換濾芯', details: '測試', location: '', category: 'water' }
const row = { ...fields, id: '70000000-0000-4000-8000-000000000001', version: 1, updatedAt: '2026-11-18T12:00:00.000Z' }

it('舊備忘預設不重複，不能自行送出歷史或不支援的週期', () => {
  expect(householdNote.parse(row)).toMatchObject({ repeatMonths: null, completionHistory: [] })
  for (const repeatMonths of [null, 1, 3, 6, 12]) {
    expect(householdInput.safeParse({ ...fields, repeatMonths }).success).toBe(true)
  }
  for (const repeatMonths of [0, 2, 1.5, '12']) {
    expect(householdInput.safeParse({ ...fields, repeatMonths }).success).toBe(false)
  }
  expect(householdInput.safeParse({ ...fields, completionHistory: [] }).success).toBe(false)
})

it('拒絕損壞、重複或超過範圍的處理日期', () => {
  for (const completionHistory of [['2027-02-29'], ['2101-01-01'], ['1900-12-31'], ['2027-02-28', '2027-02-28'], [null]]) {
    expect(householdNote.safeParse({ ...row, completionHistory }).success).toBe(false)
  }
})

it.each([
  ['2027-01-31', 1, '2027-02-28'],
  ['2027-11-30', 3, '2028-02-29'],
  ['2027-08-31', 6, '2028-02-29'],
  ['2028-02-29', 12, '2029-02-28'],
  ['2028-06-17', 3, '2028-09-17'],
  ['2028-06-17', null, null],
])('從實際完成日 %s 往後 %s 個月，缺日用月底', (today, repeatMonths, dueOn) => {
  const note = householdNote.parse({ ...row, completedOn: '2026-10-21', dueOn: '2027-01-01', repeatMonths })
  expect(planCompletion(note, today)).toEqual({ ok: true, dueOn, completionHistory: ['2026-10-21', today] })
})

it('不重複寫入當天，不用未來或無效日期覆蓋紀錄，也不截斷已滿的歷史', () => {
  const note = householdNote.parse({ ...row, dueOn: '2027-01-01', repeatMonths: 1 })
  for (const date of ['2027-02-29', '2100-12-01', '1899-01-01']) {
    expect(planCompletion(note, date).ok).toBe(false)
  }
  expect(planCompletion({ ...note, completedOn: '2027-01-03' }, '2027-01-02').ok).toBe(false)
  expect(planCompletion({ ...note, completionHistory: ['2027-01-02'] }, '2027-01-02').ok).toBe(false)
  const completionHistory = Array.from({ length: 240 }, (_, i) => new Date(Date.UTC(2026, 0, i + 1)).toISOString().slice(0, 10))
  expect(planCompletion({ ...note, completionHistory }, '2027-01-02').ok).toBe(false)
})
