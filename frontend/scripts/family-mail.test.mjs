// @vitest-environment node
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { expect, it, vi } from 'vitest'

const script = readFileSync(new URL('./family-mail.gs', import.meta.url), 'utf8')
function fixture({ quota = 10, status = 200, email = 'family@example.test', counts = { events: 2 } } = {}) {
  const props = new Map(Object.entries({ PORTAL_ORIGIN: 'https://hsu-family-staging.example.workers.dev',
    CLIENT_ID: 'a'.repeat(32) + '.access', CLIENT_SECRET: 'test' }))
  const day = '2026-12-31'
  const send = vi.fn()
  const fetch = vi.fn(() => ({ getResponseCode: () => status, getContentText: () =>
    JSON.stringify({ success: true, data: { day, recipients: [{ email, counts, title: 'private' }] } }) }))
  const sandbox = {
    LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock: vi.fn() }) },
    MailApp: { getRemainingDailyQuota: () => quota, sendEmail: send },
    PropertiesService: { getScriptProperties: () => ({ getProperty: k => props.get(k), setProperty: (k, v) => props.set(k, v) }) },
    Utilities: { formatDate: () => day },
    UrlFetchApp: { fetch },
  }
  return { run: (name = 'sendFamilyDigest') => runInNewContext(script + '\n' + name + '()', sandbox), send, fetch, props }
}

it('預檢不寄信、重跑只寄一次，摘要不含標題且不跟隨跨站重導', () => {
  const { run, send, fetch } = fixture()
  run('checkFamilyDigest')
  expect(send).not.toHaveBeenCalled()
  run()
  run()
  expect(send).toHaveBeenCalledTimes(1)
  expect(send.mock.calls[0][0].body).toContain('活動：2')
  expect(send.mock.calls[0][0].body).not.toContain('private')
  expect(fetch.mock.calls[0][1].followRedirects).toBe(false)
})
it('信件送出狀態不明時同日也不重送，不洩漏錯誤中的信箱', () => {
  const { run, send } = fixture()
  send.mockImplementation(() => { throw Error('private') })
  expect(run).toThrow(/寄送未完成/)
  run()
  expect(send).toHaveBeenCalledTimes(1)
})
it.each([{ quota: 0 }, { status: 302 }, { email: 'a@example.test,b@example.test' }, { counts: { note: 1 } }])('不寄送無額度、重導或不合規的摘要 %o', options => {
  const { run, send } = fixture(options)
  expect(run).toThrow()
  expect(send).not.toHaveBeenCalled()
})
