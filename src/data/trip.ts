import type { ParkId, TripDay } from '../domain/types'
import { passFor } from './passes'

export const TRIP_START = '2027-06-05'
export const TRIP_END = '2027-06-20'

// Check-in / check-out as in the spec's hotel table. A hotel holds the nights from checkIn up to (not including) checkOut.
/** The Universal parks an on-site stay opens early. Early Park Admission is a hotel benefit. */
const UNIVERSAL_PARKS: ParkId[] = ['usf', 'ioa', 'epic', 'volcano']

export interface Hotel { name: string; checkIn: string; checkOut: string; note?: string
  /** Parks this stay grants Early Park Admission at. Absent means none. */
  earlyEntryParkIds?: ParkId[] }

export const HOTELS: Hotel[] = [
  { name: 'Orlando, International Drive', checkIn: '2027-06-05', checkOut: '2027-06-06' },
  { name: 'Cabana Bay', checkIn: '2027-06-06', checkOut: '2027-06-10', note: 'Universal value: Early Park Admission, no Express',
    earlyEntryParkIds: UNIVERSAL_PARKS },
  { name: 'Royal Pacific', checkIn: '2027-06-10', checkOut: '2027-06-11', note: 'Unlimited Express, USF + IOA only',
    earlyEntryParkIds: UNIVERSAL_PARKS },
  { name: 'Hilton Grand Vacations SeaWorld', checkIn: '2027-06-11', checkOut: '2027-06-13', note: 'Car collected 11th' },
  { name: 'Oasis Bay Suites, Tampa', checkIn: '2027-06-13', checkOut: '2027-06-16' },
  { name: 'Sheraton Suites Orlando Airport', checkIn: '2027-06-16', checkOut: '2027-06-20' },
]

// Hotel for a date = where you sleep that night; the final check-out day (flight home 00:55) uses the last hotel.
export function hotelAt(date: string): Hotel | null {
  return HOTELS.find(x => date >= x.checkIn && date < x.checkOut) ?? HOTELS.find(x => x.checkOut === date) ?? null
}

function hotelFor(date: string): string {
  const h = hotelAt(date)
  if (!h) throw new Error(`No hotel for ${date}`)
  return h.name
}

/**
 * Whether THIS party gets Early Park Admission at this park on this date.
 *
 * It is a hotel benefit, not a property of the park: the two Universal on-site stays grant it at the
 * Universal parks, and the Sheraton Suites Orlando Airport grants nothing at Disney, so 18 and 19 June
 * open at the public gate time. Assuming it unconditionally would start those days about half an hour
 * before the travellers can walk in, and the timeline would read behind from the first ride and never
 * recover. An unknown date grants nothing: an entitlement is never assumed.
 *
 * A stay's benefit runs from check-in THROUGH check-out day: Universal grants Early Park Admission on
 * the morning you check out, which is how 11 June is covered by the Royal Pacific stay although that
 * night is spent at the Hilton. (`hotelAt` answers a different question — where you sleep.)
 */
export function hasEarlyEntry(date: string, parkId: ParkId): boolean {
  return HOTELS.some(h => date >= h.checkIn && date <= h.checkOut && (h.earlyEntryParkIds?.includes(parkId) ?? false))
}

const DAYS: Array<{ date: string; label: string; parkIds: ParkId[]; decided: boolean }> = [
  { date: '2027-06-05', label: 'Travel, arrive', parkIds: [], decided: true },
  { date: '2027-06-06', label: 'Discovery Cove, dolphin swim, 7am', parkIds: ['discoverycove'], decided: true },
  { date: '2027-06-07', label: 'Epic Universe, rope drop on Early Entry', parkIds: ['epic'], decided: true },
  { date: '2027-06-08', label: 'Universal Studios + remainder of Epic', parkIds: ['usf', 'epic'], decided: true },
  { date: '2027-06-09', label: 'Volcano Bay, rest', parkIds: ['volcano'], decided: true },
  { date: '2027-06-10', label: 'USF + Islands of Adventure', parkIds: ['usf', 'ioa'], decided: true },
  { date: '2027-06-11', label: 'USF + Islands of Adventure', parkIds: ['usf', 'ioa'], decided: true },
  { date: '2027-06-12', label: 'SeaWorld', parkIds: ['seaworld'], decided: true },
  { date: '2027-06-13', label: 'Aquatica, then drive to Tampa', parkIds: ['aquatica'], decided: true },
  { date: '2027-06-14', label: 'Busch Gardens Tampa', parkIds: ['busch'], decided: true },
  { date: '2027-06-15', label: 'Beach, wander', parkIds: [], decided: true },
  { date: '2027-06-16', label: 'Orlando, walking around, no park', parkIds: [], decided: true },
  { date: '2027-06-17', label: 'Orlando, walking around, no park', parkIds: [], decided: true },
  // 18th and 19th are an allocation, not a booking: either can be swapped or dropped in the day editor.
  { date: '2027-06-18', label: 'Disney Animal Kingdom', parkIds: ['animalkingdom'], decided: false },
  { date: '2027-06-19', label: 'EPCOT', parkIds: ['epcot'], decided: false },
  { date: '2027-06-20', label: 'Flight home, 00:55', parkIds: [], decided: true },
]

export const TRIP_DAYS: TripDay[] = DAYS.map(d => ({ ...d, hotel: hotelFor(d.date), pass: passFor(d.date) }))

export function dayFor(date: string): TripDay {
  const day = TRIP_DAYS.find(d => d.date === date)
  if (!day) throw new Error(`Not a trip date: ${date}`)
  return day
}

/**
 * What you have bought, not what it cost. Prices used to live here and were
 * stripped when this repository was made public — a public repo is how the
 * collector's schedule gets served at all, and the trade was deliberate.
 * The app never needed the money: nothing plans, sorts or decides on price.
 */
export interface Extra { label: string; detail?: string; coversDates?: string[]; coversParkIds?: ParkId[] }

export const EXTRAS: Extra[] = [
  { label: 'Discovery Cove Ultimate package',
    detail: 'Includes 14 consecutive days admission and parking at SeaWorld, Aquatica and Busch Gardens from 6 June, covering the 12th, 13th and 14th',
    coversDates: ['2027-06-12', '2027-06-13', '2027-06-14'], coversParkIds: ['seaworld', 'aquatica', 'busch'] },
  { label: 'SeaWorld Quick Queue Unlimited PLUS + reserved seating, 12th', detail: 'For two', coversDates: ['2027-06-12'], coversParkIds: ['seaworld'] },
  { label: 'Busch Gardens Quick Queue Unlimited + Serengeti Safari, 14th', coversDates: ['2027-06-14'], coversParkIds: ['busch'] },
  { label: 'Universal Photo Pass' },
  { label: 'Disney Memory Maker, 2 days', detail: 'Must be bought 3+ days ahead' },
  { label: 'SeaWorld PhotoKey', detail: 'Optional' },
  { label: 'Busch PhotoKey', detail: 'Optional' },
]

