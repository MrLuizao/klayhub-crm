import { FieldValue } from 'firebase-admin/firestore';
import { db } from '../../utils/db';
import { requireStaff } from '../../utils/staff-auth';

export default defineEventHandler(async (event) => {
  const staff = await requireStaff(event);
  const body = await readBody<{
    cameraId?: string;
    cameraName?: string;
    courtId?: string | null;
    branchId?: string;
    durationSec?: number;
  }>(event);

  const cameraId = String(body.cameraId ?? '').trim();
  if (!cameraId) {
    throw createError({ statusCode: 400, message: 'cameraId es requerido' });
  }

  const durationSec = Math.min(60, Math.max(10, Number(body.durationSec ?? 30)));
  const camDoc = await db().collection('cameras').doc(cameraId).get();
  const camData = camDoc.exists ? camDoc.data() : undefined;
  const clipEndpoint = String(camData?.clip_endpoint ?? '').trim();
  const streamUrl = String(camData?.stream_url ?? '').trim();

  let status: 'ready' | 'queued' | 'demo' = streamUrl ? 'ready' : 'demo';
  let clipUrl = '';

  if (clipEndpoint) {
    try {
      const res = await $fetch<{ url?: string; status?: string }>(clipEndpoint, {
        method: 'POST',
        body: { cameraId, durationSec },
      });
      clipUrl = String(res?.url ?? '');
      status = res?.status === 'queued' ? 'queued' : 'ready';
    } catch {
      status = 'queued';
    }
  }

  const clipRef = await db().collection('courtClips').add({
    camera_id: cameraId,
    camera_name: String(body.cameraName ?? camData?.name ?? cameraId),
    court_id: body.courtId ?? camData?.court_id ?? null,
    branch_id: String(body.branchId ?? camData?.branch_id ?? staff.branchId ?? 'metepec'),
    duration_sec: durationSec,
    status,
    clip_url: clipUrl,
    requested_by: staff.uid,
    created_at: FieldValue.serverTimestamp(),
  });

  return {
    ok: true,
    id: clipRef.id,
    status,
    durationSec,
    clipUrl,
  };
});
