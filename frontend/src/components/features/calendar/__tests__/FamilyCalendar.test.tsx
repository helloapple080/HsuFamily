import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'
import api from '@/lib/api'
import { useAuthStore } from '@/stores/authStore'
import type { CalendarEvent } from '@/types/event'
import HostedCalendarViews from '../HostedCalendarViews'

vi.mock('@/lib/hosted/mode', () => ({ isCloudflarePortal: true, isHostedMode: true }))

const id = '60000000-0000-4000-8000-000000000001'
const event: CalendarEvent = {
  id, title: '郊遊', description: '請帶雨具', eventType: 'General', startDate: '2026-07-01T00:00:00.000Z',
  endDate: '2026-07-03T00:00:00.000Z', isAllDay: true, isLunarDate: false, relatedMemberIds: [], tags: [],
  createdBy: 'test', createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z',
  isOccurrence: false, sourceRuleId: null, version: 1,
}
const rule = {
  id, title: '節前拜拜', lunarMonth: 8, lunarDay: 14, leapMonthPolicy: 'RegularOnly',
  notes: '供品 https://drive.google.com/file/d/demo/view',
}

function showCalendar(hash: string, data: Record<string, unknown>, admin = false) {
  window.history.replaceState(null, '', '/calendar' + hash)
  useAuthStore.getState().login({ id: 'family', role: admin ? 'Admin' : 'User', username: 'family', email: 'family@example.test', displayName: '家人' })
  vi.spyOn(api, 'get').mockImplementation(async (url) => {
    const response = data[url.slice('/api/hosted/'.length)] ?? []
    if (response instanceof Error) throw response
    return { data: { success: true, message: '查詢成功', data: response } }
  })
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(<QueryClientProvider client={client}><HostedCalendarViews /></QueryClientProvider>)
}

afterEach(() => {
  useAuthStore.getState().logout()
  window.history.replaceState(null, '', '/')
  vi.useRealTimers()
})

it('日期連結能讓一般家人看完整活動、跨日備註、行程與家務，亦能加入日曆', async () => {
  showCalendar('#2026-07-02', {
    events: [{ ...event, id: '2', title: '晨跑', description: '' }, { ...event, id: '3', title: '散步', description: '' }, event],
    agenda: [
      { kind: 'itinerary', id, title: '暑假旅行', start: '2026-06-29', end: '2026-07-02' },
      { kind: 'household', id, title: '換濾芯', start: '2026-07-02', end: '2026-07-02' },
    ],
  })
  expect(await screen.findByText('請帶雨具')).toBeVisible()
  const details = within(screen.getByRole('region', { name: /2026-07-02/ }))
  for (const title of ['晨跑', '散步', '郊遊']) expect(details.getByText(title)).toBeVisible()
  expect(details.getByRole('link', { name: /暑假旅行/ })).toHaveAttribute('href', '/itineraries#' + id)
  expect(details.getByRole('link', { name: /換濾芯/ })).toHaveAttribute('href', '/household#' + id)
  expect(details.getByRole('button', { name: '加入日曆：郊遊' })).toBeVisible()
  expect(screen.queryByRole('button', { name: /新增|編輯/ })).not.toBeInTheDocument()
})

it('家人生日和自訂拜拜顯示在正確日期，不把十五當成固定拜拜日', async () => {
  showCalendar('#2026-09-24', {
    members: [{ id, name: '測試家人', title: '測試', birthday: '1988-09-24', isActive: true, sortOrder: 1 }],
    worship: [rule],
  })
  expect(await screen.findByText('節前拜拜')).toBeVisible()
  expect(screen.getByText(/測試家人/)).toBeVisible()
  expect(screen.getByRole('link', { name: /開啟雲端硬碟/ })).toHaveAttribute('href', 'https://drive.google.com/file/d/demo/view')
  const selected = screen.getByRole('button', { name: /2026年9月24日.*拜拜/, pressed: true })
  expect(selected).toHaveAccessibleName(/生日/)
  const festival = screen.getByRole('button', { name: /2026年9月25日.*中秋節/ })
  expect(festival).not.toHaveAccessibleName(/拜拜/)
  fireEvent.keyDown(selected, { key: 'ArrowRight' })
  expect(festival).toHaveFocus()
  fireEvent.click(festival)
  expect(screen.queryByText('節前拜拜')).not.toBeInTheDocument()
  expect(window.location.hash).toBe('#2026-09-25')
})

it('管理員可由事件連結編輯第三筆活動，也能以所選日期新增', async () => {
  const user = userEvent.setup()
  showCalendar('#event-' + id, {
    ['events/' + id]: event, events: [{ ...event, id: '2', title: '晨跑' }, { ...event, id: '3', title: '散步' }, event],
  }, true)
  await user.click(await screen.findByRole('button', { name: '編輯事件：郊遊' }))
  expect(screen.getByLabelText('標題')).toHaveValue('郊遊')
  await user.click(screen.getByRole('button', { name: '取消' }))
  await user.click(screen.getByRole('button', { name: /2026年7月3日/ }))
  await user.click(screen.getByRole('button', { name: '新增事件' }))
  expect(screen.getByLabelText('日期')).toHaveValue('2026-07-03')
})

it('刪除重複活動前警告整個系列，取消不異動資料', async () => {
  const user = userEvent.setup()
  const remove = vi.spyOn(api, 'delete')
  showCalendar('#2026-07-01', { events: [{ ...event, isOccurrence: true, sourceRuleId: id, id: id + ':2026-07-01' }] }, true)
  await user.click(await screen.findByRole('button', { name: '刪除事件：郊遊' }))
  expect(screen.getByRole('dialog')).toHaveTextContent('整個系列')
  await user.click(screen.getByRole('button', { name: '取消' }))
  expect(remove).not.toHaveBeenCalled()
})

it('拜拜連結開啟規則清單，不列出未啟用的照片', async () => {
  showCalendar('#worship', { worship: [rule] })
  expect(await screen.findByRole('heading', { name: '拜拜規則' })).toBeVisible()
  expect(screen.queryByText(/照片/)).not.toBeInTheDocument()
})

it('臺北跨日選中今天，生日查詢失敗時保留其他活動且不誤報空白', async () => {
  vi.setSystemTime(new Date('2026-06-30T16:00:00Z'))
  showCalendar('', { members: new Error('讀取失敗'), events: [event] })
  expect(await screen.findByRole('alert')).toHaveTextContent('生日')
  expect(screen.getByRole('button', { name: /2026年7月1日/, pressed: true })).toHaveAttribute('aria-current', 'date')
  expect(screen.getByText('請帶雨具')).toBeVisible()
  expect(screen.queryByText(/沒有安排/)).not.toBeInTheDocument()
})

it('連結找不到原活動時提示重試；不誤選其他活動', async () => {
  showCalendar('#event-' + id, { ['events/' + id]: new Error('不存在') })
  expect(await screen.findByRole('alert')).toHaveTextContent('活動')
  expect(screen.getByRole('button', { name: /重試/ })).toBeEnabled()
})

it('跨月的臺北凌晨活動在正確日期編輯，未改日期時保留原本的時間', async () => {
  const timed = { ...event, startDate: '2026-01-31T16:30:00.000Z', endDate: null, isAllDay: false }
  const update = vi.spyOn(api, 'put').mockResolvedValue({ data: { success: true, data: timed } })
  showCalendar('#2026-02-01', { events: [timed] }, true)
  expect(await screen.findByText(/2026-02-01 00:30/)).toBeVisible()
  await userEvent.click(screen.getByRole('button', { name: '編輯事件：郊遊' }))
  expect(screen.getByLabelText('日期')).toHaveValue('2026-02-01')
  await userEvent.click(screen.getByRole('button', { name: '儲存' }))
  expect(update).toHaveBeenCalledWith('/api/hosted/events/' + id, expect.objectContaining({ startDate: timed.startDate }), expect.anything())
})
