import { db } from '../../utils/db';
import { requireStaff } from '../../utils/staff-auth';

export default defineEventHandler(async (event) => {
  const staff = await requireStaff(event);
  let query = db()
    .collection('courtClips')
    .orderBy('created_at', 'desc')
    .limit(15) as FirebaseFirestore.Query;

  if (staff.role !== 'ADMIN' && staff.branchId) {
    query = db()
      .collection('courtClips')
      .where('branch_id', '==', staff.branchId)
      .orderBy('created_at', 'desc')
      .limit(15);
  }

  const snap = await query.get();
  return snap.docs.map((doc) => {
    const d = doc.data();
    return {
      id: doc.id,
      cameraId: String(d.camera_id ?? ''),
      cameraName: String(d.camera_name ?? ''),
      courtId: (d.court_id as string | null) ?? null,
      branchId: String(d.branch_id ?? ''),
      durationSec: Number(d.duration_sec ?? 30),
      status: String(d.status ?? 'demo'),
      clipUrl: String(d.clip_url ?? ''),
      createdAt: d.created_at?.toMillis?.() ?? Date.now(),
    };
  });
});
