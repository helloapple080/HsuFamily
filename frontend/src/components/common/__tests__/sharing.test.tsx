import { render, screen } from '@testing-library/react'
import { QueryClientProvider, QueryClient } from '@tanstack/react-query'
import { expect, it, vi } from 'vitest'
import { DriveText } from '../DriveText'
import { calendarFile } from '@/lib/hosted/calendar-file'
import PrivatePhotos from '@/components/features/media/PrivatePhotos'

vi.mock('@/lib/hosted/mode', () => ({ isCloudflarePortal: true, isHostedMode: true }))

it('免費私人站不會顯示未接通的照片開關', () => {
  render(<QueryClientProvider client={new QueryClient()}><PrivatePhotos kind="itineraries" id="test" title="旅行" /></QueryClientProvider>)
  expect(screen.queryByRole('button')).not.toBeInTheDocument()
})

it('受限分享只連到 Drive 檔案或資料夾，保留其他文字，不請求圖片', () => {
  render(<DriveText text={'一樓 https://drive.google.com/file/d/abc123/view?usp=sharing\nhttps://drive.google.com/drive/folders/xyz。https://drive.google.com.evil.test/file/d/a/view https://drive.google.com/redirect?to=evil https://drive.google.com/file/d/xyz/../bad'} />)
  const links = screen.getAllByRole('link')
  expect(links.map(link => link.getAttribute('href'))).toEqual(['https://drive.google.com/file/d/abc123/view?usp=sharing', 'https://drive.google.com/drive/folders/xyz'])
  expect(links[0]).toHaveAttribute('rel', 'noopener noreferrer')
  expect(screen.getByText(/一樓/)).toHaveTextContent('evil.test')
  expect(screen.queryByRole('img')).not.toBeInTheDocument()
})

it('有時間的活動保留原時段，不會變成整天', () => {
  const file = calendarFile({ title: '早起', start: '2026-09-25', startTime: '2026-09-24T16:15:00Z', endTime: '2026-09-24T17:15:00Z' })
  expect(file).toContain('DTSTART:20260924T161500Z\r\nDTEND:20260924T171500Z')
})

it('日曆檔含跨日行程的最後一天，不能插入額外指令，支援中文折行', () => {
  const file = calendarFile({ title: '聚餐,家人;' + '東'.repeat(45) + '\nATTACH:不要傳送', start: '2026-12-31', end: '2027-01-02' })
  expect(file).toContain('DTSTART;VALUE=DATE:20261231\r\nDTEND;VALUE=DATE:20270103')
  expect(file).toContain('SUMMARY:聚餐\\,家人\\;')
  expect(file).not.toContain('\r\nATTACH:')
  expect(file.split('\r\n').every(line => new TextEncoder().encode(line).length <= 75)).toBe(true)
  expect(file).toContain('TRIGGER:-P1D')
  expect(() => calendarFile({ title: '錯誤', start: '2027-02-29' })).toThrow()
})
