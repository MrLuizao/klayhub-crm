import { FieldValue } from 'firebase-admin/firestore';
import { db } from '../../utils/db';
import { requireStaff } from '../../utils/staff-auth';

const VALID_CATEGORIES = new Set(['bebidas', 'alimentos', 'merch', 'renta']);

export default defineEventHandler(async (event) => {
  const staff = await requireStaff(event);
  if (staff.role !== 'ADMIN' && staff.role !== 'MANAGER') {
    throw createError({ statusCode: 403, statusMessage: 'Sin permisos para administrar inventario' });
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
    branchId?: string;
  }>(event);

  const name = String(body?.name ?? '').trim();
  const category = String(body?.category ?? 'bebidas').trim();
  const priceMxn = Number(body?.priceMxn ?? 0);
  const costMxn = Math.max(0, Number(body?.costMxn ?? 0));
  const stock = Math.max(0, Math.round(Number(body?.stock ?? 0)));
  const minStock = Math.max(0, Math.round(Number(body?.minStock ?? 5)));
  const trackStock = body?.trackStock !== false;
  const active = body?.active !== false;
  const barcode = String(body?.barcode ?? '').trim();
  const branchId =
    staff.role === 'ADMIN'
      ? String(body?.branchId ?? staff.branchId ?? 'default').trim() || 'default'
      : staff.branchId ?? 'default';

  if (!name || !VALID_CATEGORIES.has(category) || !Number.isFinite(priceMxn) || priceMxn < 0) {
    throw createError({ statusCode: 400, statusMessage: 'Nombre, categoría y precio válidos son requeridos' });
  }

  const ref = db().collection('products').doc();
  await ref.set({
    branch_id: branchId,
    name,
    barcode,
    category,
    price_mxn: Math.round(priceMxn * 100) / 100,
    cost_mxn: Math.round(costMxn * 100) / 100,
    stock,
    min_stock: minStock,
    track_stock: trackStock,
    active,
    created_by_uid: staff.uid,
    created_at: FieldValue.serverTimestamp(),
    updated_at: FieldValue.serverTimestamp(),
  });

  return { ok: true, id: ref.id };
});
