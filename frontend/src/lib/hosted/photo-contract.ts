export type PhotoKind = 'members' | 'itineraries' | 'worship'

export type GalleryKind = PhotoKind | 'household' | 'events'
export const galleryLimits = { bytes: 300_000, side: 1280, warn: 800_000_000, stop: 900_000_000 } as const

export function maxPhotoSlots(kind: GalleryKind) {
  return kind === 'members' ? 1 : 5
}
