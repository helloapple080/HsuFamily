import { expect, it } from 'vitest'
import type { Member } from '@/types/member'
import { birthdayEntries, eventDates, worshipEntries } from '../family-dates'

const member: Member = {
  id: '1', name: '測試家人', title: '測試', birthday: '2000-02-29', sortOrder: 0, isActive: true,
}

it('國曆生日不把 2/29 順延，也不列出停用或尚未出生的成員', () => {
  const members = [member, { ...member, id: '2', isActive: false }, { ...member, id: '3', birthday: '2028-02-29' }]
  expect(birthdayEntries(members, '2023-01-01', '2024-02-29')).toEqual([{ date: '2024-02-29', member, calendar: 'solar' }])
})

it('農曆生日嚴格區分閏月，沒有該閏月或小月缺日時不另補', () => {
  const lunarBirthday = { year: 2000, month: 6, day: 15, isLeapMonth: true, displayText: '農曆閏六月十五' }
  const leap = { ...member, lunarBirthday }
  const regular = { ...member, lunarBirthday: { ...lunarBirthday, isLeapMonth: false } }
  expect(birthdayEntries([leap, regular], '2025-07-01', '2025-09-01')).toEqual([
    { date: '2025-07-09', member: regular, calendar: 'lunar' },
    { date: '2025-08-08', member: leap, calendar: 'lunar' },
  ])
  const shortMonth = { ...member, lunarBirthday: { ...lunarBirthday, month: 12, day: 30, isLeapMonth: false } }
  expect(birthdayEntries([leap, shortMonth], '2026-01-01', '2026-12-31')).toEqual([])
})

it('跨年只顯示範圍內的生日與自訂拜拜，首尾當日都包含', () => {
  const elder = { ...member, birthday: '1990-12-31', lunarBirthday: {
    year: 1990, month: 12, day: 15, isLeapMonth: false, displayText: '農曆臘月十五',
  } }
  const rule = { id: '1', title: '臘月祭祖', lunarMonth: 12, lunarDay: 15, leapMonthPolicy: 'RegularOnly', notes: '' } as const
  expect(birthdayEntries([elder], '2025-12-31', '2026-02-02')).toEqual([
    { date: '2025-12-31', member: elder, calendar: 'solar' },
    { date: '2026-02-02', member: elder, calendar: 'lunar' },
  ])
  expect(worshipEntries([rule], '2025-12-31', '2026-02-02')).toEqual([{ date: '2026-02-02', rule }])
  expect(worshipEntries([rule], '2026-02-03', '2026-12-31')).toEqual([])
})

it('全天事件保留民用日期，有時間的活動以臺北日期呈現', () => {
  const startDate = '2026-03-31T16:30:00.000Z'
  expect(eventDates({ startDate, isAllDay: true })).toEqual({ start: '2026-03-31', end: '2026-03-31' })
  expect(eventDates({ startDate, endDate: '2026-04-01T16:00:00.000Z', isAllDay: false }))
    .toEqual({ start: '2026-04-01', end: '2026-04-02' })
})
