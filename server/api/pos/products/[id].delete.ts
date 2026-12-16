import { db } from '../../../utils/db';
import { requireBranchScope, requireStaff } from '../../../utils/staff-auth';

export default defineEventHandler(async (event) => {
  const staff = await requireStaff(event);
  if (staff.role !== 'ADMIN' && staff.role !== 'MANAGER') {
    throw createError({ statusCode: 403, statusMessage: 'Sin permisos para administrar inventario' });
  }
  const id = String(getRouterParam(event, 'id') ?? '').trim();
  if (!id) throw createError({ statusCode: 400, statusMessage: 'ID requerido' });

  const ref = db().collection('products').doc(id);
  const snap = await ref.get();
  if (!snap.exists) throw createError({ statusCode: 404, statusMessage: 'Producto no encontrado' });

  const existing = snap.data()!;
  if (existing.branch_id && existing.branch_id !== 'default') {
    requireBranchScope(staff, String(existing.branch_id));
  }

  await ref.delete();
  return { ok: true };
});
