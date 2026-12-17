import { db } from '../../utils/db';
import { requireStaff } from '../../utils/staff-auth';

export default defineEventHandler(async (event) => {
  const staff = await requireStaff(event);
  if (staff.role !== 'ADMIN' && staff.role !== 'MANAGER') {
    throw createError({ statusCode: 403, statusMessage: 'Sin permisos para ver movimientos de inventario' });
  }

  const query = getQuery(event);
  const productId = String(query.productId ?? '').trim();
  const limit = Math.min(200, Math.max(10, Number(query.limit ?? 80)));

  let ref = db().collection('stock_movements') as FirebaseFirestore.Query;
  if (staff.role !== 'ADMIN' && staff.branchId) {
    ref = ref.where('branch_id', '==', staff.branchId);
  }
  if (productId) {
    ref = ref.where('product_id', '==', productId);
  }

  const snap = await ref.limit(limit).get();
  return snap.docs
    .map((doc) => {
      const m = doc.data();
      return {
        id: doc.id,
        productId: String(m.product_id ?? ''),
        productName: String(m.product_name ?? ''),
        type: String(m.type ?? 'in') as 'in' | 'out' | 'set',
        qtyDelta: Number(m.qty_delta ?? 0),
        previousStock: Number(m.previous_stock ?? 0),
        newStock: Number(m.new_stock ?? 0),
        reason: String(m.reason ?? ''),
        note: String(m.note ?? ''),
        staffEmail: String(m.staff_email ?? ''),
        createdAt: m.created_at?.toMillis?.() ?? 0,
      };
    })
    .sort((a, b) => b.createdAt - a.createdAt);
});
