import { confirmBookingPaid } from '../../../utils/court-booking';
import { db } from '../../../utils/db';
import { requireBranchScope, requireStaff } from '../../../utils/staff-auth';

export default defineEventHandler(async (event) => {
  const staff = await requireStaff(event);
  const id = String(getRouterParam(event, 'id') ?? '').trim();
  if (!id) {
    throw createError({ statusCode: 400, statusMessage: 'ID de reserva requerido' });
  }

  const snap = await db().collection('bookings').doc(id).get();
  if (!snap.exists) {
    throw createError({ statusCode: 404, statusMessage: 'Reserva no encontrada' });
  }
  const b = snap.data()!;
  if (b.branch_id && b.branch_id !== 'default') {
    requireBranchScope(staff, String(b.branch_id));
  }

  const depositMxn = Number(b.deposit_mxn ?? b.deposit ?? b.total_mxn ?? b.price ?? 0);
  const outcome = await confirmBookingPaid({
    bookingId: id,
    paymentIntentId: `staff_manual_${staff.uid}_${Date.now()}`,
    amountCentavos: Math.round(depositMxn * 100),
    chargeId: null,
    receiptUrl: null,
  });

  if (outcome === 'refunded_conflict') {
    throw createError({
      statusCode: 409,
      statusMessage: 'El horario ya fue tomado por otra reserva confirmada',
    });
  }

  return { ok: true, outcome };
});
