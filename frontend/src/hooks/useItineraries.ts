'use client'

import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import type { Itinerary, UpsertItineraryRequest } from '@/types/event'
import type { ApiResponse } from '@/types/api'
import api from '@/lib/api'
import { toast } from 'sonner'
import { isAxiosError } from 'axios'
import { isDemoMode } from '@/lib/demo/config'
import { demoItineraries } from '@/lib/demo/fixtures'
import { rejectDemoWrite } from '@/lib/demo/actions'
import { isVersionConflict, versionConflictMessage, versionHeaders, type RecordVersion } from '@/lib/recordVersion'
import { agendaKey } from '@/lib/hosted/agenda-contract'

interface ItineraryPageParam {
  cursorDate?: string
  cursorId?: string
}

export interface ItineraryDates {
  from?: string
  to?: string
}

export function useItineraries(query?: string, { from, to }: ItineraryDates = {}) {
  return useInfiniteQuery({
    queryKey: ['itineraries', query, from, to],
    queryFn: async ({ pageParam, signal }) => {
      if (isDemoMode) {
        const keyword = query?.trim().toLocaleLowerCase('zh-TW')
        return demoItineraries.filter((item) => !keyword || [item.title, item.description, item.location, ...item.tags]
          .filter(Boolean)
          .some((value) => value?.toLocaleLowerCase('zh-TW').includes(keyword)))
      }
      const { cursorDate, cursorId } = pageParam
      const keyword = query?.trim()
      if (keyword) {
        const res = await api.get<ApiResponse<Itinerary[]>>('/api/hosted/itineraries/search', {
          signal,
          params: { keyword, from, to, cursorDate, cursorId, limit: from || to ? 20 : 50 },
        })
        if (!res.data.success) throw new Error(res.data.message)
        return res.data.data ?? []
      }

      const res = await api.get<ApiResponse<Itinerary[]>>('/api/hosted/itineraries', {
        signal,
        params: {
          query,
          from,
          to,
          cursorDate,
          cursorId,
          pageSize: 20,
        },
      })
      if (!res.data.success) throw new Error(res.data.message)
      return res.data.data ?? []
    },
    initialPageParam: {} as ItineraryPageParam,
    getNextPageParam: (lastPage) => {
      if (query?.trim() && !from && !to) return undefined
      if (lastPage.length < 20) return undefined
      const lastItem = lastPage[lastPage.length - 1]
      return {
        cursorDate: lastItem.date,
        cursorId: lastItem.id,
      }
    },
  })
}

// Create/Update/Delete mutations
export function useCreateItinerary() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (data: UpsertItineraryRequest) => {
      if (isDemoMode) return rejectDemoWrite()
      const res = await api.post<ApiResponse<Itinerary>>('/api/hosted/itineraries', data)
      if (!res.data.success) throw new Error(res.data.message)
      return res.data.data
    },
    onSuccess: () => {
      toast.success('新增行程成功')
      queryClient.invalidateQueries({ queryKey: ['itineraries'] })
      queryClient.invalidateQueries({ queryKey: agendaKey })
    },
    onError: (err: Error) => toast.error('新增失敗', { description: err.message }),
  })
}

export function useUpdateItinerary() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async ({ id, data, version }: RecordVersion & { data: UpsertItineraryRequest }) => {
      if (isDemoMode) return rejectDemoWrite()
      const res = await api.put<ApiResponse<Itinerary>>(`/api/hosted/itineraries/${id}`, data, versionHeaders(version))
      if (!res.data.success) throw new Error(res.data.message)
      return res.data.data
    },
    onSuccess: () => {
      toast.success('更新行程成功')
      queryClient.invalidateQueries({ queryKey: ['itineraries'] })
      queryClient.invalidateQueries({ queryKey: agendaKey })
    },
    onError: (err: Error) => {
      if (!isVersionConflict(err)) toast.error('更新失敗', { description: err.message })
    },
  })
}

export function useDeleteItinerary() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (record: string | RecordVersion) => {
      if (isDemoMode) return rejectDemoWrite()
      const { id, version } = typeof record === 'string' ? { id: record } : record
      const res = await api.delete<ApiResponse<null>>(`/api/hosted/itineraries/${id}`, versionHeaders(version))
      if (!res.data.success) throw new Error(res.data.message)
      return id
    },
    onSuccess: () => {
      toast.success('已刪除行程')
      queryClient.invalidateQueries({ queryKey: ['itineraries'] })
      queryClient.invalidateQueries({ queryKey: agendaKey })
    },
    onError: (error: Error) => toast.error('刪除失敗', {
      description: isVersionConflict(error) ? versionConflictMessage
        : isAxiosError<ApiResponse<null>>(error) ? error.response?.data?.message ?? '請稍後再試' : error.message,
    }),
  })
}
