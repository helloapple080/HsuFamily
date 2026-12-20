'use client'

import { CalendarPlus } from 'lucide-react'
import { toast } from 'sonner'
import { calendarFile, type CalendarDetails } from '@/lib/hosted/calendar-file'
import { downloadFile } from '@/lib/download'

export function CalendarDownload(details: CalendarDetails) {
  return <button type="button" aria-label={'加入日曆：' + details.title}
    className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-md px-2 text-sm font-medium text-primary hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
    onClick={() => {
      try {
        downloadFile('family-' + details.start + '.ics', 'text/calendar;charset=utf-8', calendarFile(details))
        toast.info('請在日曆開啟檔案、確認提醒。改期後需手動更新。')
      } catch {
        toast.error('無法建立日曆檔，請檢查日期或改用瀏覽器下載。')
      }
    }}>
    <CalendarPlus aria-hidden="true" className="size-4" />加入日曆
  </button>
}
