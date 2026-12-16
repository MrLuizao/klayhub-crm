import { createSign } from 'node:crypto';
import { db } from '../../../../../utils/db';
import { buildBookingQrPayload } from '../../../../../utils/qr';

function b64url(input: Buffer | string): string {
  return Buffer.from(input)
    .toString('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
}

export default defineEventHandler(async (event) => {
  const issuerId = process.env.GOOGLE_WALLET_ISSUER_ID?.trim();
  const saRaw = process.env.GOOGLE_WALLET_SA_JSON?.trim();
  if (!issuerId || !saRaw) {
    throw createError({
      statusCode: 503,
      statusMessage: 'Google Wallet no configurado (GOOGLE_WALLET_ISSUER_ID / GOOGLE_WALLET_SA_JSON)',
    });
  }

  const folio = String(getRouterParam(event, 'folio') ?? '').trim().toUpperCase();
  const snap = await db()
    .collection('bookings')
    .where('folio', '==', folio)
    .limit(1)
    .get();

  if (snap.empty || snap.docs[0]!.data().status !== 'confirmed') {
    throw createError({ statusCode: 404, statusMessage: 'Reserva confirmada no encontrada' });
  }

  const doc = snap.docs[0]!;
  const d = doc.data();
  const sa = JSON.parse(saRaw) as { client_email: string; private_key: string };
  const classId = `${issuerId}.${process.env.GOOGLE_WALLET_CLASS_SUFFIX || 'punto30_booking'}`;
  const objectId = `${issuerId}.${folio.replace(/[^A-Za-z0-9_.-]/g, '_')}`;
  const qrValue =
    typeof d.qr_token === 'string' && d.qr_token
      ? d.qr_token
      : buildBookingQrPayload(doc.id, folio);

  const claims = {
    iss: sa.client_email,
    aud: 'google',
    typ: 'savetowallet',
    iat: Math.floor(Date.now() / 1000),
    payload: {
      genericObjects: [
        {
          id: objectId,
          classId,
          state: 'ACTIVE',
          hexBackgroundColor: '#1e22aa',
          cardTitle: { defaultValue: { language: 'es-MX', value: 'Punto 30 · Pádel' } },
          header: { defaultValue: { language: 'es-MX', value: String(d.court_name ?? 'Cancha') } },
          subheader: { defaultValue: { language: 'es-MX', value: `${d.slot_date} · ${d.slot_time}` } },
          barcode: { type: 'QR_CODE', value: qrValue, alternateText: folio },
        },
      ],
    },
  };

  const header = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const payload = b64url(JSON.stringify(claims));
  const signer = createSign('RSA-SHA256');
  signer.update(`${header}.${payload}`);
  const sig = b64url(signer.sign(sa.private_key));

  return {
    saveUrl: `https://pay.google.com/gp/v/save/${header}.${payload}.${sig}`,
  };
});
