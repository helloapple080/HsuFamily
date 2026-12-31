import { galleryLimits } from './photo-contract'

// 僅接受相機照片經 canvas 輸出的單掃描基線 JPEG。這是結構檢查，不是解碼器。
// 裝置端移除附帶的描述段；伺服器拒收含 EXIF、ICC、註解等附加資料的檔案。
export function checkJpeg(bytes: Uint8Array<ArrayBuffer>, strip = false): Uint8Array<ArrayBuffer> | null {
  const word = (i: number) => bytes[i] * 256 + bytes[i + 1]
  if (word(0) !== 0xffd8 || word(bytes.length - 2) !== 0xffd9) return null
  let i = 2, components = 0, quant = false, huffman = false
  const output = strip ? new Uint8Array(bytes.length) : null
  let copied = 0, start = 0
  while (i < bytes.length - 2) {
    if (bytes[i] !== 255) return null
    const marker = bytes[i + 1], size = word(i + 2), next = i + 2 + size
    if (!Number.isInteger(size) || size < 2 || next > bytes.length - 2) return null
    if (marker === 0xdb) {
      if (size < 67) return null
      quant = true
    } else if (marker === 0xc4) {
      if (size < 20) return null
      huffman = true
    } else if (marker === 0xc0) {
      if (components || bytes[i + 4] !== 8) return null
      components = bytes[i + 9]
      if (![1, 3].includes(components) || size !== 8 + 3 * components) return null
      for (const side of [word(i + 5), word(i + 7)]) if (!side || side > galleryLimits.side) return null
    } else if (marker === 0xda) {
      if (!components || !quant || !huffman || bytes[i + 4] !== components ||
        size !== 6 + 2 * components || next >= bytes.length - 2 || word(next - 3) !== 63 || bytes[next - 1] !== 0) return null
      for (let p = next; p < bytes.length - 2;) {
        const at = bytes.indexOf(255, p)
        if (at === bytes.length - 2) break
        if (at < 0 || (bytes[at + 1] !== 0 && (bytes[at + 1] < 208 || bytes[at + 1] > 215))) return null
        p = at + 2
      }
      if (!output) return bytes
      output.set(bytes.subarray(start), copied)
      return output.subarray(0, copied + bytes.length - start)
    } else if (marker === 0xfe || (marker >= 0xe0 && marker <= 0xef)) {
      if (output) {
        output.set(bytes.subarray(start, i), copied)
        copied += i - start
        start = next
      } else if (marker !== 0xe0 || size !== 16 || word(i + 4) !== 0x4a46 ||
        word(i + 6) !== 0x4946 || bytes[i + 8] || word(next - 2)) return null
    } else if (marker !== 0xdd || size !== 4) return null
    i = next
  }
  return null
}
