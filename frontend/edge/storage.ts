import { storageSummary } from '@/lib/hosted/storage-contract'
import { portalResponse } from './http'
import { galleryUsage } from './originals'

export async function readStorage(db: D1Database) {
  // 一次讀取同一份快照，沿用上傳時的占位計算；不讀 KV 內容或連線到外部備份。
  const [usage, recovery, health] = await db.batch<Record<string, unknown>>([
    db.prepare(`SELECT unixepoch() AS observedAt, (${galleryUsage}) AS usedBytes,
      (SELECT count(*) FROM portal_gallery WHERE state = 'ready') AS previews,
      count(*) FILTER (WHERE state <> 'archived') AS waiting,
      count(*) FILTER (WHERE state = 'archived') AS archived FROM portal_originals`),
    db.prepare('SELECT checked_at AS checkedAt, result FROM portal_archive_status WHERE id = 1'),
    db.prepare(`SELECT source, checked_at AS checkedAt, result, drive_free AS driveFree,
      drive_total AS driveTotal, archive_bytes AS archiveBytes, candidates,
      reclaim_bytes AS reclaimBytes, last_success_at AS lastSuccessAt
      FROM portal_storage_health ORDER BY source`),
  ])
  return portalResponse(200, '查詢成功', storageSummary.parse({
    ...usage.results[0], recovery: recovery.results[0] ?? null, health: health.results,
  }))
}
