import { FieldValue, Timestamp } from 'firebase-admin/firestore';
import type { AiPilotConfig } from '#shared/types';
import {
  addDays,
  bookingsForCourtDate,
  buildSlots,
  DATE_RE,
  dayKeyOf,
  fromMinutes,
  getClubConfig,
  isRangeTaken,
  toCourt,
  toMinutes,
  todayCdmx,
  type Court,
} from '../courts';
import { db } from '../db';
import { makeFolio } from '../public-book';
import { useStripe } from '../stripe';
import type { GeminiFunctionDeclaration } from './gym-adapter';

const TZ = 'America/Mexico_City';

export function todayCDMX(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

export interface PadelSnapshot {
  courts: Court[];
  bookingWindowDays: number;
}

let snapshotCache: { data: PadelSnapshot; at: number } | null = null;
const SNAPSHOT_TTL_MS = 60_000;

export async function getPadelSnapshot(): Promise<PadelSnapshot> {
  if (snapshotCache && Date.now() - snapshotCache.at < SNAPSHOT_TTL_MS) {
    return snapshotCache.data;
  }
  const [courtsSnap, club] = await Promise.all([
    db().collection('courts').get(),
    getClubConfig(),
  ]);
  const courts = courtsSnap.docs
    .map(toCourt)
    .filter((c) => c.active)
    .sort((a, b) => a.name.localeCompare(b.name, 'es', { numeric: true }));

  const data: PadelSnapshot = { courts, bookingWindowDays: club.bookingWindowDays };
  snapshotCache = { data, at: Date.now() };
  return data;
}

export function getPadelToolDeclarations(cfg: AiPilotConfig): GeminiFunctionDeclaration[] {
  const decls: GeminiFunctionDeclaration[] = [];

  if (cfg.tools.checkAvailability) {
    decls.push({
      name: 'check_court_availability',
      description:
        'Consulta horarios disponibles y tarifas reales de las canchas de pádel para una fecha YYYY-MM-DD (opcionalmente filtrando por cancha).',
      parameters: {
        type: 'OBJECT',
        properties: {
          date: { type: 'STRING', description: 'Fecha YYYY-MM-DD. Si no se indica, usa hoy.' },
          courtId: { type: 'STRING', description: 'ID o nombre de la cancha (opcional).' },
        },
      },
    });
  }

  if (cfg.tools.bookClass) {
    decls.push({
      name: 'create_court_booking',
      description:
        'Aparta temporalmente una cancha (10 min) y genera una liga de pago Stripe Checkout para el anticipo mínimo y folio P30-XXXXXX. Requiere cancha, fecha, hora de inicio (entero 24h), duración (1-6h), nombre, correo y teléfono (10 dígitos).',
      parameters: {
        type: 'OBJECT',
        properties: {
          courtId: { type: 'STRING', description: 'ID exacto de la cancha (ej. toluca-central).' },
          date: { type: 'STRING', description: 'Fecha YYYY-MM-DD.' },
          startHour: { type: 'INTEGER', description: 'Hora de inicio en formato 24h (ej. 18).' },
          durationHours: { type: 'INTEGER', description: 'Duración en horas (1 a 6, default 1).' },
          name: { type: 'STRING', description: 'Nombre completo del jugador.' },
          email: { type: 'STRING', description: 'Correo electrónico del jugador.' },
          phone: { type: 'STRING', description: 'Teléfono / WhatsApp de al menos 10 dígitos.' },
          guests: { type: 'INTEGER', description: 'Número de jugadores (default 4).' },
        },
        required: ['courtId', 'date', 'startHour', 'name', 'email', 'phone'],
      },
    });

    decls.push({
      name: 'schedule_tour',
      description:
        'Agenda una visita guiada (tour) al club Punto 30 Metepec (lunes a sábado) y devuelve folio TOUR-XXXXXX.',
      parameters: {
        type: 'OBJECT',
        properties: {
          date: { type: 'STRING', description: 'Fecha preferida YYYY-MM-DD.' },
          name: { type: 'STRING', description: 'Nombre completo.' },
          email: { type: 'STRING', description: 'Correo electrónico.' },
          phone: { type: 'STRING', description: 'Teléfono / WhatsApp de al menos 10 dígitos.' },
          people: { type: 'INTEGER', description: 'Número de personas (1 a 10, default 2).' },
          interest: { type: 'STRING', description: 'Interés principal (canchas, academia, clases personalizadas).' },
        },
        required: ['date', 'name', 'email', 'phone'],
      },
    });
  }

  decls.push({
    name: 'get_academy_info',
    description:
      'Obtiene los planes mensuales oficiales de la Academia Punto 30, precios de clases personalizadas (1 a 3 personas) y horarios de atención.',
    parameters: {
      type: 'OBJECT',
      properties: {},
    },
  });

  decls.push({
    name: 'escalate_to_human',
    description:
      'Escala la conversación a recepción humana cuando el usuario pide pagar con tarjeta en línea, cancelar, reembolso, presenta una queja, pide hablar con una persona o hay un problema que requiere atención humana.',
    parameters: {
      type: 'OBJECT',
      properties: {
        reason: { type: 'STRING', description: 'Motivo breve del escalamiento.' },
      },
      required: ['reason'],
    },
  });

  return decls;
}

export async function executePadelTool(
  name: string,
  args: Record<string, unknown>,
  ctx: { conversationId?: string; dryRun?: boolean },
): Promise<{ result: Record<string, unknown>; escalateReason?: string }> {
  if (name === 'escalate_to_human') {
    const reason = String(args.reason ?? 'Solicitud de atención humana').slice(0, 200);
    return { result: { ok: true, escalated: true, reason }, escalateReason: reason };
  }

  if (name === 'get_academy_info') {
    return {
      result: {
        ok: true,
        club: 'Punto 30 · Metepec',
        address: 'Entre Condado del Valle y Dreams Lagoons Foresta, Metepec, Estado de México',
        hours: 'Lunes a sábado · 7:00 a 11:00 a. m. y 4:00 a 8:00 p. m.',
        groupPlans: [
          { classesPerMonth: 4, priceMxn: 1000 },
          { classesPerMonth: 8, priceMxn: 1600 },
          { classesPerMonth: 12, priceMxn: 2000, popular: true },
          { classesPerMonth: 25, priceMxn: 3500 },
        ],
        enrollmentFeeMxn: 600,
        enrollmentNote: 'Se bonifica en la segunda mensualidad.',
        privateClasses: [
          { people: 1, singleSessionMxn: 400, pack10Mxn: 3500 },
          { people: 2, singleSessionMxn: 500, pack10Mxn: 4000 },
          { people: 3, singleSessionMxn: 700, pack10Mxn: 5500 },
        ],
        validity: 'Precios en MXN de apertura 2026.',
      },
    };
  }

  if (name === 'check_court_availability') {
    const club = await getClubConfig();
    const { date: today } = todayCdmx();
    const date = typeof args.date === 'string' && DATE_RE.test(args.date) ? args.date : today;
    if (date < today || date > addDays(today, club.bookingWindowDays)) {
      return {
        result: {
          ok: false,
          error: `Fecha fuera de rango. Solo se muestran horarios entre ${today} y ${addDays(today, club.bookingWindowDays)}.`,
        },
      };
    }

    const snap = await getPadelSnapshot();
    const filter = String(args.courtId ?? '').trim().toLowerCase();
    const targetCourts = filter
      ? snap.courts.filter(
          (c) => c.id.toLowerCase() === filter || c.name.toLowerCase().includes(filter),
        )
      : snap.courts;

    if (targetCourts.length === 0) {
      return { result: { ok: false, error: 'No se encontró la cancha indicada.' } };
    }

    const results = await Promise.all(
      targetCourts.map(async (court) => {
        const bookings = await bookingsForCourtDate(court.id, date);
        const slots = buildSlots({ court, club, date, bookings });
        return {
          courtId: court.id,
          name: court.name,
          type: court.type === 'indoor' ? 'Techada' : 'Al aire libre',
          pricePerHourMxn: court.pricePerHour,
          availableTimes: slots.filter((s) => s.available).map((s) => s.time),
        };
      }),
    );

    return { result: { ok: true, date, courts: results } };
  }

  if (name === 'create_court_booking') {
    if (ctx.dryRun) {
      return {
        result: {
          ok: true,
          simulated: true,
          folio: 'P30-DEMO01',
          message: 'Simulación: reserva de cancha validada.',
        },
      };
    }

    const courtId = String(args.courtId ?? '').trim();
    const date = String(args.date ?? '').trim();
    const startHour = Number(args.startHour ?? 0);
    const durationHours = Math.max(1, Math.min(6, Number(args.durationHours ?? 1)));
    const playerName = String(args.name ?? '').trim();
    const email = String(args.email ?? '').trim().toLowerCase();
    const phone = String(args.phone ?? '').trim();

    if (
      !courtId ||
      !DATE_RE.test(date) ||
      !playerName ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
      phone.replace(/\D/g, '').length < 10
    ) {
      return {
        result: {
          ok: false,
          error: 'Faltan datos obligatorios (courtId, fecha YYYY-MM-DD, hora, nombre, correo válido y teléfono de 10 dígitos).',
        },
      };
    }

    const club = await getClubConfig();
    const { date: today, minutes: nowMin } = todayCdmx();
    if (date < today || date > addDays(today, club.bookingWindowDays)) {
      return { result: { ok: false, error: `Fecha fuera de rango (máximo ${club.bookingWindowDays} días).` } };
    }

    const courtSnap = await db().collection('courts').doc(courtId).get();
    if (!courtSnap.exists) return { result: { ok: false, error: 'Cancha no encontrada.' } };
    const court = toCourt(courtSnap);
    if (!court.active) return { result: { ok: false, error: 'Cancha no disponible.' } };

    const startMin = startHour * 60;
    const durationMin = durationHours * 60;
    const endMin = startMin + durationMin;
    const hours = club.openHours[dayKeyOf(date)];
    if (!hours || startMin < toMinutes(hours.open) || endMin > toMinutes(hours.close)) {
      return { result: { ok: false, error: 'Horario fuera de apertura del club.' } };
    }
    if (date === today && startMin <= nowMin) {
      return { result: { ok: false, error: 'Ese horario ya pasó.' } };
    }

    const hasStripe = Boolean(process.env.STRIPE_SECRET_KEY);
    if (!hasStripe && process.env.NODE_ENV === 'production') {
      return {
        result: {
          ok: false,
          error: 'El cobro en línea no está configurado aún. Escala con recepción para completar la reserva.',
        },
      };
    }

    const folio = makeFolio('P30');
    const totalMxn = Math.round(court.pricePerHour * durationHours);
    const pct = club.depositPercent > 0 ? club.depositPercent : 50;
    const depositMxn = Math.max(50, Math.round((totalMxn * pct) / 100));
    const balanceMxn = Math.max(0, totalMxn - depositMxn);
    const slotTime = fromMinutes(startMin);
    const holdExpiresMs = Date.now() + club.holdMinutes * 60_000;
    const holdExpiresAt = Timestamp.fromMillis(holdExpiresMs);
    const bookingRef = db().collection('bookings').doc();

    try {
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
          throw new Error(taken === 'blocked' ? 'Horario bloqueado' : 'Horario ya reservado');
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
          source: 'public_chat_ai',
          conversation_id: ctx.conversationId ?? null,
          folio,
          total_mxn: totalMxn,
          deposit_mxn: depositMxn,
          balance_mxn: balanceMxn,
          hold_expires_at: holdExpiresAt,
          guests: Math.max(1, Number(args.guests ?? 4)),
          guest_name: playerName,
          guest_email: email,
          guest_phone: phone,
          created_at: FieldValue.serverTimestamp(),
        });
      });

      const returnBase = process.env.PUBLIC_BOOK_URL?.replace(/\/+$/, '') || 'http://localhost:3001';
      const successUrl = `${returnBase}/espacios/${court.id}?paid=1&folio=${encodeURIComponent(folio)}&date=${encodeURIComponent(date)}&start=${startHour}&dur=${durationHours}&email=${encodeURIComponent(email)}`;
      const cancelUrl = `${returnBase}/espacios/${court.id}?cancelled=1`;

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
        checkoutUrl = `${returnBase}/pago-demo?${qs.toString()}`;
      }

      return {
        result: {
          ok: true,
          folio,
          courtName: court.name,
          date,
          time: `${slotTime} (${durationHours}h)`,
          totalMxn,
          depositMxn,
          balanceMxn,
          holdMinutes: club.holdMinutes,
          checkoutUrl,
          paymentNote: `Se requiere pagar el anticipo de $${depositMxn} MXN en los próximos ${club.holdMinutes} minutos para confirmar la reserva; el resto ($${balanceMxn} MXN) se paga al llegar.`,
        },
      };
    } catch (e: unknown) {
      return { result: { ok: false, error: e instanceof Error ? e.message : 'No se pudo reservar ese horario' } };
    }
  }

  if (name === 'schedule_tour') {
    if (ctx.dryRun) {
      return { result: { ok: true, simulated: true, folio: 'TOUR-DEMO01' } };
    }
    const date = String(args.date ?? '').trim();
    const visitorName = String(args.name ?? '').trim();
    const email = String(args.email ?? '').trim().toLowerCase();
    const phone = String(args.phone ?? '').trim();

    if (!DATE_RE.test(date) || date < todayCdmx().date) {
      return { result: { ok: false, error: 'Fecha inválida para el tour.' } };
    }
    if (!visitorName || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || phone.length < 10) {
      return { result: { ok: false, error: 'Se requiere nombre, correo válido y teléfono de 10 dígitos.' } };
    }

    const day = dayKeyOf(date);
    const limit = day === 'sun' ? 0 : day === 'sat' ? 4 : 6;
    if (limit === 0) {
      return { result: { ok: false, error: 'El club cierra los domingos. Elige un día de lunes a sábado.' } };
    }

    const existing = await db().collection('tours').where('preferred_date', '==', date).get();
    if (existing.size >= limit) {
      return { result: { ok: false, error: 'Ya no hay cupo para tours en esa fecha.' } };
    }

    const folio = makeFolio('TOUR');
    await db().collection('tours').add({
      folio,
      name: visitorName,
      email,
      phone,
      preferred_date: date,
      people: Math.max(1, Math.min(10, Number(args.people ?? 2))),
      interest: String(args.interest ?? 'Recorrido general del club'),
      status: 'scheduled',
      source: 'public_chat_ai',
      created_at: FieldValue.serverTimestamp(),
    });

    return { result: { ok: true, folio, date } };
  }

  return { result: { ok: false, error: `Herramienta desconocida: ${name}` } };
}
