import type { KeyboardEvent } from 'react'
import { cn } from '@/lib/utils'
import type { FamilyDay } from './AgendaDay'
import { selectCalendarTarget } from './calendar-target'

const weekdays = ['日', '一', '二', '三', '四', '五', '六']
const categories = [
  { label: '活動與待辦', color: 'bg-primary' },
  { label: '生日', color: 'bg-[var(--birthday)]' },
  { label: '拜拜', color: 'bg-[var(--worship)]' },
]
const steps: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }

function moveFocus(event: KeyboardEvent<HTMLDivElement>) {
  const step = steps[event.key]
  if (!step || !(event.target instanceof HTMLButtonElement)) return
  event.preventDefault()
  const days = Array.from(event.currentTarget.querySelectorAll('button'))
  const next = days[days.indexOf(event.target) + step]
  next?.focus()
}

function selectDay(date: string) {
  selectCalendarTarget(date)
  document.getElementById('calendar-day')?.scrollIntoView?.({ block: 'nearest' })
}

interface MonthGridProps {
  days: FamilyDay[]
  offset: number
  selected: string
  today: string
  label: string
}

export default function MonthGrid({ days, offset, selected, today, label }: MonthGridProps) {
  const weeks = Math.ceil((days.length + offset) / 7)
  return <div className="-mx-3 rounded-xl bg-card py-2 ring-1 ring-border sm:mx-0 sm:px-3">
    <div role="grid" aria-label={label} onKeyDown={moveFocus}>
      <div role="row" className="grid grid-cols-7">
        {weekdays.map(day => <span role="columnheader" key={day} className="pb-1 text-center text-sm font-medium text-muted-foreground">{day}</span>)}
      </div>
      {Array.from({ length: weeks }, (_, week) => <div key={week} role="row" className="grid grid-cols-7">
        {weekdays.map((weekday, index) => {
          const day = days[week * 7 + index - offset]
          if (!day) return <div key={weekday} role="gridcell" />
          const { info, events, items, birthdays, worship } = day
          const date = info.solarDate
          const active = selected === date
          const [year, month, number] = date.split('-').map(Number)
          const festivals = [...info.festivals, ...info.solarFestivals]
          const names = [
            year + '年' + month + '月' + number + '日',
            '農曆' + (info.isLeapMonth ? '閏' : '') + info.lunarMonth + '月' + info.lunarDay, ...festivals,
          ]
          const counts = [events.length + items.length, birthdays.length, worship.length]
          counts.forEach((count, i) => { if (count) names.push(categories[i].label + count + '筆') })
          const festival = festivals[0]
          return <div key={date} role="gridcell" aria-selected={active}>
            <button type="button" aria-label={names.join('，')} aria-controls="calendar-day" aria-pressed={active}
              aria-current={date === today ? 'date' : undefined} tabIndex={active ? 0 : -1}
              onClick={() => selectDay(date)}
              className={cn('flex min-h-15 w-full min-w-0 touch-manipulation flex-col items-center justify-center rounded-lg py-1 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring sm:min-h-18',
                active ? 'bg-primary/10 font-bold ring-2 ring-primary ring-inset' : 'hover:bg-accent',
                date === today && !active && 'ring-1 ring-primary ring-inset')}>
              <span className={cn('min-w-6 rounded-full text-base leading-6 tabular-nums', date === today && 'bg-primary text-primary-foreground')}>{number}</span>
              <span className={cn('max-w-full text-xs leading-4', festival ? 'font-semibold text-destructive' : 'text-muted-foreground')}>
                {festival && festival.length <= 3 ? festival : info.displayText}
              </span>
              <span aria-hidden="true" className="flex h-2 items-center gap-1">
                {categories.map(({ label, color }, i) => counts[i] > 0 && <span className={cn('size-1.5 rounded-full', color)} key={label} />)}
              </span>
            </button>
          </div>
        })}
      </div>)}
    </div>
    <div className="mt-1 flex flex-wrap items-center justify-center gap-x-4 gap-y-1 border-t border-border pt-2 text-xs">
      {categories.map(({ label, color }) => <span key={label} className="inline-flex items-center gap-1.5">
        <span aria-hidden="true" className={cn('size-2 rounded-full', color)} />{label}
      </span>)}
    </div>
  </div>
}
