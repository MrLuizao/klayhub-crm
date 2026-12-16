import {
  bookingBlocks,
  getClubConfig,
  toCourt,
  toMinutes,
} from '../../../../utils/courts';
import { db } from '../../../../utils/db';
import { clubHourBounds } from '../../../../utils/public-book';

const MONTH_RE = /^\d{4}-\d{2}$/;

export default defineEventHandler(async (event) => {
  const id = getRouterParam(event, 'id') ?? '';
  const qMonth = String(getQuery(event).month ?? '');
  if (!MONTH_RE.test(qMonth)) {
    throw createError({ statusCode: 400, statusMessage: 'Mes inválido (YYYY-MM)' });
  }

  const snap = await db().collection('courts').doc(id).get();
  if (!snap.exists) {
    throw createError({ statusCode: 404, statusMessage: 'Cancha no encontrada' });
  }
  const court = toCourt(snap);
  const club = await getClubConfig();
  const bounds = clubHourBounds(club, `${qMonth}-01`);
  const totalHours = Math.max(1, bounds.close - bounds.open);

  const bookingsSnap = await db()
    .collection('bookings')
    .where('court_id', '==', id)
    .where('slot_date', '>=', `${qMonth}-01`)
    .where('slot_date', '<=', `${qMonth}-31`)
    .get();

  const hoursByDay: Record<string, number> = {};
  const nowMs = Date.now();

  for (const doc of bookingsSnap.docs) {
    const d = doc.data();
    if (!bookingBlocks(d, nowMs)) continue;
    const dateKey = String(d.slot_date ?? '');
    if (!dateKey) continue;
    const hrs = Math.ceil(Number(d.duration_minutes ?? 60) / 60);
    hoursByDay[dateKey] = (hoursByDay[dateKey] ?? 0) + hrs;
  }

  for (const bl of court.blocks) {
    if (!bl.date.startsWith(qMonth)) continue;
    const hrs = Math.max(1, Math.ceil((toMinutes(bl.to) - toMinutes(bl.from)) / 60));
    hoursByDay[bl.date] = (hoursByDay[bl.date] ?? 0) + hrs;
  }

  const days: Record<string, { full: boolean; bookedHours: number }> = {};
  for (const [day, bookedHours] of Object.entries(hoursByDay)) {
    days[day] = {
      bookedHours,
      full: bookedHours >= totalHours,
    };
  }

  return { month: qMonth, totalHours, days };
});
