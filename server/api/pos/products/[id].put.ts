import { FieldValue } from 'firebase-admin/firestore';
import { db } from '../../../utils/db';
import { requireBranchScope, requireStaff } from '../../../utils/staff-auth';

const VALID_CATEGORIES = new Set(['bebidas', 'alimentos', 'merch', 'renta']);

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

  const body = await readBody<{
    name?: string;
    barcode?: string;
    category?: string;
    priceMxn?: number;
    costMxn?: number;
    stock?: number;
    minStock?: number;
    trackStock?: boolean;
    active?: boolean;
  }>(event);

  const patch: Record<string, unknown> = { updated_at: FieldValue.serverTimestamp() };
  if (typeof body?.name === 'string' && body.name.trim()) patch.name = body.name.trim();
  if (typeof body?.barcode === 'string') patch.barcode = body.barcode.trim();
  if (typeof body?.category === 'string' && VALID_CATEGORIES.has(body.category)) {
    patch.category = body.category;
  }
  if (typeof body?.priceMxn === 'number' && body.priceMxn >= 0) {
    patch.price_mxn = Math.round(body.priceMxn * 100) / 100;
  }
  if (typeof body?.costMxn === 'number' && body.costMxn >= 0) {
    patch.cost_mxn = Math.round(body.costMxn * 100) / 100;
  }
  if (typeof body?.stock === 'number' && body.stock >= 0) {
    patch.stock = Math.round(body.stock);
  }
  if (typeof body?.minStock === 'number' && body.minStock >= 0) {
    patch.min_stock = Math.round(body.minStock);
  }
  if (typeof body?.trackStock === 'boolean') patch.track_stock = body.trackStock;
  if (typeof body?.active === 'boolean') patch.active = body.active;

  await ref.update(patch);
  return { ok: true };
});
