import { bookCourt } from '../../../utils/court-booking';
import { rateLimit } from '../../../utils/rate-limit';
import { requireUser } from '../../../utils/staff-auth';

/// Reserva de cancha por slot. Devuelve el clientSecret del anticipo (50 %)
/// para el PaymentSheet; el webhook de Stripe confirma la reserva.
export default defineEventHandler(async (event) => {
  const { uid, email } = await requireUser(event);
  await rateLimit(`court-book:${uid}`, 10, 60_000);
  const body = await readBody<{ date?: string; time?: string }>(event);
  return bookCourt({
    uid,
    email,
    courtId: getRouterParam(event, 'id') ?? '',
    date: body?.date,
    time: body?.time,
  });
});
