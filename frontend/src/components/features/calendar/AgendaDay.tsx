import { Badge } from '@/components/ui/badge'
import type { AgendaItem } from '@/lib/hosted/agenda-contract'

export default function AgendaDay({ date, items }: { date: string; items: AgendaItem[] }) {
  return (
    <section aria-labelledby="calendar-agenda-date" className="mt-4 space-y-3 border-t border-border pt-4">
      <h2 id="calendar-agenda-date" className="font-semibold">{date} 的行程與家務</h2>
      {items.length === 0 ? <p className="text-sm text-muted-foreground">當天沒有行程或到期備忘。</p> : (
        <ul className="space-y-2">
          {items.map((item) => (
            <li className="flex items-start gap-2" key={`${item.kind}:${item.id}`}>
              <Badge variant="secondary" className="shrink-0">{item.kind === 'itinerary' ? '行程' : '家務到期'}</Badge>
              <div className="min-w-0 break-words text-sm">
                <p>{item.title}</p>
                {item.start !== item.end ? <p className="text-muted-foreground">{item.start} ～ {item.end}</p> : null}
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
