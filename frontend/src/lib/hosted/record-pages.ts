import { z } from 'zod'
import api from '@/lib/api'
import type { ApiResponse } from '@/types/api'

export async function getRecordPages<T>(area: 'members' | 'worship', signal: AbortSignal) {
  const items: T[] = []
  const seen = new Set<string>()
  let after: string | undefined
  do {
    const res = await api.get<ApiResponse<T[]>>('/api/hosted/' + area, { signal, ...(after ? { params: { after } } : {}) })
    if (!res.data.success || !Array.isArray(res.data.data)) throw new Error('無法讀取家庭資料')
    items.push(...res.data.data)
    after = z.uuid().optional().parse(res.headers?.['portal-next-record'])
    if (after) {
      if (seen.has(after) || seen.size >= 20) throw new Error('資料量過大，請聯絡管理員')
      seen.add(after)
    }
  } while (after)
  return items
}
