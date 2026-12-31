import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'
import { useAuthStore } from '@/stores/authStore'
import PrivatePhotos from '@/components/features/media/PrivatePhotos'
import { ReminderSettings } from './reminder-settings'

const api = vi.hoisted(() => ({ get: vi.fn(), put: vi.fn() }))
vi.mock('@/lib/api', () => ({ default: api }))
vi.mock('@/lib/hosted/mode', () => ({ isCloudflarePortal: true, isHostedMode: true }))
function mount(admin: boolean, enabled = true) {
  const id = '10000000-0000-4000-8000-000000000001'
  useAuthStore.getState().login({ id, username: 'test', displayName: '測試', email: 'family@example.test',
    role: admin ? 'Admin' : 'User', remindersEnabled: enabled, galleryEnabled: enabled })
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(<QueryClientProvider client={client}>
    <ReminderSettings />
    <PrivatePhotos kind="household" id={id} title="濾心" />
  </QueryClientProvider>)
  return client
}
afterEach(() => { vi.clearAllMocks(); useAuthStore.getState().logout() })

it('未綁定不展示空按鈕，也不預載私人資料', () => {
  mount(true, false)
  expect(screen.queryByText('我的 Email 提醒')).toBeNull()
  expect(screen.queryByRole('button', { name: '查看照片：濾心' })).toBeNull()
  expect(api.get).not.toHaveBeenCalled()
})
it('開啟後才讀取；管理員可拍照，安全容量滿時停止上傳', async () => {
  mount(true)
  expect(api.get).not.toHaveBeenCalled()
  api.get.mockResolvedValueOnce({ data: { data: { slots: [], usedBytes: 899000000 } } })
    .mockResolvedValueOnce({ data: { data: { slots: [], usedBytes: 900000000 } } })
  const button = screen.getByRole('button', { name: '查看照片：濾心' })
  await userEvent.click(button)
  expect(await screen.findByLabelText('拍照上傳')).toHaveAttribute('capture', 'environment')
  expect(screen.getByText(/空間即將用完/)).toBeVisible()
  await userEvent.click(button)
  await userEvent.click(button)
  expect(await screen.findByText(/已達安全容量/)).toBeVisible()
  expect(screen.queryByLabelText('拍照上傳')).toBeNull()
})
it('唯讀家人也能選擇自己的提醒，請求不帶信箱', async () => {
  const client = mount(false)
  api.get.mockResolvedValue({ data: { data: { version: 1, categories: [], leadDays: 7 } } })
  await userEvent.click(screen.getByText('我的 Email 提醒'))
  const box = await screen.findByRole('checkbox', { name: /家務/ })
  expect(box).not.toBeChecked()
  await userEvent.click(box)
  // 模擬另一台裝置已儲存新版；不能把未提交的草稿變成新版。
  api.get.mockResolvedValue({ data: { data: { version: 2, categories: [], leadDays: 0 } } })
  await act(async () => { await client.refetchQueries({ queryKey: ['reminders'] }) })
  await userEvent.click(screen.getByRole('checkbox', { name: /活動/ }))
  await userEvent.click(screen.getByRole('checkbox', { name: /活動/ }))
  await userEvent.click(screen.getByRole('button', { name: '儲存提醒' }))
  await waitFor(() => expect(api.put).toHaveBeenCalledWith('/api/hosted/reminders',
    { categories: ['household'], leadDays: 7 }, { headers: { 'If-Match': '"1"' } }))
})
