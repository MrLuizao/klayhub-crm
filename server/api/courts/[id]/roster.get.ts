import { bookingBlocks, DATE_RE, todayCdmx } from '../../../utils/courts';
import { db } from '../../../utils/db';
import { requireBranchScope, requireStaff } from '../../../utils/staff-auth';

/// Reservas de la cancha en una fecha (`?date=`, default hoy), ordenadas por hora.
/// Staff con sede solo ve su sede.
export default defineEventHandler(async (event) => {
  const staff = await requireStaff(event);
  const id = getRouterParam(event, 'id') ?? '';
  const courtSnap = await db().collection('courts').doc(id).get();
  if (!courtSnap.exists) {
    throw createError({ statusCode: 404, statusMessage: 'Cancha no encontrada' });
  }
  requireBranchScope(staff, String(courtSnap.data()?.branch_id ?? 'default'));
  const q = getQuery(event).date;
  const date = typeof q === 'string' && DATE_RE.test(q) ? q : todayCdmx().date;
  const snap = await db()
    .collection('bookings')
    .where('court_id', '==', id)
    .where('slot_date', '==', date)
    .get();
  return snap.docs
    .map((d) => ({ id: d.id, ...d.data() }) as Record<string, any>)
    .filter((b) => bookingBlocks(b))
    .sort((a, b) => String(a.slot_time).localeCompare(String(b.slot_time)))
    .map((b) => ({
      id: b.id,
      folio: b.folio ?? '',
      date,
      time: b.slot_time,
      minutes: b.duration_minutes ?? 60,
      userId: b.user_id ?? '',
      memberName: b.member_name ?? b.guest_name ?? '',
      status: b.status,
      price: b.price ?? b.total_mxn ?? 0,
      deposit: b.deposit ?? b.deposit_mxn ?? 0,
      balance: b.balance ?? b.balance_mxn ?? 0,
    }));
});
