import { db } from '../../utils/db';
import { requireStaff } from '../../utils/staff-auth';

export default defineEventHandler(async (event) => {
  const staff = await requireStaff(event);
  const [attSnap, staffDoc] = await Promise.all([
    db()
      .collection('staffAttendance')
      .orderBy('created_at', 'desc')
      .limit(50)
      .get(),
    db().collection('staff').doc(staff.uid).get(),
  ]);

  const hasPin = Boolean(staffDoc.data()?.clock_pin);
  const mine = attSnap.docs.find((d) => String(d.data().person_id ?? '') === staff.uid);

  if (!mine) {
    return { clockedIn: false, lastActionAt: null as number | null, hasPin };
  }

  const data = mine.data();
  return {
    clockedIn: data.action === 'in',
    lastActionAt: data.created_at?.toMillis?.() ?? null,
    hasPin,
  };
});
