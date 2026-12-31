// 貼到私人 Google Apps Script；不部署成網頁，不在此填密鑰。
// 指令碼屬性：PORTAL_ORIGIN、CLIENT_ID、CLIENT_SECRET。先手動執行 checkFamilyDigest。
function checkFamilyDigest() {
  return runFamilyMail_(false)
}

function sendFamilyDigest() {
  return runFamilyMail_(true)
}

function runFamilyMail_(send) {
  const lock = LockService.getScriptLock()
  if (!lock.tryLock(3000)) return
  try {
    const store = PropertiesService.getScriptProperties()
    const day = Utilities.formatDate(new Date(), 'Asia/Taipei', 'yyyy-MM-dd')
    if (send && store.getProperty('ATTEMPTED_DAY') === day) return
    const origin = store.getProperty('PORTAL_ORIGIN')
    const id = store.getProperty('CLIENT_ID')
    const secret = store.getProperty('CLIENT_SECRET')
    if (!/^https:\/\/hsu-family-staging\.[a-z0-9-]+\.workers\.dev$/.test(origin) ||
        !/^[0-9a-f]{32}\.access$/.test(id) || !secret) throw Error('請核對三項指令碼屬性')
    let data
    try {
      const response = UrlFetchApp.fetch(origin + '/api/hosted/digest', {
        method: 'get', followRedirects: false, muteHttpExceptions: true,
        headers: { 'CF-Access-Client-Id': id, 'CF-Access-Client-Secret': secret },
      })
      if (response.getResponseCode() !== 200) throw Error()
      const result = JSON.parse(response.getContentText())
      if (result.success !== true) throw Error()
      data = result.data
    } catch (_) {
      throw Error('讀取失敗，請查 Access 服務授權、權杖期限及網站狀態')
    }
    if (!data || data.day !== day || !Array.isArray(data.recipients) || data.recipients.length > 50) throw Error('摘要過期或超過上限')
    const labels = { events: '活動', worship: '拜拜', itineraries: '行程', household: '家務', birthdays: '生日' }
    const seen = new Set()
    const messages = data.recipients.map(function (item) {
      if (typeof item.email !== 'string' || !/^[A-Za-z0-9_.+'-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/.test(item.email) ||
          item.email.length > 254 || seen.has(item.email.toLowerCase())) throw Error('收件資格不符')
      seen.add(item.email.toLowerCase())
      const lines = Object.keys(item.counts).map(function (key) {
        const n = item.counts[key]
        if (!Object.prototype.hasOwnProperty.call(labels, key) || !Number.isSafeInteger(n) || n < 1 || n > 500) throw Error('摘要格式不符')
        return labels[key] + '：' + n + ' 件'
      })
      if (!lines.length) throw Error('空白摘要')
      return { to: item.email, subject: '家庭提醒｜' + day,
        body: lines.join('\n') + '\n\n登入查看日期與內容：' + origin + '/\n如要取消，請到首頁「我的 Email 提醒」取消勾選並儲存。' }
    })
    if (MailApp.getRemainingDailyQuota() < messages.length) throw Error('免費收件額度不足，今天暫停')
    if (!send || !messages.length) return
    // 先記日期，寄出後中斷也不重送。不要保存信箱、摘要或回應原文。
    store.setProperty('ATTEMPTED_DAY', day)
    let failed = false
    for (const message of messages) {
      try { MailApp.sendEmail(message) } catch (_) { failed = true }
    }
    if (failed) throw Error('寄送未完成，今天不重送')
  } finally {
    lock.releaseLock()
  }
}
