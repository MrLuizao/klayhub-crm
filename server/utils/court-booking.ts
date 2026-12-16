import { FieldValue, Timestamp } from 'firebase-admin/firestore';

import { db } from './db';
import {
  addDays,
  bookingBlocks,
  dayKeyOf,
  courtSlotMinutes,
  DATE_RE,
  getClubConfig,
  isRangeTaken,
  priceFor,
  slotStartMs,
  TIME_RE,
  toCourt,
  toMinutes,
  todayCdmx,
} from './courts';
import { sendMail } from './mail';
import { buildBookingQrPayload } from './qr';
import { useStripe } from './stripe';

const err = (statusCode: number, statusMessage: string) =>
  createError({ statusCode, statusMessage });

/// Doc de /users del cliente: id directo o por campo auth_uid.
async function findUser(uid: string) {
  const direct = await db().collection('users').doc(uid).get();
  if (direct.exists) return direct;
  const q = await db().collection('users').where('auth_uid', '==', uid).limit(1).get();
  return q.empty ? direct : q.docs[0]!;
}

export interface BookCourtResult {
  ok: true;
  already?: boolean;
  bookingId: string;
  status: 'pending_payment' | 'confirmed';
  date: string;
  time: string;
  minutes: number;
  price: number;
  deposit: number;
  balance: number;
  /// Para Stripe PaymentSheet (null si no hay anticipo que cobrar).
  clientSecret: string | null;
  paymentIntentId: string | null;
  holdExpiresAt: number | null;
}

/// Reserva una cancha por slot. Crea la reserva en `pending_payment`
/// (retiene el horario `holdMinutes`) y el PaymentIntent del anticipo;
/// el webhook la confirma al cobrarse. Con anticipo 0 confirma directo.
export async function bookCourt(opts: {
  uid: string;
  email: string;
  courtId: string;
  date?: string;
  time?: string;
}): Promise<BookCourtResult> {
  const club = await getClubConfig();
  const { date: today, minutes: nowMin } = todayCdmx();
  const date = opts.date && DATE_RE.test(opts.date) ? opts.date : today;
  const time = opts.time ?? '';
  if (!TIME_RE.test(time)) throw err(400, 'Hora inválida (HH:MM)');
  if (date < today || date > addDays(today, club.bookingWindowDays)) {
    throw err(400, `Fecha fuera de rango (máximo ${club.bookingWindowDays} días)`);
  }

  const courtRef = db().collection('courts').doc(opts.courtId);
  const courtSnap = await courtRef.get();
  if (!courtSnap.exists) throw err(404, 'Cancha no encontrada');
  const court = toCourt(courtSnap);
  if (!court.active) throw err(409, 'Cancha no disponible');

  /// El inicio debe caer en la rejilla de slots del día.
  const step = courtSlotMinutes(court, club);
  const hours = club.openHours[dayKeyOf(date)];
  const start = toMinutes(time);
  if (
    !hours ||
    start < toMinutes(hours.open) ||
    start + step > toMinutes(hours.close) ||
    (start - toMinutes(hours.open)) % step !== 0
  ) {
    throw err(400, 'Horario fuera de la rejilla de la cancha');
  }
  if (date === today && start <= nowMin) throw err(409, 'Ese horario ya pasó');

  const userSnap = await findUser(opts.uid);
  const user = userSnap.data() ?? {};
  const authUid = String(user.auth_uid ?? opts.uid);
  const { price, deposit, balance } = priceFor(court, step, club);

  const bookingRef = db().collection('bookings').doc();
  const holdExpires = Timestamp.fromMillis(Date.now() + club.holdMinutes * 60_000);
  let existing: { id: string; status: string; piId: string | null; hold: number } | null = null;

  await db().runTransaction(async (tx) => {
    const snap = await tx.get(
      db()
        .collection('bookings')
        .where('court_id', '==', opts.courtId)
        .where('slot_date', '==', date),
    );
    const rows = snap.docs.map((d) => ({ id: d.id, ...d.data() }) as Record<string, any>);

    /// Idempotencia: mismo cliente + mismo horario ya vigente.
    const mine = rows.find(
      (r) => r.auth_uid === authUid && r.slot_time === time && bookingBlocks(r),
    );
    if (mine) {
      existing = {
        id: mine.id,
        status: mine.status,
        piId: mine.payment_intent_id ?? null,
        hold: mine.hold_expires_at?.toMillis?.() ?? 0,
      };
      return;
    }
    const taken = isRangeTaken(start, start + step, rows, court.blocks, date);
    if (taken) throw err(409, taken === 'blocked' ? 'Horario bloqueado' : 'Horario ya reservado');

    const needsPayment = deposit > 0;
    tx.set(bookingRef, {
      court_id: opts.courtId,
      court_name: court.name,
      slot_date: date,
      slot_time: time,
      duration_minutes: step,
      user_id: userSnap.id,
      auth_uid: authUid,
      member_name: user.name ?? '',
      branch_id: court.branchId,
      status: needsPayment ? 'pending_payment' : 'confirmed',
      price,
      deposit,
      balance,
      hold_expires_at: needsPayment ? holdExpires : null,
      payment_intent_id: null,
      created_at: FieldValue.serverTimestamp(),
      cancelled_at: null,
    });
    tx.update(courtRef, { [`booked_by_date.${date}.${time}`]: 1 });
  });

  const base = { date, time, minutes: step, price, deposit, balance };

  if (existing) {
    const ex = existing as { id: string; status: string; piId: string | null; hold: number };
    if (ex.status === 'confirmed') {
      return {
        ok: true, already: true, bookingId: ex.id, status: 'confirmed', ...base,
        clientSecret: null, paymentIntentId: ex.piId, holdExpiresAt: null,
      };
    }
    /// Pendiente vigente: devolver el mismo PaymentIntent para reintentar el pago.
    let clientSecret: string | null = null;
    if (ex.piId) {
      clientSecret = (await useStripe().paymentIntents.retrieve(ex.piId)).client_secret;
    }
    return {
      ok: true, already: true, bookingId: ex.id, status: 'pending_payment', ...base,
      clientSecret, paymentIntentId: ex.piId, holdExpiresAt: ex.hold,
    };
  }

  if (deposit <= 0) {
    return {
      ok: true, bookingId: bookingRef.id, status: 'confirmed', ...base,
      clientSecret: null, paymentIntentId: null, holdExpiresAt: null,
    };
  }

  try {
    const stripe = useStripe();
    let customerId = user.stripe_customer_id as string | undefined;
    if (!customerId) {
      const customer = await stripe.customers.create({
        email: opts.email || undefined,
        name: (user.name as string | undefined) || undefined,
        metadata: { member_id: userSnap.id },
      });
      customerId = customer.id;
      if (userSnap.exists) await userSnap.ref.update({ stripe_customer_id: customerId });
    }
    const intent = await stripe.paymentIntents.create({
      amount: Math.round(deposit * 100),
      currency: 'mxn',
      customer: customerId,
      payment_method_types: ['card'],
      metadata: {
        booking_id: bookingRef.id,
        court_id: opts.courtId,
        member_id: userSnap.id,
        kind: 'court_deposit',
      },
    });
    await bookingRef.update({ payment_intent_id: intent.id });
    return {
      ok: true, bookingId: bookingRef.id, status: 'pending_payment', ...base,
      clientSecret: intent.client_secret, paymentIntentId: intent.id,
      holdExpiresAt: holdExpires.toMillis(),
    };
  } catch (e) {
    /// Sin PaymentIntent no hay reserva: libera el horario.
    await releaseBooking(bookingRef.id, 'cancelled', 'payment_setup_failed');
    throw e && typeof e === 'object' && 'statusCode' in e
      ? e
      : err(502, 'No se pudo iniciar el pago');
  }
}

/// Libera el horario de una reserva (cancelada / expirada).
export async function releaseBooking(
  bookingId: string,
  status: 'cancelled' | 'expired',
  reason: string,
): Promise<void> {
  const ref = db().collection('bookings').doc(bookingId);
  const snap = await ref.get();
  if (!snap.exists) return;
  const b = snap.data()!;
  if (b.status === 'cancelled' || b.status === 'expired') return;
  const batch = db().batch();
  batch.update(ref, {
    status,
    cancel_reason: reason,
    cancelled_at: FieldValue.serverTimestamp(),
    hold_expires_at: null,
  });
  if (b.court_id && b.slot_date && b.slot_time) {
    batch.update(db().collection('courts').doc(String(b.court_id)), {
      [`booked_by_date.${b.slot_date}.${b.slot_time}`]: FieldValue.delete(),
    });
  }
  await batch.commit().catch(async () => {
    /// La cancha pudo borrarse — al menos marca la reserva.
    await ref.update({ status, cancel_reason: reason });
  });
}

/// Webhook: el anticipo se cobró → confirma. Si la retención ya expiró y
/// alguien más tomó el horario, reembolsa el anticipo automáticamente.
export async function confirmBookingPaid(opts: {
  bookingId: string;
  paymentIntentId: string;
  amountCentavos: number;
  chargeId: string | null;
  receiptUrl: string | null;
}): Promise<'confirmed' | 'refunded_conflict' | 'noop'> {
  const ref = db().collection('bookings').doc(opts.bookingId);
  const snap = await ref.get();
  if (!snap.exists) return 'noop';
  const b = snap.data()!;
  if (b.status === 'confirmed') return 'noop';

  let outcome = 'confirmed' as 'confirmed' | 'refunded_conflict';
  await db().runTransaction(async (tx) => {
    const fresh = await tx.get(ref);
    const cur = fresh.data()!;
    if (cur.status === 'confirmed') return;
    if (cur.status !== 'pending_payment') {
      /// Expiró/canceló antes de pagar: ¿sigue libre el horario?
      const others = await tx.get(
        db()
          .collection('bookings')
          .where('court_id', '==', cur.court_id)
          .where('slot_date', '==', cur.slot_date),
      );
      const rows = others.docs
        .filter((d) => d.id !== ref.id)
        .map((d) => d.data() as Record<string, any>);
      const start = toMinutes(String(cur.slot_time));
      const taken = isRangeTaken(
        start,
        start + Number(cur.duration_minutes ?? 60),
        rows,
        [],
        String(cur.slot_date),
      );
      if (taken) {
        outcome = 'refunded_conflict';
        tx.update(ref, { status: 'cancelled', cancel_reason: 'paid_after_expiry_conflict' });
        return;
      }
      tx.update(db().collection('courts').doc(String(cur.court_id)), {
        [`booked_by_date.${cur.slot_date}.${cur.slot_time}`]: 1,
      });
    }
    const qrToken = buildBookingQrPayload(ref.id, String(cur.folio ?? ref.id));
    tx.update(ref, {
      status: 'confirmed',
      hold_expires_at: null,
      paid_at: FieldValue.serverTimestamp(),
      payment_intent_id: opts.paymentIntentId,
      qr_token: qrToken,
    });
    tx.set(db().collection('payments').doc(), {
      member_id: cur.user_id ?? '',
      member_name: cur.member_name ?? cur.guest_name ?? '',
      member_number: '',
      branch_id: cur.branch_id ?? null,
      plan_id: '',
      plan: `Anticipo ${cur.court_name ?? 'cancha'} ${cur.slot_date} ${cur.slot_time}`,
      booking_id: ref.id,
      amount: Math.round(opts.amountCentavos) / 100,
      currency: 'mxn',
      provider: 'stripe',
      method: 'card',
      transaction_id: null,
      stripe_payment_intent_id: opts.paymentIntentId,
      stripe_charge_id: opts.chargeId,
      receipt_url: opts.receiptUrl,
      status: 'APPROVED',
      failure_reason: null,
      created_at: FieldValue.serverTimestamp(),
      created_by: 'member_app',
      created_by_uid: null,
    });
  });

  if (outcome === 'refunded_conflict') {
    await useStripe().refunds.create({ payment_intent: opts.paymentIntentId });
    return outcome;
  }

  if (outcome === 'confirmed') {
    const folio = String(b.folio ?? ref.id);
    const courtName = String(b.court_name ?? 'Cancha Punto 30');
    const slotDate = String(b.slot_date ?? '');
    const slotTime = String(b.slot_time ?? '');
    const guestEmail = b.guest_email ? String(b.guest_email) : '';
    const conversationId = b.conversation_id ? String(b.conversation_id) : '';
    const bookBase = process.env.PUBLIC_BOOK_URL?.replace(/\/+$/, '') || 'http://localhost:3001';
    const passUrl = `${bookBase}/pase/${encodeURIComponent(folio)}`;

    if (conversationId) {
      try {
        const convRef = db().collection('conversations').doc(conversationId);
        const convSnap = await convRef.get();
        if (convSnap.exists) {
          const msgRef = convRef.collection('messages').doc();
          const now = FieldValue.serverTimestamp();
          const expiresAt = Timestamp.fromMillis(Date.now() + 24 * 60 * 60 * 1000);
          const confirmText =
            `¡Pago confirmado! Tu reserva en ${courtName} (${slotDate} · ${slotTime}) quedó confirmada con el folio ${folio}.` +
            (guestEmail ? ` También enviamos los detalles a ${guestEmail}.` : '') +
            `\n${passUrl}`;
          await db().runTransaction(async (tx) => {
            tx.set(msgRef, {
              conversation_id: conversationId,
              sender: 'ai',
              sender_name: 'Recepción · Punto 30',
              text: confirmText,
              created_at: now,
              read: false,
              expires_at: expiresAt,
            });
            tx.update(convRef, {
              last_message_at: now,
              last_message_preview: confirmText.slice(0, 120),
              unread_member: FieldValue.increment(1),
              expires_at: expiresAt,
            });
          });
        }
      } catch (e) {
        console.error('[confirmBookingPaid] Error al notificar en chat:', e);
      }
    }

    if (guestEmail) {
      void sendMail({
        to: guestEmail,
        subject: `Reserva confirmada ${folio} · Punto 30`,
        html: `<p>Hola ${String(b.guest_name ?? '')},</p><p>Tu anticipo fue recibido y tu reserva en <strong>${courtName}</strong> quedó confirmada.</p><p><strong>Folio:</strong> ${folio}<br/><strong>Fecha y hora:</strong> ${slotDate} · ${slotTime}</p><p><a href="${passUrl}">Ver tu pase digital y código QR aquí</a></p><p>Te esperamos en Punto 30 Metepec.</p>`,
      }).catch(() => {});
    }
  }
  return outcome;
}

/// Cancelación por el cliente: respeta la ventana `cancellationHours` y
/// reembolsa el anticipo cobrado.
export async function cancelCourtBooking(opts: {
  uid: string;
  courtId: string;
  date: string;
  time: string;
}): Promise<{ ok: true; refunded: boolean }> {
  if (!DATE_RE.test(opts.date) || !TIME_RE.test(opts.time)) {
    throw err(400, 'Fecha u hora inválida');
  }
  const club = await getClubConfig();
  const userSnap = await findUser(opts.uid);
  const authUid = String(userSnap.data()?.auth_uid ?? opts.uid);
  const q = await db()
    .collection('bookings')
    .where('court_id', '==', opts.courtId)
    .where('slot_date', '==', opts.date)
    .get();
  const doc = q.docs.find(
    (d) =>
      d.data().auth_uid === authUid &&
      d.data().slot_time === opts.time &&
      (d.data().status === 'confirmed' || d.data().status === 'pending_payment'),
  );
  if (!doc) throw err(404, 'Reserva no encontrada');
  const b = doc.data();

  if (b.status === 'confirmed') {
    const msLeft = slotStartMs(opts.date, opts.time) - Date.now();
    if (msLeft < club.cancellationHours * 3_600_000) {
      throw err(
        409,
        `Solo puedes cancelar con ${club.cancellationHours} h de anticipación`,
      );
    }
  }

  let refunded = false;
  if (b.payment_intent_id) {
    const stripe = useStripe();
    try {
      if (b.status === 'confirmed') {
        await stripe.refunds.create({ payment_intent: String(b.payment_intent_id) });
        refunded = true;
      } else {
        await stripe.paymentIntents.cancel(String(b.payment_intent_id));
      }
    } catch (e) {
      if (b.status === 'confirmed') throw err(502, 'No se pudo procesar el reembolso');
      /// PI pendiente ya cancelado/inexistente: no bloquea la cancelación.
    }
  }
  await releaseBooking(doc.id, 'cancelled', 'customer');
  return { ok: true, refunded };
}

/// Libera retenciones vencidas (cron).
export async function expireStaleHolds(): Promise<number> {
  const snap = await db()
    .collection('bookings')
    .where('status', '==', 'pending_payment')
    .where('hold_expires_at', '<', Timestamp.now())
    .get();
  for (const d of snap.docs) {
    const pi = d.data().payment_intent_id as string | undefined;
    if (pi) {
      try {
        await useStripe().paymentIntents.cancel(pi);
      } catch {
        /// Ya cobrado/cancelado — el webhook lo resuelve.
      }
    }
    await releaseBooking(d.id, 'expired', 'hold_expired');
  }
  return snap.size;
}
