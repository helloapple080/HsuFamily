'use client'

import { MapPinned, Pencil, Trash2, Users } from 'lucide-react'
import AdminOnly from '@/components/common/AdminOnly'
import { CalendarDownload } from '@/components/common/CalendarDownload'
import ConfirmDialog from '@/components/common/ConfirmDialog'
import { DriveText } from '@/components/common/DriveText'
import PrivatePhotos from '@/components/features/media/PrivatePhotos'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { isCloudflarePortal, isHostedMode } from '@/lib/hosted/mode'
import type { Itinerary } from '@/types/event'
import { ItineraryDialog } from './ItineraryDialog'

interface ItineraryCardProps {
  item: Itinerary
  onDelete: (version?: number) => Promise<void>
}

export function ItineraryCard({ item, onDelete }: ItineraryCardProps) {
  const startDay = item.date.slice(0, 10)
  const endDay = item.endDate?.slice(0, 10)
  const [year, month, day] = startDay.split('-')
  return <article aria-labelledby={`trip-${item.id}`}>
    <Card className="glass-panel gap-3 border-0">
      <CardContent className="min-w-0 space-y-3">
        <div className="flex items-start gap-3">
          <time dateTime={startDay} className="flex size-14 shrink-0 flex-col items-center justify-center rounded-lg bg-secondary">
            <span className="text-xs text-muted-foreground">{year}</span>
            <span className="text-lg font-bold">{month}/{day}</span>
          </time>
          <div className="min-w-0 space-y-1 wrap-anywhere">
            <h2 id={`trip-${item.id}`} className="text-base font-semibold">{item.title}</h2>
            {endDay && endDay !== startDay && <p className="text-sm text-muted-foreground">{startDay} ～ {endDay}</p>}
            {item.location && <p className="flex items-start gap-1 text-muted-foreground">
              <MapPinned aria-hidden="true" className="mt-0.5 size-4 shrink-0" />{item.location}
            </p>}
          </div>
        </div>
        {item.participants?.length > 0 && <p className="flex items-start gap-1 wrap-anywhere text-muted-foreground">
          <Users aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          <span>{item.participants.length} 人{isCloudflarePortal && `同行：${item.participants.map((person) => person.name).join('、')}`}</span>
        </p>}
        {item.tags.length > 0 && <div className="flex flex-wrap gap-1.5">
          {item.tags.map((tag, index) => <Badge key={index} variant="secondary" className="h-auto max-w-full whitespace-normal wrap-anywhere">{tag}</Badge>)}
        </div>}
        {isHostedMode && item.description && <p className="whitespace-pre-wrap wrap-anywhere text-muted-foreground">
          {isCloudflarePortal ? <DriveText text={item.description} /> : item.description}
        </p>}
        {isHostedMode && !isCloudflarePortal && <PrivatePhotos kind="itineraries" id={item.id} title={item.title} />}
      </CardContent>
      {isHostedMode && <CardContent className="flex flex-wrap items-center gap-2">
        {isCloudflarePortal && <CalendarDownload title={item.title} start={startDay} end={endDay} />}
        <AdminOnly>
          <div className="ml-auto flex gap-2">
            <ItineraryDialog itinerary={item}>
              <Button variant="secondary" className="h-11" aria-label={`編輯行程：${item.title}`}><Pencil aria-hidden="true" />編輯</Button>
            </ItineraryDialog>
            <ConfirmDialog
              trigger={<Button variant="destructive" className="h-11" aria-label={`刪除行程：${item.title}`}><Trash2 aria-hidden="true" />刪除</Button>}
              title={`刪除行程 ${item.title}？`}
              description={isCloudflarePortal ? '行程紀錄刪除後無法復原，請確認後再繼續。' : '如有照片，請先從照片區移除。刪除行程後無法復原。'}
              recordVersion={item.version}
              onConfirm={onDelete}
            />
          </div>
        </AdminOnly>
      </CardContent>}
    </Card>
  </article>
}
