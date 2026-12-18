import { db } from '../../utils/db';
import { requireStaff } from '../../utils/staff-auth';

export interface StaffDirectoryPerson {
  id: string;
  name: string;
  roleLabel: string;
  area: string;
  branchId: string;
  kind: 'staff';
  active: boolean;
}

export interface StaffAttendanceLog {
  id: string;
  personId: string;
  personName: string;
  roleLabel: string;
  kind: 'staff' | 'trainer';
  action: 'in' | 'out';
  branchId: string;
  notes: string;
  geoStatus: 'in_branch' | 'out_of_range' | 'no_gps';
  distanceMeters: number | null;
  durationMinutes: number | null;
  createdAt: number;
}

export default defineEventHandler(async (event) => {
  const staff = await requireStaff(event);

  const [staffSnap, dirSnap, logsSnap] = await Promise.all([
    db().collection('staff').get(),
    db().collection('staffDirectory').get(),
    db().collection('staffAttendance').orderBy('created_at', 'desc').limit(40).get(),
  ]);

  const roleLabels: Record<string, string> = {
    ADMIN: 'Administrador',
    MANAGER: 'Gerente',
    RECEPTIONIST: 'Recepción',
  };

  const peopleMap = new Map<string, StaffDirectoryPerson>();

  for (const doc of staffSnap.docs) {
    const d = doc.data();
    if (d.active === false) continue;
    const branchId = String(d.branch_id ?? 'metepec');
    if (staff.role !== 'ADMIN' && staff.branchId && branchId !== staff.branchId) {
      continue;
    }
    const role = String(d.role ?? 'RECEPTIONIST');
    if (role === 'ADMIN') continue;
    peopleMap.set(doc.id, {
      id: doc.id,
      name: String(d.name ?? d.email ?? roleLabels[role] ?? 'Staff'),
      roleLabel: roleLabels[role] ?? role,
      area: String(d.area ?? 'Operación'),
      branchId,
      kind: 'staff',
      active: true,
    });
  }

  for (const doc of dirSnap.docs) {
    const d = doc.data();
    if (d.active === false) continue;
    const branchId = String(d.branch_id ?? 'metepec');
    if (staff.role !== 'ADMIN' && staff.branchId && branchId !== staff.branchId) {
      continue;
    }
    peopleMap.set(doc.id, {
      id: doc.id,
      name: String(d.name ?? 'Personal'),
      roleLabel: String(d.role_label ?? 'Operación'),
      area: String(d.area ?? 'Club'),
      branchId,
      kind: 'staff',
      active: true,
    });
  }

  const logs: StaffAttendanceLog[] = logsSnap.docs
    .map((doc) => {
      const d = doc.data();
      return {
        id: doc.id,
        personId: String(d.person_id ?? ''),
        personName: String(d.person_name ?? ''),
        roleLabel: String(d.role_label ?? ''),
        kind: (d.kind === 'trainer' ? 'trainer' : 'staff') as 'staff' | 'trainer',
        action: (d.action === 'out' ? 'out' : 'in') as 'in' | 'out',
        branchId: String(d.branch_id ?? 'metepec'),
        notes: String(d.notes ?? ''),
        geoStatus: (d.geo_status ?? 'no_gps') as 'in_branch' | 'out_of_range' | 'no_gps',
        distanceMeters: typeof d.distance_meters === 'number' ? d.distance_meters : null,
        durationMinutes: typeof d.duration_minutes === 'number' ? d.duration_minutes : null,
        createdAt: d.created_at?.toMillis?.() ?? Date.now(),
      };
    })
    .filter((l) => staff.role === 'ADMIN' || !staff.branchId || l.branchId === staff.branchId);

  return {
    staffMembers: Array.from(peopleMap.values()).sort((a, b) =>
      a.name.localeCompare(b.name, 'es'),
    ),
    logs,
  };
});
