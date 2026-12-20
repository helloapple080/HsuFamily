import { z } from 'zod'
import type { CalendarEvent } from '@/types/event'
import type { Member } from '@/types/member'
import { taipeiToday } from './civil-date'
import { getWorshipDates } from './worship'
import type { WorshipRule } from './worship-contract'

export interface BirthdayEntry {
  date: string
  member: Member
  calendar: 'solar' | 'lunar'
}

export interface WorshipEntry {
  date: string
  rule: WorshipRule
}

const civilDay = z.iso.date()

function* solarYears(start: string, end: string) {
  const first = Math.max(1901, Number(start.slice(0, 4)))
  const last = Math.min(2100, Number(end.slice(0, 4)))
  for (let year = first; year <= last; year++) yield year
}

export function birthdayEntries(members: readonly Member[], start: string, end: string): BirthdayEntry[] {
  const entries: BirthdayEntry[] = []
  for (const year of solarYears(start, end)) {
    for (const member of members) {
      const born = member.birthday.slice(0, 10)
      if (!member.isActive || born > end) continue
      const inRange = (date: string) => date >= start && date >= born && date <= end
      const solar = String(year) + born.slice(4)
      if (inRange(solar) && civilDay.safeParse(solar).success) entries.push({ date: solar, member, calendar: 'solar' })
      const lunar = member.lunarBirthday
      if (!lunar) continue
      // 和拜拜共用跨年、缺日規則；生日只取與本人相同的一般月或閏月。
      const dates = getWorshipDates({
        lunarMonth: lunar.month, lunarDay: lunar.day, leapMonthPolicy: lunar.isLeapMonth ? 'LeapOnly' : 'RegularOnly',
      }, year)
      for (const date of dates) if (inRange(date)) entries.push({ date, member, calendar: 'lunar' })
    }
  }
  return entries.sort((a, b) => a.date.localeCompare(b.date))
}

export function worshipEntries(rules: readonly WorshipRule[], start: string, end: string): WorshipEntry[] {
  const entries: WorshipEntry[] = []
  for (const year of solarYears(start, end)) {
    for (const rule of rules) {
      for (const date of getWorshipDates(rule, year)) if (date >= start && date <= end) entries.push({ date, rule })
    }
  }
  return entries.sort((a, b) => a.date.localeCompare(b.date))
}

export function eventDates(event: Pick<CalendarEvent, 'startDate' | 'endDate' | 'isAllDay'>) {
  const day = (value: string) => event.isAllDay ? value.slice(0, 10) : taipeiToday(new Date(value))
  const start = day(event.startDate)
  return { start, end: event.endDate ? day(event.endDate) : start }
}
