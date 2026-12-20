'use client'

import { useRef, useState } from 'react'
import { X } from 'lucide-react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { useCreateItinerary, useUpdateItinerary } from '@/hooks/useItineraries'
import { isCloudflarePortal } from '@/lib/hosted/mode'
import { isVersionConflict, versionConflictMessage } from '@/lib/recordVersion'
import type { Itinerary, ParticipantSnapshot, UpsertItineraryRequest } from '@/types/event'
import { ParticipantPicker } from './ParticipantPicker'

function splitTags(text: string) {
  return [...new Set(text.split(/[,，、]/).map((tag) => tag.trim()).filter(Boolean))]
}

export const itinerarySchema = z.object({
  title: z.string().trim().min(1, '請輸入行程標題').max(200, '最多 200 個字元'),
  date: z.iso.date({ error: '請選擇有效的開始日期' }).refine((date) => !date.startsWith('0000')),
  endDate: z.union([z.literal(''), z.iso.date({ error: '請選擇有效的結束日期' }).refine((date) => !date.startsWith('0000'))]),
  location: z.string().max(200, '最多 200 個字元').optional(),
  description: z.string().max(4000, '最多 4000 個字元').optional(),
  tagText: z.string().refine((text) => splitTags(text).every((tag) => tag.length <= 100), '每個標籤最多 100 個字元').optional(),
}).refine(({ date, endDate }) => !endDate || date <= endDate, {
  path: ['endDate'], message: '結束日期不能早於開始日期',
})

type ItineraryFormValues = z.infer<typeof itinerarySchema>

interface ItineraryDialogProps {
  itinerary?: Itinerary
  children: React.ReactElement
}

function itineraryFormDefaults(itinerary?: Itinerary): ItineraryFormValues {
  return {
    title: itinerary?.title || '', date: itinerary?.date ? itinerary.date.split('T')[0] : '',
    endDate: itinerary?.endDate?.slice(0, 10) ?? '',
    location: itinerary?.location || '', description: itinerary?.description || '',
    tagText: '',
  }
}

export function ItineraryDialog({ itinerary, children }: ItineraryDialogProps) {
  const heading = useRef<HTMLHeadingElement>(null)
  const [open, setOpen] = useState(false)
  const [original, setOriginal] = useState<Itinerary>()
  const [participants, setParticipants] = useState<ParticipantSnapshot[]>([])
  const [savedTags, setSavedTags] = useState<string[]>([])
  const [formError, setFormError] = useState<string | null>(null)
  const createMutation = useCreateItinerary()
  const updateMutation = useUpdateItinerary()
  const isPending = createMutation.isPending || updateMutation.isPending
  const { register, handleSubmit, reset, setError, formState: { errors } } = useForm<ItineraryFormValues>({
    resolver: zodResolver(itinerarySchema),
    defaultValues: itineraryFormDefaults(itinerary),
  })

  const onSubmit = async (data: ItineraryFormValues) => {
    setFormError(null)
    // 已存標籤可能本身就含有分隔符號，只拆分這次輸入的文字。
    const tags = [...savedTags, ...splitTags(data.tagText ?? '').filter((tag) => !savedTags.includes(tag))]
    if (tags.length > 30) {
      setError('tagText', { message: '每筆行程最多 30 個標籤' }, { shouldFocus: true })
      return
    }
    const payload: UpsertItineraryRequest = {
      title: data.title,
      date: new Date(`${data.date}T00:00:00.000Z`).toISOString(),
      location: data.location,
      description: data.description,
      tags,
      participants,
      photos: original?.photos || [],
      endDate: data.endDate ? `${data.endDate}T00:00:00.000Z` : null,
      notes: original?.notes,
      linkedEventId: original?.linkedEventId,
    }
    try {
      if (original) await updateMutation.mutateAsync({ id: original.id, version: original.version, data: payload })
      else await createMutation.mutateAsync(payload)
      setOpen(false)
    } catch (error: unknown) {
      setFormError(isVersionConflict(error) ? versionConflictMessage
        : !isCloudflarePortal && error instanceof Error && error.message ? error.message
          : '無法確認行程是否已儲存。請保留輸入內容，重新查詢後再試。')
    }
  }

  return (
    <Dialog open={open} onOpenChange={(nextOpen) => {
      if (isPending) return
      if (nextOpen) {
        setOriginal(itinerary)
        setParticipants(itinerary?.participants ?? [])
        setSavedTags(itinerary?.tags ?? [])
        reset(itineraryFormDefaults(itinerary))
      }
      setFormError(null)
      setOpen(nextOpen)
    }}>
      <DialogTrigger render={children} />
      <DialogContent initialFocus={heading} className="max-h-[calc(100dvh-2rem)] grid-cols-1 overflow-y-auto overscroll-contain glass-panel-strong sm:max-w-[500px]">
        <DialogHeader>
          <DialogTitle ref={heading} tabIndex={-1}>{itinerary ? '編輯歷年行程' : '新增歷年行程'}</DialogTitle>
          <DialogDescription>記錄行程日期、地點與心得。單日行程可留空結束日期。</DialogDescription>
        </DialogHeader>
        <form noValidate onSubmit={handleSubmit(onSubmit)} className="min-w-0 space-y-4 pt-2">
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2"><Label htmlFor="itinerary-title">標題</Label><span className="text-xs text-destructive">必填</span></div>
            <Input id="itinerary-title" className="h-11 glass-input" autoComplete="off" required maxLength={200} placeholder="例如：2026 日本關西十日遊" aria-invalid={Boolean(errors.title)} aria-describedby={errors.title ? 'itinerary-title-error' : undefined} {...register('title')} />
            {errors.title && <p id="itinerary-title-error" role="alert" className="text-xs text-destructive">{errors.title.message}</p>}
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="min-w-0 space-y-2">
              <div className="flex items-center justify-between gap-2"><Label htmlFor="itinerary-date">開始日期</Label><span className="text-xs text-destructive">必填</span></div>
              <Input id="itinerary-date" className="h-11 glass-input" type="date" autoComplete="off" required aria-invalid={Boolean(errors.date)} aria-describedby={errors.date ? 'itinerary-date-error' : undefined} {...register('date')} />
              {errors.date && <p id="itinerary-date-error" role="alert" className="text-xs text-destructive">{errors.date.message}</p>}
            </div>
            <div className="min-w-0 space-y-2">
              <Label htmlFor="itinerary-end-date">結束日期（選填）</Label>
              <Input id="itinerary-end-date" className="h-11 glass-input" type="date" autoComplete="off" aria-invalid={Boolean(errors.endDate)} aria-describedby={errors.endDate ? 'itinerary-end-date-error' : undefined} {...register('endDate')} />
              {errors.endDate && <p id="itinerary-end-date-error" role="alert" className="text-xs text-destructive">{errors.endDate.message}</p>}
            </div>
          </div>
          <div className="space-y-2">
            <Label htmlFor="itinerary-location">地點</Label>
            <Input id="itinerary-location" className="h-11 glass-input" autoComplete="off" maxLength={200} placeholder="例如：日本京都" aria-invalid={Boolean(errors.location)} aria-describedby={errors.location ? 'itinerary-location-error' : undefined} {...register('location')} />
            {errors.location && <p id="itinerary-location-error" role="alert" className="text-xs text-destructive">{errors.location.message}</p>}
          </div>
          {isCloudflarePortal && <>
            {open && <ParticipantPicker original={original?.participants ?? []} selected={participants} onChange={setParticipants} />}
            <div className="space-y-2">
              <Label htmlFor="itinerary-tags">標籤</Label>
              {savedTags.length > 0 && <div className="flex flex-wrap gap-2">
                {savedTags.map((tag, index) => (
                  <Button key={index} type="button" variant="secondary" className="h-auto min-h-11 max-w-full whitespace-normal wrap-anywhere"
                    aria-label={`移除標籤：${tag}`} onClick={() => setSavedTags((tags) => tags.filter((_, position) => position !== index))}>
                    {tag}<X aria-hidden="true" />
                  </Button>
                ))}
              </div>}
              <Input id="itinerary-tags" className="h-11 glass-input" autoComplete="off" placeholder="例如：旅行、露營"
                aria-invalid={Boolean(errors.tagText)} aria-describedby={errors.tagText ? 'itinerary-tags-error' : 'itinerary-tags-help'} {...register('tagText')} />
              <p id="itinerary-tags-help" className="text-xs text-muted-foreground">用逗號或頓號分隔，最多 30 個。</p>
              {errors.tagText && <p id="itinerary-tags-error" role="alert" className="text-xs text-destructive">{errors.tagText.message}</p>}
            </div>
          </>}
          <div className="space-y-2">
            <Label htmlFor="itinerary-description">行程描述／筆記</Label>
            {isCloudflarePortal && <p className="text-xs text-muted-foreground">可貼上 Google 雲端硬碟連結，請只分享給指定家人。</p>}
            <Textarea id="itinerary-description" className="glass-input resize-none" autoComplete="off" rows={4} maxLength={4000} placeholder="分享這趟旅程的心得…" aria-invalid={Boolean(errors.description)} aria-describedby={errors.description ? 'itinerary-description-error' : undefined} {...register('description')} />
            {errors.description && <p id="itinerary-description-error" role="alert" className="text-xs text-destructive">{errors.description.message}</p>}
          </div>
          {formError && <p id="itinerary-form-error" role="alert" className="text-sm text-destructive">{formError}</p>}
          <div className="grid grid-cols-2 gap-2 pt-2">
            <Button type="button" variant="ghost" className="h-11" disabled={isPending} onClick={() => setOpen(false)}>取消</Button>
            <Button type="submit" className="h-11 glass-button" disabled={isPending}>{isPending ? '儲存中…' : '儲存'}</Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}
