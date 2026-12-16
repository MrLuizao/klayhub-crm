import { db } from '../../utils/db';
import { toCourt } from '../../utils/courts';
import { courtToPublicSpace, type PublicSpace } from '../../utils/public-book';

export default defineEventHandler(async (): Promise<PublicSpace[]> => {
  const snap = await db().collection('courts').get();
  return snap.docs
    .map(toCourt)
    .filter((c) => c.active)
    .sort((a, b) => a.name.localeCompare(b.name, 'es', { numeric: true }))
    .map((c, idx) => courtToPublicSpace(c, idx));
});
