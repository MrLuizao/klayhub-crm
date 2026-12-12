import {
  clampSlotMinutes,
  DATE_RE,
  TIME_RE,
  toMinutes,
  type CourtBlock,
} from './courts';

/// Valida/normaliza el body de crear/editar cancha → campos Firestore.
/// Solo incluye las llaves presentes en el body (sirve para PUT parcial).
export function parseCourtInput(
  body: Record<string, unknown>,
  { partial }: { partial: boolean },
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  const bad = (message: string) => createError({ statusCode: 400, statusMessage: message });

  if (!partial || 'name' in body) {
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    if (name.length < 2) throw bad('Nombre de la cancha obligatorio');
    out.name = name;
  }
  if (!partial || 'pricePerHour' in body) {
    const p = Number(body.pricePerHour);
    if (!Number.isFinite(p) || p < 0) throw bad('Precio por hora inválido');
    out.price_per_hour = Math.round(p * 100) / 100;
  }
  if ('type' in body) out.type = body.type === 'outdoor' ? 'outdoor' : 'indoor';
  else if (!partial) out.type = 'indoor';
  if ('surface' in body) out.surface = String(body.surface ?? '').trim();
  if ('description' in body) out.description = String(body.description ?? '').trim();
  if ('photoUrl' in body) out.photo_url = String(body.photoUrl ?? '').trim();
  if ('active' in body) out.active = body.active !== false;
  else if (!partial) out.active = true;
  if ('capacity' in body || !partial) {
    const c = Number(body.capacity ?? 4);
    out.capacity = Number.isFinite(c) && c >= 1 && c <= 10 ? Math.round(c) : 4;
  }
  if ('slotMinutes' in body) {
    out.slot_minutes =
      body.slotMinutes === null ? null : clampSlotMinutes(body.slotMinutes, 60);
  }
  if ('blocks' in body) {
    if (!Array.isArray(body.blocks)) throw bad('blocks inválido');
    const blocks: CourtBlock[] = [];
    for (const raw of body.blocks as Record<string, unknown>[]) {
      const date = String(raw?.date ?? '');
      const from = String(raw?.from ?? '');
      const to = String(raw?.to ?? '');
      if (
        !DATE_RE.test(date) ||
        !TIME_RE.test(from) ||
        !TIME_RE.test(to) ||
        toMinutes(to) <= toMinutes(from)
      ) {
        throw bad('Bloqueo inválido (fecha/horas)');
      }
      blocks.push({ date, from, to, reason: String(raw?.reason ?? '').slice(0, 120) });
    }
    out.blocks = blocks;
  }
  return out;
}
