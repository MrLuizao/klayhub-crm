import { FieldValue } from 'firebase-admin/firestore';
import { DATE_RE, dayKeyOf, todayCdmx } from '../../utils/courts';
import { db } from '../../utils/db';
import { makeFolio } from '../../utils/public-book';
import { rateLimit } from '../../utils/rate-limit';

const MAX_PER_DAY = { weekday: 6, saturday: 4, sunday: 0 };

export default defineEventHandler(async (event) => {
  const ip = getRequestIP(event, { xForwardedFor: true }) ?? 'anon';
  await rateLimit(`public-tour:${ip}`, 8, 60_000);

  const body = await readBody<{
    name?: string;
    company?: string;
    email?: string;
    phone?: string;
    preferred_date?: string;
    people?: number;
    interest?: string;
    privacy_accepted?: boolean;
  }>(event);

  const name = String(body?.name ?? '').trim();
  const email = String(body?.email ?? '').trim().toLowerCase();
  const phone = String(body?.phone ?? '').trim();
  const date = String(body?.preferred_date ?? '').trim();

  if (!name || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || phone.length < 10) {
    throw createError({ statusCode: 400, statusMessage: 'Nombre, correo y teléfono de 10 dígitos son requeridos' });
  }
  if (!DATE_RE.test(date) || date < todayCdmx().date) {
    throw createError({ statusCode: 400, statusMessage: 'Fecha inválida' });
  }
  if (!body?.privacy_accepted) {
    throw createError({ statusCode: 400, statusMessage: 'Debes aceptar el aviso de privacidad' });
  }

  const day = dayKeyOf(date);
  const limit = day === 'sun' ? MAX_PER_DAY.sunday : day === 'sat' ? MAX_PER_DAY.saturday : MAX_PER_DAY.weekday;
  if (limit === 0) {
    throw createError({ statusCode: 409, statusMessage: 'Cerrado los domingos' });
  }

  const existing = await db()
    .collection('tours')
    .where('preferred_date', '==', date)
    .get();
  if (existing.size >= limit) {
    throw createError({ statusCode: 409, statusMessage: 'Ya no hay lugares disponibles para esa fecha' });
  }

  const folio = makeFolio('TOUR');
  await db().collection('tours').add({
    folio,
    name,
    company: body?.company?.trim() || null,
    email,
    phone,
    preferred_date: date,
    people: Math.max(1, Math.min(10, Number(body?.people ?? 2))),
    interest: body?.interest?.trim() || 'Recorrido general del club',
    status: 'scheduled',
    source: 'public_web',
    created_at: FieldValue.serverTimestamp(),
  });

  return { tour: { folio } };
});
