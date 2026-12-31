import { ChevronRight, Plus } from 'lucide-react'
import AdminOnly from '@/components/common/AdminOnly'
import PrivatePhotos from '@/components/features/media/PrivatePhotos'
import { CalendarDownload } from '@/components/common/CalendarDownload'
import { DriveText } from '@/components/common/DriveText'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import type { AgendaItem } from '@/lib/hosted/agenda-contract'
import type { BirthdayEntry, WorshipEntry } from '@/lib/hosted/family-dates'
import type { getMonthLunarInfo } from '@/lib/lunar'
import type { CalendarEvent } from '@/types/event'
import { EventDialog } from './EventDialog'
import ConfirmDialog from '@/components/common/ConfirmDialog'
import { useDeleteEvent } from '@/hooks/useCalendarEvents'

function RemoveEvent({ event }: { event: CalendarEvent }) {
  const remove = useDeleteEvent()
  const series = event.isOccurrence || Boolean(event.recurrenceRule)
  const id = event.sourceRuleId ?? event.id
  return <ConfirmDialog title={series ? '刪除整個系列？' : '刪除這個活動？'}
    description={series ? '「' + event.title + '」所有重複日期都會刪除，無法復原。' : '「' + event.title + '」刪除後無法復原。'}
    trigger={<Button variant="ghost" className="min-h-11 text-destructive" aria-label={'刪除事件：' + event.title}>刪除</Button>}
    recordVersion={event.version} onConfirm={async version => { await remove.mutateAsync({ id, version }) }} />
}

interface DayEvent {
  event: CalendarEvent
  start: string
  end: string
}

export interface FamilyDay {
  info: ReturnType<typeof getMonthLunarInfo>[number]
  events: DayEvent[]
  items: AgendaItem[]
  birthdays: BirthdayEntry[]
  worship: WorshipEntry[]
}

const eventLabels = {
  General: '活動', Birthday: '生日', Festival: '節日', Worship: '拜拜', Anniversary: '紀念日', Meeting: '會議', Other: '其他',
}
const clock = new Intl.DateTimeFormat('zh-TW', { timeZone: 'Asia/Taipei', hourCycle: 'h23', hour: '2-digit', minute: '2-digit' })

function EventDetails({ event, start, end }: DayEvent) {
  const details = event.worshipDetails
  const startTime = event.isAllDay ? start : start + ' ' + clock.format(new Date(event.startDate))
  const endTime = event.isAllDay || !event.endDate ? end : end + ' ' + clock.format(new Date(event.endDate))
  return <>
    <div className="flex flex-wrap items-center gap-2">
      <Badge variant="secondary">{eventLabels[event.eventType]}</Badge>
      <h3 className="font-semibold">{event.title}</h3>
    </div>
    {(!event.isAllDay || start !== end) && <p className="text-sm text-muted-foreground">
      {startTime}{event.endDate && ' ～ ' + endTime}{!event.isAllDay && '（臺北時間）'}
    </p>}
    {event.description && <p><DriveText text={event.description} /></p>}
    {details?.deity && <p>祭拜對象：{details.deity}</p>}
    {details?.offerings.length ? <p>供品：{details.offerings.join('、')}</p> : null}
    {details?.preparations.length ? <p>準備：{details.preparations.join('、')}</p> : null}
    {details?.notes && <p><DriveText text={details.notes} /></p>}
    <div className="flex flex-wrap items-center justify-end gap-2">
      <CalendarDownload title={event.title} start={start} end={end}
        startTime={event.isAllDay ? undefined : event.startDate} endTime={event.endDate} />
      <AdminOnly>
        <EventDialog event={event}>
          <Button variant="outline" className="min-h-11" aria-label={'編輯事件：' + event.title}>編輯</Button>
        </EventDialog>
        <RemoveEvent event={event} />
      </AdminOnly>
    </div>
  </>
}

export default function AgendaDay({ day, complete, linkedId }: { day: FamilyDay; complete: boolean; linkedId: string }) {
  const { info, events, items, birthdays, worship } = day
  const date = info.solarDate
  const festivals = [...info.festivals, ...info.solarFestivals]
  const count = events.length + items.length + birthdays.length + worship.length
  return <section id="calendar-day" aria-labelledby="calendar-date" className="min-w-0 rounded-xl border border-border bg-card px-4 py-3 wrap-anywhere">
    <header className="flex flex-wrap items-center justify-between gap-2">
      <div aria-live="polite" aria-atomic="true">
        <h2 id="calendar-date" className="text-lg font-semibold tabular-nums">
          <time dateTime={date}>{date}</time>{count > 0 && <span className="ml-2 text-sm text-muted-foreground">{count} 筆</span>}
        </h2>
        <p className="text-sm text-muted-foreground">農曆{info.isLeapMonth && '閏'}{info.lunarMonth}月{info.lunarDay}</p>
        {festivals.length > 0 && <p className="text-sm font-semibold text-destructive">{festivals.join('、')}</p>}
      </div>
      <AdminOnly>
        <EventDialog defaultDate={date}>
          <Button className="min-h-11" aria-label="新增事件"><Plus aria-hidden="true" />新增</Button>
        </EventDialog>
      </AdminOnly>
    </header>
    {complete && count === 0 && <p className="mt-3 text-sm text-muted-foreground">這天沒有安排。</p>}
    {count > 0 && <ul className="mt-3 divide-y divide-border border-t border-border">
      {events.map(entry => <li key={entry.event.id} className="space-y-2 py-3">
        {entry.event.id === linkedId && <p className="text-sm font-medium text-primary">連結指定的活動</p>}
        <EventDetails {...entry} />
        <PrivatePhotos kind="events" id={entry.event.sourceRuleId ?? entry.event.id} title={entry.event.title} />
      </li>)}
      {birthdays.map(({ member, calendar }) => {
        const label = calendar === 'lunar' ? '農曆生日' : '國曆生日'
        return <li key={member.id + calendar} className="flex flex-wrap items-center gap-2 py-2">
          <Badge variant="secondary">{label}</Badge><span className="font-semibold">{member.name}</span>
          <div className="ml-auto"><CalendarDownload title={member.name + '的' + label} start={date} /></div>
        </li>
      })}
      {worship.map(({ rule }) => <li key={rule.id} className="space-y-1 py-3">
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="secondary">拜拜</Badge><span className="font-semibold">{rule.title}</span>
          <div className="ml-auto"><CalendarDownload title={rule.title} start={date} /></div>
        </div>
        {rule.notes && <p><DriveText text={rule.notes} /></p>}
        <PrivatePhotos kind="worship" id={rule.id} title={rule.title} />
      </li>)}
      {items.map(item => <li key={item.kind + item.id} className="flex flex-wrap items-center gap-1 py-2">
        <a href={(item.kind === 'itinerary' ? '/itineraries#' : '/household#') + item.id}
          className="flex min-h-11 min-w-0 flex-auto items-center gap-2 rounded-lg py-1 hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring">
          <Badge variant="secondary">{item.kind === 'itinerary' ? '行程' : '家務到期'}</Badge>
          <div className="min-w-0 flex-1">
            <p className="font-semibold">{item.title}</p>
            {item.start !== item.end && <p className="text-sm text-muted-foreground">{item.start} ～ {item.end}</p>}
          </div>
          <ChevronRight aria-hidden="true" className="size-4 shrink-0" />
        </a>
        <div className="ml-auto"><CalendarDownload title={item.title} start={item.start} end={item.end} /></div>
      </li>)}
    </ul>}
  </section>
}
