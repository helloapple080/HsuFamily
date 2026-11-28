import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, it, vi } from 'vitest'
import api from '@/lib/api'
import ItinerariesPage from '../page'

vi.mock('@/lib/hosted/mode', () => ({ isHostedMode: true, isCloudflarePortal: true }))

it('查詢區間和關鍵字及顯示跨年的開始與結束日', async () => {
  const request = vi.spyOn(api, 'get').mockResolvedValue({ data: {
    success: true, message: '查詢成功', data: [],
  } })
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const user = userEvent.setup()
  render(<QueryClientProvider client={client}><ItinerariesPage /></QueryClientProvider>)
  await screen.findByText('找不到相關行程')
  request.mockResolvedValue({ data: { success: true, message: '查詢成功', data: [{
    id: '3cc17636-d52e-41ff-be04-02a944189746', title: '跨年旅行', date: '2026-12-30', endDate: '2027-01-03',
    description: null, location: null, participants: [], photos: [], tags: [],
    createdBy: '93b7fe3a-407a-4e13-9da2-2f3d77783ac9', createdAt: '2026-11-28T00:00:00.000Z', updatedAt: '2026-11-28T00:00:00.000Z', version: 1,
  }] } })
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
})
