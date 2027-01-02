import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'
import api from '@/lib/api'
import { useAuthStore } from '@/stores/authStore'
import Portal from './portal'

vi.mock('next/navigation', () => import('./navigation'))
vi.mock('next/link', () => import('./navigation'))

const observedAt = Date.parse('2027-01-02T16:15:00Z') / 1000
const data = {
  observedAt, usedBytes: 800_000_000, previews: 12, waiting: 3, archived: 4,
  recovery: { checkedAt: observedAt - 172801, result: 'local' }, health: [],
}
const cloud = {
  source: 'cloud', checkedAt: observedAt, result: 'verified', lastSuccessAt: observedAt,
  driveFree: 4_000_000_000, driveTotal: 15_000_000_000, archiveBytes: 200_000_000, candidates: 2, reclaimBytes: 8_000_000,
}

function openStorage(summary: unknown, admin = true) {
  vi.stubGlobal('matchMedia', () => new EventTarget())
  window.history.replaceState(null, '', '/storage')
  useAuthStore.getState().login({ role: admin ? 'Admin' : 'User', id: '1', username: 'user', displayName: '家人', email: 'user@example.test' })
  useAuthStore.getState().setHydrated(true)
  const get = vi.spyOn(api, 'get').mockImplementation(async url => {
    if (url !== '/api/hosted/storage') throw new Error('非預期的查詢')
    return { data: { success: true, data: summary } }
  })
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(<QueryClientProvider client={client}><Portal onLogout={() => {}} /></QueryClientProvider>)
  return get
}

afterEach(() => {
  vi.unstubAllGlobals()
  window.history.replaceState(null, '', '/')
  useAuthStore.getState().logout()
})

it('一般家人直接輸入網址不載入儲存統計', () => {
  const get = openStorage(data, false)
  expect(screen.getByRole('heading', { name: '找不到這個頁面' })).toBeVisible()
  expect(get).not.toHaveBeenCalled()
})

it('管理員能看照片門檻、Drive 整體與本站用量，雲端核對不能代替過期的解密還原', async () => {
  openStorage({ ...data, health: [cloud, { ...cloud, source: 'vault', archiveBytes: 10_000_000 }] })
  const photos = await screen.findByRole('region', { name: '站內照片' })
  expect(photos).toHaveTextContent(/800 MB.*900 MB/)
  expect(photos).toHaveTextContent('接近上限')
  expect(within(photos).getByRole('progressbar')).toHaveAttribute('value', '800000000')
  expect(photos).toHaveTextContent(/縮圖.*12.*待歸檔.*3.*已歸檔.*4/)
  const drive = screen.getByRole('region', { name: 'Google Drive' })
  expect(drive).toHaveTextContent(/4 GB.*15 GB/)
  expect(drive).toHaveTextContent(/200 MB.*2.*8 MB/)
  expect(within(drive).getByRole('progressbar')).toHaveAttribute('value', '11000000000')
  expect(screen.getByRole('region', { name: '站內加密備援' })).toHaveTextContent('10 MB')
  expect(screen.getByRole('region', { name: '雲端密文核對' })).toHaveTextContent('2027/01/03 00:15')
  expect(screen.getByRole('region', { name: 'Mac 解密還原' })).toHaveTextContent(/超過 48 小時/)
  expect(screen.queryByRole('button', { name: /刪除|清理/ })).toBeNull()
})

it('無回報不同於失敗或零用量，重新讀取可看到達上限與最近成功時間', async () => {
  const get = openStorage(data)
  expect(await screen.findByRole('region', { name: 'Google Drive' })).toHaveTextContent('尚未回報')
  expect(screen.getByRole('region', { name: '雲端密文核對' })).toHaveTextContent('尚未回報')
  get.mockResolvedValueOnce({ data: { success: true, data: { ...data, usedBytes: 900_000_000,
    health: [{ ...cloud, result: 'drive_error', lastSuccessAt: observedAt - 3600 }] } } })
  await userEvent.click(screen.getByRole('button', { name: '重新整理' }))
  expect(await screen.findByText(/已達上限/)).toBeVisible()
  expect(screen.getByRole('region', { name: '雲端密文核對' })).toHaveTextContent(/失敗.*2027\/01\/02 23:15/)
})

it('無效容量只提示重試，不當成成功或空白', async () => {
  openStorage({ ...data, health: [{ ...cloud, driveFree: 16_000_000_000 }] })
  expect(await screen.findByRole('alert')).toHaveTextContent('無法載入儲存資訊')
  expect(screen.queryByRole('progressbar')).toBeNull()
})
