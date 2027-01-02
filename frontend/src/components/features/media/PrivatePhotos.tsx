'use client'

import { useId, useState } from 'react'
import Image from 'next/image'
import { ImageIcon, Trash2 } from 'lucide-react'
import { isAxiosError } from 'axios'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { usePrivatePhotos } from '@/hooks/usePrivatePhotos'
import { isCloudflarePortal } from '@/lib/hosted/mode'
import { galleryLimits, maxPhotoSlots, type GalleryKind } from '@/lib/hosted/photo-contract'
import { useAuthStore } from '@/stores/authStore'

interface PrivatePhotosProps {
  kind: GalleryKind
  id: string
  title: string
}

const mimeTypes = ['image/jpeg', 'image/png', 'image/webp']
const originalStatus = {
  pending: '原圖暫存尚未確認，請保留原檔並聯絡管理者。',
  ready: '原圖待歸檔，請保留原檔。',
  removing: '原圖備份已驗證，正在清理暫存。',
  archived: '原圖已歸檔',
}
const backupStatus = {
  local: '僅本機備份', verified: '雲端已驗證',
  drive_error: '雲端備份未完成，請檢查容量與連線', failed: '備份失敗，請聯絡管理者',
}

export default function PrivatePhotos(props: PrivatePhotosProps) {
  const enabled = useAuthStore(state => state.user?.galleryEnabled)
  if (isCloudflarePortal ? !enabled : props.kind === 'household' || props.kind === 'events') return null
  return <StoragePhotos {...props} />
}

function Preview({ url, label }: { url: string; label: string }) {
  const [failed, setFailed] = useState(false)
  if (failed) return <button type="button" className="min-h-11 text-sm underline"
    onClick={() => setFailed(false)}>照片可能還在同步，稍後點此重試</button>
  return <a href={url} target="_blank" rel="noopener noreferrer" aria-label={'放大' + label}>
    <Image unoptimized src={url} alt={label} onError={() => setFailed(true)}
      width={320} height={240} className="max-h-56 w-full rounded-md bg-muted object-contain" />
  </a>
}

function StoragePhotos({ kind, id, title }: PrivatePhotosProps) {
  const [open, setOpen] = useState(false)
  const [backup, setBackup] = useState(false)
  const [notice, setNotice] = useState<{ text: string; error?: boolean } | null>(null)
  const sectionId = useId()
  const isAdmin = useAuthStore((state) => state.isAdmin)
  const { base, list, upload, remove } = usePrivatePhotos(kind, id, open)
  const pending = upload.isPending || remove.isPending
  const slots = list.data?.slots ?? []
  const used = list.data?.usedBytes ?? 0
  const recipient = isCloudflarePortal && isAdmin ? list.data?.archiveRecipient : undefined
  const status = list.data?.archiveStatus
  const full = used >= galleryLimits.stop
  const capacity = maxPhotoSlots(kind)
  const available = Array.from({ length: capacity }, (_, index) => index + 1)
    .find((slot) => !slots.some((photo) => photo.slot === slot))
  const noun = kind === 'members' ? '頭像' : '照片'

  async function uploadFile(file?: File) {
    if (!file || !available || pending) return
    if (!isCloudflarePortal && (!mimeTypes.includes(file.type) || file.size > 2 * 1024 * 1024)) {
      setNotice({ text: '請選擇 2 MiB 以下的 JPEG、PNG 或 WebP。', error: true })
      return
    }
    setNotice(null)
    setBackup(false)
    try {
      const result = await upload.mutateAsync({ file, slot: available, recipient: backup && status?.verified ? recipient : undefined })
      if (result === 'preview') setNotice({ text: '照片已上傳' })
      else if (result === 'staged') setNotice({ text: '預覽已儲存。加密原圖已暫存，尚未完成備份。' })
      else {
        const reason = result === 'unsupported' ? '原圖超過 4 MiB 或格式不支援，未備份'
          : result === 'full' ? '空間不足，原圖未備份' : '無法確認原圖是否已暫存'
        setNotice({ text: `預覽已儲存，${reason}。請保留原圖。`, error: true })
      }
    } catch (error) {
      const status = isAxiosError(error) ? error.response?.status : undefined
      if (status === 409 || status === 503 || status === 507) void list.refetch()
      const text = status === 409 ? '這個照片位置已被使用，請重新選擇。'
        : status === 507 ? '已達安全容量，請先移除舊照片。'
        : !isAxiosError(error) ? '手機無法縮圖，請改選 20 MiB 內的 JPEG 或截圖。'
        : status === 413 || status === 415 ? '照片格式不支援或檔案太大，請縮小或改用 JPEG。' : '無法上傳，請稍後再試。'
      setNotice({ text, error: true })
    }
  }

  async function removePhoto(slot: number, revision?: string, archived = false) {
    if (pending || !window.confirm(`確定移除「${title}」的${noun}？${archived ? '已歸檔的原圖仍會保留。' : ''}`)) return
    setNotice(null)
    try {
      await remove.mutateAsync({ slot, revision })
      setNotice({ text: '照片已移除' })
    } catch (error) {
      const conflict = isAxiosError(error) && error.response?.status === 409
      void list.refetch()
      setNotice({ text: conflict ? '照片已由其他人更新，請確認目前顯示的照片。' : '無法移除照片，請稍後再試。', error: true })
    }
  }

  return (
    <div className="space-y-2">
      <Button type="button" variant="ghost" className="h-11"
        aria-expanded={open} aria-controls={sectionId} aria-label={`${open ? '收合' : '查看'}${noun}：${title}`}
        onClick={() => { setOpen((value) => !value); setBackup(false) }}>
        <ImageIcon aria-hidden="true" />{open ? `收合${noun}` : noun}
      </Button>
      <div id={sectionId} hidden={!open} className={open ? 'space-y-3 border-t border-border pt-3' : undefined}>
        {open && list.isPending && <p role="status" className="text-sm text-muted-foreground">正在載入{noun}…</p>}
        {open && list.isError && <div role="alert" className="text-sm">無法載入{noun}。<Button type="button" variant="ghost" onClick={() => void list.refetch()}>重試</Button></div>}
        {open && list.isSuccess && (
          <>
            {slots.length === 0 ? <p className="text-sm text-muted-foreground">這筆紀錄還沒有{noun}。</p> : (
              <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {slots.map(({ slot, revision, state, originalState }) => <li key={revision ?? slot} className="space-y-1">
                  {/* 維持同源會話；不能使用 Next 圖片代理轉送私人圖片。 */}
                  {state && state !== 'ready'
                    ? <p className="text-sm">{state === 'pending' ? '上傳中，若中斷可於 5 分鐘後移除。' : '處理未完成，請再按移除。'}</p>
                    : <Preview url={`${base}/${slot}${revision ? `?v=${revision}` : ''}`} label={`${title}的${noun} ${slot}`} />}
                  {isAdmin && originalState && <p className="text-sm">{originalStatus[originalState]}</p>}
                  {isAdmin && <Button type="button" variant="ghost" className="h-11"
                    disabled={pending || (!!originalState && originalState !== 'archived')}
                    aria-label={`移除${noun} ${slot}`} onClick={() => void removePhoto(slot, revision, originalState === 'archived')}>
                    <Trash2 aria-hidden="true" />移除
                  </Button>}
                </li>)}
              </ul>
            )}
            {isAdmin && isCloudflarePortal && <div className="space-y-1 text-sm">
              <p>本筆 {slots.length} / {capacity} 張 · 家庭還可存約 {Math.max(0, Math.floor((galleryLimits.stop - used) / 1000000))} MB</p>
              {recipient && <p className="text-xs text-muted-foreground">最近排程：{status
                ? `${new Date(status.checkedAt * 1000).toLocaleString('zh-TW')} · ${backupStatus[status.result]}${status.stale ? '（超過 48 小時未更新）' : ''}`
                : '尚無備份紀錄'}</p>}
              {kind === 'events' && <p>重複活動的所有日期共用照片。</p>}
              {used >= galleryLimits.warn && <p role="status" className="font-semibold">{full ? '已達安全容量，請先移除舊照片。' : '空間即將用完，請保留原圖並整理照片。'}</p>}
            </div>}
            {isAdmin && available && !full && isCloudflarePortal && <div className="space-y-2">
              <p className="text-xs text-muted-foreground">選取 20 MiB 內的照片即上傳縮圖，僅核准家人可看。請保留原圖。</p>
              {recipient && <div>
                <label className="flex min-h-11 items-center gap-2 text-sm">
                  <input type="checkbox" className="size-4" checked={backup && !!status?.verified} disabled={pending || !status?.verified}
                    aria-describedby={sectionId + '-backup'} onChange={event => setBackup(event.currentTarget.checked)} />
                  加密備份原圖（僅下一張）
                </label>
                <p id={sectionId + '-backup'} className="text-xs text-muted-foreground">
                  {status?.verified
                    ? '原圖備份限 4 MiB，可能含 GPS 位置。裝置加密後暫存，需離線解密驗證才能完成歸檔。請先保留原檔；移除預覽不會刪除備份。'
                    : '需在最近 48 小時內通過雲端備份驗證。目前只能上傳預覽，請保留原圖。'}
                </p>
              </div>}
              <div className="flex flex-wrap gap-2">
                {['拍照上傳', '從相簿選擇'].map((label, index) =>
                  <label key={label} className="flex min-h-11 flex-auto cursor-pointer items-center justify-center rounded-lg border px-3 text-sm font-medium hover:bg-muted focus-within:ring-2">
                    {label}
                    <input type="file" className="sr-only" accept="image/*" capture={index === 0 ? 'environment' : undefined}
                      disabled={pending} onChange={event => { void uploadFile(event.currentTarget.files?.[0]); event.currentTarget.value = '' }} />
                  </label>)}
              </div>
            </div>}
            {isAdmin && available && !isCloudflarePortal && (
              <div className="max-w-sm space-y-1">
                <Label htmlFor={`${sectionId}-file`}>選擇照片</Label>
                <Input id={`${sectionId}-file`} type="file" accept={mimeTypes.join(',')} disabled={pending}
                  className="min-h-11" aria-describedby={`${sectionId}-hint`}
                  onChange={(event) => { void uploadFile(event.currentTarget.files?.[0]); event.currentTarget.value = '' }} />
                <p id={`${sectionId}-hint`} className="text-xs text-muted-foreground">選取後上傳。每張 2 MiB 內，僅核准家人可看。</p>
              </div>
            )}
          </>
        )}
        {open && pending && <p role="status" className="text-sm">正在處理照片…</p>}
        {open && notice && <p role={notice.error ? 'alert' : 'status'} className="text-sm">{notice.text}</p>}
      </div>
    </div>
  )
}
