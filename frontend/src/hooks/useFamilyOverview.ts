import { useEffect, useMemo, useState } from 'react'
import { addCivilDays, taipeiToday } from '@/lib/hosted/civil-date'
import { birthdayEntries, eventDates, worshipEntries } from '@/lib/hosted/family-dates'
import { useCalendarAgenda } from './useCalendarAgenda'
import { useCalendarEvents } from './useCalendarEvents'
import { useHouseholdNotes } from './useHouseholdNotes'
import { useMembers } from './useMembers'
import { useWorshipRules } from './useWorshipRules'

export interface OverviewLink {
  id: string
  title: string
  category: string
  date: string
  time?: string
  href: string
}

const clock = new Intl.DateTimeFormat('zh-TW', {
  timeZone: 'Asia/Taipei', hourCycle: 'h23', hour: '2-digit', minute: '2-digit',
})

export function useFamilyOverview() {
  const [today, setToday] = useState(() => taipeiToday())
  useEffect(() => {
    // 午夜更新及手機回到前景時核對台北日期，不輪詢伺服器。
    const update = () => setToday(taipeiToday())
    const timer = window.setTimeout(update, Math.max(1000, Date.parse(addCivilDays(today, 1) + 'T00:00:00+08:00') - Date.now() + 100))
    document.addEventListener('visibilitychange', update)
    return () => {
      window.clearTimeout(timer)
      document.removeEventListener('visibilitychange', update)
    }
  }, [today])
  const nextWeek = addCivilDays(today, 7)
  const end = addCivilDays(today, 29)
  const { notes } = useHouseholdNotes()
  const { rules } = useWorshipRules()
  const members = useMembers()
  const agenda = useCalendarAgenda(today, end)
  const events = useCalendarEvents(today + 'T00:00:00+08:00', end + 'T23:59:59.999Z')
  const tasks = (notes.data?.items ?? [])
    .filter(note => note.dueOn && note.dueOn <= nextWeek)
    .map(note => ({ id: note.id, title: note.title, date: note.dueOn!, category: '家務', href: '/household#' + note.id }))
  const trips = (agenda.data ?? []).filter(item => item.kind === 'itinerary').map(item => ({
    id: item.id, title: item.title, date: item.start, category: '行程', href: '/itineraries#' + item.id,
  }))
  const activities = (events.data ?? []).flatMap(event => {
    const range = eventDates(event)
    if (range.start > end || range.end < today) return []
    const time = event.isAllDay || range.start < today ? undefined : clock.format(new Date(event.startDate))
    return [{ id: event.id, title: event.title, date: range.start, time, category: '活動', href: '/calendar#' + (range.start < today ? today : range.start) }]
  })
  const birthdays = useMemo(() => birthdayEntries(members.data ?? [], today, end).map(({ member, calendar, date }) => ({
    id: member.id + calendar, title: member.name, date, category: calendar === 'lunar' ? '農曆生日' : '國曆生日', href: '/members#' + member.id,
  })), [members.data, today, end])
  const worship = useMemo(() => {
    const days = worshipEntries(rules.data ?? [], today, (Number(today.slice(0, 4)) + 1) + '-12-31')
    // 一週內的拜拜併入日程；若最近一次更晚，仍保留當天所有規則。
    return days.filter(row => row.date <= nextWeek || row.date === days[0].date).map(({ rule, date }) => ({
      id: rule.id, date, title: rule.title, category: '拜拜', href: '/calendar#' + date,
    }))
  }, [rules.data, today, nextWeek])
  const timeline: OverviewLink[] = [...tasks, ...trips, ...activities, ...birthdays, ...worship.filter(item => item.date <= nextWeek)]
  timeline.sort((a, b) => a.date.localeCompare(b.date) || (a.time ?? '').localeCompare(b.time ?? ''))
  return {
    today,
    current: timeline.filter(item => item.date <= today),
    week: timeline.filter(item => item.date > today && item.date <= nextWeek),
    later: timeline.filter(item => item.date > nextWeek),
    worship: worship.filter(item => item.date > nextWeek),
    worshipInWeek: worship.some(item => item.date <= nextWeek),
    sources: { 家務: notes, 行程: agenda, 活動: events, 生日: members, 拜拜: rules },
  }
}
