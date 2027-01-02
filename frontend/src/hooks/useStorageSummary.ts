import { useQuery } from '@tanstack/react-query'
import { z } from 'zod'
import api from '@/lib/api'
import { storageSummary } from '@/lib/hosted/storage-contract'
import { useAuthStore } from '@/stores/authStore'

const response = z.object({ success: z.literal(true), data: storageSummary })

export function useStorageSummary() {
  const user = useAuthStore(state => state.user)
  return useQuery({
    queryKey: ['storage-summary', user?.id],
    enabled: user?.role === 'Admin',
    staleTime: 0,
    queryFn: async ({ signal }) => {
      const { data } = await api.get<unknown>('/api/hosted/storage', { signal })
      return response.parse(data).data
    },
  })
}
