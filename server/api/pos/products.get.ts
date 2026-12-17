import { db } from '../../utils/db';
import { requireStaff } from '../../utils/staff-auth';

export default defineEventHandler(async (event) => {
  const staff = await requireStaff(event);
  const query = getQuery(event);
  const onlyActive = query.active === '1';
  const category = String(query.category ?? '').trim();
  const q = String(query.q ?? '').trim().toLowerCase();

  let ref = db().collection('products') as FirebaseFirestore.Query;
  if (staff.role !== 'ADMIN' && staff.branchId) {
    ref = ref.where('branch_id', '==', staff.branchId);
  }

  const snap = await ref.limit(300).get();
  return snap.docs
    .map((doc) => {
      const d = doc.data();
      return {
        id: doc.id,
        branchId: String(d.branch_id ?? 'default'),
        name: String(d.name ?? ''),
        barcode: String(d.barcode ?? ''),
        category: String(d.category ?? 'bebidas') as 'bebidas' | 'alimentos' | 'merch' | 'renta',
        priceMxn: Number(d.price_mxn ?? 0),
        costMxn: Number(d.cost_mxn ?? 0),
        stock: Number(d.stock ?? 0),
        minStock: Number(d.min_stock ?? 5),
        trackStock: d.track_stock !== false,
        active: d.active !== false,
        createdAt: d.created_at?.toMillis?.() ?? 0,
      };
    })
    .filter((p) => (onlyActive ? p.active : true))
    .filter((p) => (category && category !== 'todos' ? p.category === category : true))
    .filter((p) => {
      if (!q) return true;
      return p.name.toLowerCase().includes(q) || p.barcode.toLowerCase().includes(q);
    })
    .sort((a, b) => a.name.localeCompare(b.name, 'es'));
});
