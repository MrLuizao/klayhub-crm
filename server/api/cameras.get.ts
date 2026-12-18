import { db } from '../utils/db';
import { toCourt } from '../utils/courts';
import { requireStaff } from '../utils/staff-auth';

export interface CameraConfig {
  id: string;
  name: string;
  courtId: string | null;
  branchId: string;
  streamUrl: string;
  streamType: 'demo' | 'iframe' | 'hls' | 'mjpeg' | 'mp4';
  clipEndpoint: string;
  active: boolean;
}

export default defineEventHandler(async (event): Promise<CameraConfig[]> => {
  const staff = await requireStaff(event);

  let camQuery = db().collection('cameras') as FirebaseFirestore.Query;
  if (staff.role !== 'ADMIN' && staff.branchId) {
    camQuery = camQuery.where('branch_id', '==', staff.branchId);
  }
  const snap = await camQuery.get();

  if (!snap.empty) {
    return snap.docs
      .map((doc) => {
        const d = doc.data();
        return {
          id: doc.id,
          name: String(d.name ?? doc.id),
          courtId: (d.court_id as string | null) ?? null,
          branchId: String(d.branch_id ?? 'metepec'),
          streamUrl: String(d.stream_url ?? ''),
          streamType: (['iframe', 'hls', 'mjpeg', 'mp4'].includes(String(d.stream_type))
            ? d.stream_type
            : 'demo') as CameraConfig['streamType'],
          clipEndpoint: String(d.clip_endpoint ?? ''),
          active: d.active !== false,
        };
      })
      .sort((a, b) => a.name.localeCompare(b.name, 'es', { numeric: true }));
  }

  // Fallback inicial en modo demo basado en las canchas activas del club
  const courtsSnap = await db().collection('courts').get();
  const courts = courtsSnap.docs
    .map(toCourt)
    .filter((c) => c.active && (staff.role === 'ADMIN' || !staff.branchId || c.branchId === staff.branchId))
    .sort((a, b) => a.name.localeCompare(b.name, 'es', { numeric: true }));

  const demoList: CameraConfig[] = courts.map((c, idx) => ({
    id: `cam-${c.id}`,
    name: c.name,
    courtId: c.id,
    branchId: c.branchId,
    streamUrl: `/demo-cams/cam-${(idx % 3) + 1}.mp4`,
    streamType: 'demo',
    clipEndpoint: '',
    active: true,
  }));

  demoList.push({
    id: 'cam-recepcion',
    name: 'Recepción y Acceso',
    courtId: null,
    branchId: staff.branchId ?? courts[0]?.branchId ?? 'metepec',
    streamUrl: '/demo-cams/cam-4.mp4',
    streamType: 'demo',
    clipEndpoint: '',
    active: true,
  });

  return demoList;
});
