import { galleryLimits } from './photo-contract'
import { checkJpeg } from './gallery-jpeg'

export async function compressPhoto(file: File): Promise<Blob> {
  if (!file.size || file.size > 20 * 1024 * 1024) throw new RangeError('原圖大小不符')
  const url = URL.createObjectURL(file)
  const canvas = document.createElement('canvas')
  try {
    const img = new Image()
    img.src = url
    await img.decode()
    if (!img.naturalWidth || !img.naturalHeight || img.naturalWidth * img.naturalHeight > 50_000_000) {
      throw new RangeError('原圖尺寸不符')
    }
    const ctx = canvas.getContext('2d', { alpha: false })
    if (!ctx) throw new Error('無法處理照片')
    for (const [side, quality] of [[galleryLimits.side, 0.82], [1120, 0.72], [900, 0.68], [640, 0.62]]) {
      const scale = Math.min(1, side / Math.max(img.naturalWidth, img.naturalHeight))
      canvas.width = Math.max(1, Math.round(img.naturalWidth * scale))
      canvas.height = Math.max(1, Math.round(img.naturalHeight * scale))
      ctx.fillStyle = '#fff'
      ctx.fillRect(0, 0, canvas.width, canvas.height)
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
      const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/jpeg', quality))
      if (!blob || blob.size > galleryLimits.bytes) continue
      const data = checkJpeg(new Uint8Array(await blob.arrayBuffer()), true)
      if (data) return new Blob([data], { type: 'image/jpeg' })
    }
    throw new RangeError('無法將照片縮小到安全範圍')
  } finally {
    URL.revokeObjectURL(url)
    canvas.width = canvas.height = 0
  }
}
