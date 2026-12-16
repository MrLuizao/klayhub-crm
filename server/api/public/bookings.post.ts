import { FieldValue, Timestamp } from 'firebase-admin/firestore';
import {
  addDays,
  DATE_RE,
  dayKeyOf,
  fromMinutes,
  getClubConfig,
  isRangeTaken,
  toCourt,
  toMinutes,
  todayCdmx,
} from '../../utils/courts';
import { db } from '../../utils/db';
import { makeFolio } from '../../utils/public-book';
import { rateLimit } from '../../utils/rate-limit';
import { useStripe } from '../../utils/stripe';

export default defineEventHandler(async (event) => {
  const ip = getRequestIP(event, { xForwardedFor: true }) ?? 'anon';
  await rateLimit(`public-book:${ip}`, 10, 60_000);

  const body = await readBody<{
    space_id?: string;
    date?: string;
    mode?: string;
    start_hour?: number;
    duration_hours?: number;
    people?: number;
    name?: string;
    email?: string;
    phone?: string;
    company?: string;
    return_url?: string;
  }>(event);

  const spaceId = String(body?.space_id ?? '').trim();
  const date = String(body?.date ?? '').trim();
  const name = String(body?.name ?? '').trim();
  const email = String(body?.email ?? '').trim().toLowerCase();
  const phone = String(body?.phone ?? '').trim();
  const startHour = Number(body?.start_hour ?? 0);
  const durationHours = Math.max(1, Math.min(6, Number(body?.duration_hours ?? 1)));

  if (!spaceId || !DATE_RE.test(date)) {
    throw createError({ statusCode: 400, statusMessage: 'Cancha y fecha válidas son requeridas' });
  }
  if (!name || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || phone.replace(/\D/g, '').length < 10) {
    throw createError({ statusCode: 400, statusMessage: 'Nombre, correo válido y teléfono de 10 dígitos son obligatorios' });
  }
  if (!Number.isInteger(startHour) || startHour < 6 || startHour > 22) {
    throw createError({ statusCode: 400, statusMessage: 'Hora de inicio inválida' });
  }

  const club = await getClubConfig();
  const { date: today, minutes: nowMin } = todayCdmx();
  if (date < today || date > addDays(today, club.bookingWindowDays)) {
    throw createError({ statusCode: 400, statusMessage: `Fecha fuera de rango (máximo ${club.bookingWindowDays} días)` });
  }

  const courtSnap = await db().collection('courts').doc(spaceId).get();
  if (!courtSnap.exists) {
    throw createError({ statusCode: 404, statusMessage: 'Cancha no encontrada' });
  }
  const court = toCourt(courtSnap);
  if (!court.active) {
    throw createError({ statusCode: 409, statusMessage: 'Cancha no disponible' });
  }

  const startMin = startHour * 60;
  const durationMin = durationHours * 60;
  const endMin = startMin + durationMin;
  const hours = club.openHours[dayKeyOf(date)];
  if (!hours || startMin < toMinutes(hours.open) || endMin > toMinutes(hours.close)) {
    throw createError({ statusCode: 400, statusMessage: 'Horario fuera de apertura del club' });
  }
  if (date === today && startMin <= nowMin) {
    throw createError({ statusCode: 409, statusMessage: 'Ese horario ya pasó' });
  }

  const totalMxn = Math.round(court.pricePerHour * durationHours);
  const pct = club.depositPercent > 0 ? club.depositPercent : 50;
  const depositMxn = Math.max(50, Math.round((totalMxn * pct) / 100));
  const balanceMxn = Math.max(0, totalMxn - depositMxn);

  const hasStripe = Boolean(process.env.STRIPE_SECRET_KEY);
  if (!hasStripe && process.env.NODE_ENV === 'production') {
    throw createError({ statusCode: 503, statusMessage: 'Stripe no configurado' });
  }

  const folio = makeFolio('P30');
  const slotTime = fromMinutes(startMin);
  const holdExpiresMs = Date.now() + club.holdMinutes * 60_000;
  const holdExpiresAt = Timestamp.fromMillis(holdExpiresMs);
  const bookingRef = db().collection('bookings').doc();

  await db().runTransaction(async (tx) => {
    const snap = await tx.get(
      db()
        .collection('bookings')
        .where('court_id', '==', court.id)
        .where('slot_date', '==', date),
    );
    const rows = snap.docs.map((d) => ({ id: d.id, ...d.data() }) as Record<string, any>);
    const taken = isRangeTaken(startMin, endMin, rows, court.blocks, date);
    if (taken) {
      throw createError({
        statusCode: 409,
        statusMessage: taken === 'blocked' ? 'Horario bloqueado' : 'Horario ya reservado',
      });
    }

    tx.set(bookingRef, {
      court_id: court.id,
      court_name: court.name,
      branch_id: court.branchId,
      slot_date: date,
      slot_time: slotTime,
      duration_minutes: durationMin,
      status: 'pending_payment',
      payment_status: 'pending_deposit',
      source: 'public_web',
      folio,
      total_mxn: totalMxn,
      deposit_mxn: depositMxn,
      balance_mxn: balanceMxn,
      hold_expires_at: holdExpiresAt,
      guests: Math.max(1, Number(body?.people ?? 4)),
      guest_name: name,
      guest_email: email,
      guest_phone: phone,
      guest_company: body?.company?.trim() || null,
      created_at: FieldValue.serverTimestamp(),
    });
  });

  const baseReturn = body?.return_url?.startsWith('http')
    ? body.return_url.split('?')[0]!
    : `${getRequestURL(event).origin}/espacios/${court.id}`;
  const successUrl = `${baseReturn}?paid=1&folio=${encodeURIComponent(folio)}&date=${encodeURIComponent(date)}&start=${startHour}&dur=${durationHours}&email=${encodeURIComponent(email)}`;
  const cancelUrl = `${baseReturn}?cancelled=1`;

  let checkoutUrl: string | null = null;
  if (hasStripe) {
    const stripe = useStripe();
    const session = await stripe.checkout.sessions.create({
      mode: 'payment',
      customer_email: email,
      line_items: [
        {
          quantity: 1,
          price_data: {
            currency: 'mxn',
            unit_amount: depositMxn * 100,
            product_data: {
              name: `Anticipo ${court.name} · Punto 30`,
              description: `${date} · ${slotTime} (${durationHours}h) · Folio ${folio}`,
            },
          },
        },
      ],
      metadata: {
        type: 'court_booking',
        booking_id: bookingRef.id,
        folio,
      },
      payment_intent_data: {
        metadata: {
          type: 'court_booking',
          booking_id: bookingRef.id,
          folio,
        },
      },
      success_url: successUrl,
      cancel_url: cancelUrl,
    });
    checkoutUrl = session.url;
  } else {
    const bookOrigin = body?.return_url?.startsWith('http')
      ? new URL(body.return_url).origin
      : process.env.PUBLIC_BOOK_URL?.replace(/\/+$/, '') || 'http://localhost:3001';
    const qs = new URLSearchParams({
      bookingId: bookingRef.id,
      folio,
      amount: String(depositMxn),
      court: court.name,
      date,
      time: `${slotTime} (${durationHours}h)`,
      successUrl,
      cancelUrl,
    });
    checkoutUrl = `${bookOrigin}/pago-demo?${qs.toString()}`;
  }

  return {
    booking: {
      folio,
      totalMxn,
      depositMxn,
      balanceMxn,
      date,
      mode: 'hour',
      startHour,
      endHour: startHour + durationHours,
      checkoutUrl,
      holdExpiresAt: holdExpiresMs,
    },
  };
});
