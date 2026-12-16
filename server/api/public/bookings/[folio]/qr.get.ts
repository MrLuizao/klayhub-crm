import QRCode from 'qrcode';
import { db } from '../../../../utils/db';
import { buildBookingQrPayload } from '../../../../utils/qr';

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
  const data = doc.data();
  if (data.status !== 'confirmed') {
    throw createError({ statusCode: 409, statusMessage: 'La reserva aún no está confirmada' });
  }

  const payload =
    typeof data.qr_token === 'string' && data.qr_token
      ? data.qr_token
      : buildBookingQrPayload(doc.id, folio);

  const format = String(getQuery(event).format ?? 'svg').toLowerCase();
  const download = getQuery(event).download === '1';

  if (format === 'png') {
    const buf = await QRCode.toBuffer(payload, {
      type: 'png',
      width: 512,
      margin: 2,
      color: { dark: '#080c23', light: '#ffffff' },
    });
    setHeader(event, 'Content-Type', 'image/png');
    setHeader(event, 'Cache-Control', 'public, max-age=3600');
    if (download) {
      setHeader(event, 'Content-Disposition', `attachment; filename="punto30-${folio}.png"`);
    }
    return buf;
  }

  const svg = await QRCode.toString(payload, {
    type: 'svg',
    width: 320,
    margin: 2,
    color: { dark: '#080c23', light: '#ffffff' },
  });
  setHeader(event, 'Content-Type', 'image/svg+xml; charset=utf-8');
  setHeader(event, 'Cache-Control', 'public, max-age=3600');
  if (download) {
    setHeader(event, 'Content-Disposition', `attachment; filename="punto30-${folio}.svg"`);
  }
  return svg;
});
