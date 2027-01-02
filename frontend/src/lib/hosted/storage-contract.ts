import { z } from 'zod'

const count = z.int().nonnegative()
const timestamp = count.max(253402300799)
const check = z.strictObject({
  checkedAt: timestamp,
  result: z.enum(['verified', 'failed', 'drive_error', 'local']),
})

const report = check.extend({
  source: z.enum(['mac', 'cloud', 'vault']),
  driveFree: count.nullable(),
  driveTotal: count.nullable(),
  archiveBytes: count.nullable(),
  candidates: count.nullable(),
  reclaimBytes: count.nullable(),
  lastSuccessAt: timestamp.nullable(),
}).refine(row => row.driveFree === null || row.driveTotal === null || row.driveFree <= row.driveTotal)

export const storageSummary = z.strictObject({
  observedAt: timestamp,
  usedBytes: count,
  previews: count,
  waiting: count,
  archived: count,
  recovery: check.nullable(),
  health: z.array(report).max(3),
})

export type StorageSummary = z.infer<typeof storageSummary>
export type StorageReport = z.infer<typeof report>
