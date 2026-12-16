import { db } from '../utils/db';
import { requireStaff } from '../utils/staff-auth';

export default defineEventHandler(async (event) => {
  const staff = await requireStaff(event);
  const query = getQuery(event);
  const statusFilter = String(query.status ?? 'all').trim();
  const dateFilter = String(query.date ?? '').trim();
  const q = String(query.q ?? '').trim().toLowerCase();

  let ref = db().collection('bookings') as FirebaseFirestore.Query;
  if (staff.role !== 'ADMIN' && staff.branchId) {
    ref = ref.where('branch_id', '==', staff.branchId);
  }
  if (dateFilter) {
    ref = ref.where('slot_date', '==', dateFilter);
  }

  const snap = await ref.limit(250).get();
  const rows = snap.docs
    .map((doc) => {
      const b = doc.data();
      return {
        id: doc.id,
        folio: String(b.folio ?? ''),
        courtId: String(b.court_id ?? ''),
        courtName: String(b.court_name ?? ''),
        branchId: String(b.branch_id ?? 'default'),
        date: String(b.slot_date ?? ''),
        time: String(b.slot_time ?? ''),
        minutes: Number(b.duration_minutes ?? 60),
        status: String(b.status ?? 'pending_payment'),
        paymentStatus: String(b.payment_status ?? ''),
        source: String(b.source ?? 'app'),
        guestName: String(b.guest_name ?? b.member_name ?? ''),
        guestEmail: String(b.guest_email ?? ''),
        guestPhone: String(b.guest_phone ?? ''),
        totalMxn: Number(b.total_mxn ?? b.price ?? 0),
        depositMxn: Number(b.deposit_mxn ?? b.deposit ?? 0),
        balanceMxn: Number(b.balance_mxn ?? b.balance ?? 0),
        createdAt: b.created_at?.toMillis?.() ?? 0,
      };
    })
    .filter((r) => Boolean(r.courtId) && Boolean(r.date))
    .filter((r) => (statusFilter === 'all' ? true : r.status === statusFilter))
    .filter((r) => {
      if (!q) return true;
      return (
        r.folio.toLowerCase().includes(q) ||
        r.guestName.toLowerCase().includes(q) ||
        r.guestEmail.toLowerCase().includes(q) ||
        r.guestPhone.toLowerCase().includes(q) ||
        r.courtName.toLowerCase().includes(q)
      );
    })
    .sort((a, b) => {
      const cmpDate = b.date.localeCompare(a.date);
      if (cmpDate !== 0) return cmpDate;
      return a.time.localeCompare(b.time);
    });

  return rows;
});
