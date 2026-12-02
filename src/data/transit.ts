import type { ParkId } from '../domain/types'

// Symmetric same-day transfer minutes. An absent pair means no same-day transfer is modelled.
export const TRANSIT_MINUTES: Partial<Record<ParkId, Partial<Record<ParkId, number>>>> = {
  usf: { ioa: 10, epic: 25 },
  ioa: { usf: 10, epic: 25 },
  epic: { usf: 25, ioa: 25 },
}
