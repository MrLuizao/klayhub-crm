import { confirmBookingPaid } from '../../../utils/court-booking';
import { db } from '../../../utils/db';

export default defineEventHandler(async (event) => {
  if (process.env.NODE_ENV === 'production' || process.env.STRIPE_SECRET_KEY) {
    throw createError({ statusCode: 404, statusMessage: 'Not found' });
  }

  const body = await readBody<{ bookingId?: string; folio?: string }>(event);
  const bookingId = String(body?.bookingId ?? '').trim();
  const folio = String(body?.folio ?? '').trim();
  if (!bookingId || !folio) {
    throw createError({ statusCode: 400, statusMessage: 'bookingId y folio son requeridos' });
  }

  const snap = await db().collection('bookings').doc(bookingId).get();
  if (!snap.exists || snap.data()?.folio !== folio) {
    throw createError({ statusCode: 404, statusMessage: 'Reserva no encontrada' });
  }

  const depositMxn = Number(snap.data()?.deposit_mxn ?? 0);
  const outcome = await confirmBookingPaid({
    bookingId,
    paymentIntentId: `mock_pi_${folio}`,
    amountCentavos: Math.round(depositMxn * 100),
    chargeId: null,
    receiptUrl: null,
  });

  if (outcome === 'refunded_conflict') {
    throw createError({
      statusCode: 409,
      statusMessage: 'El tiempo de retención expiró y el horario ya fue tomado',
    });
  }

  return { ok: true, outcome, folio };
});
