import { FieldValue } from 'firebase-admin/firestore';
import { db } from '../../../../utils/db';
import { requireBranchScope, requireStaff } from '../../../../utils/staff-auth';

const VALID_TYPES = new Set(['in', 'out', 'set']);

export default defineEventHandler(async (event) => {
  const staff = await requireStaff(event);
  if (staff.role !== 'ADMIN' && staff.role !== 'MANAGER') {
    throw createError({ statusCode: 403, statusMessage: 'Sin permisos para ajustar inventario' });
  }

  const id = String(getRouterParam(event, 'id') ?? '').trim();
  if (!id) throw createError({ statusCode: 400, statusMessage: 'ID de producto requerido' });

  const body = await readBody<{
    type?: 'in' | 'out' | 'set';
    qty?: number;
    reason?: string;
    note?: string;
  }>(event);

  const type = String(body?.type ?? '').trim();
  const qty = Math.round(Number(body?.qty ?? 0));
  const reason = String(body?.reason ?? '').trim() || (type === 'in' ? 'Compra / Reposición' : type === 'out' ? 'Merma / Salida' : 'Conteo físico');
  const note = String(body?.note ?? '').trim();

  if (!VALID_TYPES.has(type) || !Number.isFinite(qty) || qty < 0 || (type !== 'set' && qty <= 0)) {
    throw createError({ statusCode: 400, statusMessage: 'Tipo de movimiento y cantidad válidos son requeridos' });
  }

  const prodRef = db().collection('products').doc(id);
  const movRef = db().collection('stock_movements').doc();

  let previousStock = 0;
  let newStock = 0;

  await db().runTransaction(async (tx) => {
    const snap = await tx.get(prodRef);
    if (!snap.exists) {
      throw createError({ statusCode: 404, statusMessage: 'Producto no encontrado' });
    }
    const prod = snap.data()!;
    if (prod.branch_id && prod.branch_id !== 'default') {
      requireBranchScope(staff, String(prod.branch_id));
    }

    previousStock = Number(prod.stock ?? 0);
    if (type === 'in') {
      newStock = previousStock + qty;
    } else if (type === 'out') {
      newStock = Math.max(0, previousStock - qty);
    } else {
      newStock = qty;
    }

    const delta = newStock - previousStock;

    tx.update(prodRef, {
      stock: newStock,
      updated_at: FieldValue.serverTimestamp(),
    });

    tx.set(movRef, {
      product_id: id,
      product_name: String(prod.name ?? ''),
      branch_id: String(prod.branch_id ?? staff.branchId ?? 'default'),
      type,
      qty_delta: delta,
      previous_stock: previousStock,
      new_stock: newStock,
      reason,
      note,
      staff_uid: staff.uid,
      staff_email: staff.email,
      created_at: FieldValue.serverTimestamp(),
    });
  });

  return {
    ok: true,
    previousStock,
    newStock,
    delta: newStock - previousStock,
  };
});
