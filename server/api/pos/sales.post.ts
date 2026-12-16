import { FieldValue } from 'firebase-admin/firestore';
import { todayCdmx } from '../../utils/courts';
import { db } from '../../utils/db';
import { makeFolio } from '../../utils/public-book';
import { requireStaff } from '../../utils/staff-auth';

interface SaleItemInput {
  productId?: string;
  qty?: number;
}

const VALID_METHODS = new Set(['cash', 'card', 'transfer']);

export default defineEventHandler(async (event) => {
  const staff = await requireStaff(event);
  const body = await readBody<{
    items?: SaleItemInput[];
    bookingId?: string;
    paymentMethod?: string;
    cashReceivedMxn?: number;
    branchId?: string;
  }>(event);

  const itemsInput = Array.isArray(body?.items) ? body.items : [];
  const bookingId = String(body?.bookingId ?? '').trim();
  const paymentMethod = String(body?.paymentMethod ?? 'cash').trim();
  if (!VALID_METHODS.has(paymentMethod)) {
    throw createError({ statusCode: 400, statusMessage: 'Método de pago inválido' });
  }
  if (itemsInput.length === 0 && !bookingId) {
    throw createError({ statusCode: 400, statusMessage: 'Agrega al menos un producto o saldo de reserva' });
  }

  const branchId =
    staff.role === 'ADMIN'
      ? String(body?.branchId ?? staff.branchId ?? 'default').trim() || 'default'
      : staff.branchId ?? 'default';

  const folio = makeFolio('VTA');
  const saleDate = todayCdmx().date;
  const saleRef = db().collection('sales').doc();
  const payRef = db().collection('payments').doc();

  let resultSale: Record<string, unknown> = {};

  await db().runTransaction(async (tx) => {
    const lineItems: Array<{
      productId: string | null;
      name: string;
      qty: number;
      unitPriceMxn: number;
      subtotalMxn: number;
    }> = [];
    let totalMxn = 0;

    // 1. Leer productos y validar stock
    const prodRefs = itemsInput
      .map((i) => ({
        id: String(i.productId ?? '').trim(),
        qty: Math.max(1, Math.round(Number(i.qty ?? 1))),
      }))
      .filter((i) => Boolean(i.id));

    const prodSnaps = await Promise.all(
      prodRefs.map((i) => tx.get(db().collection('products').doc(i.id))),
    );

    // 2. Leer reserva si se liquida saldo en el mismo ticket
    let bookingSnap: FirebaseFirestore.DocumentSnapshot | null = null;
    if (bookingId) {
      bookingSnap = await tx.get(db().collection('bookings').doc(bookingId));
      if (!bookingSnap.exists) {
        throw createError({ statusCode: 404, statusMessage: 'Reserva no encontrada' });
      }
    }

    for (let idx = 0; idx < prodRefs.length; idx++) {
      const req = prodRefs[idx]!;
      const snap = prodSnaps[idx]!;
      if (!snap.exists) {
        throw createError({ statusCode: 404, statusMessage: 'Producto no encontrado' });
      }
      const p = snap.data()!;
      if (p.active === false) {
        throw createError({ statusCode: 409, statusMessage: `${String(p.name)} está inactivo` });
      }
      const trackStock = p.track_stock !== false;
      const currentStock = Number(p.stock ?? 0);
      if (trackStock && currentStock < req.qty) {
        throw createError({
          statusCode: 409,
          statusMessage: `Stock insuficiente para ${String(p.name)} (disponible: ${currentStock})`,
        });
      }
      if (trackStock) {
        tx.update(snap.ref, {
          stock: currentStock - req.qty,
          updated_at: FieldValue.serverTimestamp(),
        });
      }
      const unitPrice = Number(p.price_mxn ?? 0);
      const subtotal = Math.round(unitPrice * req.qty * 100) / 100;
      totalMxn += subtotal;
      lineItems.push({
        productId: snap.id,
        name: String(p.name ?? ''),
        qty: req.qty,
        unitPriceMxn: unitPrice,
        subtotalMxn: subtotal,
      });
    }

    let bookingFolio: string | null = null;
    if (bookingSnap && bookingSnap.exists) {
      const b = bookingSnap.data()!;
      const bal = Number(b.balance_mxn ?? b.balance ?? 0);
      if (bal <= 0) {
        throw createError({ statusCode: 409, statusMessage: 'La reserva no tiene saldo pendiente' });
      }
      bookingFolio = String(b.folio ?? bookingSnap.id);
      totalMxn += bal;
      lineItems.push({
        productId: null,
        name: `Saldo cancha ${String(b.court_name ?? '')} (${bookingFolio})`,
        qty: 1,
        unitPriceMxn: bal,
        subtotalMxn: bal,
      });
      tx.update(bookingSnap.ref, {
        balance_mxn: 0,
        balance: 0,
        payment_status: 'paid_in_full',
        paid_balance_at: FieldValue.serverTimestamp(),
      });
    }

    totalMxn = Math.round(totalMxn * 100) / 100;
    const cashReceivedMxn =
      paymentMethod === 'cash'
        ? Math.max(totalMxn, Number(body?.cashReceivedMxn ?? totalMxn))
        : totalMxn;
    const changeMxn =
      paymentMethod === 'cash'
        ? Math.max(0, Math.round((cashReceivedMxn - totalMxn) * 100) / 100)
        : 0;

    tx.set(saleRef, {
      folio,
      branch_id: branchId,
      sale_date: saleDate,
      items: lineItems,
      booking_id: bookingId || null,
      booking_folio: bookingFolio,
      total_mxn: totalMxn,
      payment_method: paymentMethod,
      cash_received_mxn: cashReceivedMxn,
      change_mxn: changeMxn,
      staff_uid: staff.uid,
      staff_email: staff.email,
      created_at: FieldValue.serverTimestamp(),
    });

    tx.set(payRef, {
      member_id: bookingId || '',
      member_name: bookingFolio ? `POS · ${bookingFolio}` : `POS · ${folio}`,
      member_number: '',
      branch_id: branchId === 'default' ? null : branchId,
      plan_id: 'pos',
      plan: `POS ${folio}${bookingFolio ? ` (${bookingFolio})` : ''}`,
      amount: totalMxn,
      currency: 'mxn',
      provider: 'pos',
      method: paymentMethod,
      transaction_id: folio,
      stripe_payment_intent_id: null,
      stripe_charge_id: null,
      receipt_url: null,
      status: 'APPROVED',
      failure_reason: null,
      created_at: FieldValue.serverTimestamp(),
      created_by: 'pos',
      created_by_uid: staff.uid,
    });

    resultSale = {
      id: saleRef.id,
      folio,
      date: saleDate,
      items: lineItems,
      bookingFolio,
      totalMxn,
      paymentMethod,
      cashReceivedMxn,
      changeMxn,
      createdAt: Date.now(),
    };
  });

  return { ok: true, sale: resultSale };
});
