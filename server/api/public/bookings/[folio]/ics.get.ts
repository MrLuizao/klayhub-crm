import { toMinutes } from '../../../../utils/courts';
import { db } from '../../../../utils/db';

function formatIcsUtc(dateStr: string, minutes: number): string {
  const startMs = Date.parse(`${dateStr}T00:00:00-06:00`) + minutes * 60_000;
  const d = new Date(startMs);
  return d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
}

export default defineEventHandler(async (event) => {
  const folio = String(getRouterParam(event, 'folio') ?? '').trim().toUpperCase();
  const snap = await db()
    .collection('bookings')
    .where('folio', '==', folio)
    .limit(1)
    .get();

  if (snap.empty || snap.docs[0]!.data().status !== 'confirmed') {
    throw createError({ statusCode: 404, statusMessage: 'Reserva confirmada no encontrada' });
  }

  const d = snap.docs[0]!.data();
  const date = String(d.slot_date ?? '');
  const time = String(d.slot_time ?? '09:00');
  const durationMin = Number(d.duration_minutes ?? 60);
  const startMin = toMinutes(time);
  const dtStart = formatIcsUtc(date, startMin);
  const dtEnd = formatIcsUtc(date, startMin + durationMin);
  const dtStamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
  const courtName = String(d.court_name ?? 'Cancha Punto 30');

  const ics = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Punto 30//Reservas//ES',
    'BEGIN:VEVENT',
    `UID:${folio}@punto30.com.mx`,
    `DTSTAMP:${dtStamp}`,
    `DTSTART:${dtStart}`,
    `DTEND:${dtEnd}`,
    `SUMMARY:Pádel en ${courtName} · Punto 30 (${folio})`,
    `DESCRIPTION:Folio ${folio}. Presenta tu código QR en recepción al llegar.`,
    'LOCATION:Punto 30 · Entre Condado del Valle y Dreams Lagoons Foresta, Metepec',
    'END:VEVENT',
    'END:VCALENDAR',
  ].join('\r\n');

  setHeader(event, 'Content-Type', 'text/calendar; charset=utf-8');
  setHeader(event, 'Content-Disposition', `attachment; filename="punto30-${folio}.ics"`);
  return ics;
});
