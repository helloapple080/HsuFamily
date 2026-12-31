import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import api from '@/lib/api'
import { subscription, type Subscription } from '@/lib/hosted/reminders'
import type { ApiResponse } from '@/types/api'

const path = '/api/hosted/reminders'
export function useReminders(userId: string) {
  const client = useQueryClient()
  const queryKey = ['reminders', userId] as const
  const settings = useQuery({
    queryKey, refetchOnWindowFocus: false,
    queryFn: async ({ signal }) => {
      const { data } = await api.get<ApiResponse<unknown>>(path, { signal })
      return subscription.parse(data.data)
    },
  })
  const save = useMutation({
    mutationFn: async ({ version, categories, leadDays }: Subscription) => {
      await api.put(path, { categories, leadDays }, { headers: { 'If-Match': '"' + version + '"' } })
    },
    onSettled: () => client.invalidateQueries({ queryKey }),
  })
  return { settings, save }
}
