import { db } from '../../../../utils/db';

export default defineEventHandler(async (event) => {
  const folio = String(getRouterParam(event, 'folio') ?? '').trim().toUpperCase();
  if (!folio) {
    throw createError({ statusCode: 400, statusMessage: 'Folio requerido' });
  }

  const snap = await db()
    .collection('bookings')
    .where('folio', '==', folio)
    .limit(1)
    .get();

  if (snap.empty) {
    throw createError({ statusCode: 404, statusMessage: 'Reserva no encontrada' });
  }

  const doc = snap.docs[0]!;
  const d = doc.data();
  if (d.status !== 'confirmed') {
    throw createError({ statusCode: 409, statusMessage: 'La reserva aún no está confirmada' });
  }

  const origin = getRequestURL(event).origin;
  const googleConfigured = Boolean(
    process.env.GOOGLE_WALLET_ISSUER_ID && process.env.GOOGLE_WALLET_SA_JSON,
  );
  const appleConfigured = Boolean(
    process.env.APPLE_PASS_TYPE_ID && process.env.APPLE_PASS_TEAM_ID && process.env.APPLE_PASS_CERT_P12,
  );

  return {
    folio,
    bookingId: doc.id,
    courtName: String(d.court_name ?? 'Cancha Punto 30'),
    date: String(d.slot_date ?? ''),
    time: String(d.slot_time ?? ''),
    durationMinutes: Number(d.duration_minutes ?? 60),
    guestName: String(d.guest_name ?? d.member_name ?? ''),
    totalMxn: Number(d.total_mxn ?? 0),
    depositMxn: Number(d.deposit_mxn ?? 0),
    balanceMxn: Number(d.balance_mxn ?? 0),
    qrUrl: `${origin}/api/public/bookings/${encodeURIComponent(folio)}/qr`,
    qrDownloadUrl: `${origin}/api/public/bookings/${encodeURIComponent(folio)}/qr?format=png&download=1`,
    icsUrl: `${origin}/api/public/bookings/${encodeURIComponent(folio)}/ics`,
    wallets: {
      apple: appleConfigured,
      google: googleConfigured,
      googleUrl: googleConfigured
        ? `${origin}/api/public/bookings/${encodeURIComponent(folio)}/wallet/google`
        : null,
    },
  };
});
