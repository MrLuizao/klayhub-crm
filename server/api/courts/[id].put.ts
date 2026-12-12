import { parseCourtInput } from '../../utils/court-input';
import { toCourt, type Court } from '../../utils/courts';
import { db } from '../../utils/db';
import { requireBranchScope, requireStaff } from '../../utils/staff-auth';

/// Edita la cancha (parcial). Admin cualquier sede; gerente solo la suya.
export default defineEventHandler(async (event): Promise<Court> => {
  const staff = await requireStaff(event);
  if (staff.role === 'RECEPTIONIST') {
    throw createError({ statusCode: 403, statusMessage: 'Sin permiso' });
  }
  const ref = db()
    .collection('courts')
    .doc(getRouterParam(event, 'id') ?? '');
  const snap = await ref.get();
  if (!snap.exists) {
    throw createError({ statusCode: 404, statusMessage: 'Cancha no encontrada' });
  }
  requireBranchScope(staff, String(snap.data()?.branch_id ?? 'default'));
  const body = await readBody<Record<string, unknown>>(event);
  const data = parseCourtInput(body ?? {}, { partial: true });
  if (Object.keys(data).length > 0) await ref.update(data);
  return toCourt(await ref.get());
});
