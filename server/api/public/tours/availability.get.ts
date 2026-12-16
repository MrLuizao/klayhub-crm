import { dayKeyOf, todayCdmx } from '../../../utils/courts';
import { db } from '../../../utils/db';

const MONTH_RE = /^\d{4}-\d{2}$/;
const MAX_PER_DAY = { weekday: 6, saturday: 4, sunday: 0 };

export default defineEventHandler(async (event) => {
  const month = String(getQuery(event).month ?? '');
  if (!MONTH_RE.test(month)) {
    throw createError({ statusCode: 400, statusMessage: 'Mes inválido (YYYY-MM)' });
  }

  const snap = await db()
    .collection('tours')
    .where('preferred_date', '>=', `${month}-01`)
    .where('preferred_date', '<=', `${month}-31`)
    .get();

  const counts: Record<string, number> = {};
  for (const doc of snap.docs) {
    const d = String(doc.data().preferred_date ?? '');
    if (d) counts[d] = (counts[d] ?? 0) + 1;
  }

  const fullDates: string[] = [];
  for (const [dateKey, count] of Object.entries(counts)) {
    const day = dayKeyOf(dateKey);
    const limit = day === 'sun' ? MAX_PER_DAY.sunday : day === 'sat' ? MAX_PER_DAY.saturday : MAX_PER_DAY.weekday;
    if (count >= limit) fullDates.push(dateKey);
  }

  return {
    month,
    today: todayCdmx().date,
    maxPerDay: MAX_PER_DAY,
    counts,
    fullDates,
  };
});
