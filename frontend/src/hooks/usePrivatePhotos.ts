'use client'

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { z } from 'zod'
import api from '@/lib/api'
import { maxPhotoSlots, type GalleryKind } from '@/lib/hosted/photo-contract'
import { isCloudflarePortal } from '@/lib/hosted/mode'
import { compressPhoto } from '@/lib/hosted/compress-photo'
import { useAuthStore } from '@/stores/authStore'
import type { ApiResponse } from '@/types/api'

interface PhotoSlot {
  slot: number
  revision?: string
  state?: 'ready' | 'pending' | 'removing'
}

export function usePrivatePhotos(kind: GalleryKind, id: string, enabled: boolean) {
  const userId = useAuthStore((state) => state.user?.id)
  const client = useQueryClient()
  const key = ['private-photos', userId, kind, id] as const
  const base = `/api/hosted/photos/${kind}/${id}`
  const slot = z.number().int().min(1).max(maxPhotoSlots(kind))
  const photoSlot = z.union([
    slot.transform((value): PhotoSlot => ({ slot: value })),
    z.object({ slot, revision: z.uuid(), state: z.enum(['ready', 'pending', 'removing']).optional() }),
  ])
  const list = useQuery({
    queryKey: key,
    enabled: enabled && Boolean(userId),
    queryFn: async ({ signal }) => {
      const { data } = await api.get<ApiResponse<unknown>>(base, { signal })
      const slots = z.array(photoSlot).max(maxPhotoSlots(kind))
      return isCloudflarePortal
        ? z.object({ slots, usedBytes: z.number().int().nonnegative().nullable() }).parse(data.data)
        : { slots: slots.parse(data.data), usedBytes: 0 }
    },
  })
  const refresh = () => client.invalidateQueries({ queryKey: key })
  const upload = useMutation({
    mutationFn: async ({ file, slot }: { file: File; slot: number }) => {
      const image = isCloudflarePortal ? await compressPhoto(file) : file
      await api.put(`${base}/${slot}`, image, { headers: { 'Content-Type': image.type } })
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
