export type ParkId = 'usf'|'ioa'|'epic'|'volcano'|'seaworld'|'aquatica'|'busch'|'animalkingdom'|'epcot'|'discoverycove'
export interface Park { id: ParkId; name: string; tpwId: string; qtId: number|null; timezone: string; planner: boolean }
export interface LatLon { lat: number; lon: number }
export interface Attraction extends LatLon { id: string; parkId: ParkId; name: string;
  kind: 'ATTRACTION'|'SHOW'|'RESTAURANT'; land?: string }
export interface LiveWait { attractionId: string; waitMinutes: number|null; isOpen: boolean; updatedAt: string }
export interface Showtime { attractionId: string; start: string; end?: string; label: string }
export interface ParkHours { date: string; opening: string; closing: string; earlyEntryOpening?: string }
export type PassKind = 'none'|'unlimited'|'unlimited_with_oneshots'
export interface DayPass { kind: PassKind; parkIds: ParkId[]; coveredAttractionIds: 'all'|string[];
  oneShotAttractionNames: string[]; assumedWaitMinutes: number }
export interface TripDay { date: string; label: string; parkIds: ParkId[]; hotel: string;
  decided: boolean; pass: DayPass }
export type AnchorKind = 'show'|'meet'|'dining'|'transfer'|'parkOpen'|'parkClose'|'earlyEntry'|'custom'
export interface Anchor extends Partial<LatLon> { id: string; kind: AnchorKind; label: string;
  start: string; end?: string; parkId: ParkId; attractionId?: string }
export interface FlowItem { attractionId: string; parkId: ParkId; expectedWaitMinutes: number;
  walkMinutes: number; durationMinutes: number; plannedStart: string }
export type PlanItem = { type:'anchor'; anchor: Anchor } | { type:'flow'; flow: FlowItem }
export interface DayPlan { date: string; items: PlanItem[]; spilled: FlowItem[] }
export type WaitAverages = Record<string, { hours: Array<number|null>; samples: number }>
/**
 * What the collector's aggregate writes. The counts and `generatedAt` exist so the app can say what
 * state its own history is in: a collector that died in February and one that ran perfectly produce
 * builds that are otherwise indistinguishable.
 */
export interface WaitAverageFile { generatedAt: string | null; attractions: WaitAverages;
  rides: number; samples: number; hoursFilled: number }
