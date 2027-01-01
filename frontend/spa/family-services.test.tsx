import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'
import { useAuthStore } from '@/stores/authStore'
import PrivatePhotos from '@/components/features/media/PrivatePhotos'
import { ReminderSettings } from './reminder-settings'

const api = vi.hoisted(() => ({ get: vi.fn(), put: vi.fn() }))
vi.mock('@/lib/api', () => ({ default: api }))
vi.mock('@/lib/hosted/mode', () => ({ isCloudflarePortal: true, isHostedMode: true }))
vi.mock('@/lib/hosted/compress-photo', () => ({ compressPhoto: async () => new Blob(['preview'], { type: 'image/jpeg' }) }))
vi.mock('@/lib/hosted/encrypt-original', () => ({ encryptOriginal: async () => 'encrypted' }))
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
  expect(screen.queryByRole('checkbox', { name: /加密備份原圖/ })).toBeNull()
  expect(screen.getByText(/空間即將用完/)).toBeVisible()
  await userEvent.click(button)
  await userEvent.click(button)
  expect(await screen.findByText(/已達安全容量/)).toBeVisible()
  expect(screen.queryByLabelText('拍照上傳')).toBeNull()
})
const revision = '10000000-0000-4000-8000-000000000002'
const gallery = { slots: [], usedBytes: 0, archiveRecipient: 'test-key',
  archiveStatus: { result: 'verified', checkedAt: Math.floor(Date.now() / 1000) } }
it.each([
  ['local', 0, /僅本機/], ['verified', 0, /雲端已驗證/], ['verified', 49, /超過 48 小時/],
  ['drive_error', 0, /雲端.*容量/], ['failed', 0, /備份失敗/],
])('備份近況：%s（%i 小時前）', async (result, hours, message) => {
  const archiveStatus = { result, checkedAt: Math.floor(Date.now() / 1000) - hours * 3600 }
  api.get.mockResolvedValue({ data: { data: { ...gallery, archiveStatus } } })
  mount(true)
  await userEvent.click(screen.getByRole('button', { name: '查看照片：濾心' }))
  expect(await screen.findByText(message)).toBeVisible()
  expect(screen.getByLabelText('拍照上傳')).toBeEnabled()
  const checkbox = screen.getByRole('checkbox', { name: /加密備份原圖/ })
  if (result === 'verified' && hours === 0) expect(checkbox).toBeEnabled()
  else expect(checkbox).toBeDisabled()
})
it('沒有排程紀錄時仍能只上傳預覽', async () => {
  api.get.mockResolvedValue({ data: { data: { ...gallery, archiveStatus: undefined } } })
  mount(true)
  await userEvent.click(screen.getByRole('button', { name: '查看照片：濾心' }))
  expect(await screen.findByRole('checkbox', { name: /加密備份原圖/ })).toBeDisabled()
  fireEvent.change(screen.getByLabelText('從相簿選擇'), { target: { files: [original] } })
  await screen.findByText('照片已上傳')
  expect(api.put).toHaveBeenCalledTimes(1)
})
const original = new File(['private'], 'photo.png', { type: 'image/png' })
const chooseOriginal = async () => {
  mount(true)
  await userEvent.click(screen.getByRole('button', { name: '查看照片：濾心' }))
  const checkbox = await screen.findByRole('checkbox', { name: /加密備份原圖/ })
  expect(checkbox).not.toBeChecked()
  expect(screen.getByText(/GPS/)).toBeVisible()
  await userEvent.click(checkbox)
  fireEvent.change(screen.getByLabelText('從相簿選擇'), { target: { files: [original] } })
}

it('預設只上傳預覽；勾選後先存預覽，再傳密文，等待歸檔時不能移除', async () => {
  api.get.mockResolvedValueOnce({ data: { data: gallery } }).mockResolvedValue({ data: { data: {
    ...gallery, slots: [{ slot: 1, revision, state: 'ready', originalState: 'ready' }],
  } } })
  api.put.mockResolvedValueOnce({ data: { data: { revision, slot: 1 } } })
    .mockResolvedValueOnce({ data: { data: { revision, state: 'ready' } } })
  await chooseOriginal()
  expect(await screen.findByText(/原圖待歸檔/)).toBeVisible()
  const path = '/api/hosted/photos/household/10000000-0000-4000-8000-000000000001/1'
  expect(api.put).toHaveBeenNthCalledWith(1, path, expect.objectContaining({ type: 'image/jpeg' }), expect.any(Object))
  expect(api.put).toHaveBeenNthCalledWith(2, path + '/original', 'encrypted',
    expect.objectContaining({ headers: { 'Content-Type': 'application/jose', 'If-Match': '"' + revision + '"',
      'X-Archive-Recipient': 'test-key' } }))
  expect(screen.getByRole('button', { name: '移除照片 1' })).toBeDisabled()
  expect(screen.getByRole('checkbox', { name: /加密備份原圖/ })).not.toBeChecked()
  fireEvent.change(screen.getByLabelText('從相簿選擇'), { target: { files: [original] } })
  await screen.findByText('照片已上傳')
  expect(api.put).toHaveBeenCalledTimes(3)
})
it('原圖暫存失敗仍保留已上傳的預覽，提醒另存原檔', async () => {
  api.get.mockResolvedValue({ data: { data: gallery } })
  api.put.mockResolvedValueOnce({ data: { data: { revision, slot: 1 } } }).mockRejectedValueOnce(new Error())
  await chooseOriginal()
  expect(await screen.findByRole('alert')).toHaveTextContent(/預覽已儲存.*請保留原圖/)
})
it('超過原圖上限只上傳預覽，明確提示未備份', async () => {
  api.get.mockResolvedValue({ data: { data: gallery } })
  api.put.mockResolvedValueOnce({ data: { data: { revision, slot: 1 } } })
  mount(true)
  await userEvent.click(screen.getByRole('button', { name: '查看照片：濾心' }))
  await userEvent.click(await screen.findByRole('checkbox', { name: /加密備份原圖/ }))
  const file = new File([new Uint8Array(4 * 1024 * 1024 + 1)], 'photo.jpg', { type: 'image/jpeg' })
  fireEvent.change(screen.getByLabelText('從相簿選擇'), { target: { files: [file] } })
  expect(await screen.findByRole('alert')).toHaveTextContent(/預覽已儲存.*4 MiB.*未備份/)
  expect(api.put).toHaveBeenCalledTimes(1)
})
it('預覽上傳失敗不送原圖', async () => {
  api.get.mockResolvedValue({ data: { data: gallery } })
  api.put.mockRejectedValueOnce(new Error())
  await chooseOriginal()
  expect(await screen.findByRole('alert')).not.toHaveTextContent('預覽已儲存')
  expect(api.put).toHaveBeenCalledTimes(1)
})
it('歸檔後允許移除預覽並提醒仍會保留備份', async () => {
  api.get.mockResolvedValue({ data: { data: { ...gallery, slots: [{ slot: 1, revision, state: 'ready', originalState: 'archived' }] } } })
  mount(true)
  await userEvent.click(screen.getByRole('button', { name: '查看照片：濾心' }))
  expect(await screen.findByText(/原圖已歸檔/)).toBeVisible()
  const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)
  await userEvent.click(screen.getByRole('button', { name: '移除照片 1' }))
  expect(confirm).toHaveBeenCalledWith(expect.stringContaining('保留'))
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
