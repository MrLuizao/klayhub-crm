import { FieldValue } from 'firebase-admin/firestore';
import { db } from '../../../utils/db';
import { requireBranchScope, requireStaff } from '../../../utils/staff-auth';

export default defineEventHandler(async (event) => {
  const staff = await requireStaff(event);
  const id = String(getRouterParam(event, 'id') ?? '').trim();
  if (!id) {
    throw createError({ statusCode: 400, statusMessage: 'ID de reserva requerido' });
  }

  const ref = db().collection('bookings').doc(id);
  const snap = await ref.get();
  if (!snap.exists) {
    throw createError({ statusCode: 404, statusMessage: 'Reserva no encontrada' });
  }
  const b = snap.data()!;
  if (b.branch_id && b.branch_id !== 'default') {
    requireBranchScope(staff, String(b.branch_id));
  }

  await ref.update({
    status: 'cancelled',
    hold_expires_at: null,
    cancel_reason: 'cancelled_by_staff',
    cancelled_by_uid: staff.uid,
    cancelled_at: FieldValue.serverTimestamp(),
  });

  return { ok: true };
});
