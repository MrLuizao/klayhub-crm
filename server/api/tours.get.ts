import { db } from '../utils/db';
import { requireStaff } from '../utils/staff-auth';

export default defineEventHandler(async (event) => {
  await requireStaff(event);
  const query = getQuery(event);
  const statusFilter = String(query.status ?? 'all').trim();
  const q = String(query.q ?? '').trim().toLowerCase();

  const snap = await db().collection('tours').limit(200).get();
  return snap.docs
    .map((doc) => {
      const t = doc.data();
      return {
        id: doc.id,
        folio: String(t.folio ?? ''),
        name: String(t.name ?? ''),
        email: String(t.email ?? ''),
        phone: String(t.phone ?? ''),
        date: String(t.preferred_date ?? ''),
        people: Number(t.people ?? 2),
        interest: String(t.interest ?? ''),
        status: String(t.status ?? 'scheduled'),
        createdAt: t.created_at?.toMillis?.() ?? 0,
      };
    })
    .filter((r) => (statusFilter === 'all' ? true : r.status === statusFilter))
    .filter((r) => {
      if (!q) return true;
      return (
        r.folio.toLowerCase().includes(q) ||
        r.name.toLowerCase().includes(q) ||
        r.email.toLowerCase().includes(q) ||
        r.phone.toLowerCase().includes(q)
      );
    })
    .sort((a, b) => b.date.localeCompare(a.date));
});
