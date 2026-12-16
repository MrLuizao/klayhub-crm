import {
  bookingsForCourtDate,
  DATE_RE,
  getClubConfig,
  toCourt,
  todayCdmx,
} from '../../../utils/courts';
import { db } from '../../../utils/db';
import {
  bookedSlotsForDay,
  clubHourBounds,
  courtToPublicSpace,
} from '../../../utils/public-book';

export default defineEventHandler(async (event) => {
  const id = getRouterParam(event, 'id') ?? '';
  const snap = await db().collection('courts').doc(id).get();
  if (!snap.exists) {
    throw createError({ statusCode: 404, statusMessage: 'Cancha no encontrada' });
  }
  const court = toCourt(snap);
  if (!court.active) {
    throw createError({ statusCode: 404, statusMessage: 'Cancha no disponible' });
  }

  const qDate = getQuery(event).date;
  const date = typeof qDate === 'string' && DATE_RE.test(qDate) ? qDate : todayCdmx().date;
  const [club, bookings] = await Promise.all([
    getClubConfig(),
    bookingsForCourtDate(court.id, date),
  ]);

  const space = courtToPublicSpace(court);
  return {
    space: { ...space, pricePerDay: null },
    hours: clubHourBounds(club, date),
    booked: bookedSlotsForDay(court, date, bookings),
  };
});
