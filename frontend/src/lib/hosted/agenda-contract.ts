import { z } from 'zod'

const day = z.iso.date().refine((value) => !value.startsWith('0000'))
export const agendaLimit = 500
export const agendaKey = ['hosted-agenda'] as const
export const agendaRange = z.strictObject({ start: day, end: day })
  .refine(({ start, end }) => start <= end && Date.parse(end) - Date.parse(start) <= 41 * 86_400_000)

export const agendaItems = z.array(z.strictObject({
  kind: z.enum(['itinerary', 'household']), id: z.uuid(), title: z.string().min(1).max(200),
  start: day, end: day,
}).refine(({ start, end }) => start <= end)).max(agendaLimit)

export type AgendaItem = z.infer<typeof agendaItems>[number]
