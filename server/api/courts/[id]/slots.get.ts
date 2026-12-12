import {
  addDays,
  bookingsForCourtDate,
  buildSlots,
  DATE_RE,
  getClubConfig,
  toCourt,
  todayCdmx,
} from '../../../utils/courts';
import { db } from '../../../utils/db';
import { requireUser } from '../../../utils/staff-auth';

/// Disponibilidad de una cancha para una fecha: `GET ?date=YYYY-MM-DD`.
export default defineEventHandler(async (event) => {
  await requireUser(event);
  const snap = await db()
    .collection('courts')
    .doc(getRouterParam(event, 'id') ?? '')
    .get();
  if (!snap.exists) {
    throw createError({ statusCode: 404, statusMessage: 'Cancha no encontrada' });
  }
  const court = toCourt(snap);
  const club = await getClubConfig();
  const today = todayCdmx().date;
  const q = getQuery(event).date;
  const date = typeof q === 'string' && DATE_RE.test(q) ? q : today;
  if (date < today || date > addDays(today, club.bookingWindowDays)) {
    throw createError({ statusCode: 400, statusMessage: 'Fecha fuera de rango' });
  }
  if (!court.active) return { courtId: court.id, date, slots: [] };
  const bookings = await bookingsForCourtDate(court.id, date);
  return {
    courtId: court.id,
    date,
    slotMinutes: court.slotMinutes ?? club.slotMinutes,
    slots: buildSlots({ court, club, date, bookings }),
  };
});
