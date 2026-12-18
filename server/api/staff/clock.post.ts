import { createHash } from 'node:crypto';
import { FieldValue } from 'firebase-admin/firestore';
import { db } from '../../utils/db';
import { requireStaff } from '../../utils/staff-auth';

function hashPin(pin: string): string {
  return createHash('sha256').update(`klayhub-pin:${pin}`).digest('hex');
}

function haversineMeters(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number,
): number {
  const R = 6371000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return Math.round(2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
}

export default defineEventHandler(async (event) => {
  const staff = await requireStaff(event);
  const body = await readBody<{
    personId?: string;
    personName?: string;
    roleLabel?: string;
    kind?: 'staff' | 'trainer';
    action?: 'in' | 'out';
    branchId?: string;
    pin?: string;
    notes?: string;
    lat?: number | null;
    lng?: number | null;
  }>(event);

  const personId = String(body.personId ?? '').trim() || staff.uid;
  const personName = String(body.personName ?? '').trim() || staff.email || 'Staff';
  const kind = body.kind === 'trainer' ? 'trainer' : 'staff';
  const action = body.action === 'out' ? 'out' : 'in';
  const branchId = String(body.branchId ?? staff.branchId ?? 'metepec');
  const pin = String(body.pin ?? '').trim();

  // 1. Validación de PIN personal (obligatorio cuando el usuario checa su propio turno)
  if (personId === staff.uid) {
    if (staff.role === 'ADMIN') {
      throw createError({
        statusCode: 403,
        message: 'El administrador global no registra checadas de turno',
      });
    }
    if (!/^\d{4,6}$/.test(pin)) {
      throw createError({
        statusCode: 400,
        message: 'Ingresa un PIN numérico de 4 a 6 dígitos',
      });
    }
    const staffRef = db().collection('staff').doc(staff.uid);
    const staffSnap = await staffRef.get();
    const storedHash = staffSnap.data()?.clock_pin as string | undefined;
    const incomingHash = hashPin(pin);

    if (!storedHash) {
      // Primera checada: registra su PIN personal
      await staffRef.set({ clock_pin: incomingHash }, { merge: true });
    } else if (storedHash !== incomingHash) {
      throw createError({
        statusCode: 403,
        message: 'PIN incorrecto — checada rechazada',
      });
    }
  }

  // 2. Coherencia de secuencia: no permitir 2 entradas o 2 salidas seguidas
  const recentSnap = await db()
    .collection('staffAttendance')
    .orderBy('created_at', 'desc')
    .limit(40)
    .get();

  const lastMine = recentSnap.docs.find(
    (d) => String(d.data().person_id ?? '') === personId,
  );
  const lastAction = lastMine?.data()?.action as 'in' | 'out' | undefined;

  if (lastAction === action) {
    throw createError({
      statusCode: 409,
      message:
        action === 'in'
          ? 'Ya tienes una entrada abierta sin salida previa'
          : 'No tienes una entrada activa para registrar salida',
    });
  }

  // Si es salida, calcular duración del turno en minutos
  let durationMinutes: number | null = null;
  if (action === 'out' && lastMine) {
    const inMs = lastMine.data().created_at?.toMillis?.() ?? null;
    if (inMs) {
      durationMinutes = Math.max(1, Math.round((Date.now() - inMs) / 60_000));
    }
  }

  // 3. Validación de geocerca contra la sede (300 m)
  let geoStatus: 'in_branch' | 'out_of_range' | 'no_gps' = 'no_gps';
  let distanceMeters: number | null = null;
  if (typeof body.lat === 'number' && typeof body.lng === 'number') {
    const branchSnap = await db().collection('branches').doc(branchId).get();
    const bLat = Number(branchSnap.data()?.lat);
    const bLng = Number(branchSnap.data()?.lng);
    if (Number.isFinite(bLat) && Number.isFinite(bLng)) {
      distanceMeters = haversineMeters(body.lat, body.lng, bLat, bLng);
      geoStatus = distanceMeters <= 300 ? 'in_branch' : 'out_of_range';
    }
  }

  // Si es entrenador, sincroniza is_on_duty para que la app móvil se actualice
  if (kind === 'trainer') {
    const trainerRef = db().collection('trainers').doc(personId);
    const snap = await trainerRef.get();
    if (snap.exists) {
      await trainerRef.update({ is_on_duty: action === 'in' });
    }
  }

  const forwarded = getHeader(event, 'x-forwarded-for') ?? '';
  const ip = forwarded.split(',')[0]?.trim() || event.node.req.socket.remoteAddress || '';

  const logRef = await db().collection('staffAttendance').add({
    person_id: personId,
    person_name: personName,
    role_label: String(body.roleLabel ?? (kind === 'trainer' ? 'Coach' : 'Staff')),
    kind,
    action,
    branch_id: branchId,
    notes: String(body.notes ?? '').trim(),
    geo_status: geoStatus,
    distance_meters: distanceMeters,
    duration_minutes: durationMinutes,
    ip,
    recorded_by: staff.uid,
    created_at: FieldValue.serverTimestamp(),
  });

  return {
    ok: true,
    id: logRef.id,
    action,
    kind,
    geoStatus,
    distanceMeters,
    durationMinutes,
  };
});
