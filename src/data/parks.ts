import type { Park, ParkId } from '../domain/types'

const TZ = 'America/New_York'

export const PARKS: Park[] = [
  { id: 'usf', name: 'Universal Studios Florida', tpwId: 'eb3f4560-2383-4a36-9152-6b3e5ed6bc57', qtId: 65, timezone: TZ, planner: true },
  { id: 'ioa', name: 'Islands of Adventure', tpwId: '267615cc-8943-4c2a-ae2c-5da728ca591f', qtId: 64, timezone: TZ, planner: true },
  { id: 'epic', name: 'Epic Universe', tpwId: '12dbb85b-265f-44e6-bccf-f1faa17211fc', qtId: 334, timezone: TZ, planner: true },
  // Universal retired virtual queues in Oct 2025: ordinary standby lines, so it gets the full planner.
  { id: 'volcano', name: 'Volcano Bay', tpwId: 'fe78a026-b91b-470c-b906-9d2266b692da', qtId: 67, timezone: TZ, planner: true },
  { id: 'seaworld', name: 'SeaWorld Orlando', tpwId: '27d64dee-d85e-48dc-ad6d-8077445cd946', qtId: 21, timezone: TZ, planner: true },
  { id: 'aquatica', name: 'Aquatica Orlando', tpwId: '9e2867f8-68eb-454f-b367-0ed0fd72d72a', qtId: 94, timezone: TZ, planner: true },
  // Reservation-based, no queues: itinerary card only.
  { id: 'discoverycove', name: 'Discovery Cove', tpwId: '91f5c7f3-373b-42e1-9f24-f769e4a3f7da', qtId: null, timezone: TZ, planner: false },
  { id: 'busch', name: 'Busch Gardens Tampa', tpwId: 'fc40c99a-be0a-42f4-a483-1e939db275c2', qtId: 24, timezone: TZ, planner: true },
  { id: 'animalkingdom', name: 'Animal Kingdom', tpwId: '1c84a229-8862-4648-9c71-378ddd2c7693', qtId: 8, timezone: TZ, planner: true },
  { id: 'epcot', name: 'EPCOT', tpwId: '47f90d2c-e191-4239-a466-5892ef59a88b', qtId: 5, timezone: TZ, planner: true },
]

export function parkById(id: ParkId): Park {
  const park = PARKS.find(p => p.id === id)
  if (!park) throw new Error(`Unknown park: ${id}`)
  return park
}
