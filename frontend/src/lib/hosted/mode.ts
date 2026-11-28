import { isDemoMode } from '@/lib/demo/config'

export const isHostedMode = !isDemoMode
export const isCloudflarePortal = process.env.NEXT_PUBLIC_PORTAL_RUNTIME === 'cloudflare'
