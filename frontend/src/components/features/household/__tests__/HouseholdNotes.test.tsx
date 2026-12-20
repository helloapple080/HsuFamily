import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'
import api from '@/lib/api'
import { useAuthStore } from '@/stores/authStore'
import HouseholdNotes from '../HouseholdNotes'

const note = {
  id: '70000000-0000-4000-8000-000000000001', category: 'water', title: '水塔開關', location: '三樓',
  details: '備用代號 ABC', version: 3, updatedAt: '2026-11-18T12:00:00.000Z',
}
const list = (data: unknown[], supportsDates = true) => ({ data: { data }, headers: supportsDates ? { 'portal-household-dates': '1' } : {} })
const maintained = (data: unknown[]) => ({
  data: { data }, headers: { 'portal-household-dates': '1', 'portal-household-maintenance': '1' },
})
const success = (data: unknown) => ({ data: { success: true, message: '成功', data, errors: null } })

function renderPage(role: 'Admin' | 'User') {
  useAuthStore.getState().login({ id: 'family', role, username: 'family', email: 'family@example.test', displayName: '家人' })
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(<QueryClientProvider client={client}><HouseholdNotes /></QueryClientProvider>)
}

afterEach(() => useAuthStore.getState().logout())

it('家人可依說明或類別搜尋，沒有寫入按鈕', async () => {
  const get = vi.spyOn(api, 'get').mockResolvedValue(list([note]))
  renderPage('User')
  expect(await screen.findByRole('heading', { name: '水塔開關' })).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: '新增備忘' })).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: '編輯 水塔開關' })).not.toBeInTheDocument()
  await userEvent.type(screen.getByRole('searchbox', { name: '搜尋備忘' }), 'ａｂｃ')
  expect(screen.getByRole('heading', { name: '水塔開關' })).toBeInTheDocument()
  await userEvent.selectOptions(screen.getByRole('combobox', { name: '篩選分類' }), 'equipment')
  expect(screen.getByText('找不到符合的備忘')).toBeInTheDocument()
  expect(get).toHaveBeenCalledTimes(1)
})

it('管理員從空白建立，再編輯與刪除，寫入附紀錄版本', async () => {
  const get = vi.spyOn(api, 'get').mockResolvedValueOnce(list([])).mockResolvedValue(list([note]))
  const post = vi.spyOn(api, 'post').mockResolvedValue(success(note))
  const put = vi.spyOn(api, 'put').mockResolvedValue(success({ ...note, version: 4 }))
  const remove = vi.spyOn(api, 'delete').mockResolvedValue(success(true))
  renderPage('Admin')
  expect(await screen.findByText('還沒有家用備忘')).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: '新增備忘' }))
  expect(screen.getByRole('dialog', { name: '新增備忘' })).toBeVisible()
  expect(screen.getByRole('heading', { name: '新增備忘' })).toHaveFocus()
  await userEvent.type(screen.getByLabelText('標題'), note.title)
  await userEvent.type(screen.getByLabelText('說明'), note.details)
  fireEvent.change(screen.getByLabelText('下次到期日'), { target: { value: '2027-02-28' } })
  await userEvent.click(screen.getByRole('button', { name: '儲存' }))
  expect(post).toHaveBeenCalledWith('/api/hosted/household', { category: 'water', title: note.title, location: '', details: note.details, completedOn: null, dueOn: '2027-02-28' })
  await userEvent.click(await screen.findByRole('button', { name: '編輯 水塔開關' }))
  await userEvent.click(screen.getByRole('button', { name: '儲存' }))
  expect(put).toHaveBeenCalledWith(`/api/hosted/household/${note.id}`, expect.objectContaining({ title: note.title }), { headers: { 'If-Match': '"3"' } })
  await userEvent.click(await screen.findByRole('button', { name: '刪除 水塔開關' }))
  get.mockResolvedValue(list([]))
  await userEvent.click(screen.getByRole('button', { name: '確認刪除' }))
  expect(remove).toHaveBeenCalledWith(`/api/hosted/household/${note.id}`, { headers: { 'If-Match': '"3"' } })
  expect(await screen.findByText('還沒有家用備忘')).toBeInTheDocument()
})

it('依台北日曆日顯示逾期與七天內到期，排在無日期的項目前面', async () => {
  vi.setSystemTime(new Date('2026-11-18T16:30:00Z'))
  try {
    vi.spyOn(api, 'get').mockResolvedValue(list([note,
      { ...note, id: '70000000-0000-4000-8000-000000000002', title: '濾水器', dueOn: '2026-11-25' },
      { ...note, id: '70000000-0000-4000-8000-000000000003', title: '舊濾芯', dueOn: '2026-11-18' },
    ]))
    renderPage('User')
    const notes = within(await screen.findByRole('list', { name: '家用備忘清單' }))
    expect(notes.getAllByRole('heading').map((h) => h.textContent)).toEqual(['舊濾芯', '濾水器', '水塔開關'])
    expect(notes.getByText('已逾期')).toBeInTheDocument()
    expect(notes.getByText('7 天內到期')).toBeInTheDocument()
  } finally { vi.useRealTimers() }
})

it('Worker 回退時仍可編輯文字，不送出舊版不認得的日期欄位', async () => {
  vi.spyOn(api, 'get').mockResolvedValue(list([note], false))
  const put = vi.spyOn(api, 'put').mockResolvedValue(success({ ...note, version: 4 }))
  renderPage('Admin')
  await userEvent.click(await screen.findByRole('button', { name: '編輯 水塔開關' }))
  expect(screen.queryByLabelText('下次到期日')).not.toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: '儲存' }))
  expect(put).toHaveBeenCalledWith(`/api/hosted/household/${note.id}`, {
    title: note.title, category: note.category, location: note.location, details: note.details,
  }, { headers: { 'If-Match': '"3"' } })
})

it('備忘編輯器跟隨鍵盤縮小後的視窗，不干擾使用者雙指縮放', async () => {
  const viewport = Object.assign(new EventTarget(), { height: 480, offsetTop: 60, scale: 1 })
  const layoutHeight = vi.spyOn(document.documentElement, 'clientHeight', 'get').mockReturnValue(844)
  vi.stubGlobal('visualViewport', viewport)
  try {
    vi.spyOn(api, 'get').mockResolvedValue(list([]))
    renderPage('Admin')
    await screen.findByText('還沒有家用備忘')
    await userEvent.click(screen.getByRole('button', { name: '新增備忘' }))
    const dialog = screen.getByRole('dialog')
    expect(dialog.style.getPropertyValue('--note-visible-height')).toBe('480px')
    expect(dialog.style.getPropertyValue('--note-visible-bottom')).toBe('304px')
    await act(() => { viewport.scale = 2; viewport.dispatchEvent(new Event('resize')) })
    expect(dialog.style.getPropertyValue('--note-visible-bottom')).toBe('')
  } finally { vi.unstubAllGlobals(); layoutHeight.mockRestore() }
})

it('版本衝突保留草稿，取消後回到原本的編輯按鈕', async () => {
  vi.spyOn(api, 'get').mockResolvedValue(list([note]))
  vi.spyOn(api, 'put').mockRejectedValue({ isAxiosError: true, response: { status: 409, data: { errors: ['VERSION_CONFLICT'] } } })
  renderPage('Admin')
  await userEvent.click(await screen.findByRole('button', { name: '編輯 水塔開關' }))
  const field = screen.getByLabelText('說明')
  await userEvent.clear(field)
  await userEvent.type(field, '還沒有存下的草稿')
  await userEvent.click(screen.getByRole('button', { name: '儲存' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('其他人已更新這筆資料')
  expect(field).toHaveValue('還沒有存下的草稿')
  expect(screen.getByRole('button', { name: '儲存' })).toBeDisabled()
  await userEvent.click(screen.getByRole('button', { name: '取消' }))
  expect(screen.getByRole('button', { name: '編輯 水塔開關' })).toHaveFocus()
})

it('編輯保養週期時提示相片分享權限，不送出歷史', async () => {
  vi.spyOn(api, 'get').mockResolvedValue(maintained([{ ...note, repeatMonths: 1, completionHistory: ['2026-01-01'] }]))
  const put = vi.spyOn(api, 'put').mockResolvedValue(success({ ...note, version: 4, repeatMonths: 6 }))
  renderPage('Admin')
  await userEvent.click(await screen.findByRole('button', { name: '編輯 水塔開關' }))
  expect(screen.getByText(/只.*分享.*家人/)).toBeInTheDocument()
  const repeat = screen.getByLabelText('保養週期')
  expect(repeat).toHaveValue('1')
  await userEvent.selectOptions(repeat, '6')
  await userEvent.click(screen.getByRole('button', { name: '儲存' }))
  expect(put).toHaveBeenCalledWith(`/api/hosted/household/${note.id}`, expect.objectContaining({ repeatMonths: 6 }), expect.anything())
  expect(put.mock.calls[0][1]).not.toHaveProperty('completionHistory')
})

it('確認前顯示台北日期與下次月底，成功後重讀歷史', async () => {
  vi.setSystemTime(new Date('2027-01-30T16:30:00Z'))
  try {
    const original = { ...note, dueOn: '2027-01-29', repeatMonths: 1 }
    const get = vi.spyOn(api, 'get').mockResolvedValue(maintained([original]))
    const updated = { ...original, version: 4, dueOn: '2027-02-28', completedOn: '2027-01-31', completionHistory: ['2027-01-31'] }
    const post = vi.spyOn(api, 'post').mockResolvedValue(success(updated))
    renderPage('Admin')
    await userEvent.click(await screen.findByRole('button', { name: '完成 水塔開關' }))
    expect(screen.getByRole('dialog')).toHaveTextContent('2027-01-31')
    expect(screen.getByRole('dialog')).toHaveTextContent('2027-02-28')
    await userEvent.click(screen.getByRole('button', { name: '取消' }))
    expect(post).not.toHaveBeenCalled()
    await userEvent.click(screen.getByRole('button', { name: '完成 水塔開關' }))
    get.mockResolvedValue(maintained([updated]))
    await userEvent.click(screen.getByRole('button', { name: '確認完成' }))
    expect(post).toHaveBeenCalledWith(`/api/hosted/household/${note.id}`, { action: 'complete', completedOn: '2027-01-31' },
      expect.objectContaining({ headers: expect.objectContaining({ 'If-Match': '"3"' }) }))
    expect(await screen.findByText(/處理紀錄.*1/)).toBeInTheDocument()
    expect(screen.getByText('今天已完成。')).toBeVisible()
    expect(screen.queryByRole('button', { name: '完成 水塔開關' })).not.toBeInTheDocument()
  } finally { vi.useRealTimers() }
})

it('儲存若只收到登入畫面，不能誤判成功並丟掉草稿', async () => {
  vi.spyOn(api, 'get').mockResolvedValue(maintained([note]))
  vi.spyOn(api, 'put').mockResolvedValue({ data: '<html>登入</html>' })
  renderPage('Admin')
  await userEvent.click(await screen.findByRole('button', { name: '編輯 水塔開關' }))
  await userEvent.type(screen.getByLabelText('標題'), '待儲存')
  await userEvent.click(screen.getByRole('button', { name: '儲存' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('已保留')
  expect(screen.getByLabelText('標題')).toHaveValue('水塔開關待儲存')
})

it('完成單次備忘時清楚說明清空日期，遇版本衝突不能覆蓋', async () => {
  vi.spyOn(api, 'get').mockResolvedValue(maintained([{ ...note, dueOn: '2026-01-31' }]))
  vi.spyOn(api, 'post').mockRejectedValue({ isAxiosError: true, response: { status: 409, data: { errors: ['VERSION_CONFLICT'] } } })
  renderPage('Admin')
  await userEvent.click(await screen.findByRole('button', { name: '完成 水塔開關' }))
  expect(screen.getByRole('dialog')).toHaveTextContent('清除到期日')
  await userEvent.click(screen.getByRole('button', { name: '確認完成' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('其他人已更新')
  expect(screen.getByRole('button', { name: '確認完成' })).toBeDisabled()
})

it('200 筆也能定位連結、換頁與跨頁找資料，不給一般家人寫入', async () => {
  const items = Array.from({ length: 200 }, (_, i) => ({
    ...note, id: '70000000-0000-4000-8000-' + String(i + 1).padStart(12, '0'), title: `備忘 #${i + 1}`,
  }))
  const last = { ...items[199], details: '照片 https://drive.google.com/file/d/abc/view', repeatMonths: 6 }
  const get = vi.spyOn(api, 'get').mockResolvedValue(maintained([{ ...items[0], dueOn: '2001-01-01' }, ...items.slice(1, 199), last]))
  window.history.replaceState(null, '', '/household#' + last.id)
  try {
    renderPage('User')
    const selected = await screen.findByRole('heading', { name: '備忘 #200' })
    expect(selected.closest('li')).toHaveFocus()
    expect(screen.queryByRole('heading', { name: '備忘 #1' })).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: /開啟雲端硬碟/ })).toHaveAttribute('href', 'https://drive.google.com/file/d/abc/view')
    expect(screen.queryByRole('button', { name: '完成 備忘 #200' })).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: '上一頁' }))
    expect(screen.queryByRole('heading', { name: '備忘 #200' })).not.toBeInTheDocument()
    await userEvent.selectOptions(screen.getByLabelText('篩選狀態'), 'overdue')
    expect(screen.getByRole('button', { name: '加入日曆：備忘 #1' })).toBeInTheDocument()
    expect(screen.getAllByRole('listitem')).toHaveLength(1)
    expect(get).toHaveBeenCalledTimes(1)
  } finally { window.history.replaceState(null, '', '/') }
})
