import { cancelCourtBooking } from '../../../utils/court-booking';
import { rateLimit } from '../../../utils/rate-limit';
import { requireUser } from '../../../utils/staff-auth';

/// Cancela la reserva propia: `DELETE ?date=YYYY-MM-DD&time=HH:MM`.
export default defineEventHandler(async (event) => {
  const { uid } = await requireUser(event);
  await rateLimit(`court-cancel:${uid}`, 10, 60_000);
  const q = getQuery(event);
  return cancelCourtBooking({
    uid,
    courtId: getRouterParam(event, 'id') ?? '',
    date: String(q.date ?? ''),
    time: String(q.time ?? ''),
  });
});
