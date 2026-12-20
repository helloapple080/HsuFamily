import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'
import api from '@/lib/api'
import { useAuthStore } from '@/stores/authStore'
import FamilyHome from './home'
import { getPortalRoute } from './navigation'

vi.mock('@/lib/hosted/mode', () => ({ isCloudflarePortal: true, isHostedMode: true }))
const id = '81110000-0000-4000-8000-000000000001'

function home(admin = false, fail = false) {
  vi.setSystemTime(new Date('2026-09-23T17:30:00Z'))
  useAuthStore.getState().login({ role: admin ? 'Admin' : 'User', id, username: 'family', email: 'family@example.test', displayName: '家人' })
  const response: Record<string, unknown> = {
    members: [{ id, name: '阿姨', isActive: true, birthday: '1975-09-28' }],
    worship: [{ id, title: '中秋拜拜', lunarMonth: 8, lunarDay: 15, leapMonthPolicy: 'RegularOnly', notes: '' }],
    household: [{ id, title: '到期濾芯', location: '', details: '家庭測試', dueOn: '2026-09-23', category: 'water', updatedAt: '2026-01-01T00:00:00Z', version: 1 }],
    agenda: [{ kind: 'itinerary', id, title: '環島', start: '2026-09-22', end: '2026-09-25' }],
    events: [{ id, title: '今天聚餐', startDate: '2026-09-24T00:00:00Z', isAllDay: true }],
  }
  vi.spyOn(api, 'get').mockImplementation(async (url) => {
    if (fail && url.endsWith('agenda')) throw new Error('offline')
    return { data: { success: true, data: response[url.split('/').at(-1)!] }, headers: {} }
  })
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(<QueryClientProvider client={client}><FamilyHome /></QueryClientProvider>)
}

afterEach(() => {
  vi.useRealTimers()
  useAuthStore.getState().logout()
})

it('登入根頁可直達逾期備忘、進行中行程、今天活動、拜拜和生日，不重複登記', async () => {
  expect(getPortalRoute('/')).toBe('/')
  home()
  expect(await screen.findByRole('link', { name: /到期濾芯/ })).toHaveAttribute('href', '/household#' + id)
  expect(screen.getByRole('link', { name: /環島/ })).toHaveAttribute('href', '/itineraries#' + id)
  expect(screen.getByRole('link', { name: /今天聚餐/ })).toHaveAttribute('href', '/calendar#2026-09-24')
  expect(screen.getByRole('link', { name: /中秋拜拜/ })).toHaveAttribute('href', '/calendar#2026-09-25')
  expect(screen.getByRole('link', { name: /阿姨/ })).toHaveAttribute('href', '/members#' + id)
  expect(screen.queryByText('匯出家庭資料')).toBeNull()
})

it('部分資料失敗不冒充空白，保留其他提醒和管理員匯出入口', async () => {
  home(true, true)
  expect(await screen.findByRole('alert')).toHaveTextContent('行程')
  expect(screen.getByText('到期濾芯')).toBeVisible()
  expect(screen.getByText('匯出家庭資料')).toBeInTheDocument()
})

it('關鍵字只在送出時查詢，不寫進網址；清除後隱藏搜尋結果', async () => {
  const user = userEvent.setup()
  const post = vi.spyOn(api, 'post').mockResolvedValue({ data: { success: true, data: { more: false, items: [{ id, title: '一樓水塔', kind: 'household' }] } } })
  home()
  await user.type(screen.getByRole('searchbox'), '水塔')
  expect(post).not.toHaveBeenCalled()
  await user.click(screen.getByRole('button', { name: '搜尋' }))
  expect(await screen.findByRole('link', { name: /一樓水塔/ })).toHaveAttribute('href', '/household#' + id)
  expect(location.search).toBe('')
  await user.click(screen.getByRole('button', { name: '清除搜尋' }))
  expect(screen.queryByText('一樓水塔')).toBeNull()
})
