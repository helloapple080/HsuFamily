'use client'

import { useState } from 'react'
import { ArrowLeft, MapPinned, Plus, Search } from 'lucide-react'
import AdminOnly from '@/components/common/AdminOnly'
import { ItineraryCard } from '@/components/features/itineraries/ItineraryCard'
import { ItineraryDialog } from '@/components/features/itineraries/ItineraryDialog'
import { showAllRecords, useRecordLink } from '@/components/features/members/useRecordLink'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Skeleton } from '@/components/ui/skeleton'
import { useDeleteItinerary, useItineraries, type ItineraryDates } from '@/hooks/useItineraries'
import { isCloudflarePortal, isHostedMode } from '@/lib/hosted/mode'

export default function ItinerariesPage() {
  const [searchQuery, setSearchQuery] = useState('')
  const [fromDay, setFromDay] = useState('')
  const [toDay, setToDay] = useState('')
  const [filters, setFilters] = useState<ItineraryDates & { query?: string }>({})
  const [filterError, setFilterError] = useState(false)
  const deleteMutation = useDeleteItinerary()
  const selectedId = useRecordLink()
  const { data, fetchNextPage, hasNextPage, isFetching, isFetchingNextPage, isFetchNextPageError, status, refetch } =
    useItineraries(filters.query, filters, selectedId)

  return (
    <div className="space-y-6">
      <header className="flex flex-col items-start justify-between gap-4 lg:flex-row lg:items-center">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight">
            <MapPinned aria-hidden="true" className="size-6" />
            歷年行程
          </h1>
          {!selectedId && <p className="mt-1 text-sm text-muted-foreground">可搜尋標題、地點、描述或標籤。</p>}
        </div>
        {selectedId ? <Button variant="outline" className="h-11" onClick={showAllRecords}>
          <ArrowLeft aria-hidden="true" />返回全部行程
        </Button> : <AdminOnly>
          <ItineraryDialog>
            <Button className="h-11 gap-2 whitespace-nowrap glass-button"><Plus aria-hidden="true" />新增行程</Button>
          </ItineraryDialog>
        </AdminOnly>}
      </header>
      {!selectedId && <form role="search" aria-label="歷年行程篩選" className="space-y-3" onSubmit={(event) => {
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
      </form>}

      <div className="space-y-3">
        {status === 'pending' ? (
          <div role="status" aria-label="行程資料載入中">
            {Array.from({ length: 3 }).map((_, index) => <Skeleton key={index} className="mb-3 h-24 w-full rounded-lg" />)}
          </div>
        ) : status === 'error' && !isFetchNextPageError ? (
          <p role="alert" className="py-12 text-center text-muted-foreground">
            {selectedId ? '無法載入指定行程，請確認連結或重試。' : '無法載入行程資料。'}
            <Button variant="ghost" className="h-11" onClick={() => void refetch()}>重試</Button>
          </p>
        ) : data.pages[0]?.length === 0 ? (
          <p className="py-12 text-center text-[var(--muted-foreground)]">找不到相關行程</p>
        ) : (
          <>
            {data.pages.flat().map((item) => <ItineraryCard key={item.id} item={item} onDelete={async (version) => {
              await deleteMutation.mutateAsync({ id: item.id, version })
              if (selectedId) showAllRecords()
            }} />)}
            {isFetchNextPageError && <p role="alert" className="text-center text-sm text-destructive">無法載入更多行程，請重試。</p>}
            {hasNextPage && <div className="pt-4 text-center">
              <Button variant="outline" className="h-11" onClick={() => void fetchNextPage()} disabled={isFetching}>
                {isFetchingNextPage ? '載入中…' : isFetchNextPageError ? '重試載入' : '載入更多'}
              </Button>
            </div>}
            {isFetching && !isFetchingNextPage && <div className="mt-2 text-center text-xs text-muted-foreground" role="status">更新資料中…</div>}
          </>
        )}
      </div>
    </div>
  )
}
