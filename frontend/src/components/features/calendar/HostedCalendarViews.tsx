'use client'

import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { isCloudflarePortal } from '@/lib/hosted/mode'
import { selectCalendarTarget, useCalendarTarget } from './calendar-target'
import HostedCalendar from './HostedCalendar'
import ActivityCalendar from './ActivityCalendar'

export default function HostedCalendarViews() {
  const [fallbackWorship, setFallbackWorship] = useState(false)
  const target = useCalendarTarget()
  const worship = isCloudflarePortal ? target === 'worship' : fallbackWorship
  function switchView(next: boolean) {
    if (next === worship) return
    if (isCloudflarePortal) selectCalendarTarget(next ? 'worship' : '')
    else setFallbackWorship(next)
  }
  return (
    <div className="space-y-3 sm:space-y-5">
      <div role="group" aria-label="行事曆檢視" className="grid w-full grid-cols-2 gap-1 rounded-xl border border-border bg-muted p-1 sm:w-fit">
        <Button type="button" className="h-auto min-h-11 min-w-0 px-4 whitespace-normal" variant={worship ? 'ghost' : 'default'}
          aria-pressed={!worship} onClick={() => switchView(false)}>活動月曆</Button>
        <Button type="button" className="h-auto min-h-11 min-w-0 px-4 whitespace-normal" variant={worship ? 'default' : 'ghost'}
          aria-pressed={worship} onClick={() => switchView(true)}>拜拜日期</Button>
      </div>
      {worship ? <HostedCalendar /> : <ActivityCalendar />}
    </div>
  )
}
