import { useInfiniteQuery, useMutation } from '@tanstack/react-query'
import { useEffect, useRef } from 'react'
import api from '@/lib/api'
import { collectRecords, toCsv } from '@/lib/hosted/directory'
import { searchResults } from '@/lib/hosted/directory-contract'
import { taipeiToday } from '@/lib/hosted/civil-date'
import { downloadFile } from '@/lib/download'
import type { ApiResponse } from '@/types/api'

export function useFamilySearch(term: string) {
  return useInfiniteQuery({
    queryKey: ['family-search', term], enabled: Boolean(term), gcTime: 0, staleTime: 0,
    initialPageParam: 0,
    queryFn: async ({ pageParam, signal }) => {
      const { data } = await api.post<ApiResponse<unknown>>('/api/hosted/search', { term, offset: pageParam }, { signal })
      if (!data.success) throw new Error('無法搜尋')
      return searchResults.parse(data.data)
    },
    getNextPageParam: (last, pages) => last.more ? pages.length * 20 : undefined,
  })
}

export function useFamilyExport() {
  const controller = useRef<AbortController | null>(null)
  useEffect(() => () => controller.current?.abort(), [])
  return useMutation({
    retry: false, gcTime: 0,
    mutationFn: async (format: 'json' | 'csv') => {
      controller.current?.abort()
      const request = new AbortController()
      controller.current = request
      const rows = await collectRecords(request.signal)
      request.signal.throwIfAborted()
      const filename = 'family-' + taipeiToday() + '.' + format
      if (format === 'json') {
        downloadFile(filename, 'application/json', JSON.stringify({ format: 'HsuFamily/v1', exportedAt: new Date(), records: rows }))
      } else {
        downloadFile(filename, 'text/csv;charset=utf-8', toCsv(rows))
      }
      return rows.length
    },
  })
}
