import { expireStaleHolds } from '../../utils/court-booking';

const CRON_SECRET = process.env.CRON_SECRET ?? '';

/// Libera reservas de cancha `pending_payment` cuya retención venció.
/// Cron externo cada 5 min (Bearer CRON_SECRET) o staff autenticado.
export default defineEventHandler(async (event) => {
  const header = getHeader(event, 'authorization') ?? '';
  if (!(CRON_SECRET && header === `Bearer ${CRON_SECRET}`)) {
    const { requireStaff } = await import('../../utils/staff-auth');
    await requireStaff(event);
  }
  return { ok: true, released: await expireStaleHolds() };
});
