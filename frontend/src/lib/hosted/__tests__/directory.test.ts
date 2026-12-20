import { it, expect, vi } from 'vitest'
import api from '@/lib/api'
import { getRecordPages } from '../record-pages'
import { collectRecords, toCsv } from '../directory'

const id = '01110000-0000-4000-8000-000000000001'
const row = { id, version: 1, kind: 'members', updatedAt: '2026-12-01T00:00:00.000Z', fields: { name: '=HYPERLINK("a")' } } as const

it('沿用伺服器游標抓取下一批成員，不把分批當作只有一頁', async () => {
  vi.spyOn(api, 'get').mockImplementation(async (_url, config) => (config?.params as { after?: string } | undefined)?.after === id
    ? { data: { success: true, data: [2] }, headers: {} }
    : { data: { success: true, data: [1] }, headers: { 'portal-next-record': id } })
  expect(await getRecordPages('members', new AbortController().signal)).toEqual([1, 2])
})

it('CSV 在試算表開啟不會把標題當成公式，保留引號', () => {
  expect(toCsv([row])).toContain('"\'=HYPERLINK(""a"")"')
})

it('備忘讀取途中失敗，不允許把部分資料下載成完整副本', async () => {
  vi.spyOn(api, 'post').mockImplementation(async (_url, body) => {
    if ((body as { area: string }).area === 'household') throw new Error('interrupted')
    return { data: { success: true, data: { items: [row], after: null } } }
  })
  await expect(collectRecords(new AbortController().signal)).rejects.toThrow('interrupted')
})
