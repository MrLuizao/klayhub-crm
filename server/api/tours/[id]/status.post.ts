import { FieldValue } from 'firebase-admin/firestore';
import { db } from '../../../utils/db';
import { requireStaff } from '../../../utils/staff-auth';

const VALID_STATUSES = new Set(['scheduled', 'confirmed', 'completed', 'cancelled']);

export default defineEventHandler(async (event) => {
  const staff = await requireStaff(event);
  const id = String(getRouterParam(event, 'id') ?? '').trim();
  const body = await readBody<{ status?: string }>(event);
  const status = String(body?.status ?? '').trim();

  if (!id || !VALID_STATUSES.has(status)) {
    throw createError({ statusCode: 400, statusMessage: 'ID o estado inválido' });
  }

  const ref = db().collection('tours').doc(id);
  const snap = await ref.get();
  if (!snap.exists) {
    throw createError({ statusCode: 404, statusMessage: 'Tour no encontrado' });
  }

  await ref.update({
    status,
    updated_by_uid: staff.uid,
    updated_at: FieldValue.serverTimestamp(),
  });

  return { ok: true, status };
});
