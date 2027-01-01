export type PhotoKind = 'members' | 'itineraries' | 'worship'

export type GalleryKind = PhotoKind | 'household' | 'events'
export const galleryLimits = { bytes: 300_000, side: 1280, warn: 800_000_000, stop: 900_000_000 } as const
export const originalLimits = { plain: 4 * 1024 * 1024, encrypted: 6 * 1024 * 1024 } as const
export const originalTypes = ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif', 'image/avif'] as const

export async function archivePublicKey(recipient: string): Promise<CryptoKey> {
  if (recipient.length > 600) throw new Error('備份公鑰格式不符')
  const bytes = Uint8Array.from(atob(recipient), c => c.charCodeAt(0))
  const key = await crypto.subtle.importKey('spki', bytes, { name: 'RSA-OAEP', hash: 'SHA-256' }, false, ['encrypt'])
  if ((key.algorithm as RsaKeyAlgorithm).modulusLength !== 3072) throw new Error('備份公鑰長度不符')
  return key
}

export function maxPhotoSlots(kind: GalleryKind) {
  return kind === 'members' ? 1 : 5
}
