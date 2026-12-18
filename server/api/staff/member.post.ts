import { FieldValue } from 'firebase-admin/firestore';
import { db } from '../../utils/db';
import { requireStaff } from '../../utils/staff-auth';

export default defineEventHandler(async (event) => {
  const staff = await requireStaff(event);
  if (staff.role !== 'ADMIN' && staff.role !== 'MANAGER') {
    throw createError({ statusCode: 403, message: 'Requiere rol Admin o Gerente' });
  }

  const body = await readBody<{
    name?: string;
    roleLabel?: string;
    area?: string;
    branchId?: string;
  }>(event);

  const name = String(body.name ?? '').trim();
  const roleLabel = String(body.roleLabel ?? '').trim() || 'Recepción';
  const area = String(body.area ?? '').trim() || 'Operación';
  const branchId = String(body.branchId ?? staff.branchId ?? 'metepec');

  if (!name) {
    throw createError({ statusCode: 400, message: 'Nombre requerido' });
  }

  const ref = await db().collection('staffDirectory').add({
    name,
    role_label: roleLabel,
    area,
    branch_id: branchId,
    active: true,
    created_by: staff.uid,
    created_at: FieldValue.serverTimestamp(),
  });

  return {
    id: ref.id,
    name,
    roleLabel,
    area,
    branchId,
    kind: 'staff' as const,
    active: true,
  };
});
