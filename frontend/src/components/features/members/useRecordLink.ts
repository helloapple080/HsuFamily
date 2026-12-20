'use client'

import { useSyncExternalStore } from 'react'
import { z } from 'zod'
import { isCloudflarePortal } from '@/lib/hosted/mode'

const recordId = z.uuid()

function subscribe(notify: () => void) {
  if (!isCloudflarePortal) return () => {}
  window.addEventListener('hashchange', notify)
  window.addEventListener('popstate', notify)
  window.addEventListener('portal:navigate', notify)
  return () => {
    window.removeEventListener('hashchange', notify)
    window.removeEventListener('popstate', notify)
    window.removeEventListener('portal:navigate', notify)
  }
}

// 只接受私人站的紀錄識別碼，保留一般頁內錨點。
export function useRecordLink() {
  const hash = useSyncExternalStore(subscribe, () => isCloudflarePortal ? window.location.hash : '', () => '')
  return hash ? recordId.safeParse(hash.slice(1)).data?.toLowerCase() : undefined
}

export function showAllRecords() {
  window.location.hash = ''
}
