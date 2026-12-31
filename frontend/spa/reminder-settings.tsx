import { useState } from 'react'
import { Mail } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useReminders } from '@/hooks/useReminders'
import { reminderCategories, type Preferences, type Subscription } from '@/lib/hosted/reminders'
import { useAuthStore } from '@/stores/authStore'

const labels = {
  household: '家務｜到期當天、逾期每週一次',
  events: '活動｜前 1 天',
  itineraries: '行程｜出發前 7 天、1 天',
  worship: '拜拜｜前 3 天、1 天',
  birthdays: '生日｜前 7 天、1 天',
}

function Options({ id }: { id: string }) {
  const { settings, save } = useReminders(id)
  const [draft, setDraft] = useState<Subscription>()
  const current = settings.data
  if (settings.isError) return <Button variant="outline" onClick={() => void settings.refetch()}>無法讀取提醒，點此重試</Button>
  if (!current) return <p role="status">讀取中…</p>
  const { categories, leadDays, version } = draft ?? current
  function change(next: Preferences) {
    save.reset()
    setDraft({ ...next, version })
  }
  return <form className="space-y-3 pb-2 text-sm" onSubmit={event => {
    event.preventDefault()
    if (draft) save.mutate(draft, { onSettled: () => setDraft(undefined) })
  }}>
    <p className="text-muted-foreground">台灣時間早上，有符合的項目才寄到你的登入信箱。每天至多一封，只列類別、件數和入口連結。取消全部並儲存即退訂。</p>
    <fieldset className="divide-y" disabled={save.isPending}>
      <legend className="sr-only">想收到哪些提醒？</legend>
      {reminderCategories.map(key => <div key={key}>
        <label className="flex min-h-12 cursor-pointer items-center gap-3 py-2">
          <input className="size-5 shrink-0 accent-primary" type="checkbox" checked={categories.includes(key)}
            onChange={e => change({ leadDays, categories: e.target.checked ? [...categories, key] : categories.filter(k => k !== key) })} />
          {labels[key]}
        </label>
        {key === 'household' && categories.includes(key) && <label className="mb-3 ml-8 flex flex-wrap items-center gap-2">
          另提前
          <select className="min-h-11 rounded-lg border bg-background px-3 text-base" value={leadDays}
            onChange={e => change({ categories, leadDays: Number(e.target.value) })}>
            {Array.from({ length: 31 }, (_, n) => <option value={n} key={n}>{n ? n + ' 天' : '不提前'}</option>)}
          </select>
        </label>}
      </div>)}
    </fieldset>
    <div className="flex flex-wrap items-center gap-3">
      <Button type="submit" className="min-h-11" disabled={!draft || save.isPending}>儲存提醒</Button>
      <Button type="button" variant="ghost" className="min-h-11" disabled={save.isPending || !categories.length}
        onClick={() => change({ categories: [], leadDays })}>取消全部</Button>
    </div>
    {save.isError && <p role="alert">未能確認儲存，請核對最新設定再試。</p>}
    {!draft && !save.isError && <p role="status">{save.isSuccess ? '已儲存。' : ''}{current.categories.length ? '已選 ' + current.categories.length + ' 類提醒' : '目前不寄信'}</p>}
  </form>
}

export function ReminderSettings() {
  const [open, setOpen] = useState(false)
  const user = useAuthStore(s => s.user)
  if (!user?.remindersEnabled) return null
  return <section className="rounded-xl border bg-card px-4 py-1">
    <button type="button" className="flex min-h-12 w-full items-center gap-2 font-semibold" onClick={() => setOpen(!open)} aria-expanded={open}>
      <Mail aria-hidden="true" className="size-5" />我的 Email 提醒
      <span className="ml-auto text-sm font-normal text-primary" aria-hidden="true">{open ? '收合' : '設定'}</span>
    </button>
    {open && <Options id={user.id} key={user.id} />}
  </section>
}
