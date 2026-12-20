import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'
import api from '@/lib/api'
import { useAuthStore } from '@/stores/authStore'
import type { Itinerary } from '@/types/event'
import ItinerariesPage from '../page'

vi.mock('@/lib/hosted/mode', () => ({ isHostedMode: true, isCloudflarePortal: true }))

const trip: Itinerary = {
  id: '3cc17636-d52e-41ff-be04-02a944189746', title: '跨年旅行', date: '2026-12-30', endDate: '2027-01-03',
  description: null, location: null, participants: [], photos: [], tags: [],
  createdBy: '93b7fe3a-407a-4e13-9da2-2f3d77783ac9', createdAt: '2026-11-28T00:00:00.000Z', updatedAt: '2026-11-28T00:00:00.000Z', version: 1,
}

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(<QueryClientProvider client={client}><ItinerariesPage /></QueryClientProvider>)
  return userEvent.setup()
}

afterEach(() => {
  window.history.replaceState(null, '', '/')
  useAuthStore.getState().logout()
})

it('查詢區間和關鍵字及顯示跨年的開始與結束日', async () => {
  const request = vi.spyOn(api, 'get').mockResolvedValue({ data: {
    success: true, message: '查詢成功', data: [],
  } })
  const user = renderPage()
  await screen.findByText('找不到相關行程')
  request.mockResolvedValue({ data: { success: true, message: '查詢成功', data: [trip] } })
  await user.type(screen.getByLabelText('搜尋行程'), '旅行')
  fireEvent.change(screen.getByLabelText('查詢起日'), { target: { value: '2027-01-03' } })
  fireEvent.change(screen.getByLabelText('查詢迄日'), { target: { value: '2027-01-02' } })
  await user.click(screen.getByRole('button', { name: '搜尋' }))
  expect(screen.getByRole('alert')).toHaveTextContent('查詢迄日不能早於起日')
  expect(request).toHaveBeenCalledTimes(1)
  fireEvent.change(screen.getByLabelText('查詢迄日'), { target: { value: '2027-01-04' } })
  await user.click(screen.getByRole('button', { name: '搜尋' }))
  await waitFor(() => expect(request).toHaveBeenLastCalledWith('/api/hosted/itineraries/search', expect.objectContaining({
    params: expect.objectContaining({ keyword: '旅行', from: '2027-01-03', to: '2027-01-04' }),
  })))
  expect(await screen.findByText('2026-12-30 ～ 2027-01-03')).toBeVisible()
  expect(screen.getByRole('article')).not.toHaveTextContent('0 人')
})

it('只查關鍵字時也以日期和識別碼續查；失敗保留已讀頁，重試接續載入', async () => {
  const page = Array.from({ length: 20 }, (_, index) => ({
    ...trip, id: `00000000-0000-4000-8000-0000000000${99 - index}`, title: `旅行 ${index + 1}`,
  }))
  const request = vi.spyOn(api, 'get')
    .mockResolvedValueOnce({ data: { success: true, message: '查詢成功', data: [] } })
    .mockResolvedValueOnce({ data: { success: true, message: '查詢成功', data: page } })
    .mockRejectedValueOnce(new Error('連線中斷'))
    .mockResolvedValueOnce({ data: { success: true, message: '查詢成功', data: [{ ...trip, title: '早期旅行', date: '2001-01-01' }] } })
  const user = renderPage()
  await screen.findByText('找不到相關行程')
  await user.type(screen.getByLabelText('搜尋行程'), ' 旅行 ')
  await user.click(screen.getByRole('button', { name: '搜尋' }))
  await user.click(await screen.findByRole('button', { name: '載入更多' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('載入')
  expect(screen.getByText('旅行 20')).toBeVisible()
  await user.click(screen.getByRole('button', { name: /重試/ }))
  expect(await screen.findByText('早期旅行')).toBeVisible()
  expect(request).toHaveBeenLastCalledWith('/api/hosted/itineraries/search', expect.objectContaining({
    params: expect.objectContaining({ keyword: '旅行', cursorDate: '2026-12-30', cursorId: '00000000-0000-4000-8000-000000000080' }),
  }))
  expect(screen.queryByRole('button', { name: '載入更多' })).not.toBeInTheDocument()
})

it('行程連結直接讀取指定行程及當時的同行名單；可回到全部行程', async () => {
  window.history.replaceState(null, '', `/itineraries#${trip.id}`)
  const detail = { ...trip, participants: [{ memberId: '1234567890abcdef12345678', name: '舊名' }], tags: ['跨年'] }
  const request = vi.spyOn(api, 'get').mockImplementation(async (url) => ({
    data: { success: true, message: '查詢成功', data: url === `/api/hosted/itineraries/${trip.id}` ? detail : [{ ...trip, title: '最近的行程' }] },
  }))
  const user = renderPage()
  expect(await screen.findByText('跨年旅行')).toBeVisible()
  expect(screen.getByRole('article')).toHaveTextContent('舊名')
  expect(screen.getByText('跨年')).toBeVisible()
  expect(request).toHaveBeenCalledTimes(1)
  await user.click(screen.getByRole('button', { name: /全部行程/ }))
  expect(await screen.findByText('最近的行程')).toBeVisible()
  expect(window.location.hash).toBe('')
})

it('連結的行程不存在時不以清單的第一筆代替', async () => {
  window.history.replaceState(null, '', `/itineraries#${trip.id}`)
  vi.spyOn(api, 'get').mockImplementation(async (url) => ({
    data: { success: true, message: '查詢成功', data: url === `/api/hosted/itineraries/${trip.id}` ? { ...trip, id: trip.createdBy } : [trip] },
  }))
  renderPage()
  expect(await screen.findByRole('alert')).toHaveTextContent('行程')
  expect(screen.queryByRole('article')).not.toBeInTheDocument()
})

it('私人站顯示日曆與雲端硬碟連結，刪除時不要求先刪站內照片', async () => {
  useAuthStore.setState({ isAdmin: true })
  const description = 'https://drive.google.com/drive/folders/abc'
  vi.spyOn(api, 'get').mockResolvedValue({ data: { success: true, message: '查詢成功', data: [{ ...trip, description }] } })
  const user = renderPage()
  expect(await screen.findByRole('link', { name: /雲端硬碟/ })).toHaveAttribute('href', description)
  expect(screen.getByRole('button', { name: '加入日曆：跨年旅行' })).toBeVisible()
  await user.click(screen.getByRole('button', { name: /刪除行程/ }))
  expect(screen.getByRole('dialog')).not.toHaveTextContent('照片')
})
