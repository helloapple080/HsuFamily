'use client'

import { useState } from 'react'
import { MapPinned, Pencil, Plus, Search, Trash2, Users } from 'lucide-react'
import AdminOnly from '@/components/common/AdminOnly'
import ConfirmDialog from '@/components/common/ConfirmDialog'
import { ItineraryDialog } from '@/components/features/itineraries/ItineraryDialog'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Skeleton } from '@/components/ui/skeleton'
import { useDeleteItinerary, useItineraries, type ItineraryDates } from '@/hooks/useItineraries'
import { isCloudflarePortal, isHostedMode } from '@/lib/hosted/mode'
import PrivatePhotos from '@/components/features/media/PrivatePhotos'

export default function ItinerariesPage() {
  const [searchQuery, setSearchQuery] = useState('')
  const [fromDay, setFromDay] = useState('')
  const [toDay, setToDay] = useState('')
  const [filters, setFilters] = useState<ItineraryDates & { query?: string }>({})
  const [filterError, setFilterError] = useState(false)
  const deleteMutation = useDeleteItinerary()
  const { data, fetchNextPage, hasNextPage, isFetching, isFetchingNextPage, status, refetch } = useItineraries(filters.query, filters)

  return (
    <div className="space-y-6">
      <header className="flex flex-col items-start justify-between gap-4 lg:flex-row lg:items-center">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight">
            <MapPinned aria-hidden="true" className="size-6" />
            歷年行程
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">查找家族的行程與回憶，可搜尋標題、地點、描述或標籤。</p>
        </div>
        <AdminOnly>
          <ItineraryDialog>
            <Button className="h-11 gap-2 whitespace-nowrap glass-button"><Plus aria-hidden="true" />新增行程</Button>
          </ItineraryDialog>
        </AdminOnly>
      </header>
      <form role="search" aria-label="歷年行程篩選" className="space-y-3" onSubmit={(event) => {
        event.preventDefault()
        const reversed = Boolean(fromDay && toDay && fromDay > toDay)
        setFilterError(reversed)
        if (!reversed) setFilters({ query: searchQuery.trim(), from: fromDay || undefined, to: toDay || undefined })
      }}>
        <div className="grid items-end gap-3 sm:grid-cols-2 lg:grid-cols-[minmax(0,1fr)_minmax(0,10rem)_minmax(0,10rem)_auto]">
          <div className="min-w-0 space-y-2">
            <Label htmlFor="itinerary-search">搜尋行程</Label>
            <Input id="itinerary-search" type="search" autoComplete="off" maxLength={isHostedMode ? 100 : 200} placeholder="例如：旅行、聚餐" className="h-11 glass-input" value={searchQuery} onChange={(event) => setSearchQuery(event.target.value)} />
          </div>
          {isCloudflarePortal ? <>
            <div className="min-w-0 space-y-2">
              <Label htmlFor="itinerary-filter-from">查詢起日</Label>
              <Input id="itinerary-filter-from" type="date" min="0001-01-01" max="9999-12-31" className="h-11 glass-input" value={fromDay} onChange={(event) => { setFromDay(event.target.value); setFilterError(false) }} />
            </div>
            <div className="min-w-0 space-y-2">
              <Label htmlFor="itinerary-filter-to">查詢迄日</Label>
              <Input id="itinerary-filter-to" type="date" min="0001-01-01" max="9999-12-31" className="h-11 glass-input" value={toDay} onChange={(event) => { setToDay(event.target.value); setFilterError(false) }}
                aria-invalid={filterError} aria-describedby={filterError ? 'itinerary-filter-error' : undefined} />
            </div>
          </> : null}
          <div className="flex flex-wrap gap-2">
            <Button type="submit" variant="secondary" className="h-11 gap-2"><Search aria-hidden="true" />搜尋</Button>
            {searchQuery || fromDay || toDay || filters.query || filters.from || filters.to ? <Button type="button" variant="ghost" className="h-11" onClick={() => {
              setSearchQuery(''); setFromDay(''); setToDay(''); setFilters({}); setFilterError(false)
            }}>清除</Button> : null}
          </div>
        </div>
        {filterError ? <p id="itinerary-filter-error" role="alert" className="text-sm text-destructive">查詢迄日不能早於起日。</p>
          : isCloudflarePortal ? <p className="text-xs text-muted-foreground">日期可只填一端；會找出與查詢期間有重疊的行程。</p> : null}
      </form>

      <div className="space-y-3">
        {status === 'pending' ? (
          <div role="status" aria-label="行程資料載入中">
            {Array.from({ length: 3 }).map((_, index) => <Skeleton key={index} className="mb-3 h-24 w-full rounded-lg" />)}
          </div>
        ) : status === 'error' ? (
          <p role="alert" className="py-12 text-center text-muted-foreground">無法載入行程資料。<Button variant="ghost" onClick={() => void refetch()}>重試</Button></p>
        ) : data.pages[0]?.length === 0 ? (
          <p className="py-12 text-center text-[var(--muted-foreground)]">找不到相關行程</p>
        ) : (
          <>
            {data.pages.flatMap((page) => page).map((item) => {
              const startDay = item.date.slice(0, 10)
              const endDay = item.endDate?.slice(0, 10)
              const dateParts = startDay.split('-')
              return (
                <article key={item.id}>
                  <Card className="glass-panel relative border-0">
                    <CardContent className="flex min-h-24 items-center gap-4 py-4 pr-28">
                      <div className="flex size-14 shrink-0 flex-col items-center justify-center rounded-lg bg-[var(--secondary)]">
                        <span className="text-xs text-[var(--muted-foreground)]">{dateParts[0]}</span>
                        <span className="text-lg font-bold">{dateParts[1]}/{dateParts[2]}</span>
                      </div>
                      <div className="min-w-0 flex-1">
                        <h2 className="truncate font-medium">{item.title}</h2>
                        {endDay && endDay !== startDay ? <p className="break-words text-sm text-muted-foreground">{startDay} ～ {endDay}</p> : null}
                        <p className="flex items-center gap-1 truncate text-sm text-[var(--muted-foreground)]">
                          {item.location && <><MapPinned aria-hidden="true" className="size-4" />{item.location}<span aria-hidden="true">·</span></>}
                          <Users aria-hidden="true" className="size-4" />{item.participants?.length || 0} 人
                        </p>
                      </div>
                      <div className="hidden shrink-0 gap-1.5 md:flex">{item.tags.map((tag) => <Badge key={tag} variant="secondary" className="text-xs">{tag}</Badge>)}</div>
                      <AdminOnly>
                        <div className="absolute right-2 top-6 flex gap-2">
                          <ItineraryDialog itinerary={item}>
                            <Button variant="secondary" size="icon" className="size-11" aria-label={`編輯行程：${item.title}`}><Pencil aria-hidden="true" /></Button>
                          </ItineraryDialog>
                          <ConfirmDialog
                            trigger={<Button variant="destructive" size="icon" className="size-11" aria-label={`刪除行程：${item.title}`}><Trash2 aria-hidden="true" /></Button>}
                            title={`刪除行程 ${item.title}？`}
                            description={isHostedMode ? '如有照片，請先從照片區移除。刪除行程後無法復原。' : '行程紀錄刪除後無法復原，請確認後再繼續。'}
                            recordVersion={item.version}
                            onConfirm={async (version) => { await deleteMutation.mutateAsync({ id: item.id, version }) }}
                          />
                        </div>
                      </AdminOnly>
                    </CardContent>
                    {isHostedMode && <CardContent className="space-y-2 pb-3">
                      {item.description && <p className="whitespace-pre-wrap break-words text-sm text-muted-foreground">{item.description}</p>}
                      <PrivatePhotos kind="itineraries" id={item.id} title={item.title} />
                    </CardContent>}
                  </Card>
                </article>
              )
            })}
            {hasNextPage && <div className="pt-4 text-center"><Button variant="outline" className="h-11" onClick={() => fetchNextPage()} disabled={isFetchingNextPage}>{isFetchingNextPage ? '載入中…' : '載入更多'}</Button></div>}
            {isFetching && !isFetchingNextPage && <div className="mt-2 text-center text-xs text-muted-foreground" role="status">更新資料中…</div>}
          </>
        )}
      </div>
    </div>
  )
}
