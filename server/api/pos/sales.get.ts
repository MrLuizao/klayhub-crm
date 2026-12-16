import { todayCdmx } from '../../utils/courts';
import { db } from '../../utils/db';
import { requireStaff } from '../../utils/staff-auth';

export default defineEventHandler(async (event) => {
  const staff = await requireStaff(event);
  const query = getQuery(event);
  const date = String(query.date ?? todayCdmx().date).trim();

  let ref = db().collection('sales').where('sale_date', '==', date) as FirebaseFirestore.Query;
  if (staff.role !== 'ADMIN' && staff.branchId) {
    ref = ref.where('branch_id', '==', staff.branchId);
  }

  const snap = await ref.limit(300).get();
  return snap.docs
    .map((doc) => {
      const s = doc.data();
      return {
        id: doc.id,
        folio: String(s.folio ?? ''),
        date: String(s.sale_date ?? ''),
        items: Array.isArray(s.items) ? s.items : [],
        bookingFolio: s.booking_folio ? String(s.booking_folio) : null,
        totalMxn: Number(s.total_mxn ?? 0),
        paymentMethod: String(s.payment_method ?? 'cash'),
        cashReceivedMxn: Number(s.cash_received_mxn ?? 0),
        changeMxn: Number(s.change_mxn ?? 0),
        staffEmail: String(s.staff_email ?? ''),
        createdAt: s.created_at?.toMillis?.() ?? 0,
      };
    })
    .sort((a, b) => b.createdAt - a.createdAt);
});
