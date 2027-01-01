'use client'

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { z } from 'zod'
import { isAxiosError } from 'axios'
import api from '@/lib/api'
import { maxPhotoSlots, originalLimits, originalTypes, type GalleryKind } from '@/lib/hosted/photo-contract'
import { isCloudflarePortal } from '@/lib/hosted/mode'
import { compressPhoto } from '@/lib/hosted/compress-photo'
import { useAuthStore } from '@/stores/authStore'
import type { ApiResponse } from '@/types/api'

interface PhotoSlot {
  slot: number
  revision?: string
  state?: 'ready' | 'pending' | 'removing'
  originalState?: 'pending' | 'ready' | 'removing' | 'archived' | null
}

const archiveStatus = z.object({
  checkedAt: z.number().int().nonnegative(),
  result: z.enum(['local', 'verified', 'drive_error', 'failed']),
}).transform(status => {
  const age = Date.now() - status.checkedAt * 1000
  return { ...status, stale: age > 48 * 3600 * 1000, verified: status.result === 'verified' && age >= 0 && age <= 48 * 3600 * 1000 }
})

interface Upload {
  file: File
  slot: number
  recipient?: string
}

export function usePrivatePhotos(kind: GalleryKind, id: string, enabled: boolean) {
  const userId = useAuthStore((state) => state.user?.id)
  const client = useQueryClient()
  const key = ['private-photos', userId, kind, id] as const
  const base = `/api/hosted/photos/${kind}/${id}`
  const slot = z.number().int().min(1).max(maxPhotoSlots(kind))
  const photoSlot = z.union([
    slot.transform((value): PhotoSlot => ({ slot: value })),
    z.object({ slot, revision: z.uuid(), state: z.enum(['ready', 'pending', 'removing']).optional(),
      originalState: z.enum(['pending', 'ready', 'removing', 'archived']).nullish() }),
  ])
  const list = useQuery({
    queryKey: key,
    enabled: enabled && Boolean(userId),
    queryFn: async ({ signal }) => {
      const { data } = await api.get<ApiResponse<unknown>>(base, { signal })
      const slots = z.array(photoSlot).max(maxPhotoSlots(kind))
      return z.object({ slots, usedBytes: z.number().int().nonnegative().nullable(),
        archiveRecipient: z.string().min(1).max(600).optional(), archiveStatus: archiveStatus.optional(),
      }).parse(isCloudflarePortal ? data.data : { slots: data.data, usedBytes: 0 })
    },
  })
  const refresh = () => client.invalidateQueries({ queryKey: key })
  const upload = useMutation({
    mutationFn: async ({ file, slot, recipient }: Upload) => {
      const image = isCloudflarePortal ? await compressPhoto(file) : file
      const path = `${base}/${slot}`
      const preview = await api.put<ApiResponse<unknown>>(path, image, { headers: { 'Content-Type': image.type } })
      if (!isCloudflarePortal || !recipient) return 'preview'
      // 預覽已獨立儲存。原圖失敗仍刷新清單，不自動重試兩階段寫入。
      if (file.size > originalLimits.plain || !originalTypes.some(type => type === file.type)) return 'unsupported'
      try {
        const { revision } = z.object({ slot: z.literal(slot), revision: z.uuid() }).parse(preview.data.data)
        const { encryptOriginal } = await import('@/lib/hosted/encrypt-original')
        const encrypted = await encryptOriginal(file, recipient, revision)
        const result = await api.put<ApiResponse<unknown>>(path + '/original', encrypted, {
          headers: { 'Content-Type': 'application/jose', 'If-Match': `"${revision}"`, 'X-Archive-Recipient': recipient },
          timeout: 120000,
        })
        z.object({ revision: z.literal(revision), state: z.literal('ready') }).parse(result.data.data)
        return 'staged'
      } catch (error) {
        return isAxiosError(error) && error.response?.status === 507 ? 'full' : 'unconfirmed'
      }
    },
    onSuccess: refresh,
  })
  const remove = useMutation({
    mutationFn: async ({ slot, revision }: PhotoSlot) => {
      await api.delete(`${base}/${slot}`, revision ? { headers: { 'If-Match': `"${revision}"` } } : undefined)
    },
    onSuccess: refresh,
  })
  return { base, list, upload, remove }
}
