#!/usr/bin/env node
/// Siembra datos realistas de simulación (últimos 12 días + hoy + próximos 2 días)
/// para Punto 30 · Metepec en Firestore de forma idempotente (IDs sim-*).
/// Uso: node scripts/seed-simulation.mjs
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { cert, initializeApp } from 'firebase-admin/app';
import { Timestamp, getFirestore } from 'firebase-admin/firestore';

const __dirname = dirname(fileURLToPath(import.meta.url));
const saPath = resolve(__dirname, '../service-account.json');
const sa = JSON.parse(readFileSync(saPath, 'utf8'));

const db = getFirestore(initializeApp({ credential: cert(sa) }));
const BRANCH_ID = 'metepec';
const TZ = 'America/Mexico_City';

function dayDate(offsetDays = 0, hour = 10, minute = 0) {
  const now = new Date();
  const target = new Date(now.getTime() + offsetDays * 86_400_000);
  const ymd = new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(target);
  const hh = String(hour).padStart(2, '0');
  const mm = String(minute).padStart(2, '0');
  return {
    ymd,
    ts: Timestamp.fromDate(new Date(`${ymd}T${hh}:${mm}:00-06:00`)),
  };
}

const MEMBERS = [
  { id: 'sim-user-01', name: 'Carlos Mendoza', email: 'carlos.mendoza@ejemplo.mx', phone: '7221048821', num: 'P30-0101', planId: 'black', points: 240, goal: 4, avatar: 'bolt' },
  { id: 'sim-user-02', name: 'Ana Sofía Torres', email: 'ana.torres@ejemplo.mx', phone: '7222193340', num: 'P30-0102', planId: 'plus', points: 180, goal: 3, avatar: 'flame' },
  { id: 'sim-user-03', name: 'Diego Navarro', email: 'diego.navarro@ejemplo.mx', phone: '7223401192', num: 'P30-0103', planId: 'black', points: 310, goal: 5, avatar: 'trophy' },
  { id: 'sim-user-04', name: 'Valeria Gómez', email: 'valeria.gomez@ejemplo.mx', phone: '7224115509', num: 'P30-0104', planId: 'base', points: 95, goal: 2, avatar: 'star' },
  { id: 'sim-user-05', name: 'Luis Fernando Ruiz', email: 'luis.ruiz@ejemplo.mx', phone: '7225882014', num: 'P30-0105', planId: 'plus', points: 140, goal: 3, avatar: 'target' },
  { id: 'sim-user-06', name: 'Mariana Paredes', email: 'mariana.paredes@ejemplo.mx', phone: '7226094418', num: 'P30-0106', planId: 'black', points: 275, goal: 4, avatar: 'sparkles' },
  { id: 'sim-user-07', name: 'Jorge Salgado', email: 'jorge.salgado@ejemplo.mx', phone: '7227129903', num: 'P30-0107', planId: 'base', points: 60, goal: 2, avatar: 'shield' },
  { id: 'sim-user-08', name: 'Camila Herrera', email: 'camila.herrera@ejemplo.mx', phone: '7228347710', num: 'P30-0108', planId: 'plus', points: 165, goal: 3, avatar: 'crown' },
];

const COURTS = [
  { id: 'toluca-central', name: 'Cancha Central', price: 450 },
  { id: 'toluca-norte', name: 'Cancha Norte', price: 360 },
  { id: 'toluca-sur', name: 'Cancha Sur', price: 390 },
];

async function run() {
  // 1. Clientes + visitas recientes
  for (let i = 0; i < MEMBERS.length; i++) {
    const m = MEMBERS[i];
    await db.collection('users').doc(m.id).set({
      name: m.name,
      email: m.email,
      phone: m.phone,
      member_number: m.num,
      branch_id: BRANCH_ID,
      membership_status: 'ACTIVE',
      plan_id: m.planId,
      points: m.points,
      weekly_goal: m.goal,
      avatar: m.avatar,
      created_at: dayDate(-30 + i, 9, 0).ts,
    }, { merge: true });

    // 2-3 visitas en los últimos 7 días
    for (const offset of [0, -2, -5]) {
      const { ymd, ts } = dayDate(offset, 18, 0);
      await db.collection('users').doc(m.id).collection('visits').doc(ymd).set({
        branch_id: BRANCH_ID,
        created_at: ts,
      }, { merge: true });
    }
  }

  // 2. Reservas (pasadas, hoy y próximos 2 días)
  const bookingSpecs = [
    { id: 'sim-bk-01', offset: 0, hour: 8, time: '08:00', courtIdx: 0, memberIdx: 0, status: 'confirmed', source: 'app' },
    { id: 'sim-bk-02', offset: 0, hour: 9, time: '09:00', courtIdx: 1, memberIdx: 1, status: 'confirmed', source: 'web' },
    { id: 'sim-bk-03', offset: 0, hour: 18, time: '18:00', courtIdx: 0, memberIdx: 2, status: 'confirmed', source: 'app' },
    { id: 'sim-bk-04', offset: 0, hour: 19, time: '19:00', courtIdx: 2, memberIdx: 3, status: 'pending_payment', source: 'web' },
    { id: 'sim-bk-05', offset: 0, hour: 20, time: '20:00', courtIdx: 1, memberIdx: 4, status: 'confirmed', source: 'reception' },
    { id: 'sim-bk-06', offset: 1, hour: 8, time: '08:00', courtIdx: 0, memberIdx: 5, status: 'confirmed', source: 'app' },
    { id: 'sim-bk-07', offset: 1, hour: 18, time: '18:00', courtIdx: 2, memberIdx: 6, status: 'pending_payment', source: 'web' },
    { id: 'sim-bk-08', offset: 2, hour: 19, time: '19:00', courtIdx: 0, memberIdx: 7, status: 'confirmed', source: 'app' },
    { id: 'sim-bk-09', offset: -1, hour: 18, time: '18:00', courtIdx: 0, memberIdx: 0, status: 'confirmed', source: 'app' },
    { id: 'sim-bk-10', offset: -1, hour: 19, time: '19:00', courtIdx: 1, memberIdx: 1, status: 'confirmed', source: 'web' },
    { id: 'sim-bk-11', offset: -2, hour: 20, time: '20:00', courtIdx: 2, memberIdx: 2, status: 'cancelled', source: 'web' },
    { id: 'sim-bk-12', offset: -3, hour: 9, time: '09:00', courtIdx: 0, memberIdx: 5, status: 'confirmed', source: 'app' },
    { id: 'sim-bk-13', offset: -5, hour: 18, time: '18:00', courtIdx: 1, memberIdx: 3, status: 'confirmed', source: 'reception' },
    { id: 'sim-bk-14', offset: -7, hour: 19, time: '19:00', courtIdx: 2, memberIdx: 4, status: 'confirmed', source: 'app' },
  ];

  for (let i = 0; i < bookingSpecs.length; i++) {
    const s = bookingSpecs[i];
    const court = COURTS[s.courtIdx];
    const member = MEMBERS[s.memberIdx];
    const { ymd, ts } = dayDate(s.offset, s.hour, 0);
    const deposit = Math.round(court.price * 0.5);
    await db.collection('bookings').doc(s.id).set({
      folio: `P30-${String(410 + i).padStart(4, '0')}`,
      court_id: court.id,
      court_name: court.name,
      branch_id: BRANCH_ID,
      slot_date: ymd,
      slot_time: s.time,
      duration_minutes: 60,
      status: s.status,
      payment_status: s.status === 'confirmed' ? 'paid' : s.status === 'cancelled' ? 'refunded' : 'pending',
      source: s.source,
      guest_name: member.name,
      guest_email: member.email,
      guest_phone: member.phone,
      member_name: member.name,
      total_mxn: court.price,
      deposit_mxn: deposit,
      balance_mxn: s.status === 'confirmed' ? 0 : court.price - deposit,
      created_at: ts,
    }, { merge: true });
  }

  // 3. Check-ins de hoy (para actividad en tiempo real, gráfica horaria y reporte check-ins)
  const checkInHours = [
    { h: 7, m: 45, memberIdx: 0, granted: true, method: 'qr' },
    { h: 8, m: 5, memberIdx: 1, granted: true, method: 'qr' },
    { h: 8, m: 55, memberIdx: 2, granted: true, method: 'usb' },
    { h: 9, m: 12, memberIdx: 3, granted: true, method: 'qr' },
    { h: 10, m: 20, memberIdx: 4, granted: true, method: 'manual' },
    { h: 11, m: 10, memberIdx: 5, granted: true, method: 'qr' },
    { h: 17, m: 40, memberIdx: 6, granted: false, method: 'qr', reason: 'NO_ACTIVE_BOOKING' },
    { h: 18, m: 2, memberIdx: 7, granted: true, method: 'qr' },
    { h: 18, m: 15, memberIdx: 0, granted: true, method: 'usb' },
    { h: 19, m: 5, memberIdx: 2, granted: true, method: 'qr' },
  ];

  for (let i = 0; i < checkInHours.length; i++) {
    const c = checkInHours[i];
    const member = MEMBERS[c.memberIdx];
    const { ts } = dayDate(0, c.h, c.m);
    await db.collection('checkins').doc(`sim-ci-${String(i + 1).padStart(2, '0')}`).set({
      user_id: member.id,
      branch_id: BRANCH_ID,
      member_name: member.name,
      membership_type: 'Jugador Punto 30',
      method: c.method,
      granted: c.granted,
      ...(c.reason ? { reason: c.reason } : {}),
      provider: 'member',
      check_in_at: ts,
      checked_out: i < 4,
    }, { merge: true });
  }

  // Aforo actual realista en Punto 30 · Metepec (8 jugadores en canchas)
  await db.collection('branches').doc(BRANCH_ID).set({
    current_capacity: 8,
  }, { merge: true });

  // 4. Historia de dailyStats (últimos 7 días) para reporte de check-ins
  for (let d = 1; d <= 7; d++) {
    const { ymd, ts } = dayDate(-d, 23, 0);
    const total = 18 + ((d * 5) % 16);
    await db.collection('dailyStats').doc(`${BRANCH_ID}_${ymd}`).set({
      branch_id: BRANCH_ID,
      date: ymd,
      total_checkins: total,
      granted_checkins: total - 1,
      denied_checkins: 1,
      peak_occupancy: Math.min(48, Math.round(total * 0.75)),
      created_at: ts,
    }, { merge: true });
  }

  // 5. Pagos (últimos 12 días) para reporte de pagos y filtros por plan/método
  const payPlans = [
    { planId: 'cancha-central', plan: 'Renta Cancha Central', amount: 450, method: 'card' },
    { planId: 'cancha-norte', plan: 'Renta Cancha Norte', amount: 360, method: 'card' },
    { planId: 'cancha-sur', plan: 'Renta Cancha Sur', amount: 390, method: 'transfer' },
    { planId: 'clase-grupal', plan: 'Paquete 8 Clases', amount: 1850, method: 'card' },
  ];
  for (let i = 0; i < 12; i++) {
    const member = MEMBERS[i % MEMBERS.length];
    const p = payPlans[i % payPlans.length];
    const { ts } = dayDate(-i, 11 + (i % 8), 15);
    await db.collection('payments').doc(`sim-pay-${String(i + 1).padStart(2, '0')}`).set({
      member_id: member.id,
      member_name: member.name,
      member_number: member.num,
      branch_id: BRANCH_ID,
      plan_id: p.planId,
      plan: p.plan,
      amount: p.amount,
      method: p.method,
      transaction_id: `pi_sim_${1000 + i}`,
      status: i === 9 ? 'DECLINED' : 'APPROVED',
      created_at: ts,
    }, { merge: true });
  }

  // 6. Ventas POS (hoy y últimos 5 días)
  const posTemplates = [
    { items: [{ name: 'Agua natural 600 ml', qty: 2, unit_mxn: 25 }, { name: 'Tubo 3 pelotas Head', qty: 1, unit_mxn: 210 }], total: 260, method: 'card' },
    { items: [{ name: 'Gatorade 600 ml', qty: 3, unit_mxn: 42 }, { name: 'Overgrip Wilson Pro', qty: 2, unit_mxn: 75 }], total: 276, method: 'cash' },
    { items: [{ name: 'Americano / Espresso', qty: 2, unit_mxn: 55 }], total: 110, method: 'card' },
    { items: [{ name: 'Renta de pala Pro', qty: 2, unit_mxn: 120 }], total: 240, method: 'transfer' },
  ];
  for (let i = 0; i < 8; i++) {
    const tpl = posTemplates[i % posTemplates.length];
    const { ts } = dayDate(i < 3 ? 0 : -(i - 2), 10 + i, 20);
    await db.collection('posSales').doc(`sim-pos-${String(i + 1).padStart(2, '0')}`).set({
      branch_id: BRANCH_ID,
      items: tpl.items,
      total_mxn: tpl.total,
      payment_method: tpl.method,
      customer_name: MEMBERS[i % MEMBERS.length].name,
      created_at: ts,
    }, { merge: true });
  }

  // 7. Staff operativo + checadas de entrada y salida
  const opsStaff = [
    { id: 'sim-staff-01', name: 'Sofía Ramírez', role_label: 'Recepción', area: 'Acceso y Reservas' },
    { id: 'sim-staff-02', name: 'Mateo Aguilar', role_label: 'Caja / Barra POS', area: 'Alimentos y Tienda' },
    { id: 'sim-staff-03', name: 'Ricardo Domínguez', role_label: 'Mantenimiento', area: 'Canchas e Iluminación' },
    { id: 'sim-staff-04', name: 'Fernanda Morales', role_label: 'Gerencia', area: 'Administración' },
  ];
  for (const s of opsStaff) {
    await db.collection('staffDirectory').doc(s.id).set({
      ...s,
      branch_id: BRANCH_ID,
      active: true,
      created_at: dayDate(-20, 9, 0).ts,
    }, { merge: true });
  }

  const attendanceSpecs = [
    { id: 'sim-att-01', person: opsStaff[0], offset: 0, h: 6, m: 55, action: 'in' },
    { id: 'sim-att-02', person: opsStaff[1], offset: 0, h: 7, m: 5, action: 'in' },
    { id: 'sim-att-03', person: opsStaff[2], offset: 0, h: 7, m: 15, action: 'in' },
    { id: 'sim-att-04', person: opsStaff[3], offset: 0, h: 9, m: 0, action: 'in' },
    { id: 'sim-att-05', person: opsStaff[0], offset: -1, h: 15, m: 10, action: 'out' },
    { id: 'sim-att-06', person: opsStaff[0], offset: -1, h: 6, m: 58, action: 'in' },
    { id: 'sim-att-07', person: opsStaff[1], offset: -1, h: 20, m: 15, action: 'out' },
    { id: 'sim-att-08', person: opsStaff[1], offset: -1, h: 12, m: 0, action: 'in' },
    { id: 'sim-att-09', person: opsStaff[2], offset: -2, h: 16, m: 5, action: 'out' },
    { id: 'sim-att-10', person: opsStaff[2], offset: -2, h: 7, m: 10, action: 'in' },
  ];
  for (const a of attendanceSpecs) {
    await db.collection('staffAttendance').doc(a.id).set({
      person_id: a.person.id,
      person_name: a.person.name,
      role_label: a.person.role_label,
      kind: 'staff',
      action: a.action,
      branch_id: BRANCH_ID,
      notes: '',
      created_at: dayDate(a.offset, a.h, a.m).ts,
    }, { merge: true });
  }

  // 8. Tours / Visitas guiadas (para /reservaciones tab Tours)
  const tourSpecs = [
    { id: 'sim-tour-01', folio: 'TOUR-201', name: 'Eduardo Salinas', email: 'eduardo.salinas@ejemplo.mx', phone: '7229012234', offset: 1, time: '10:00', people: 2, interest: 'Renta de canchas', status: 'pending' },
    { id: 'sim-tour-02', folio: 'TOUR-202', name: 'Paola Castillo', email: 'paola.castillo@ejemplo.mx', phone: '7228821145', offset: 0, time: '17:00', people: 4, interest: 'Academia grupal', status: 'confirmed' },
    { id: 'sim-tour-03', folio: 'TOUR-203', name: 'Roberto Ibarra', email: 'roberto.ibarra@ejemplo.mx', phone: '7227739901', offset: -2, time: '11:00', people: 1, interest: 'Clases particulares', status: 'completed' },
  ];
  for (const t of tourSpecs) {
    const { ymd, ts } = dayDate(t.offset, 10, 0);
    await db.collection('tours').doc(t.id).set({
      folio: t.folio,
      name: t.name,
      email: t.email,
      phone: t.phone,
      date: ymd,
      time: t.time,
      people: t.people,
      interest: t.interest,
      status: t.status,
      branch_id: BRANCH_ID,
      created_at: ts,
    }, { merge: true });
  }

  console.log('✓ Simulación Punto 30 sembrada correctamente en Firestore');
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
