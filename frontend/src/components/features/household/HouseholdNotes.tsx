'use client'

import { isAxiosError } from 'axios'
import { MapPin, Plus } from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type CSSProperties, type FormEvent } from 'react'
import { toast } from 'sonner'
import { z } from 'zod'
import { CalendarDownload } from '@/components/common/CalendarDownload'
import ConfirmDialog from '@/components/common/ConfirmDialog'
import { DriveText } from '@/components/common/DriveText'
import ErrorState from '@/components/common/ErrorState'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { useHouseholdNotes } from '@/hooks/useHouseholdNotes'
import { addCivilDays, taipeiToday } from '@/lib/hosted/civil-date'
import {
  householdCategories, householdCategory, householdFieldLimits, householdInput, householdLimit,
  planCompletion, repeatInterval, repeatIntervals, type HouseholdInput, type HouseholdNote,
} from '@/lib/hosted/household-contract'
import { isVersionConflict, versionConflictMessage } from '@/lib/recordVersion'
import { useAuthStore } from '@/stores/authStore'
import PrivatePhotos from '@/components/features/media/PrivatePhotos'
import type { ApiResponse } from '@/types/api'
import { CompleteNote } from './CompleteNote'

const categories = Object.entries(householdCategories).map(([value, label]) => <option key={value} value={value}>{label}</option>)
const selectStyle = 'min-h-11 w-full rounded-lg border border-input bg-card px-3 text-base sm:text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring'
const clean = (text: string) => text.normalize('NFKC').trim().toLowerCase()
const newNote: HouseholdInput = { category: 'water', title: '', location: '', details: '' }
const fieldStyle = 'min-h-11 min-w-0 text-base sm:text-sm'
const dateRange = { min: '1901-01-01', max: '2100-12-31' }
const intervalText = (months: number) => months === 1 ? '每月' : months === 12 ? '每年' : `每 ${months} 個月`
const pageSize = 10
const noteId = z.uuid()
function linkedId() {
  return noteId.safeParse(window.location.hash.slice(1)).data?.toLowerCase()
}

function NoteEditor({ note, supportsDates, supportsMaintenance, pending, onCancel, onSave }: {
  note: HouseholdNote | null
  supportsDates: boolean
  supportsMaintenance: boolean
  pending: boolean
  onCancel: () => void
  onSave: (input: HouseholdInput) => Promise<void>
}) {
  const [draft, setDraft] = useState<HouseholdInput>(() => ({
    ...(note ? { category: note.category, title: note.title, location: note.location, details: note.details } : newNote),
    ...(supportsDates ? { completedOn: note?.completedOn ?? null, dueOn: note?.dueOn ?? null } : {}),
    ...(supportsMaintenance ? { repeatMonths: note?.repeatMonths ?? null } : {}),
  }))
  const [error, setError] = useState('')
  const [conflict, setConflict] = useState(false)
  const [showDates] = useState(supportsDates)
  const titleHeading = useRef<HTMLHeadingElement>(null)
  const dueField = useRef<HTMLInputElement>(null)
  const [keyboard, setKeyboard] = useState<CSSProperties>()

  useEffect(() => {
    const viewport = window.visualViewport
    if (!viewport) return
    // Safari 的鍵盤可能只縮小可視視窗，固定定位仍以原版面為準。
    function syncViewport() {
      if (!viewport) return
      const layoutHeight = document.documentElement.clientHeight
      setKeyboard(viewport.scale === 1 && layoutHeight - viewport.height > 1 ? {
        '--note-visible-height': `${viewport.height}px`,
        '--note-visible-bottom': `${Math.max(0, layoutHeight - viewport.height - viewport.offsetTop)}px`,
        '--note-visible-center': `${viewport.offsetTop + viewport.height / 2}px`,
      } as CSSProperties : undefined)
    }
    syncViewport()
    viewport.addEventListener('resize', syncViewport)
    viewport.addEventListener('scroll', syncViewport)
    return () => {
      viewport.removeEventListener('resize', syncViewport)
      viewport.removeEventListener('scroll', syncViewport)
    }
  }, [])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pending || conflict) return
    if ((showDates && !supportsDates) || (draft.repeatMonths !== undefined && !supportsMaintenance)) {
      setError('目前無法儲存日期或週期，已保留草稿。請稍後再試。')
      return
    }
    const parsed = householdInput.safeParse(draft)
    if (!parsed.success) {
      const dateError = parsed.error.issues.find(({ path }) => path[0] === 'dueOn' || path[0] === 'completedOn')
      setError(dateError ? '請確認日期有效，且下次到期日不早於上次處理日。' : '請填寫標題與說明，並檢查欄位的格式與字數。')
      if (dateError) dueField.current?.focus()
      return
    }
    setError('')
    try {
      await onSave(parsed.data)
    } catch (problem) {
      if (isVersionConflict(problem)) {
        setError(versionConflictMessage)
        setConflict(true)
      } else if (isAxiosError<ApiResponse<null>>(problem) && problem.response?.data?.errors?.includes('HOUSEHOLD_LIMIT')) {
        setError(`已達 ${householdLimit} 筆上限。請先保留草稿並備份，再整理舊資料。`)
      } else {
        setError('無法確認儲存結果，已保留你輸入的內容。請先在另一分頁核對資料，再決定是否重試。')
      }
    }
  }

  return <Dialog open disablePointerDismissal onOpenChange={(open) => { if (!open && !pending) onCancel() }}>
    <DialogContent initialFocus={titleHeading} finalFocus={false} showCloseButton={false} style={keyboard}
      className="top-auto right-0 bottom-[var(--note-visible-bottom,0px)] left-0 flex max-h-[calc(var(--note-visible-height,100dvh)-0.75rem-env(safe-area-inset-top))] max-w-none translate-x-0 translate-y-0 flex-col gap-0 overflow-hidden rounded-t-2xl rounded-b-none p-0 motion-reduce:animate-none sm:top-[var(--note-visible-center,50%)] sm:right-auto sm:bottom-auto sm:left-1/2 sm:max-h-[calc(var(--note-visible-height,100dvh)-2rem)] sm:max-w-lg sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-xl">
    <div className="shrink-0 space-y-1 border-b border-border px-4 py-3 sm:px-6 sm:py-4">
      <DialogTitle ref={titleHeading} tabIndex={-1} className="text-lg font-semibold">{note ? '編輯備忘' : '新增備忘'}</DialogTitle>
      <DialogDescription>留給家人查找的位置、做法或保養日期。</DialogDescription>
    </div>
    <form onSubmit={submit} className="flex min-h-0 flex-col">
    {/* 由外層捲動；小螢幕上 fieldset 可能裁掉底部欄位卻無法捲動。 */}
    <div className="min-h-0 overflow-y-auto overscroll-contain">
    <fieldset disabled={pending} className="grid min-w-0 gap-4 px-4 py-4 sm:grid-cols-2 sm:px-6">
      <div className="grid gap-2 sm:col-span-2">
        <Label htmlFor="note-title">標題</Label>
        <Input autoComplete="off" className={fieldStyle} id="note-title" name="title" required maxLength={householdFieldLimits.title} value={draft.title}
          onChange={(event) => setDraft({ ...draft, title: event.target.value })} />
      </div>
      <div className="grid gap-2">
        <Label htmlFor="note-category">分類</Label>
        <select id="note-category" name="category" className={selectStyle} value={draft.category} onChange={(event) => setDraft({ ...draft, category: householdCategory.parse(event.target.value) })}>{categories}</select>
      </div>
      <div className="grid gap-2">
        <Label htmlFor="note-location">位置（選填）</Label>
        <Input autoComplete="off" className={fieldStyle} id="note-location" name="location" maxLength={householdFieldLimits.location} value={draft.location}
          onChange={(event) => setDraft({ ...draft, location: event.target.value })} />
      </div>
      <div className="grid gap-2 sm:col-span-2">
        <Label htmlFor="note-details">說明</Label>
        <Textarea className="min-h-24 text-base sm:text-sm" id="note-details" name="details" autoComplete="off" required maxLength={householdFieldLimits.details} aria-describedby="note-privacy" value={draft.details}
          onChange={(event) => setDraft({ ...draft, details: event.target.value })} />
        <p id="note-privacy" className="text-sm leading-relaxed text-muted-foreground">可貼上 Google 雲端硬碟相片連結。請設為「受限制」，只分享給指定家人。請勿填寫密碼或驗證碼。</p>
      </div>
      {showDates && <div className="grid min-w-0 gap-3 border-t border-border pt-3 sm:col-span-2 sm:grid-cols-2">
        <p className="text-sm text-muted-foreground sm:col-span-2">日期選填，只在站內顯示，不會發通知。</p>
        <div className="grid min-w-0 gap-2">
          <Label htmlFor="note-completed">上次處理日</Label>
          <Input {...dateRange} className={fieldStyle} id="note-completed" name="completedOn" type="date" value={draft.completedOn ?? ''} onChange={(event) => setDraft({ ...draft, completedOn: event.target.value || null })} />
        </div>
        <div className="grid min-w-0 gap-2">
          <Label htmlFor="note-due">下次到期日</Label>
          <Input {...dateRange} ref={dueField} className={fieldStyle} id="note-due" name="dueOn" type="date" value={draft.dueOn ?? ''} onChange={(event) => setDraft({ ...draft, dueOn: event.target.value || null })} />
        </div>
        {draft.repeatMonths !== undefined && <div className="grid min-w-0 gap-2 sm:col-span-2">
          <Label htmlFor="note-repeat">保養週期</Label>
          <select id="note-repeat" className={selectStyle} value={draft.repeatMonths ?? ''} aria-describedby="repeat-hint"
            onChange={({ target }) => setDraft({ ...draft, repeatMonths: repeatInterval.parse(target.value ? Number(target.value) : null) })}>
            <option value="">不重複</option>
            {repeatIntervals.map((months) => <option key={months} value={months}>{intervalText(months)}</option>)}
          </select>
          <p id="repeat-hint" className="text-sm text-muted-foreground">確認完成後，從當天起算下次到期日。該月沒有同一天時，改用月底。編輯日期不會改寫處理紀錄。</p>
        </div>}
      </div>}
    </fieldset>
    </div>
    <div className="shrink-0 space-y-2 border-t border-border bg-popover px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-6">
      {error && <p className="text-sm text-destructive" role="alert">{error}</p>}
      <div className="grid grid-cols-2 gap-2 sm:flex sm:justify-end">
        <Button type="button" variant="outline" className="min-h-11" disabled={pending} onClick={onCancel}>取消</Button>
        <Button type="submit" className="min-h-11" disabled={pending || conflict}>{pending ? '儲存中…' : '儲存'}</Button>
      </div>
    </div>
    </form>
    </DialogContent>
  </Dialog>
}

export default function HouseholdNotes() {
  const isAdmin = useAuthStore((state) => state.isAdmin)
  const { notes, save, remove, complete } = useHouseholdNotes()
  const supportsMaintenance = notes.data?.supportsMaintenance === true
  const [confirmation, setConfirmation] = useState<{ note: HouseholdNote; today: string }>()
  const [keyword, setKeyword] = useState('')
  const [category, setCategory] = useState('')
  const [status, setStatus] = useState('')
  const [page, setPage] = useState(0)
  const [selected, setSelected] = useState(linkedId)
  const summary = useRef<HTMLDivElement>(null)
  // 固定開啟時的版本，不會因背景重新讀取而覆蓋另一人的變更。
  const [editor, setEditor] = useState<HouseholdNote | null | undefined>()
  const heading = useRef<HTMLHeadingElement>(null)
  const focusAfterClosing = useRef<string | null>(null)
  const term = clean(keyword)
  const today = taipeiToday()
  const week = addCivilDays(today, 7)
  const visible = useMemo(() => (notes.data?.items ?? []).filter((note) => {
    if (category && note.category !== category) return false
    if (status === 'overdue' && (!note.dueOn || note.dueOn >= today)) return false
    if (status === 'week' && (!note.dueOn || note.dueOn < today || note.dueOn > week)) return false
    if (status === 'repeat' && !note.repeatMonths) return false
    if (status === 'undated' && note.dueOn) return false
    return !term || [householdCategories[note.category], note.title, note.location, note.details].some((value) => clean(value).includes(term))
  }).sort((a, b) => (a.dueOn ?? '9999-12-31').localeCompare(b.dueOn ?? '9999-12-31')), [notes.data, category, status, today, week, term])
  const pages = Math.ceil(visible.length / pageSize)
  const index = selected ? visible.findIndex(({ id }) => id === selected) : -1
  const current = index >= 0 ? Math.floor(index / pageSize) : Math.max(0, Math.min(page, pages - 1))
  const items = visible.slice(current * pageSize, (current + 1) * pageSize)
  const full = notes.data?.items.length === householdLimit

  useEffect(() => {
    function followLink() {
      setSelected(linkedId())
      setKeyword('')
      setCategory('')
      setStatus('')
      setPage(0)
    }
    window.addEventListener('hashchange', followLink)
    window.addEventListener('portal:navigate', followLink)
    return () => {
      window.removeEventListener('hashchange', followLink)
      window.removeEventListener('portal:navigate', followLink)
    }
  }, [])

  useEffect(() => {
    if (!selected || index < 0) return
    const target = document.getElementById(selected)
    target?.focus({ preventScroll: true })
    target?.scrollIntoView?.({ block: 'start' })
  }, [index, selected])

  function changePage(nextPage = 0) {
    if (linkedId()) window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search)
    setPage(nextPage)
    setSelected(undefined)
  }

  function turnPage(nextPage: number) {
    changePage(nextPage)
    summary.current?.focus({ preventScroll: true })
    summary.current?.scrollIntoView?.({ block: 'start' })
  }

  useEffect(() => {
    if (editor === undefined && focusAfterClosing.current) {
      const target = document.getElementById(focusAfterClosing.current) ?? heading.current
      target?.focus()
      focusAfterClosing.current = null
    }
  }, [editor])

  function closeEditor(returnToEditorTrigger = false) {
    if (returnToEditorTrigger) focusAfterClosing.current = editor ? `note-edit-${editor.id}` : 'note-create'
    else focusAfterClosing.current = 'household-heading'
    setEditor(undefined)
  }

  async function saveNote(input: HouseholdInput) {
    const id = await save.mutateAsync({ input, target: editor ?? undefined })
    changePage()
    setSelected(id)
    setKeyword('')
    setCategory('')
    setStatus('')
    closeEditor()
    toast.success('備忘已儲存')
  }

  return <section className="mx-auto max-w-3xl space-y-5" aria-labelledby="household-heading">
    <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div className="space-y-1">
        <h1 id="household-heading" ref={heading} tabIndex={-1} className="text-2xl font-bold tracking-tight sm:text-3xl">家用備忘</h1>
        <p className="text-sm leading-relaxed text-muted-foreground">查找供水開關、店務資料與家中設備的使用資訊。</p>
      </div>
      {isAdmin && <Button id="note-create" type="button" className="min-h-11 w-full sm:w-auto" disabled={!notes.isSuccess || full} onClick={() => setEditor(null)}>
        <Plus aria-hidden="true" /> 新增備忘
      </Button>}
    </header>
    {isAdmin && editor !== undefined && <NoteEditor key={editor?.id ?? 'new'} note={editor} supportsDates={notes.data?.supportsDates === true}
      supportsMaintenance={supportsMaintenance} pending={save.isPending} onCancel={() => closeEditor(true)} onSave={saveNote} />}
    {isAdmin && confirmation && <CompleteNote {...confirmation} pending={complete.isPending} onCancel={() => setConfirmation(undefined)}
      onConfirm={async () => {
        const { id, version } = confirmation.note
        await complete.mutateAsync({ id, version, completedOn: confirmation.today })
        setConfirmation(undefined)
        toast.success('已登記完成')
      }} />}
    {notes.isPending ? <p role="status" className="py-8 text-sm text-muted-foreground">正在載入家用備忘…</p>
      : notes.isError ? <ErrorState title="無法載入家用備忘" description="請確認仍在私人入口並重試。" onRetry={() => void notes.refetch()} />
      : notes.data.items.length === 0 ? <div className="space-y-2 rounded-xl border border-border bg-card p-5 sm:p-7">
        <h2 className="text-base font-semibold">還沒有家用備忘</h2>
        <p className="text-sm leading-relaxed text-muted-foreground">{isAdmin ? '可以先寫下設備的位置，以及家人在操作前需要知道的事。' : '管理員新增後，備忘會出現在這裡。'}</p>
      </div> : <>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-[minmax(0,1fr)_8rem_10rem]">
          <div className="col-span-2 grid min-w-0 gap-2 sm:col-span-1">
            <Label htmlFor="household-search">搜尋備忘</Label>
            <Input id="household-search" name="keyword" type="search" autoComplete="off" className="min-h-11 text-base sm:text-sm" maxLength={120} placeholder="例如：三樓、濾芯…" value={keyword} onChange={(event) => { changePage(); setKeyword(event.target.value) }} />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="household-filter">篩選分類</Label>
            <select id="household-filter" className={selectStyle} value={category} onChange={(event) => { changePage(); setCategory(event.target.value) }}>
              <option value="">全部分類</option>{categories}
            </select>
          </div>
          <div className="grid min-w-0 gap-2">
            <Label htmlFor="household-status">篩選狀態</Label>
            <select id="household-status" className={selectStyle} value={status} onChange={(event) => { changePage(); setStatus(event.target.value) }}>
              <option value="">全部狀態</option>
              <option value="overdue">已逾期</option>
              <option value="week">今天起 7 天內</option>
              {supportsMaintenance && <option value="repeat">定期保養</option>}
              <option value="undated">未設到期日</option>
            </select>
          </div>
        </div>
        <div ref={summary} tabIndex={-1} className="flex scroll-mt-[calc(4rem+env(safe-area-inset-top))] flex-wrap items-center justify-between gap-2 text-sm text-muted-foreground md:scroll-mt-4">
          <p role="status">{visible.length} 筆備忘{isAdmin && ` · 尚可新增 ${householdLimit - notes.data.items.length} 筆`}</p>
          {pages > 1 && <div><select aria-label="前往備忘頁次" className={selectStyle} value={current} onChange={(event) => turnPage(Number(event.target.value))}>
            {Array.from({ length: pages }, (_, n) => <option value={n} key={n}>第 {n + 1} / {pages} 頁</option>)}
          </select></div>}
        </div>
        {full && isAdmin && <p className="text-sm text-muted-foreground">已達 {householdLimit} 筆上限。請先備份，再整理不需要的備忘。</p>}
        {selected && index < 0 && <p role="status">找不到指定的備忘，可能已被刪除。</p>}
        {visible.length === 0 ? <div className="space-y-1 py-4">
          <h2 className="font-semibold">找不到符合的備忘</h2>
          <p className="text-sm text-muted-foreground">試試其他關鍵字，或調整分類與狀態。</p>
        </div> : <ul aria-label="家用備忘清單" className="divide-y divide-border rounded-xl border border-border bg-card">
          {items.map((note) => {
            const plan = isAdmin && supportsMaintenance && (note.dueOn || note.repeatMonths) ? planCompletion(note, today) : null
            return <li key={note.id} id={note.id} tabIndex={-1} aria-current={selected === note.id || undefined}
              className="min-w-0 scroll-mt-[calc(4rem+env(safe-area-inset-top))] space-y-3 p-4 aria-current:bg-primary/5 aria-current:ring-2 aria-current:ring-primary aria-current:ring-inset sm:p-5 md:scroll-mt-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0 space-y-2">
                <Badge variant="secondary">{householdCategories[note.category]}</Badge>
                <h2 className="text-base font-semibold wrap-anywhere">{note.title}</h2>
              </div>
              {isAdmin && <div className="flex flex-wrap gap-1">
                <Button id={`note-edit-${note.id}`} variant="outline" className="min-h-11" aria-label={`編輯 ${note.title}`} onClick={() => setEditor(note)}>編輯</Button>
                <ConfirmDialog title="刪除這筆備忘？" description={`「${note.title}」${note.completionHistory.length ? `連同 ${note.completionHistory.length} 筆處理紀錄` : ''}刪除後無法從入口網復原。`} recordVersion={note.version}
                  trigger={<Button variant="ghost" className="min-h-11 text-destructive" aria-label={`刪除 ${note.title}`}>刪除</Button>}
                  onConfirm={async (version) => {
                    if (version === undefined) throw new Error('缺少備忘版本')
                    await remove.mutateAsync({ id: note.id, version })
                    if (selected === note.id) changePage(current)
                    heading.current?.focus()
                    toast.success('備忘已刪除')
                  }} />
              </div>}
            </div>
            {note.location && <p className="flex items-start gap-2 text-sm text-muted-foreground"><MapPin aria-hidden="true" className="mt-0.5 size-4 shrink-0" /><span className="min-w-0 wrap-anywhere">{note.location}</span></p>}
            <p className="text-base leading-relaxed sm:text-sm"><DriveText text={note.details} /></p>
            <PrivatePhotos kind="household" id={note.id} title={note.title} />
            {(note.completedOn || note.dueOn || note.repeatMonths) && <dl className="flex flex-wrap gap-x-6 gap-y-2 border-t border-border pt-3 text-sm tabular-nums">
              {note.repeatMonths && <div><dt className="text-muted-foreground">保養週期</dt><dd>{intervalText(note.repeatMonths)}</dd></div>}
              {note.completedOn && <div><dt className="text-muted-foreground">上次處理</dt><dd><time dateTime={note.completedOn}>{note.completedOn}</time></dd></div>}
              {note.dueOn && <div><dt className="text-muted-foreground">下次到期</dt><dd className="flex flex-wrap items-center gap-2">
                <time dateTime={note.dueOn}>{note.dueOn}</time>
                {note.dueOn < today ? <Badge variant="destructive">已逾期</Badge> : note.dueOn === today ? <Badge>今天到期</Badge> : note.dueOn <= week ? <Badge variant="secondary">7 天內到期</Badge> : null}
              </dd></div>}
            </dl>}
            {note.completionHistory.length > 0 && <details className="text-sm">
              <summary className="min-h-11 cursor-pointer py-3 font-medium text-primary">處理紀錄（{note.completionHistory.length} 次）</summary>
              <ol className="grid max-h-48 grid-cols-2 gap-2 overflow-y-auto tabular-nums sm:grid-cols-4">
                {note.completionHistory.slice().reverse().map((date) => <li key={date}><time dateTime={date}>{date}</time></li>)}
              </ol>
            </details>}
            {(note.dueOn || plan) && <div className="flex flex-wrap items-center gap-3">
              {plan && (plan.ok ? <Button aria-label={`完成 ${note.title}`} className="min-h-11" onClick={() => setConfirmation({ note, today })}>完成</Button>
                : <p className="text-sm text-muted-foreground">{plan.message}</p>)}
              {note.dueOn && <CalendarDownload title={note.title} start={note.dueOn} />}
            </div>}
          </li>})}
        </ul>}
        {pages > 1 && <nav aria-label="備忘分頁" className="flex flex-wrap items-center justify-between gap-2 text-sm">
          <Button className="min-h-11" variant="outline" disabled={!current} onClick={() => turnPage(current - 1)}>上一頁</Button>
          <span>第 {current + 1} / {pages} 頁</span>
          <Button className="min-h-11" variant="outline" disabled={current === pages - 1} onClick={() => turnPage(current + 1)}>下一頁</Button>
        </nav>}
      </>}
  </section>
}
