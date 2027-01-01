import { CompactEncrypt } from 'jose'
import { archivePublicKey, originalLimits, originalTypes } from './photo-contract'

export async function encryptOriginal(file: File, recipient: string, revision: string) {
  if (!file.size || file.size > originalLimits.plain || !originalTypes.some(type => type === file.type)) {
    throw new RangeError('原圖大小或類型不符')
  }
  const key = await archivePublicKey(recipient)
  return new CompactEncrypt(new Uint8Array(await file.arrayBuffer()))
    .setProtectedHeader({ alg: 'RSA-OAEP-256', enc: 'A256GCM', kid: revision, cty: file.type })
    .encrypt(key)
}
