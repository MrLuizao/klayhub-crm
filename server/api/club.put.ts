import { clampSlotMinutes, DAY_KEYS, getClubConfig, TIME_RE, toMinutes, type ClubConfig } from '../utils/courts';
import { db } from '../utils/db';
import { requireAdmin, requireStaff } from '../utils/staff-auth';

/// Edita /config/club (solo admin). Body parcial en camelCase (ClubConfig).
export default defineEventHandler(async (event): Promise<ClubConfig> => {
  const staff = await requireStaff(event);
  requireAdmin(staff);
  const body = (await readBody<Record<string, any>>(event)) ?? {};
  const bad = (m: string) => createError({ statusCode: 400, statusMessage: m });
  const update: Record<string, unknown> = {};

  if ('slotMinutes' in body) {
    const n = Number(body.slotMinutes);
    if (clampSlotMinutes(n, -1) !== Math.round(n)) throw bad('Duración de slot inválida (15–240 min)');
    update.slot_minutes = Math.round(n);
  }
  const ranged = (key: string, col: string, min: number, max: number) => {
    if (!(key in body)) return;
    const n = Number(body[key]);
    if (!Number.isFinite(n) || n < min || n > max) throw bad(`${key} inválido`);
    update[col] = n;
  };
  ranged('cancellationHours', 'cancellation_hours', 0, 168);
  ranged('bookingWindowDays', 'booking_window_days', 1, 60);
  ranged('depositPercent', 'deposit_percent', 0, 100);
  ranged('holdMinutes', 'hold_minutes', 1, 60);

  if (body.openHours && typeof body.openHours === 'object') {
    for (const key of DAY_KEYS) {
      if (!(key in body.openHours)) continue;
      const h = body.openHours[key];
      if (h === null) {
        update[`open_hours.${key}`] = null;
        continue;
      }
      if (!TIME_RE.test(h?.open ?? '') || !TIME_RE.test(h?.close ?? '') || toMinutes(h.close) <= toMinutes(h.open)) {
        throw bad(`Horario inválido (${key})`);
      }
      update[`open_hours.${key}`] = { open: h.open, close: h.close };
    }
  }

  if (Object.keys(update).length > 0) {
    /// set+merge no interpreta rutas con punto; update sí, pero exige que el doc exista.
    const ref = db().collection('config').doc('club');
    if (!(await ref.get()).exists) await ref.set({});
    await ref.update(update);
  }
  return getClubConfig();
});
