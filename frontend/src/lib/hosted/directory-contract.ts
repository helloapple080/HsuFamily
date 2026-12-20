import { z } from 'zod'

export const areas = { household: '備忘', itineraries: '行程', events: '活動', members: '成員', worship: '拜拜' }
export const searchInput = z.strictObject({
  term: z.string().trim().min(1).max(80).regex(/^[^\p{Cc}]+$/u),
  offset: z.int().min(0).max(100000).default(0),
})
export const searchResults = z.strictObject({
  items: z.array(z.strictObject({ kind: z.enum(areasKeys()), id: z.uuid(), title: z.string().min(1).max(200) })).max(20),
  more: z.boolean(),
})
function areasKeys() {
  return Object.keys(areas) as (keyof typeof areas)[]
}
export type SearchHit = z.infer<typeof searchResults>['items'][number]

export const exportInput = z.strictObject({
  area: z.enum(['records', 'household']), after: z.uuid().optional(),
})
export const exportPage = z.strictObject({
  items: z.array(z.strictObject({
    id: z.uuid(), version: z.int().positive(), kind: z.enum(areasKeys()), updatedAt: z.iso.datetime(),
    fields: z.record(z.string(), z.unknown()),
  })).max(25),
  after: z.uuid().nullable(),
})
export type ExportRow = z.infer<typeof exportPage>['items'][number]
