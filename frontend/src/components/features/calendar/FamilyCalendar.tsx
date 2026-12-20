import { useMemo } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { z } from 'zod'
import { Button } from '@/components/ui/button'
import { useCalendarAgenda } from '@/hooks/useCalendarAgenda'
import { useCalendarEvent, useCalendarEvents } from '@/hooks/useCalendarEvents'
import { useMembers } from '@/hooks/useMembers'
import { useWorshipRules } from '@/hooks/useWorshipRules'
import { addCivilDays, taipeiToday } from '@/lib/hosted/civil-date'
import { birthdayEntries, eventDates, worshipEntries } from '@/lib/hosted/family-dates'
import { getMonthLunarInfo } from '@/lib/lunar'
import AgendaDay, { type FamilyDay } from './AgendaDay'
import { selectCalendarTarget, useCalendarTarget } from './calendar-target'
import MonthGrid from './MonthGrid'

const firstDay = '1901-01-01'
const lastDay = '2100-12-31'
const supported = (day: string) => day >= firstDay && day <= lastDay && z.iso.date().safeParse(day).success

export default function FamilyCalendar() {
  const target = useCalendarTarget()
  const eventId = target.startsWith('event-') ? target.slice(6) : ''
  const linked = useCalendarEvent(z.uuid().safeParse(eventId).success ? eventId : null)
  const today = taipeiToday()
  const date = linked.data ? eventDates(linked.data).start : target
  if (linked.isLoading) return <p role="status">正在尋找活動…</p>
  if (eventId && (linked.data?.id !== eventId || !supported(date))) {
    return <div role="alert" className="space-y-3">
      <p>無法載入指定活動，請確認連結或返回月曆。</p>
      <div className="flex gap-2">
        {linked.isError && <Button className="h-11" onClick={() => void linked.refetch()}>重試</Button>}
        <Button variant="outline" className="h-11" onClick={() => selectCalendarTarget('')}>返回月曆</Button>
      </div>
    </div>
  }
  return <CalendarMonth selected={supported(date) ? date : today} today={today} linkedId={eventId} />
}

function CalendarMonth({ selected, today, linkedId }: { selected: string; today: string; linkedId: string }) {
  const [year, month] = selected.split('-').map(Number)
  const start = selected.slice(0, 7) + '-01'
  const next = new Date(Date.UTC(year, month, 1)).toISOString().slice(0, 10)
  const end = addCivilDays(next, -1)
  const offset = new Date(start).getUTCDay()
  // 有時間的活動以臺北時間顯示。月初是星期日時，也要讀到前一天 UTC 的晚間活動。
  const from = start === firstDay ? firstDay : addCivilDays(start, -Math.max(offset, 1))
  const to = end === lastDay ? lastDay : addCivilDays(end, 6 - new Date(end).getUTCDay())
  const events = useCalendarEvents(from + 'T00:00:00.000Z', to + 'T23:59:59.999Z')
  const agenda = useCalendarAgenda(start, end)
  const members = useMembers()
  const { rules } = useWorshipRules()
  const lunar = useMemo(() => getMonthLunarInfo(year, month), [year, month])
  const birthdays = useMemo(() => birthdayEntries(members.data ?? [], start, end), [members.data, start, end])
  const worship = useMemo(() => worshipEntries(rules.data ?? [], start, end), [rules.data, start, end])
  const days = useMemo<FamilyDay[]>(() => {
    const activities = (events.data ?? []).map(event => ({ event, ...eventDates(event) }))
    return lunar.map(info => {
      const date = info.solarDate
      const covers = (range: { start: string; end: string }) => range.start <= date && date <= range.end
      return {
        info, events: activities.filter(covers), items: (agenda.data ?? []).filter(covers),
        birthdays: birthdays.filter(entry => entry.date === date), worship: worship.filter(entry => entry.date === date),
      }
    })
  }, [events.data, agenda.data, birthdays, worship, lunar])
  const selectedDay = days.find(day => day.info.solarDate === selected)
  const sources = [
    { query: events, label: '活動' }, { query: agenda, label: '行程及到期家務' },
    { query: members, label: '家人生日' }, { query: rules, label: '拜拜日期' },
  ]
  const loading = sources.filter(({ query }) => query.isLoading)
  const failed = sources.filter(({ query }) => query.isError)
  const monthLabel = year + ' 年 ' + month + ' 月'
  return <div className="grid min-w-0 items-start gap-4 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
    <div className="min-w-0">
      <header className="mb-2 flex flex-wrap items-center justify-between gap-y-1">
        <h1 className="text-lg font-bold tabular-nums sm:text-2xl"><span className="sr-only">行事曆：</span>{monthLabel}</h1>
        <div className="flex items-center">
          <Button variant="ghost" size="icon" className="size-11" aria-label="上個月" disabled={start === firstDay}
            onClick={() => selectCalendarTarget(addCivilDays(start, -1).slice(0, 7) + '-01')}><ChevronLeft aria-hidden="true" /></Button>
          <Button variant="secondary" className="h-11" onClick={() => selectCalendarTarget(taipeiToday())}>今天</Button>
          <Button variant="ghost" size="icon" className="size-11" aria-label="下個月" disabled={end === lastDay}
            onClick={() => selectCalendarTarget(next)}><ChevronRight aria-hidden="true" /></Button>
        </div>
      </header>
      <MonthGrid days={days} offset={offset} selected={selected} today={today} label={monthLabel} />
    </div>
    <div className="min-w-0 space-y-2">
      {loading.length > 0 && <p role="status" className="text-sm text-muted-foreground">正在載入{loading.map(source => source.label).join('、')}…</p>}
      {failed.map(({ query, label }) => <div key={label} role="alert" className="text-sm">
        暫時無法載入{label}。<Button variant="ghost" className="h-11" aria-label={'重試載入' + label} onClick={() => void query.refetch()}>重試</Button>
      </div>)}
      {selectedDay && <AgendaDay day={selectedDay} complete={!failed.length && !loading.length} linkedId={linkedId} />}
    </div>
  </div>
}
