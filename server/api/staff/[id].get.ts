import { db } from '../../utils/db';
import { requireStaff } from '../../utils/staff-auth';

export default defineEventHandler(async (event) => {
  await requireStaff(event);
  const id = getRouterParam(event, 'id') ?? '';
  if (!id) {
    throw createError({ statusCode: 400, message: 'id requerido' });
  }

  const roleLabels: Record<string, string> = {
    ADMIN: 'Administrador',
    MANAGER: 'Gerente',
    RECEPTIONIST: 'Recepción',
  };

  const dirSnap = await db().collection('staffDirectory').doc(id).get();
  if (dirSnap.exists) {
    const d = dirSnap.data() ?? {};
    return {
      id: dirSnap.id,
      name: String(d.name ?? 'Personal'),
      roleLabel: String(d.role_label ?? 'Operación'),
      area: String(d.area ?? 'Club'),
      branchId: String(d.branch_id ?? 'metepec'),
      active: d.active !== false,
      kind: 'staff' as const,
    };
  }

  const staffSnap = await db().collection('staff').doc(id).get();
  if (staffSnap.exists) {
    const d = staffSnap.data() ?? {};
    const role = String(d.role ?? 'RECEPTIONIST');
    return {
      id: staffSnap.id,
      name: String(d.name ?? d.email ?? roleLabels[role] ?? 'Staff'),
      roleLabel: roleLabels[role] ?? role,
      area: String(d.area ?? 'Operación'),
      branchId: String(d.branch_id ?? 'metepec'),
      active: d.active !== false,
      kind: 'staff' as const,
    };
  }

  throw createError({ statusCode: 404, message: 'Integrante no encontrado' });
});
