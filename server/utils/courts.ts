import type { DocumentSnapshot } from 'firebase-admin/firestore';

import { db } from './db';

/// Offset fijo de CDMX (sin horario de verano desde 2022).
const CDMX_OFFSET = '-06:00';

export const DAY_KEYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const;
export type DayKey = (typeof DAY_KEYS)[number];

export interface OpenHours {
  open: string; // HH:MM
  close: string; // HH:MM
}

export type CheckinMode = 'bookings' | 'members' | 'both';

export interface ClubConfig {
  openHours: Record<DayKey, OpenHours | null>;
  /// Duración por defecto del slot (min) — ajustable; cada cancha puede sobreescribirla.
  slotMinutes: number;
  cancellationHours: number;
  bookingWindowDays: number;
  /// % del precio que se cobra al reservar (resto en recepción).
  depositPercent: number;
  /// Minutos que se retiene un slot mientras se completa el pago.
  holdMinutes: number;
  /// Modo de lectura en /recepcion: reservas online, socios o ambos.
  checkinMode?: CheckinMode;
}

export interface CourtBlock {
  date: string; // YYYY-MM-DD
  from: string; // HH:MM
  to: string; // HH:MM
  reason: string;
}

export interface Court {
  id: string;
  branchId: string;
  name: string;
  type: 'indoor' | 'outdoor';
  surface: string;
  capacity: number;
  pricePerHour: number;
  /// null = usa el slot del club.
  slotMinutes: number | null;
  active: boolean;
  description: string;
  photoUrl: string;
  blocks: CourtBlock[];
}

export interface Slot {
  time: string; // HH:MM inicio
  endTime: string;
  minutes: number;
  price: number;
  deposit: number;
  available: boolean;
  reason?: 'booked' | 'blocked' | 'past';
}

const DEFAULT_OPEN: OpenHours = { open: '07:00', close: '23:00' };

export const DEFAULT_CLUB: ClubConfig = {
  openHours: {
    sun: DEFAULT_OPEN,
    mon: DEFAULT_OPEN,
    tue: DEFAULT_OPEN,
    wed: DEFAULT_OPEN,
    thu: DEFAULT_OPEN,
    fri: DEFAULT_OPEN,
    sat: DEFAULT_OPEN,
  },
  slotMinutes: 60,
  cancellationHours: 6,
  bookingWindowDays: 8,
  depositPercent: 50,
  holdMinutes: 10,
  checkinMode: 'bookings',
};

export const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
export const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function toMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
}

export function fromMinutes(min: number): string {
  const h = Math.floor(min / 60) % 24;
  const m = min % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function todayCdmx(): { date: string; minutes: number } {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Mexico_City',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(new Date());
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
  return {
    date: `${get('year')}-${get('month')}-${get('day')}`,
    minutes: (Number(get('hour')) % 24) * 60 + Number(get('minute')),
  };
}

export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function dayKeyOf(date: string): DayKey {
  return DAY_KEYS[new Date(`${date}T12:00:00Z`).getUTCDay()]!;
}

/// Instante (ms) de inicio de un slot en CDMX.
export function slotStartMs(date: string, time: string): number {
  return Date.parse(`${date}T${time}:00${CDMX_OFFSET}`);
}

function sanitizeHours(raw: unknown): OpenHours | null {
  if (!raw || typeof raw !== 'object') return null;
  const { open, close } = raw as Record<string, unknown>;
  if (
    typeof open === 'string' &&
    typeof close === 'string' &&
    TIME_RE.test(open) &&
    TIME_RE.test(close) &&
    toMinutes(close) > toMinutes(open)
  ) {
    return { open, close };
  }
  return null;
}

export function clampSlotMinutes(v: unknown, fallback: number): number {
  const n = typeof v === 'number' ? Math.round(v) : NaN;
  return Number.isFinite(n) && n >= 15 && n <= 240 ? n : fallback;
}

function sanitizeCheckinMode(v: unknown): CheckinMode {
  if (v === 'members' || v === 'both' || v === 'bookings') return v;
  const env = process.env.CHECKIN_MODE;
  if (env === 'members' || env === 'both' || env === 'bookings') return env;
  return 'bookings';
}

export async function getClubConfig(): Promise<ClubConfig> {
  const data = (await db().collection('config').doc('club').get()).data() ?? {};
  const openHours = { ...DEFAULT_CLUB.openHours };
  const rawHours = (data.open_hours ?? {}) as Record<string, unknown>;
  for (const key of DAY_KEYS) {
    if (key in rawHours) openHours[key] = sanitizeHours(rawHours[key]);
  }
  const num = (v: unknown, d: number, min: number, max: number) =>
    typeof v === 'number' && v >= min && v <= max ? v : d;
  return {
    openHours,
    slotMinutes: clampSlotMinutes(data.slot_minutes, DEFAULT_CLUB.slotMinutes),
    cancellationHours: num(data.cancellation_hours, DEFAULT_CLUB.cancellationHours, 0, 168),
    bookingWindowDays: Math.round(
      num(data.booking_window_days, DEFAULT_CLUB.bookingWindowDays, 1, 60),
    ),
    depositPercent: num(data.deposit_percent, DEFAULT_CLUB.depositPercent, 0, 100),
    holdMinutes: Math.round(num(data.hold_minutes, DEFAULT_CLUB.holdMinutes, 1, 60)),
    checkinMode: sanitizeCheckinMode(data.checkin_mode),
  };
}

export function toCourt(s: DocumentSnapshot): Court {
  const d = s.data() ?? {};
  return {
    id: s.id,
    branchId: String(d.branch_id ?? 'default'),
    name: String(d.name ?? ''),
    type: d.type === 'outdoor' ? 'outdoor' : 'indoor',
    surface: String(d.surface ?? ''),
    capacity: Number(d.capacity ?? 4),
    pricePerHour: Number(d.price_per_hour ?? 0),
    slotMinutes:
      typeof d.slot_minutes === 'number' ? clampSlotMinutes(d.slot_minutes, 60) : null,
    active: d.active !== false,
    description: String(d.description ?? ''),
    photoUrl: String(d.photo_url ?? ''),
    blocks: Array.isArray(d.blocks) ? (d.blocks as CourtBlock[]) : [],
  };
}

export function courtSlotMinutes(court: Court, club: ClubConfig): number {
  return court.slotMinutes ?? club.slotMinutes;
}

/// Precio total y anticipo (en pesos) de una reserva — siempre server-side.
export function priceFor(court: Court, minutes: number, club: ClubConfig) {
  const price = Math.round(((court.pricePerHour * minutes) / 60) * 100) / 100;
  const deposit = Math.round(((price * club.depositPercent) / 100) * 100) / 100;
  return { price, deposit, balance: Math.round((price - deposit) * 100) / 100 };
}

interface BookingLike {
  slot_time?: string;
  duration_minutes?: number;
  status?: string;
  hold_expires_at?: { toMillis?: () => number } | null;
}

/// ¿Esta reserva ocupa el horario? Las pendientes de pago solo mientras
/// no expire su retención.
export function bookingBlocks(b: BookingLike, nowMs = Date.now()): boolean {
  if (b.status === 'confirmed') return true;
  if (b.status === 'pending_payment') {
    const exp = b.hold_expires_at?.toMillis?.() ?? 0;
    return exp > nowMs;
  }
  return false;
}

function overlaps(aStart: number, aEnd: number, bStart: number, bEnd: number) {
  return aStart < bEnd && bStart < aEnd;
}

export function isRangeTaken(
  start: number,
  end: number,
  bookings: BookingLike[],
  blocks: CourtBlock[],
  date: string,
  nowMs = Date.now(),
): 'booked' | 'blocked' | null {
  for (const b of bookings) {
    if (!bookingBlocks(b, nowMs) || !b.slot_time) continue;
    const bs = toMinutes(b.slot_time);
    const be = bs + Number(b.duration_minutes ?? 60);
    if (overlaps(start, end, bs, be)) return 'booked';
  }
  for (const bl of blocks) {
    if (bl.date !== date) continue;
    if (overlaps(start, end, toMinutes(bl.from), toMinutes(bl.to))) return 'blocked';
  }
  return null;
}

/// Genera los slots de una cancha para una fecha y marca su disponibilidad.
export function buildSlots(opts: {
  court: Court;
  club: ClubConfig;
  date: string;
  bookings: BookingLike[];
}): Slot[] {
  const { court, club, date, bookings } = opts;
  const hours = club.openHours[dayKeyOf(date)];
  if (!hours) return [];
  const step = courtSlotMinutes(court, club);
  const { date: today, minutes: nowMin } = todayCdmx();
  const nowMs = Date.now();
  const slots: Slot[] = [];
  const { price, deposit } = priceFor(court, step, club);
  for (let s = toMinutes(hours.open); s + step <= toMinutes(hours.close); s += step) {
    const taken = isRangeTaken(s, s + step, bookings, court.blocks, date, nowMs);
    const past = date < today || (date === today && s <= nowMin);
    slots.push({
      time: fromMinutes(s),
      endTime: fromMinutes(s + step),
      minutes: step,
      price,
      deposit,
      available: !taken && !past,
      ...(past ? { reason: 'past' as const } : taken ? { reason: taken } : {}),
    });
  }
  return slots;
}

/// Reservas de una cancha en una fecha (todas las que pueden ocupar horario).
export async function bookingsForCourtDate(courtId: string, date: string) {
  const snap = await db()
    .collection('bookings')
    .where('court_id', '==', courtId)
    .where('slot_date', '==', date)
    .get();
  return snap.docs.map((d) => ({ id: d.id, ref: d.ref, ...(d.data() as BookingLike & Record<string, unknown>) }));
}
