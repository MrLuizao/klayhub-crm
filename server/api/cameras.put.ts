import { FieldValue } from 'firebase-admin/firestore';
import { db } from '../utils/db';
import { requireStaff } from '../utils/staff-auth';

export default defineEventHandler(async (event) => {
  const staff = await requireStaff(event);
  if (staff.role !== 'ADMIN' && staff.role !== 'MANAGER') {
    throw createError({ statusCode: 403, message: 'Requiere rol Admin o Gerente' });
  }

  const body = await readBody<{
    id?: string;
    name?: string;
    courtId?: string | null;
    branchId?: string;
    streamUrl?: string;
    streamType?: 'demo' | 'iframe' | 'hls' | 'mjpeg' | 'mp4';
    clipEndpoint?: string;
    active?: boolean;
  }>(event);

  const id = String(body.id ?? '').trim();
  const name = String(body.name ?? '').trim();
  if (!id || !name) {
    throw createError({ statusCode: 400, message: 'id y name son requeridos' });
  }

  const streamType = ['iframe', 'hls', 'mjpeg', 'mp4'].includes(String(body.streamType))
    ? body.streamType
    : 'demo';

  await db()
    .collection('cameras')
    .doc(id)
    .set(
      {
        name,
        court_id: body.courtId ?? null,
        branch_id: String(body.branchId ?? staff.branchId ?? 'metepec'),
        stream_url: String(body.streamUrl ?? '').trim(),
        stream_type: streamType,
        clip_endpoint: String(body.clipEndpoint ?? '').trim(),
        active: body.active !== false,
        updated_at: FieldValue.serverTimestamp(),
      },
      { merge: true },
    );

  return { ok: true, id };
});
