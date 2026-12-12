import { parseCourtInput } from '../utils/court-input';
import { toCourt, type Court } from '../utils/courts';
import { db, FieldValue } from '../utils/db';
import { requireAdmin, requireStaff } from '../utils/staff-auth';

export default defineEventHandler(async (event): Promise<Court> => {
  const staff = await requireStaff(event);
  requireAdmin(staff);
  const body = await readBody<Record<string, unknown>>(event);
  const data = parseCourtInput(body ?? {}, { partial: false });
  const ref = db().collection('courts').doc();
  await ref.set({
    slot_minutes: null,
    surface: '',
    description: '',
    photo_url: '',
    blocks: [],
    ...data,
    /// Fase A: una sola sede.
    branch_id: 'default',
    booked: 0,
    booked_by_date: {},
    created_at: FieldValue.serverTimestamp(),
  });
  return toCourt(await ref.get());
});
