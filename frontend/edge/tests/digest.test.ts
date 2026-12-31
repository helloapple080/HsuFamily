import { expect, it } from 'vitest'
import { countReminders } from '../digest'
import { readEvent } from '../records'

const event = readEvent({
  id: '315fecae-f7b6-49b3-8cc5-a7373b469cb4', version: 1, created_by: '828d7399-cdce-44c6-9c7b-dc00cd800100',
  created_at: '', updated_at: '', payload: JSON.stringify({
    title: '測試', eventType: 'General', isLunarDate: false, tags: [], relatedMemberIds: [],
    startDate: '2026-08-24T16:30:00Z', isAllDay: false,
    recurrenceRule: { type: 'Monthly', interval: 1, leapMonthPolicy: 'RegularOnly' },
  }),
})
const source = {
  events: [event], itineraries: ['2026-09-25', '2026-10-01', '2026-09-24'],
  members: [{ birthday: '1985-10-01' }, { birthday: '1990-01-01', lunarBirthday: { month: 8, day: 15, isLeapMonth: false } }],
  worship: [{ lunarMonth: 8, lunarDay: 15, leapMonthPolicy: 'RegularOnly' as const }],
  household: ['2026-09-24', '2026-09-17', '2026-10-01', '2026-09-23', '2026-09-27'],
}
it('跨日重複活動、農曆、生日、行程及自訂家務天數均以台北日計算', () => {
  const counts = countReminders(source, '2026-09-24')
  expect(counts(7)).toEqual({ events: 1, itineraries: 2, birthdays: 2, worship: 1, household: 3 })
  expect(counts(0).household).toBe(2)
  expect(counts(3).household).toBe(3)
  expect(countReminders(source, '2026-09-22')(7).worship).toBe(1)
})
it('不把同日的國農曆生日重算，改期和取消不沿用舊值', () => {
  const data = { ...source, members: [{ ...source.members[1], birthday: '1987-09-25' }], events: [], household: ['2026-12-01'] }
  expect(countReminders(data, '2026-09-24')(7)).toMatchObject({ birthdays: 1, events: 0, household: 0 })
})
