import { db } from '../utils/db';
import { toCourt, type Court } from '../utils/courts';
import { requireStaff, requireUser } from '../utils/staff-auth';

/// Lista de canchas. `?all=1` (staff) incluye las inactivas; sin él, solo
/// las activas para cualquier usuario autenticado (app).
export default defineEventHandler(async (event): Promise<Court[]> => {
  const all = getQuery(event).all === '1';
  if (all) {
    await requireStaff(event);
  } else {
    await requireUser(event);
  }
  const snap = await db().collection('courts').get();
  return snap.docs
    .map(toCourt)
    .filter((c) => all || c.active)
    .sort((a, b) => a.name.localeCompare(b.name, 'es', { numeric: true }));
});
