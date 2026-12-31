import { z } from 'zod'

export const reminderCategories = ['household', 'events', 'itineraries', 'worship', 'birthdays'] as const
export const preferences = z.strictObject({
  categories: z.array(z.enum(reminderCategories)).max(5).refine(items => new Set(items).size === items.length),
  leadDays: z.number().int().min(0).max(30),
})
export const subscription = preferences.safeExtend({ version: z.number().int().positive() })
export type Preferences = z.infer<typeof preferences>
export type Subscription = z.infer<typeof subscription>
