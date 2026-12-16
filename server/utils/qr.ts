import { createHmac } from 'node:crypto';

const QR_SIGNING_KEY =
  process.env.QR_SIGNING_KEY ?? 'klayhub-dev-key';

export function signQrToken(memberId: string, issuedAt: number): string {
  return createHmac('sha256', QR_SIGNING_KEY)
    .update(`${memberId}|${issuedAt}`)
    .digest('hex');
}

export function verifyQrToken(
  memberId: string,
  issuedAt: number,
  signature: string,
): boolean {
  return signQrToken(memberId, issuedAt) === signature;
}

export function signBookingQrToken(bookingId: string, folio: string): string {
  return createHmac('sha256', QR_SIGNING_KEY)
    .update(`booking|${bookingId}|${folio}`)
    .digest('hex');
}

export function verifyBookingQrToken(
  bookingId: string,
  folio: string,
  signature: string,
): boolean {
  return signBookingQrToken(bookingId, folio) === signature;
}

export function buildBookingQrPayload(bookingId: string, folio: string): string {
  return JSON.stringify({
    v: 1,
    type: 'booking',
    bid: bookingId,
    folio,
    sig: signBookingQrToken(bookingId, folio),
  });
}
