'use client'

import { useQuery } from '@tanstack/react-query'
import api from '@/lib/api'
import { agendaItems, agendaKey } from '@/lib/hosted/agenda-contract'
import { isCloudflarePortal } from '@/lib/hosted/mode'
import { useAuthStore } from '@/stores/authStore'
import type { ApiResponse } from '@/types/api'

export function useCalendarAgenda(start: string, end: string) {
  const userId = useAuthStore((state) => state.user?.id)
  return useQuery({
    queryKey: [...agendaKey, userId, start, end], enabled: isCloudflarePortal && Boolean(userId),
    queryFn: async ({ signal }) => {
      const { data } = await api.get<ApiResponse<unknown>>('/api/hosted/agenda', { signal, params: { start, end } })
      if (!data.success) throw new Error(data.message)
      return agendaItems.parse(data.data)
    },
  })
}
