import { ArrowLeft, Cloud, HardDrive, RefreshCw, ShieldCheck, TriangleAlert } from 'lucide-react'
import ErrorState from '@/components/common/ErrorState'
import { Button } from '@/components/ui/button'
import { useStorageSummary } from '@/hooks/useStorageSummary'
import { galleryLimits } from '@/lib/hosted/photo-contract'
import type { StorageReport, StorageSummary } from '@/lib/hosted/storage-contract'
import Link from './navigation'

const taipei = new Intl.DateTimeFormat('zh-TW', {
  timeZone: 'Asia/Taipei', year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
})
const when = (seconds: number) => taipei.format(seconds * 1000)
const warning = 'text-amber-800 dark:text-amber-300'
const card = 'min-w-0 space-y-3 rounded-2xl border bg-card p-4 sm:p-5'

function size(bytes: number | null) {
  if (bytes === null) return '尚未回報'
  const index = bytes >= 1e12 ? 4 : bytes >= 1e9 ? 3 : bytes >= 1e6 ? 2 : bytes >= 1000 ? 1 : 0
  const value = Math.floor(bytes * 100 / (1000 ** index)) / 100
  return value.toLocaleString('zh-TW') + ' ' + ['B', 'KB', 'MB', 'GB', 'TB'][index]
}

function Photos({ data }: { data: StorageSummary }) {
  const { stop, warn } = galleryLimits
  const full = data.usedBytes >= stop
  const near = data.usedBytes >= warn
  return <section aria-label="站內照片" className={card}>
    <h2 className="flex items-center gap-2 font-semibold">
      <HardDrive className="size-5 text-primary" aria-hidden="true" />站內照片
    </h2>
    <p className="flex flex-wrap items-baseline gap-1">
      <strong className="text-2xl">{size(data.usedBytes)}</strong>
      <span className="text-muted-foreground">／ {size(stop)}</span>
    </p>
    <progress aria-label="照片空間已用量" className={'storage-meter ' + (full ? 'text-destructive' : near ? warning : 'text-primary')}
      value={Math.min(stop, data.usedBytes)} max={stop} />
    {near && <p className={full ? 'font-medium text-destructive' : 'font-medium ' + warning}>
      {full ? '已達上限，暫停上傳。' : '接近上限，剩餘 ' + size(stop - data.usedBytes) + '。'}
    </p>}
    <dl className="grid grid-cols-3 divide-x border-y py-3 text-center">
      {([['縮圖', data.previews], ['待歸檔', data.waiting], ['已歸檔', data.archived]] as const).map(([label, count]) =>
        <div key={label}><dt className="text-sm text-muted-foreground">{label}</dt><dd className="font-semibold">{count} 張</dd></div>)}
    </dl>
    <p className="text-sm leading-6 text-muted-foreground">縮圖與暫存原圖共用 KV。用到 {size(warn)} 時提醒，{size(stop)} 停止上傳。已歸檔原圖不占用這裡的空間。</p>
  </section>
}

function Drive({ data }: { data: StorageSummary }) {
  const reports = data.health.filter(row => row.source !== 'vault').sort((a, b) => b.checkedAt - a.checkedAt)
  const quota = reports.find(row => row.driveFree !== null || row.driveTotal !== null)
  const archives = reports.filter(row => row.archiveBytes !== null)
  const preview = reports.find(row => row.candidates !== null)
  const free = quota?.driveFree ?? null
  const total = quota?.driveTotal ?? null
  return <section aria-label="Google Drive" className={card}>
    <h2 className="flex items-center gap-2 font-semibold">
      <Cloud className="size-5 text-primary" aria-hidden="true" />Google Drive
    </h2>
    <p className="flex flex-wrap items-baseline gap-1">
      <strong className="text-2xl">{size(free)}</strong>
      <span className="text-muted-foreground">{free !== null && '可用'}{total !== null && ' ／ 共 ' + size(total)}</span>
    </p>
    {free !== null && total !== null && total > 0 &&
      <progress aria-label="Google 帳戶已用量" className="storage-meter text-primary" value={total - free} max={total} />}
    {quota && <p className="text-sm text-muted-foreground">帳戶總容量 · {when(quota.checkedAt)}</p>}
    <div className="space-y-2 border-t pt-3">
      {archives.length === 0 && <p>本站備份估計占用：尚未回報</p>}
      {archives.map(row => <p key={row.source}>
        {row.source === 'mac' ? 'Mac 備份' : '異地備份'}估計占用：{size(row.archiveBytes)}
        {row !== quota && <span className="block text-sm text-muted-foreground">{when(row.checkedAt)}</span>}
      </p>)}
      {preview && <p className="text-sm leading-6 text-muted-foreground">
        保留規則預覽：{preview.candidates} 份備份可供檢視{preview.reclaimBytes !== null && '，約 ' + size(preview.reclaimBytes)}。本頁不會刪除檔案。
        {preview !== quota && '（' + when(preview.checkedAt) + '）'}
      </p>}
    </div>
  </section>
}

function Check({ title, row, now }: {
  title: string
  row?: StorageSummary['recovery'] | StorageReport
  now: number
}) {
  const stale = row && now - row.checkedAt > 172800
  const ok = row?.result === 'verified' && !stale
  const Icon = ok ? ShieldCheck : TriangleAlert
  return <section aria-label={title} className={card}>
    <h2 className="flex items-center gap-2 font-semibold">
      <Icon className={'size-5 ' + (ok ? 'text-primary' : warning)} aria-hidden="true" />{title}
    </h2>
    {!row ? <p>尚未回報</p> : <>
      <p>{row.result === 'verified' ? '核對完成' : row.result === 'local' ? '僅本機' : '核對失敗'} · {when(row.checkedAt)}</p>
      {stale && <p className={warning}>超過 48 小時未更新</p>}
      {'lastSuccessAt' in row && row.lastSuccessAt && <p className="text-sm">最近成功：{when(row.lastSuccessAt)}</p>}
      {'source' in row && row.source === 'vault' && <>
        <p>已存密文：{size(row.archiveBytes)} ／ 360 MB</p>
        {row.archiveBytes !== null && row.archiveBytes >= 300_000_000 && <p className={warning}>備援空間即將用完，請先匯出並檢查備份。</p>}
      </>}
    </>}
  </section>
}

export default function Storage() {
  const { data, isFetching, isError, refetch } = useStorageSummary()
  const refresh = () => { void refetch() }
  return <div className="mx-auto max-w-4xl space-y-5">
    <div className="flex items-center justify-between gap-2">
      <Link href="/" className="inline-flex min-h-11 items-center gap-2"><ArrowLeft aria-hidden="true" />回首頁</Link>
      <Button variant="outline" className="min-h-11" onClick={refresh} disabled={isFetching}>
        <RefreshCw aria-hidden="true" />重新整理
      </Button>
    </div>
    <h1 className="text-2xl font-semibold">儲存與備份</h1>
    {isError ? <ErrorState title="無法載入儲存資訊" onRetry={refresh} /> :
      !data ? <p role="status">讀取中…</p> : <>
        <div className="grid gap-4 md:grid-cols-2"><Photos data={data} /><Drive data={data} /></div>
        <p className="text-sm leading-6 text-muted-foreground">站內備援不需要 Mac 開機。核對密文可確認檔案完整，但需另外使用私鑰演練還原。未設定的項目會顯示「尚未回報」。</p>
        <div className="grid gap-4 md:grid-cols-3">
          <Check title="站內加密備援" row={data.health.find(r => r.source === 'vault')} now={data.observedAt} />
          <Check title="雲端密文核對" row={data.health.find(r => r.source === 'cloud')} now={data.observedAt} />
          <Check title="Mac 解密還原" row={data.recovery} now={data.observedAt} />
        </div>
      </>}
  </div>
}
