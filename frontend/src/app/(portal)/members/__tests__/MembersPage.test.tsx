import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'
import api from '@/lib/api'
import { useAuthStore } from '@/stores/authStore'
import MembersPage from '../page'

vi.mock('@/lib/hosted/mode', () => ({ isHostedMode: true, isCloudflarePortal: true }))

const member = {
  id: '00000000-0000-4000-8000-000000000001', name: '同名家人', title: '符合的成員',
  birthday: '2000-01-01', isActive: true, sortOrder: 2, version: 1,
}

function renderPage() {
  vi.spyOn(api, 'get').mockResolvedValue({ data: { success: true, message: '查詢成功', data: [
    { ...member, id: '00000000-0000-4000-8000-000000000002', title: '另一位成員', sortOrder: 1 }, member,
  ] } })
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(<QueryClientProvider client={client}><MembersPage /></QueryClientProvider>)
  return userEvent.setup()
}

afterEach(() => {
  window.history.replaceState(null, '', '/')
  useAuthStore.getState().logout()
})

it('成員連結以識別碼區分同名成員，並可返回全部成員', async () => {
  window.history.replaceState(null, '', `/members#${member.id}`)
  const user = renderPage()
  expect(await screen.findByText('符合的成員')).toBeVisible()
  expect(screen.queryByText('另一位成員')).not.toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: /全部成員/ }))
  expect(await screen.findByText('另一位成員')).toBeVisible()
  expect(window.location.hash).toBe('')
})

it('不在可見名單時提供返回方式，不顯示其他家人', async () => {
  window.history.replaceState(null, '', '/members#00000000-0000-4000-8000-000000000003')
  renderPage()
  expect(await screen.findByText(/找不到/)).toHaveAttribute('role', 'status')
  expect(screen.queryByRole('article')).not.toBeInTheDocument()
  expect(screen.getByRole('button', { name: /全部成員/ })).toBeVisible()
})

it('私人站的成員編輯及刪除不提示未提供的頭像功能', async () => {
  useAuthStore.setState({ isAdmin: true })
  window.history.replaceState(null, '', `/members#${member.id}`)
  const user = renderPage()
  await user.click(await screen.findByRole('button', { name: /編輯成員/ }))
  expect(screen.getByRole('dialog')).not.toHaveTextContent('頭像')
  await user.click(screen.getByRole('button', { name: '取消' }))
  await user.click(screen.getByRole('button', { name: /刪除成員/ }))
  expect(screen.getByRole('dialog')).not.toHaveTextContent('頭像')
})
