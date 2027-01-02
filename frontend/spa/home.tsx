import { useState } from 'react'
import { CalendarDays, CalendarRange, ChevronRight, ClipboardCheck, Flower2, HardDrive, type LucideIcon } from 'lucide-react'
import { useAuthStore } from '@/stores/authStore'
import { solarToLunar } from '@/lib/lunar'
import { addCivilDays } from '@/lib/hosted/civil-date'
import { useFamilyOverview, type OverviewLink } from '@/hooks/useFamilyOverview'
import { DirectorySearch, FamilyExport } from './home-tools'
import { ReminderSettings } from './reminder-settings'
import Link from './navigation'

function Today({ date }: { date: string }) {
  const [year, month, day] = date.split('-').map(Number)
  const lunar = solarToLunar(year, month, day)
  const weekday = new Intl.DateTimeFormat('zh-TW', { weekday: 'long', timeZone: 'Asia/Taipei' }).format(new Date(date))
  return <header className="relative isolate overflow-hidden rounded-2xl bg-[#163951] px-5 py-5 text-white sm:px-8 sm:py-7">
    <div className="absolute inset-0 -z-10 bg-linear-to-r from-[#163951] via-[#194767] to-[#327f88]" />
    <svg className="absolute right-0 bottom-0 -z-10 h-full max-w-[54%] [mask-image:linear-gradient(to_right,transparent,#000_35%)]" viewBox="0 0 350 158" aria-hidden="true" preserveAspectRatio="xMaxYMax slice">
      <circle cx="285" cy="49" r="25" fill="#ffda94" />
      <path d="M0 136 95 80Q105 74 113 79L165 99 226 57Q232 52 245 60L303 91 350 71V158H0Z" fill="#8ac4ba" opacity=".43" />
      <path d="M0 158 138 102 187 112 234 91 271 104 350 69V158Z" fill="#478588" />
      <path d="m231 137 4-28 28-18 31 22v25Z" fill="#ffedce" />
      <path d="M221 115 261 84 304 114 293 114 262 94 232 114Z" fill="#ae573b" />
      <path d="M255 113h14v22h-14ZM240 115h8v8h-8zm37 0h8v8h-8z" fill="#254458" />
      <path d="M0 158Q102 106 195 129T350 106V158Z" fill="#245763" />
      <path d="M123 158Q201 122 275 140T350 127V158Z" fill="#173b50" />
    </svg>
    <p className="text-sm font-medium text-emerald-50">{year} 年 · {weekday}</p>
    <h1 className="mt-1 text-3xl font-semibold tracking-tight sm:text-4xl"><span className="sr-only">家庭首頁 · 今天 </span>{month} 月 {day} 日</h1>
    <p className="mt-2 text-sm text-emerald-50">{lunar.displayText}</p>
  </header>
}

interface GroupProps {
  title: string
  icon: LucideIcon
  tone: string
  today: string
  items: OverviewLink[]
  empty: string
  href: string
  pending: boolean
  failed: boolean
}

function OverviewGroup({ title, icon: Icon, tone, today, items, empty, href, pending, failed }: GroupProps) {
  const [expanded, setExpanded] = useState(false)
  const tomorrow = addCivilDays(today, 1)
  return <section aria-label={title} className="min-w-0 rounded-2xl border bg-card px-4 sm:px-5">
    <h2 className="border-b">
      <a href={href} className="flex min-h-14 items-center gap-2 font-semibold hover:text-primary">
        <Icon className={'size-5 ' + tone} aria-hidden="true" />{title}
        <ChevronRight className="ml-auto size-5 text-muted-foreground" aria-hidden="true" />
      </a>
    </h2>
    {!items.length && <p className="py-5 text-sm text-muted-foreground">{pending ? '載入中…' : failed ? '資料尚未完整載入。' : empty}</p>}
    <ul className="divide-y">
      {(expanded ? items : items.slice(0, 4)).map(item => {
        const overdue = item.category === '家務' && item.date < today
        const days = (Date.parse(item.date) - Date.parse(today)) / 86_400_000
        const when = item.date < today && !overdue ? '進行中' : item.date === today ? '今天'
          : item.date === tomorrow ? '明天' : item.date.slice(5).replace('-', '/')
        const label = overdue ? `逾期 ${-days} 天` : item.category === '拜拜' && days > 1 ? `拜拜 · 還有 ${days} 天` : item.category
        return <li key={item.category + item.id + item.date}>
          <a href={item.href} className="flex min-h-14 items-center gap-2 py-2 hover:text-primary sm:gap-3">
            <time dateTime={item.date} className={'w-12 shrink-0 text-center text-sm font-semibold tabular-nums ' +
              (overdue ? 'text-destructive' : item.date === today ? 'text-primary' : '')}>
              {when}{item.time && <span className="block">{item.time}</span>}
            </time>
            <span className="min-w-0 flex-1 wrap-anywhere">{item.title}</span>
            <span className={'max-w-[38%] text-right text-sm ' + (overdue ? 'font-medium text-destructive' : 'text-muted-foreground')}>{label}</span>
          </a>
        </li>
      })}
    </ul>
    {items.length > 4 && <button type="button" className="min-h-11 w-full border-t text-sm font-semibold text-primary" aria-expanded={expanded}
      onClick={() => setExpanded(!expanded)}>{expanded ? '收合' : '再看 ' + (items.length - 4) + ' 筆'}</button>}
  </section>
}

export default function FamilyHome() {
  const { today, sources, current, week, later, worship, worshipInWeek } = useFamilyOverview()
  const admin = useAuthStore(state => state.isAdmin)
  const failures = Object.entries(sources).filter(([, query]) => query.isError)
  const pending = Object.values(sources).some(query => query.isPending)
  const laterSources = [sources.活動, sources.行程, sources.生日]
  const locations = new Map(sources.家務.isError ? [] : sources.家務.data?.items.map(note => [note.id, note.location]))
  return <div className="mx-auto max-w-5xl space-y-4">
    <Today date={today} />
    <DirectorySearch locations={locations} />
    {failures.length > 0 && <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-destructive px-3 text-sm">
      <span>未能更新{failures.map(([name]) => name).join('、')}，部分資料可能不完整。</span>
      <button type="button" className="min-h-11 px-2 font-semibold underline" onClick={() => failures.forEach(([, query]) => void query.refetch())}>重試</button>
    </div>}
    <div className="grid items-start gap-4 md:grid-cols-2">
      <OverviewGroup title="今天與待辦" href={'/calendar#' + today} icon={ClipboardCheck} tone="text-amber-700 dark:text-amber-300"
        today={today} items={current} pending={pending} failed={failures.length > 0} empty="今天沒有安排，也沒有逾期家務。" />
      <OverviewGroup title="接下來 7 天" href={'/calendar#' + addCivilDays(today, 1)} icon={CalendarDays} tone="text-primary"
        today={today} items={week} pending={pending} failed={failures.length > 0} empty="明天起的 7 天內沒有安排。" />
      {!worshipInWeek && <OverviewGroup title="下一次拜拜" href="/calendar#worship" icon={Flower2} tone="text-rose-700 dark:text-rose-300"
        today={today} items={worship} pending={sources.拜拜.isPending} failed={sources.拜拜.isError} empty="到明年底都沒有符合規則的日期。" />}
      <OverviewGroup title="之後的安排" href={'/calendar#' + (later[0]?.date ?? addCivilDays(today, 8))} icon={CalendarRange} tone="text-teal-700 dark:text-teal-300"
        today={today} items={later} pending={laterSources.some(query => query.isPending)} failed={laterSources.some(query => query.isError)}
        empty={addCivilDays(today, 8).slice(5).replace('-', '/') + ' 至 ' + addCivilDays(today, 29).slice(5).replace('-', '/') + ' 沒有活動、行程或生日。'} />
    </div>
    <ReminderSettings />
    {admin && <>
      <Link href="/storage" className="flex min-h-14 items-center gap-2 rounded-xl border bg-card px-4 font-medium hover:text-primary">
        <HardDrive className="size-5 text-primary" aria-hidden="true" />儲存與備份
        <ChevronRight className="ml-auto size-5 text-muted-foreground" aria-hidden="true" />
      </Link>
      <FamilyExport />
    </>}
  </div>
}
