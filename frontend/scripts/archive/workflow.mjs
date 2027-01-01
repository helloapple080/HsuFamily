import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { compactDecrypt } from 'jose'

export function isFull(now, last) {
  const previous = Date.parse(last)
  const sunday = new Date(now.getTime() + 8 * 3600000).getUTCDay() === 0
  return sunday || !Number.isFinite(previous) || now < previous || now - previous >= 7 * 86400000
}

export function originalReader(key) {
  if (key.asymmetricKeyType !== 'rsa' || key.asymmetricKeyDetails.modulusLength !== 3072) {
    throw new Error('原圖私鑰規格不符')
  }
  return async (revision, raw) => {
    const {protectedHeader: header, plaintext} = await compactDecrypt(raw, key, {
      keyManagementAlgorithms: ['RSA-OAEP-256'], contentEncryptionAlgorithms: ['A256GCM'],
    })
    if (header.kid !== revision || !/^image\/(jpeg|webp|heic|heif|avif|png)$/.test(header.cty)
      || !plaintext.length || plaintext.length > 15 * 1024 * 1024) throw new Error('原圖驗證失敗')
    return Buffer.from(plaintext)
  }
}

// 雲端獨立還原，不得讀取本機的備份快取，也不寫入線上資料。
export async function restore(services, opts) {
  const dir = await mkdtemp(join(tmpdir(), 'family-restore-'))
  try {
    const target = { ...opts, dir }
    await services.fetchDrive({ ...target, files: [opts.manifest] })
    const files = await services.listFiles(target)
    await services.fetchDrive({ ...target, files: files.filter(name => name !== opts.manifest) })
    return await services.verify(target)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

export async function archive(services, options) {
  const { manifest, files } = await services.snapshot(options)
  const opts = { ...options, manifest }
  const local = await services.verify(opts)
  if (!opts.cloud) return { manifest, result: 'local' }
  try {
    // 每次核對遠端摘要；每週、首次或有新暫存原圖，再獨立下載整組演練。
    await services.syncDrive({ ...opts, files })
    if (opts.full || opts.hasStaged !== false) {
      const cloud = await restore(services, opts)
      if (JSON.stringify(cloud.files) !== JSON.stringify(local.files) ||
          JSON.stringify(cloud.originals) !== JSON.stringify(local.originals)) {
        throw new Error('清單與本機不符')
      }
      if (cloud.originals.length) await services.release(cloud.originals)
    }
  } catch {
    throw new Error('drive_error')
  }
  return { manifest, result: 'verified' }
}
