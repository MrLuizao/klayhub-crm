import { db } from '../../utils/db';
import { todayCdmx } from '../../utils/courts';
import { requireAdmin, requireStaff } from '../../utils/staff-auth';

/// Solo admin. Con reservas futuras vigentes se rechaza (desactívala en su lugar).
export default defineEventHandler(async (event) => {
  const staff = await requireStaff(event);
  requireAdmin(staff);
  const id = getRouterParam(event, 'id') ?? '';
  const ref = db().collection('courts').doc(id);
  if (!(await ref.get()).exists) {
    throw createError({ statusCode: 404, statusMessage: 'Cancha no encontrada' });
  }
  const upcoming = await db()
    .collection('bookings')
    .where('court_id', '==', id)
    .where('slot_date', '>=', todayCdmx().date)
    .get();
  if (upcoming.docs.some((d) => d.data().status === 'confirmed')) {
    throw createError({
      statusCode: 409,
      statusMessage: 'Tiene reservas futuras — desactívala en lugar de borrarla',
    });
  }
  await ref.delete();
  return { ok: true };
});
