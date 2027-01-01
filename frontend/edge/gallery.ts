import { z } from 'zod'
import { checkJpeg } from '@/lib/hosted/gallery-jpeg'
import { galleryLimits, maxPhotoSlots } from '@/lib/hosted/photo-contract'
import { portalResponse } from './http'
import { LimitExceeded, readBounded } from './photos'
import { activeRecipient, galleryUsage as usage, stageOriginal } from './originals'

const kinds = z.enum(['members', 'worship', 'itineraries', 'events', 'household'])
const missing = () => portalResponse(404, '查無紀錄或照片')
const conflict = () => portalResponse(409, '照片已更新或正在處理，請重新載入')
const full = () => portalResponse(507, '家庭照片已達安全容量，請先移除舊照片')
const key = (revision: string) => 'gallery/' + revision

export async function handleGallery(request: Request, path: string[], admin: boolean, db: D1Database, kv: KVNamespace, recipient?: string) {
  const [kind, id, slotText, original] = path
  if (!kinds.safeParse(kind).success || !z.uuid().safeParse(id).success) return missing()
  const params = new URL(request.url).searchParams
  const slot = Number(slotText)
  if (slotText && (!/^[1-5]$/.test(slotText) || slot > maxPhotoSlots(kinds.parse(kind)))) {
    return portalResponse(400, '無效的照片位置')
  }
  const get = request.method === 'GET'
  if (original && (request.method !== 'PUT' || !admin)) return portalResponse(405, '不支援此操作')
  if (params.size && (!get || !slotText || params.size !== 1 || !z.uuid().safeParse(params.get('v')).success)) {
    return portalResponse(400, '照片版本不正確')
  }
  const parent = kind === 'household'
    ? db.prepare('SELECT id FROM portal_household_notes WHERE id = ?').bind(id)
    : db.prepare('SELECT id FROM portal_records WHERE kind = ? AND id = ? AND (active = 1 OR ?)').bind(kind, id, Number(admin))
  if (!await parent.first()) return missing()
  if (get && !slotText) {
    if (!admin) {
      const slots = await db.prepare(`SELECT slot, revision, state FROM portal_gallery WHERE kind = ? AND record_id = ?
        AND state = 'ready' ORDER BY slot`).bind(kind, id).all()
      return portalResponse(200, '查詢成功', { slots: slots.results, usedBytes: null })
    }
    const archiveRecipient = await activeRecipient(recipient)
    const slots = db.prepare(`SELECT g.slot, g.revision, g.state, o.state AS originalState FROM portal_gallery g
      LEFT JOIN portal_originals o ON o.revision = g.revision WHERE g.kind = ? AND g.record_id = ? ORDER BY g.slot`).bind(kind, id)
    const queries = [slots, db.prepare(usage)]
    if (archiveRecipient) queries.push(db.prepare('SELECT checked_at AS checkedAt, result FROM portal_archive_status WHERE id = 1'))
    const [list, total, last] = await db.batch<Record<string, unknown>>(queries)
    return portalResponse(200, '查詢成功', { slots: list.results, usedBytes: total.results[0].usedBytes,
      archiveRecipient, archiveStatus: last?.results[0] })
  }
  if (!slotText || (!get && !admin)) return portalResponse(405, '不支援此操作')
  if (get) {
    const row = await db.prepare(`SELECT revision, bytes FROM portal_gallery
      WHERE kind = ? AND record_id = ? AND slot = ? AND state = 'ready'`)
      .bind(kind, id, slot).first<{ revision: string; bytes: number }>()
    if (!row || params.get('v') !== row.revision) return missing()
    const image = await kv.get(key(row.revision), 'arrayBuffer')
    if (!image || image.byteLength !== row.bytes || !checkJpeg(new Uint8Array(image))) {
      return portalResponse(503, '照片尚未同步，請稍後再試')
    }
    return new Response(image, { headers: {
      'Content-Type': 'image/jpeg', 'Cache-Control': 'private, no-store', 'Content-Security-Policy': "default-src 'none'; sandbox",
      'X-Content-Type-Options': 'nosniff', 'Cross-Origin-Resource-Policy': 'same-origin',
    } })
  }
  if (request.method === 'DELETE' || original) {
    const revision = /^"([a-f0-9-]+)"$/.exec(request.headers.get('If-Match') ?? '')?.[1]
    if (!revision || !z.uuid().safeParse(revision).success) return portalResponse(428, '請提供照片版本')
    if (original) return stageOriginal(request, db, kv, kind, id, slot, revision, recipient)
    // 先從可讀清單移除，再刪 KV；中斷可以按原版本重試，不會碰到新照片。
    const row = await db.prepare(`UPDATE portal_gallery SET state = 'removing'
      WHERE kind = ? AND record_id = ? AND slot = ? AND revision = ?
        AND NOT EXISTS (SELECT 1 FROM portal_originals WHERE revision = portal_gallery.revision AND state <> 'archived')
        AND (state <> 'pending' OR created_at < unixepoch() - 300) RETURNING revision`)
      .bind(kind, id, slot, revision).first()
    if (!row) return conflict()
    await kv.delete(key(revision))
    await db.prepare("DELETE FROM portal_gallery WHERE revision = ? AND state = 'removing'").bind(revision).run()
    return portalResponse(200, '照片已移除', true)
  }
  if (request.method !== 'PUT') return portalResponse(405, '不支援此操作')
  if (request.headers.get('Content-Type') !== 'image/jpeg') return portalResponse(415, '只接受壓縮後的 JPEG')
  let image: Uint8Array<ArrayBuffer>
  try {
    image = await readBounded(request, galleryLimits.bytes)
  } catch (error) {
    if (error instanceof LimitExceeded) return portalResponse(413, '照片太大')
    throw error
  }
  if (!checkJpeg(image)) return portalResponse(415, '照片格式不符或含附加資料')
  const revision = crypto.randomUUID()
  // 合併容量檢查與占位，兩個管理員同時上傳不能超額或互相覆寫。
  const reserved = await db.prepare(`INSERT INTO portal_gallery (kind, record_id, slot, revision, bytes)
    SELECT ?, ?, ?, ?, ? WHERE (${usage}) + ? <= ?
    ON CONFLICT DO NOTHING RETURNING revision`)
    .bind(kind, id, slot, revision, image.byteLength, image.byteLength, galleryLimits.stop).first()
  if (!reserved) {
    const size = await db.prepare(usage).first<number>('usedBytes')
    return size === null || size + image.byteLength > galleryLimits.stop ? full() : conflict()
  }
  try {
    await kv.put(key(revision), image)
    const ready = await db.prepare("UPDATE portal_gallery SET state = 'ready' WHERE revision = ? AND state = 'pending' RETURNING revision")
      .bind(revision).first()
    if (!ready) {
      await kv.delete(key(revision))
      return conflict()
    }
    return portalResponse(201, '照片已儲存', { slot, revision })
  } catch {
    // 不確定 KV 是否成功時保留索引及容量，讓管理員看得見並能清理。
    await db.prepare("UPDATE portal_gallery SET state = 'removing' WHERE revision = ? AND state = 'pending'").bind(revision).run()
    return portalResponse(503, '照片暫時無法儲存，請重新載入並移除未完成的照片')
  }
}
