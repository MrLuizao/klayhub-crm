import { FieldValue, Timestamp } from 'firebase-admin/firestore';

import type { CheckInResult } from '#shared/types';

import { closeExpiry } from '../utils/checkin-shared';
import { getClubConfig, slotStartMs, todayCdmx } from '../utils/courts';
import { db, toCheckIn } from '../utils/db';
import { recordVisitAndReward } from '../utils/loyalty';
import { verifyBookingQrToken, verifyQrToken } from '../utils/qr';
import { requireBranchScope, requireStaff } from '../utils/staff-auth';

interface MemberData {
  name?: string;
  photo_url?: string;
  avatar?: string | null;
  member_number?: string;
  membership_status?: string;
  membership_plan_id?: string;
  membership_until?: Timestamp | null;
  active_checkin_id?: string | null;
  last_retention_intervention?: {
    at?: string;
    returned_at?: string | null;
  } | null;
}

/// TTL compartido con el check-in de partners → `closeExpiry` en
/// server/utils/checkin-shared.ts.

export default defineEventHandler(async (event): Promise<CheckInResult> => {
  const staff = await requireStaff(event);
  const body = await readBody<{
    userId?: string;
    memberNumber?: string;
    bookingId?: string;
    folio?: string;
    branchId?: string;
    issuedAt?: number;
    signature?: string;
    method?: 'qr' | 'usb' | 'manual' | 'booking_qr';
  }>(event);

  const branchId = body?.branchId ?? staff.branchId ?? '';
  requireBranchScope(staff, branchId);

  const clubCfg = await getClubConfig();
  const mode = clubCfg.checkinMode ?? 'bookings';
  const isBookingScan =
    body?.method === 'booking_qr' ||
    (typeof body?.folio === 'string' && body.folio.trim().toUpperCase().startsWith('P30-'));

  if (isBookingScan) {
    if (mode === 'members') {
      return { granted: false, reason: 'BOOKING_CHECKIN_DISABLED' };
    }

    const folio = String(body?.folio ?? '').trim().toUpperCase();
    const bookingId = String(body?.bookingId ?? '').trim();
    if (bookingId && body?.signature && !verifyBookingQrToken(bookingId, folio, body.signature)) {
      return { granted: false, reason: 'QR_INVALID' };
    }

    let bookingSnap = bookingId
      ? await db().collection('bookings').doc(bookingId).get()
      : null;
    if ((!bookingSnap || !bookingSnap.exists) && folio) {
      const q = await db()
        .collection('bookings')
        .where('folio', '==', folio)
        .limit(1)
        .get();
      if (!q.empty) bookingSnap = q.docs[0]!;
    }
    if (!bookingSnap || !bookingSnap.exists) {
      return { granted: false, reason: 'BOOKING_NOT_FOUND' };
    }

    const b = bookingSnap.data()!;
    if (b.status !== 'confirmed') {
      return { granted: false, reason: 'BOOKING_NOT_CONFIRMED' };
    }
    const today = todayCdmx().date;
    if (String(b.slot_date ?? '') !== today) {
      return {
        granted: false,
        reason: 'BOOKING_WRONG_DATE',
        message: `Reserva para el ${String(b.slot_date ?? '')} (hoy es ${today}).`,
      };
    }
    if (b.checked_in_at) {
      return { granted: false, reason: 'BOOKING_ALREADY_CHECKED_IN' };
    }

    await bookingSnap.ref.update({
      checked_in_at: FieldValue.serverTimestamp(),
      checked_in_by_uid: staff.uid,
    });

    const balance = Number(b.balance_mxn ?? b.balance ?? 0);
    return {
      granted: true,
      member: {
        id: bookingSnap.id,
        branchId: String(b.branch_id ?? branchId),
        name: String(b.guest_name ?? b.member_name ?? folio),
        photoUrl: '',
        avatar: null,
        membershipStatus: 'ACTIVE',
        membershipPlanId: '',
        memberNumber: folio || bookingSnap.id,
        membershipUntil: null,
        membershipType: `${String(b.court_name ?? 'Cancha')} · ${String(b.slot_time ?? '')}`,
      },
      message:
        balance > 0
          ? `Acceso confirmado · Saldo pendiente en recepción: $${balance.toLocaleString('es-MX')} MXN`
          : 'Acceso confirmado',
    };
  }

  if (mode === 'bookings') {
    return { granted: false, reason: 'MEMBER_CHECKIN_DISABLED' };
  }

  const branchSnap = await db().collection('branches').doc(branchId).get();
  if (!branchSnap.exists) {
    throw createError({ statusCode: 404, statusMessage: 'Sucursal no encontrada' });
  }
  const branch = branchSnap.data() ?? {};

  /// Socio por uid o por member_number (lector USB).
  let memberSnap = null as FirebaseFirestore.DocumentSnapshot | null;
  if (body?.userId) {
    const s = await db().collection('users').doc(body.userId).get();
    if (s.exists) memberSnap = s;
  }
  if (!memberSnap && body?.memberNumber) {
    const q = await db()
      .collection('users')
      .where('member_number', '==', body.memberNumber)
      .limit(1)
      .get();
    if (!q.empty) memberSnap = q.docs[0]!;
  }
  if (!memberSnap) {
    return { granted: false, reason: 'MEMBER_NOT_FOUND' };
  }

  const member = (memberSnap.data() ?? {}) as MemberData;
  /// El plan antiguo solo se conserva como dato histórico del cliente.
  const planSnap = member.membership_plan_id
    ? await db().collection('plans').doc(member.membership_plan_id).get()
    : null;
  const plan = planSnap?.data() ?? {};
  const planName = (plan.name as string | undefined) ?? '';
  const memberView = {
    id: memberSnap.id,
    branchId: (memberSnap.get('branch_id') as string) ?? '',
    name: member.name ?? '',
    photoUrl: member.photo_url ?? '',
    avatar: member.avatar ?? null,
    membershipStatus:
      member.membership_status === 'EXPIRED'
        ? ('EXPIRED' as const)
        : ('ACTIVE' as const),
    membershipPlanId: member.membership_plan_id ?? '',
    memberNumber: member.member_number ?? '',
    membershipUntil: member.membership_until?.toMillis() ?? null,
    membershipType: planName,
  };

  if (body?.signature) {
    const issuedAt = Number(body.issuedAt ?? 0);
    if (
      !Number.isFinite(issuedAt) ||
      !verifyQrToken(memberSnap.id, issuedAt, body.signature)
    ) {
      return { granted: false, reason: 'QR_INVALID', member: memberView };
    }
  }

  const writeRecord = (
    granted: boolean,
    reason: string | null,
    alert: string | null,
    expires: Timestamp | null,
  ) =>
    db().collection('checkins').add({
      user_id: memberSnap.id,
      branch_id: branchId,
      member_name: member.name ?? '',
      membership_type: planName,
      membership_plan_id: member.membership_plan_id ?? '',
      method: body?.method ?? 'qr',
      granted,
      reason,
      membership_alert: alert,
      check_in_at: FieldValue.serverTimestamp(),
      checked_out: false,
      checked_out_at: null,
      expires_at: expires,
    });

  // En pádel el acceso lo concede una reserva pagada de esta sede, desde
  // 60 minutos antes del inicio hasta el final del slot (hora CDMX).
  const authUid = String(memberSnap.get('auth_uid') || memberSnap.id);
  const today = todayCdmx().date;
  const reservations = await db().collection('bookings')
    .where('auth_uid', '==', authUid)
    .where('slot_date', '==', today)
    .get();
  const now = Date.now();
  const activeBooking = reservations.docs.find((doc) => {
    const booking = doc.data();
    if (booking.status !== 'confirmed' || booking.branch_id !== branchId) return false;
    const start = slotStartMs(today, String(booking.slot_time ?? ''));
    const duration = Number(booking.duration_minutes);
    return Number.isFinite(start) && Number.isFinite(duration) && duration > 0
      && now >= start - 60 * 60_000 && now < start + duration * 60_000;
  });
  if (!activeBooking) {
    await writeRecord(false, 'NO_ACTIVE_BOOKING', 'RED', null);
    return {
      granted: false,
      alert: 'RED',
      reason: 'NO_ACTIVE_BOOKING',
      message: 'No hay una reserva confirmada vigente en esta sede',
      member: memberView,
    };
  }

  const recordRef = db().collection('checkins').doc();
  const userUpdatePayload: Record<string, unknown> = {
    last_checkin_at: FieldValue.serverTimestamp(),
    active_checkin_id: recordRef.id,
    active_checkin_branch: branchId,
  };

  /// Si el socio tenía una intervención de retención reciente (<30d) sin retorno,
  /// registrar que regresó al gimnasio.
  const intervention = member.last_retention_intervention as
    | { at?: string; returned_at?: string | null }
    | undefined;
  if (intervention?.at && !intervention.returned_at) {
    const intervenedMs = Date.parse(intervention.at);
    if (Number.isFinite(intervenedMs) && Date.now() - intervenedMs <= 30 * 86_400_000) {
      userUpdatePayload['last_retention_intervention.returned_at'] = new Date().toISOString();
    }
  }

  // Lecturas y escritura en la misma transacción: dos escaneos simultáneos
  // no pueden duplicar el ingreso ni superar el aforo.
  const denial = await db().runTransaction(async (tx) => {
    const [liveBranch, liveMember, liveBooking] = await Promise.all([
      tx.get(branchSnap.ref),
      tx.get(memberSnap.ref),
      tx.get(activeBooking.ref),
    ]);
    if (liveBooking.get('status') !== 'confirmed') return 'NO_ACTIVE_BOOKING';
    if (liveMember.get('active_checkin_id')) return 'ALREADY_CHECKED_IN';
    if (liveBranch.get('status') !== 'OPEN') return 'BRANCH_CLOSED';
    const max = Number(liveBranch.get('max_capacity') ?? 0);
    if (max > 0 && Number(liveBranch.get('current_capacity') ?? 0) >= max) {
      return 'BRANCH_FULL';
    }
    tx.set(recordRef, {
      user_id: memberSnap.id,
      branch_id: branchId,
      member_name: member.name ?? '',
      membership_type: planName,
      membership_plan_id: member.membership_plan_id ?? '',
      method: body?.method ?? 'qr',
      granted: true,
      reason: null,
      membership_alert: 'GREEN',
      check_in_at: FieldValue.serverTimestamp(),
      checked_out: false,
      checked_out_at: null,
      expires_at: closeExpiry(Number(liveBranch.get('close_minutes') ?? 1320)),
    });
    tx.update(memberSnap.ref, userUpdatePayload);
    tx.update(branchSnap.ref, { current_capacity: FieldValue.increment(1) });
    return null;
  });
  if (denial) {
    await writeRecord(false, denial, denial === 'ALREADY_CHECKED_IN' ? 'YELLOW' : 'RED', null);
    return {
      granted: false,
      alert: denial === 'ALREADY_CHECKED_IN' ? 'YELLOW' : 'RED',
      reason: denial,
      member: memberView,
    };
  }

  /// Lealtad: visita del día + premio por meta semanal. Si falla no debe
  /// tumbar la respuesta del check-in (la entrada ya quedó registrada).
  try {
    await recordVisitAndReward(memberSnap.id, branchId, recordRef.id);
  } catch (err) {
    console.error('[loyalty] recordVisitAndReward falló:', err);
  }

  return {
    granted: true,
    alert: 'GREEN',
    message: '',
    member: memberView,
    record: toCheckIn(await recordRef.get()),
  };
});
