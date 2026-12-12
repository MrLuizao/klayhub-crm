import { getClubConfig, type ClubConfig } from '../utils/courts';
import { requireStaff, requireUser } from '../utils/staff-auth';

/// Configuración del club (horarios, slot, anticipo, cancelación).
/// Lectura: cualquier usuario autenticado; edición: PUT /api/club (admin).
export default defineEventHandler(async (event): Promise<ClubConfig> => {
  if (getQuery(event).staff === '1') await requireStaff(event);
  else await requireUser(event);
  return getClubConfig();
});
