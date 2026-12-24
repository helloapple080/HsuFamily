import { useState } from 'react'
import { ChevronRight, Download, Search, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useFamilyExport, useFamilySearch } from '@/hooks/useFamilyDirectory'
import { resultHref } from '@/lib/hosted/directory'
import { areas } from '@/lib/hosted/directory-contract'

export function DirectorySearch({ locations }: { locations: ReadonlyMap<string, string> }) {
  const [text, setText] = useState('')
  const [term, setTerm] = useState('')
  const search = useFamilySearch(term)
  const results = search.data?.pages.flatMap(page => page.items) ?? []
  const clear = () => { setText(''); setTerm('') }
  return <section className="rounded-2xl border bg-card text-card-foreground">
    <form role="search" onSubmit={e => {
      e.preventDefault()
      if (!text.trim()) return clear()
      if (text.trim() === term) void search.refetch()
      else setTerm(text.trim())
    }} className="flex min-w-0 items-center gap-1 p-1.5">
      <Search className="ml-2 size-5 shrink-0 text-muted-foreground" aria-hidden="true" />
      <input name="term" aria-label="搜尋家庭資料" type="search" autoComplete="off" placeholder="找備忘、家人或行程…" maxLength={80}
        value={text} onChange={e => { setText(e.target.value); if (e.target.value.trim() !== term) setTerm('') }}
        className="min-h-11 min-w-0 flex-1 rounded-lg bg-transparent px-2 text-base focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-search-cancel-button]:hidden" />
      {text && <button type="button" aria-label="清除搜尋" onClick={clear} className="grid size-11 shrink-0 place-items-center rounded-lg hover:bg-muted"><X className="size-5" aria-hidden="true" /></button>}
      <Button className="min-h-11 rounded-xl px-4" type="submit" disabled={search.isFetching}>搜尋</Button>
    </form>
    {term && <div className="border-t px-4 py-2" aria-live="polite">
      {search.isError ? <p role="alert">無法搜尋，請重新按搜尋。</p> : search.isPending ? '搜尋中…' :
        !results.length ? <p className="py-3">沒有符合的資料，試試較短的關鍵字。</p> : <>
          <ul className="max-h-[45dvh] divide-y overflow-y-auto overscroll-contain">
            {results.map(({ kind, id, title }) => <li key={kind + id}>
              <a href={resultHref({ kind, id, title })} className="flex min-h-12 items-center gap-3 py-2 hover:text-primary">
                <span className="shrink-0 text-sm text-muted-foreground">{areas[kind]}</span>
                <span className="min-w-0 flex-1 wrap-anywhere">
                  {title}
                  {kind === 'household' && locations.get(id) && (
                    <span className="block text-sm text-muted-foreground">{locations.get(id)}</span>
                  )}
                </span>
                <ChevronRight className="size-4 shrink-0" aria-hidden="true" />
              </a>
            </li>)}
          </ul>
          {search.hasNextPage && <Button variant="outline" className="min-h-11 w-full" disabled={search.isFetching}
            onClick={() => void search.fetchNextPage()}>{search.isFetching ? '載入中…' : '更多結果'}</Button>}
        </>}
    </div>}
  </section>
}

export function FamilyExport() {
  const job = useFamilyExport()
  return <details className="rounded-xl border bg-card px-4">
    <summary className="cursor-pointer py-4 font-medium">匯出家庭資料</summary>
    <p className="text-sm leading-relaxed text-muted-foreground">僅限管理員。檔案包含私人資料，請避開共用裝置、妥善加密保存。匯出時請暫停編輯；不含登入帳號或照片原檔，不能取代完整資料庫備份。</p>
    <div className="my-3 flex flex-wrap gap-2">
      {(['json', 'csv'] as const).map(format => <Button key={format} variant="outline" className="min-h-11 flex-1" disabled={job.isPending}
        onClick={() => { if (window.confirm('將家庭資料下載到這台裝置？請確認裝置為私人使用。')) job.mutate(format) }}>
        <Download aria-hidden="true" />{format === 'json' ? '資料副本 JSON' : '試算表 CSV'}</Button>)}
    </div>
    <p role="status" className="mb-3 text-sm">{job.isPending ? '整理中，請留在本頁…' : job.isError
      ? job.error instanceof RangeError ? '資料量較多，請使用維運手冊的備份方式。' : '匯出失敗，請確認權限與連線再試。'
      : job.isSuccess ? '已產生 ' + job.data + ' 筆資料，請確認裝置的下載項目。' : ''}</p>
  </details>
}
