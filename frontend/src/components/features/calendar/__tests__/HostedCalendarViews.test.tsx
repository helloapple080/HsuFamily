import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'
import api from '@/lib/api'
import { useAuthStore } from '@/stores/authStore'
import HostedCalendarViews from '../HostedCalendarViews'

function renderViews() {
  useAuthStore.getState().login({ id: 'family', role: 'User', username: 'family', email: 'family@example.test', displayName: '家人' })
  vi.spyOn(api, 'get').mockResolvedValue({ data: { success: true, message: '查詢成功', data: [] } })
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(<QueryClientProvider client={client}><HostedCalendarViews /></QueryClientProvider>)
  return within(screen.getByRole('group', { name: '行事曆檢視' }))
}

afterEach(() => useAuthStore.getState().logout())

it('把活動月曆排在第一個可用鍵盤聚焦的檢視', async () => {
  const views = renderViews()
  await userEvent.tab()
  expect(views.getByRole('button', { name: '活動月曆' })).toHaveFocus()
})

it('從預設的活動月曆切到拜拜日期，仍可返回活動月曆', async () => {
  const views = renderViews()
  expect(views.getByRole('button', { name: '活動月曆', pressed: true })).toBeInTheDocument()
  expect(await screen.findByRole('grid')).toBeInTheDocument()

  await userEvent.click(views.getByRole('button', { name: '拜拜日期' }))
  expect(views.getByRole('button', { name: '拜拜日期', pressed: true })).toBeInTheDocument()
  expect(screen.getByRole('heading', { name: '農曆拜拜行事曆' })).toBeInTheDocument()

  await userEvent.click(views.getByRole('button', { name: '活動月曆' }))
  expect(await screen.findByRole('grid')).toBeInTheDocument()
})
