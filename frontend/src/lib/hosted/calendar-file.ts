import { z } from 'zod'
import { addCivilDays } from './civil-date'

export interface CalendarDetails {
  title: string
  start: string
  end?: string | null
  startTime?: string
  endTime?: string | null
}

// iCalendar 每一實體行至多 75 個 UTF-8 位元組，續行第一格是空白。
function fold(line: string) {
  const encoder = new TextEncoder()
  let result = ''
  let bytes = 0
  for (const ch of line) {
    const size = encoder.encode(ch).length
    if (bytes + size > 75) {
      result += '\r\n '
      bytes = 1
    }
    result += ch
    bytes += size
  }
  return result
}

function utcStamp(value: Date) {
  return value.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '')
}

export function calendarFile({ title, start, end, startTime, endTime }: CalendarDetails) {
  const last = end ?? start
  if (![start, last].every(date => z.iso.date().safeParse(date).success && date >= '0001-01-01' && date < '9999-12-31') || last < start) {
    throw new Error('請確認日曆日期')
  }
  const summary = title.replace(/[\p{Cc}\u2028\u2029]+/gu, ' ').replace(/[\\;,]/g, '\\$&')
  const dates = startTime ? [
    'DTSTART:' + utcStamp(new Date(startTime)),
    ...(endTime && Date.parse(endTime) > Date.parse(startTime) ? ['DTEND:' + utcStamp(new Date(endTime))] : []),
  ] : [
    'DTSTART;VALUE=DATE:' + start.replaceAll('-', ''),
    'DTEND;VALUE=DATE:' + addCivilDays(last, 1).replaceAll('-', ''),
  ]
  return [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//HsuFamily//Portal//ZH-TW', 'BEGIN:VEVENT',
    'UID:' + crypto.randomUUID() + '@family.invalid', 'DTSTAMP:' + utcStamp(new Date()), ...dates,
    fold('SUMMARY:' + summary), 'CLASS:PRIVATE',
    'BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:家庭行事曆提醒', 'TRIGGER:-P1D', 'END:VALARM',
    'END:VEVENT', 'END:VCALENDAR', '',
  ].join('\r\n')
}
