import { accessConfig, readPortalUser, verifyAccess, verifyDigestAccess, type AccessSettings } from './access'
import { digest, handlePreferences } from './digest'
import { handleHousehold } from './household'
import { handleAgenda } from './agenda'
import { handleGallery } from './gallery'
import { exportDirectory, searchDirectory } from './directory'
import { portalResponse } from './http'
import { readStorage } from './storage'

type RecordArea = 'members' | 'itineraries' | 'worship' | 'events'
type PortalUser = NonNullable<Awaited<ReturnType<typeof readPortalUser>>>

export interface PortalEnv extends AccessSettings {
  DB?: D1Database
  FAMILY_MEDIA?: KVNamespace
  ARCHIVE_RECIPIENT?: string
  REMINDER_CLIENT_ID?: string
  PHOTOS?: R2Bucket
  IMAGES?: ImagesBinding
}

interface PortalDependencies {
  verify: typeof verifyAccess
  readUser: typeof readPortalUser
  records: (request: Request, area: RecordArea, id: string | undefined, user: PortalUser, db: D1Database) => Promise<Response>
  photos: (request: Request, path: string[], user: PortalUser, db: D1Database, photos: R2Bucket, images: ImagesBinding) => Promise<Response>
}

function isRecordArea(area: string): area is RecordArea {
  return area === 'members' || area === 'itineraries' || area === 'worship' || area === 'events'
}

export function createPortal(deps: PortalDependencies) {
  return async (request: Request, env: PortalEnv): Promise<Response> => {
    const config = accessConfig(env)
    if (!config || !env.DB) return portalResponse(503, '家族入口尚未設定')

    const url = new URL(request.url)
    if (url.origin !== config.origin) return portalResponse(403, '請使用家族入口的正式網址')
    if (url.pathname.length > 512 || url.search.length > 4096) return portalResponse(414, '網址超過大小限制')
    const route = /^\/api\/hosted\/([a-z]+)((?:\/[a-zA-Z0-9-]+)*)$/.exec(url.pathname)
    if (!route) return portalResponse(404, '找不到功能')

    const read = request.method === 'GET'
    if (!read && request.method !== 'POST' && request.method !== 'PUT' && request.method !== 'DELETE') {
      return portalResponse(405, '不支援此操作')
    }
    if (!read && request.headers.get('Origin') !== config.origin) return portalResponse(403, '不接受其他網站的操作')

    try {
      if (url.pathname === '/api/hosted/digest') {
        if (!read || url.search || !env.REMINDER_CLIENT_ID ||
          !await verifyDigestAccess(request.headers.get('Cf-Access-Jwt-Assertion'), config, env.REMINDER_CLIENT_ID)) {
          return portalResponse(403, '僅限指定的提醒排程')
        }
        return await digest(env.DB)
      }
      const identity = await deps.verify(request.headers.get('Cf-Access-Jwt-Assertion'), config)
      if (!identity) return portalResponse(401, '請使用 Cloudflare Access 登入')
      const user = await deps.readUser(env.DB, identity)
      if (!user) return portalResponse(403, '此帳號沒有家人存取資格')
      if (url.pathname === '/api/hosted/storage') {
        const origin = request.headers.get('Origin')
        if (user.role !== 'Admin' || (origin !== null && origin !== config.origin)) {
          return portalResponse(403, '僅限本站管理員查詢')
        }
        if (!read) return portalResponse(405, '不支援此操作')
        if (url.search) return portalResponse(400, '不接受查詢參數')
        return await readStorage(env.DB)
      }
      // 個人偏好不接受指定帳號、信箱或家族資料，唯讀家人也可自行退訂。
      if (url.pathname === '/api/hosted/reminders' && !url.search && env.REMINDER_CLIENT_ID) {
        return await handlePreferences(request, env.DB, user.id)
      }
      // 只讀搜尋也要求同源，獨立處理，不轉進寫入分派。
      if (request.method === 'POST' && url.pathname === '/api/hosted/search' && !url.search) {
        return await searchDirectory(request, env.DB, user.role === 'Admin')
      }
      if (!read && user.role !== 'Admin') return portalResponse(403, '只有管理員可以更動家族資料')
      if (request.method === 'POST' && url.pathname === '/api/hosted/export' && !url.search) {
        return await exportDirectory(request, env.DB)
      }

      const [, area, rest] = route
      const path = rest.slice(1).split('/').filter(Boolean)
      if (area === 'auth' && path.length === 1 && path[0] === 'me' && read) return portalResponse(200, '登入成功', {
        ...user, galleryEnabled: env.FAMILY_MEDIA ? true : undefined, remindersEnabled: env.REMINDER_CLIENT_ID ? true : undefined,
      })
      if (area === 'household' && path.length <= 1) return await handleHousehold(request, path[0], user.id, env.DB)
      if (area === 'agenda' && path.length === 0 && read) return await handleAgenda(request, env.DB)
      if (isRecordArea(area) && path.length <= 1) return await deps.records(request, area, path[0], user, env.DB)
      if (area === 'photos' && path.length >= 2 && path.length <= 3) {
        if (env.FAMILY_MEDIA) return await handleGallery(request, path, user.role === 'Admin', env.DB, env.FAMILY_MEDIA, env.ARCHIVE_RECIPIENT)
        if (!env.PHOTOS || !env.IMAGES) return portalResponse(503, '照片服務尚未設定')
        return await deps.photos(request, path, user, env.DB, env.PHOTOS, env.IMAGES)
      }
      if (area === 'photos' && path.length === 4 && path[3] === 'original' && env.FAMILY_MEDIA) {
        return await handleGallery(request, path, user.role === 'Admin', env.DB, env.FAMILY_MEDIA, env.ARCHIVE_RECIPIENT)
      }
      return portalResponse(404, '找不到功能')
    } catch {
      // 不傳回例外訊息，避免暴露家族資料、服務帳號或憑證。
      return portalResponse(503, '家族服務暫時無法使用，請稍後再試')
    }
  }
}
