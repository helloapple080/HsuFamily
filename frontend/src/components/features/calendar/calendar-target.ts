import { useSyncExternalStore } from 'react'
import { isCloudflarePortal } from '@/lib/hosted/mode'

function subscribe(update: () => void) {
  if (!isCloudflarePortal) return () => {}
  window.addEventListener('hashchange', update)
  window.addEventListener('popstate', update)
  window.addEventListener('portal:navigate', update)
  return () => {
    window.removeEventListener('hashchange', update)
    window.removeEventListener('popstate', update)
    window.removeEventListener('portal:navigate', update)
  }
}

export function useCalendarTarget() {
  return useSyncExternalStore(subscribe, () => isCloudflarePortal ? window.location.hash.slice(1) : '', () => '')
}

// 換日期時更新可分享的連結，但不替每一天新增一筆瀏覽紀錄。
export function selectCalendarTarget(target: string) {
  window.history.replaceState(window.history.state, '', target ? '#' + target : window.location.pathname)
  window.dispatchEvent(new Event('portal:navigate'))
}
