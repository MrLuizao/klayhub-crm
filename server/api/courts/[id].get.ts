import { db } from '../../utils/db';
import { toCourt, type Court } from '../../utils/courts';
import { requireUser } from '../../utils/staff-auth';

export default defineEventHandler(async (event): Promise<Court> => {
  await requireUser(event);
  const snap = await db()
    .collection('courts')
    .doc(getRouterParam(event, 'id') ?? '')
    .get();
  if (!snap.exists) {
    throw createError({ statusCode: 404, statusMessage: 'Cancha no encontrada' });
  }
  return toCourt(snap);
});
