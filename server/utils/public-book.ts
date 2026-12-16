import { randomBytes } from 'node:crypto';
import {
  bookingBlocks,
  dayKeyOf,
  fromMinutes,
  toMinutes,
  type ClubConfig,
  type Court,
} from './courts';

export interface PublicSpace {
  id: string;
  name: string;
  tagline: string;
  description: string;
  capacity: number;
  pricePerHour: number;
  pricePerDay?: number;
  image: string;
  gallery: string[];
  amenities: string[];
  category: 'sala-juntas' | 'evento' | 'escritorio' | 'focus';
  featured?: boolean;
}

export function courtToPublicSpace(court: Court, index = 0): PublicSpace {
  const typeLabel = court.type === 'indoor' ? 'Techada' : 'Al aire libre';
  const surfaceLabel = court.surface || 'Pasto sintético';
  const image = court.photoUrl || '/img/punto30.jpg';
  return {
    id: court.id,
    name: court.name,
    tagline: `${typeLabel} · ${surfaceLabel}`,
    description:
      court.description ||
      `Cancha de pádel ${typeLabel.toLowerCase()} en Punto 30 Metepec, lista para jugar con tu pareja o amigos.`,
    capacity: court.capacity || 4,
    pricePerHour: court.pricePerHour || 450,
    image,
    gallery: [image],
    amenities: [typeLabel, surfaceLabel, `Hasta ${court.capacity || 4} jugadores`],
    category: court.type === 'indoor' ? 'sala-juntas' : 'evento',
    featured: index < 2,
  };
}

export function makeFolio(prefix: string): string {
  return `${prefix}-${randomBytes(3).toString('hex').toUpperCase()}`;
}

export function clubHourBounds(club: ClubConfig, date: string): { open: number; close: number } {
  const hours = club.openHours[dayKeyOf(date)];
  if (!hours) return { open: 7, close: 20 };
  return {
    open: Math.floor(toMinutes(hours.open) / 60),
    close: Math.floor(toMinutes(hours.close) / 60),
  };
}

export function bookedSlotsForDay(
  court: Court,
  date: string,
  bookings: Array<{
    slot_time?: string;
    duration_minutes?: number;
    status?: string;
    hold_expires_at?: { toMillis?: () => number } | null;
  }>,
) {
  const nowMs = Date.now();
  const booked: Array<{ mode: string; startHour: number | null; endHour: number | null }> = [];

  for (const b of bookings) {
    if (!bookingBlocks(b, nowMs) || !b.slot_time) continue;
    const startMin = toMinutes(b.slot_time);
    const durMin = Number(b.duration_minutes ?? 60);
    booked.push({
      mode: 'hour',
      startHour: Math.floor(startMin / 60),
      endHour: Math.ceil((startMin + durMin) / 60),
    });
  }

  for (const bl of court.blocks) {
    if (bl.date !== date) continue;
    booked.push({
      mode: 'hour',
      startHour: Math.floor(toMinutes(bl.from) / 60),
      endHour: Math.ceil(toMinutes(bl.to) / 60),
    });
  }

  return booked;
}

export { fromMinutes };
