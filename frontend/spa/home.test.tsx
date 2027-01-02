import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'
import api from '@/lib/api'
import { useAuthStore } from '@/stores/authStore'
import FamilyHome from './home'
import { getPortalRoute } from './navigation'

vi.mock('@/lib/hosted/mode', () => ({ isCloudflarePortal: true, isHostedMode: true }))
const id = '81110000-0000-4000-8000-000000000001'

function home(admin = false, fail = false, data: Record<string, unknown> = {}) {
  vi.setSystemTime(new Date('2026-09-23T17:30:00Z'))
  useAuthStore.getState().login({ role: admin ? 'Admin' : 'User', id, username: 'family', email: 'family@example.test', displayName: '家人' })
  const response: Record<string, unknown> = {
    members: [{ id, name: '阿姨', isActive: true, birthday: '1975-09-28' }],
    worship: [{ id, title: '中秋拜拜', lunarMonth: 8, lunarDay: 15, leapMonthPolicy: 'RegularOnly', notes: '' }],
    household: [{ id, title: '到期濾芯', location: '', details: '家庭測試', dueOn: '2026-09-23', category: 'water', updatedAt: '2026-01-01T00:00:00Z', version: 1 }],
    agenda: [{ kind: 'itinerary', id, title: '環島', start: '2026-09-22', end: '2026-09-25' }],
    events: [{ id, title: '今天聚餐', startDate: '2026-09-24T00:00:00Z', isAllDay: true }],
    ...data,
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
  expect(screen.queryByRole('link', { name: /儲存與備份/ })).toBeNull()
})

it('部分資料失敗不冒充空白，保留其他提醒和管理員匯出入口', async () => {
  home(true, true)
  expect(await screen.findByRole('alert')).toHaveTextContent('行程')
  expect(screen.getByText('到期濾芯')).toBeVisible()
  expect(screen.getByText('匯出家庭資料')).toBeInTheDocument()
  expect(screen.getByRole('link', { name: /儲存與備份/ })).toHaveAttribute('href', '/storage')
  expect(getPortalRoute('/storage')).toBe('/storage')
})

it('依台北日期分組，今天看得到逾期和跨日行程，七天內的拜拜和生日不重複', async () => {
  home()
  await screen.findByText('中秋拜拜')
  const now = within(screen.getByRole('region', { name: '今天與待辦' }))
  expect(now.getByRole('link', { name: /到期濾芯/ })).toHaveTextContent('逾期 1 天')
  expect(now.getByRole('link', { name: /環島/ })).toHaveTextContent('進行中')
  expect(now.getByText('今天聚餐')).toBeVisible()
  const week = within(screen.getByRole('region', { name: '接下來 7 天' }))
  expect(week.getByRole('link', { name: /中秋拜拜/ })).toHaveTextContent('明天')
  expect(week.getByRole('link', { name: /阿姨/ })).toHaveTextContent('國曆生日')
  expect(screen.getAllByText('中秋拜拜')).toHaveLength(1)
})

it('定時活動用台北時間先後排列，第七天與第八天分開，較遠的拜拜仍有倒數', async () => {
  home(false, false, {
    worship: [{ id, title: '年度拜拜', lunarMonth: 9, lunarDay: 9, leapMonthPolicy: 'RegularOnly', notes: '' }],
    events: [
      { id: 'late', title: '晚餐', startDate: '2026-09-24T10:30:00Z', isAllDay: false },
      { id: 'early', title: '接機', startDate: '2026-09-23T17:15:00Z', isAllDay: false },
      { id: 'day7', title: '聚會', startDate: '2026-10-01T00:00:00Z', isAllDay: true },
      { id: 'day8', title: '看展', startDate: '2026-10-02T00:00:00Z', isAllDay: true },
    ],
  })
  await screen.findByText('接機')
  expect(screen.getByRole('region', { name: '今天與待辦' })).toHaveTextContent(/01:15.*接機.*18:30.*晚餐/)
  expect(screen.getByRole('region', { name: '接下來 7 天' })).toHaveTextContent('聚會')
  expect(screen.getByRole('region', { name: '之後的安排' })).toHaveTextContent('看展')
  expect(screen.getByRole('link', { name: /年度拜拜/ })).toHaveTextContent('還有 24 天')
})

it('同名備忘依識別碼顯示位置，其他類別及備忘內文不外露', async () => {
  const user = userEvent.setup()
  const second = '81110000-0000-4000-8000-000000000002'
  home(false, false, { household: [id, second].map((key, i) => ({
    id: key, title: '水塔開關', location: i ? '二樓後陽台' : '一樓樓梯下', details: '詳細步驟',
    category: 'water', updatedAt: '2026-01-01T00:00:00Z', version: 1,
  })) })
  vi.spyOn(api, 'post').mockResolvedValue({ data: { success: true, data: { more: false, items: [
    { id: second, title: '水塔開關', kind: 'household' }, { id, title: '水塔開關', kind: 'household' },
    { id, title: '水塔修繕', kind: 'events' },
  ] } } })
  await user.type(screen.getByRole('searchbox'), '水塔{Enter}')
  expect(await screen.findByRole('link', { name: /二樓後陽台/ })).toHaveAttribute('href', '/household#' + second)
  expect(screen.getByRole('link', { name: /一樓樓梯下/ })).toHaveAttribute('href', '/household#' + id)
  expect(screen.queryByText('詳細步驟')).toBeNull()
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
