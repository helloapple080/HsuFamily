import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { AxiosError } from 'axios'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, it, vi } from 'vitest'
import api from '@/lib/api'
import type { Itinerary } from '@/types/event'
import type { Member } from '@/types/member'
import { ItineraryDialog } from '../ItineraryDialog'

vi.mock('@/lib/hosted/mode', () => ({ isHostedMode: true, isCloudflarePortal: true }))

const member: Member = {
  id: '00000000-0000-4000-8000-000000000001', name: '測試家人', title: '家人',
  birthday: '2000-01-01', sortOrder: 1, isActive: true, version: 1,
}
const hidden = { ...member, id: '00000000-0000-4000-8000-000000000002', name: '隱藏家人', isActive: false }
const renamed = { ...member, id: '00000000-0000-4000-8000-000000000003', name: '現在的名字' }
const trip: Itinerary = {
  id: '00000000-0000-4000-8000-000000000004', version: 2, title: '舊行程', date: '2025-12-25',
  photos: [], tags: ['冬季，限定', '過期標籤'], notes: '保留舊筆記', linkedEventId: '123456789012345678901234',
  participants: [{ memberId: renamed.id, name: '以前的名字' }, { memberId: '123456789012345678901234', name: '舊名單' }],
  createdBy: '00000000-0000-4000-8000-000000000005', createdAt: '2025-12-26T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z',
}

const members = { data: { success: true, message: '查詢成功', data: [member, hidden, renamed] } }

async function openDialog(itinerary?: Itinerary) {
  const user = userEvent.setup()
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(<QueryClientProvider client={client}><ItineraryDialog itinerary={itinerary}>
    <button>行程表單</button>
  </ItineraryDialog></QueryClientProvider>)
  await user.click(screen.getByRole('button', { name: '行程表單' }))
  return user
}

it('新增時只選用可見成員，僅保存識別碼與姓名；標籤去空白與重複', async () => {
  vi.spyOn(api, 'get').mockResolvedValue(members)
  const post = vi.spyOn(api, 'post').mockResolvedValue({ data: { success: true, message: '已儲存', data: trip } })
  const user = await openDialog()
  await user.type(screen.getByLabelText('標題'), '海邊旅行')
  fireEvent.change(screen.getByLabelText('開始日期'), { target: { value: '2027-05-06' } })
  await user.click(await screen.findByRole('checkbox', { name: /測試家人/ }))
  expect(screen.queryByRole('checkbox', { name: /隱藏家人/ })).not.toBeInTheDocument()
  await user.type(screen.getByLabelText('標籤'), ' 海邊， 野餐,海邊、 租車 ')
  await user.click(screen.getByRole('button', { name: '儲存' }))
  await waitFor(() => expect(post).toHaveBeenCalledWith('/api/hosted/itineraries', expect.objectContaining({
    title: '海邊旅行', tags: ['海邊', '野餐', '租車'], participants: [{ memberId: member.id, name: '測試家人' }],
  })))
})

it('增加同行者仍保留舊姓名、舊識別碼、未移除的標籤與開啟時版本', async () => {
  vi.spyOn(api, 'get').mockResolvedValue(members)
  const put = vi.spyOn(api, 'put').mockResolvedValue({ data: { success: true, message: '已儲存', data: trip } })
  const user = await openDialog(trip)
  await user.click(await screen.findByRole('checkbox', { name: /測試家人/ }))
  expect(screen.getByRole('checkbox', { name: /以前的名字/ })).toBeChecked()
  expect(screen.getByRole('checkbox', { name: /舊名單/ })).toBeChecked()
  await user.click(screen.getByRole('button', { name: /移除標籤：過期標籤/ }))
  await user.type(screen.getByLabelText('標籤'), '雪景')
  await user.click(screen.getByRole('button', { name: '儲存' }))
  await waitFor(() => expect(put).toHaveBeenCalledWith(`/api/hosted/itineraries/${trip.id}`, expect.objectContaining({
    tags: ['冬季，限定', '雪景'], notes: '保留舊筆記', linkedEventId: '123456789012345678901234',
    participants: [...trip.participants, { memberId: member.id, name: '測試家人' }],
  }), { headers: { 'If-Match': '"2"' } }))
})

it('名冊讀取失敗可重試，未操作的舊資料不會清空；可取消勾選舊名單', async () => {
  vi.spyOn(api, 'get').mockRejectedValueOnce(new Error('連線中斷')).mockResolvedValueOnce(members)
  const put = vi.spyOn(api, 'put').mockResolvedValue({ data: { success: true, message: '已儲存', data: trip } })
  const user = await openDialog(trip)
  expect(await screen.findByRole('alert')).toHaveTextContent('成員')
  await user.click(screen.getByRole('button', { name: /重試/ }))
  await user.click(await screen.findByRole('checkbox', { name: /舊名單/ }))
  await user.click(screen.getByRole('button', { name: '儲存' }))
  await waitFor(() => expect(put).toHaveBeenCalledWith(`/api/hosted/itineraries/${trip.id}`, expect.objectContaining({
    tags: ['冬季，限定', '過期標籤'], participants: [{ memberId: renamed.id, name: '以前的名字' }],
  }), { headers: { 'If-Match': '"2"' } }))
})

it.each([
  ['長'.repeat(101), /100/],
  [Array.from({ length: 29 }, (_, i) => String(i)).join(','), /30/],
] as const)('標籤超出長度或總數時，將錯誤關聯至輸入欄位（%#）', async (value, message) => {
  vi.spyOn(api, 'get').mockResolvedValue(members)
  const put = vi.spyOn(api, 'put').mockResolvedValue({ data: { success: true, message: '已儲存', data: trip } })
  const user = await openDialog(trip)
  const tags = screen.getByLabelText('標籤')
  fireEvent.change(tags, { target: { value } })
  await user.click(screen.getByRole('button', { name: '儲存' }))
  expect(await screen.findByRole('alert')).toHaveTextContent(message)
  expect(tags).toHaveAttribute('aria-invalid', 'true')
  expect(tags).toHaveAccessibleDescription(message)
  expect(put).not.toHaveBeenCalled()
})

it('手機搜尋名冊按下輸入鍵不會儲存行程，輸入稱謂可找到對應成員', async () => {
  const family = Array.from({ length: 9 }, (_, index) => ({
    ...member, id: `00000000-0000-4000-8000-00000000000${index}`, title: `測試稱謂${index}`,
  }))
  vi.spyOn(api, 'get').mockResolvedValue({ data: { success: true, message: '查詢成功', data: family } })
  const put = vi.spyOn(api, 'put').mockResolvedValue({ data: { success: true, message: '已儲存', data: trip } })
  const user = await openDialog(trip)
  await user.type(await screen.findByRole('searchbox'), '稱謂8{Enter}')
  expect(screen.getByRole('checkbox', { name: /測試稱謂8/ })).toBeVisible()
  expect(put).not.toHaveBeenCalled()
})

it('行程儲存失敗時以中文提示並保留已選的參加名單', async () => {
  vi.spyOn(api, 'get').mockResolvedValue(members)
  vi.spyOn(api, 'put').mockRejectedValue(new AxiosError('Network Error'))
  const user = await openDialog(trip)
  await user.click(await screen.findByRole('checkbox', { name: /測試家人/ }))
  await user.click(screen.getByRole('button', { name: '儲存' }))
  expect(await screen.findByRole('alert')).toHaveTextContent(/儲存|連線/)
  expect(screen.getByRole('checkbox', { name: /測試家人/ })).toBeChecked()
})
