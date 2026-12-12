#!/usr/bin/env node
/// Siembra el schema de KLAY Club en el proyecto Firebase del tenant.
/// Uso: node scripts/seed.mjs   (lee service-account.json de la raíz —
/// ese archivo define el tenant: un proyecto Firebase = un club).
/// Crea staff con password demo1234; los socios quedan SIN cuenta Auth
/// (se reclaman desde la app con número + claim_pin).
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { cert, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { FieldValue, Timestamp, getFirestore } from 'firebase-admin/firestore';

const sa = JSON.parse(
  readFileSync(resolve(process.cwd(), 'service-account.json'), 'utf8'),
);
const app = initializeApp({ credential: cert(sa) });
const db = getFirestore(app);
const auth = getAuth(app);

const DEMO_PASSWORD = 'demo1234';
const DAY = 86_400_000;
const TZ = 'America/Mexico_City';
const now = Date.now();

const BRANCH_ID = 'default';
const CLUB_NAME = process.env.CLUB_NAME || 'KLAY Club';
const CLUB_DOMAIN = process.env.CLUB_DOMAIN || 'klayclub.mx';

async function ensureUser(email, displayName) {
  try {
    return (await auth.getUserByEmail(email)).uid;
  } catch {
    return (
      await auth.createUser({
        email,
        password: DEMO_PASSWORD,
        displayName,
      })
    ).uid;
  }
}

console.log('Sembrando tenant', sa.project_id, '—', CLUB_NAME);

// ═══ config/brand ═══
await db.collection('config').doc('brand').set({
  name: CLUB_NAME,
  logo_url: '',
  colors: { primary: '#6d5df1', accent: '#8b5cf6', background: '#08080d' },
  timezone: TZ,
  currency: 'MXN',
  socials: {},
});
console.log('✓ config/brand');

// ═══ config/club — espejo de DEFAULT_CLUB en server/utils/courts.ts ═══
const open = { open: '07:00', close: '23:00' };
await db.collection('config').doc('club').set({
  open_hours: {
    sun: open, mon: open, tue: open, wed: open,
    thu: open, fri: open, sat: open,
  },
  slot_minutes: 60,
  cancellation_hours: 6,
  booking_window_days: 8,
  deposit_percent: 50,
  hold_minutes: 10,
});
console.log('✓ config/club');

// ═══ config/ads — venta directa de publicidad (self-serve /anuncia) ═══
await db.collection('config').doc('ads').set({
  enabled: true,
  slots: {
    carousel: { enabled: true, price_per_week: 500 },
    list: { enabled: true, price_per_week: 250 },
    both: { enabled: true, price_per_week: 650 },
  },
  /// Avisos de solicitudes pagadas — global siempre; by_branch solo si
  /// la orden compró esa sede ("todas" avisa a todos).
  notify: { global: [], by_branch: {} },
});
console.log('✓ config/ads');

// ═══ branches — una sola sede en fase A (id 'default', el mismo que
// usan courts.branch_id y bookings.branch_id) ═══
await db.collection('branches').doc(BRANCH_ID).set({
  name: 'Sede Central',
  image_url: 'https://picsum.photos/seed/padel-cf-central/800/500',
  address: 'Av. Hidalgo · Centro, Toluca',
  max_capacity: 120,
  current_capacity: 0,
  status: 'OPEN',
  open_minutes: 7 * 60,
  close_minutes: 23 * 60,
  lat: 19.2926,
  lng: -99.6572,
});
console.log('✓ branches: 1 (default)');

// ═══ courts — mismas 3 canchas del mock de la app ═══
const courts = [
  {
    id: 'central', name: 'Cancha Central', type: 'indoor',
    surface: 'Pasto sintético', capacity: 4, price: 450,
    slotMinutes: null,
    description: 'Cancha techada con iluminación profesional.',
  },
  {
    id: 'norte', name: 'Cancha Norte', type: 'outdoor',
    surface: 'Césped', capacity: 4, price: 350,
    slotMinutes: null,
    description: 'Cancha exterior con vistas al jardín.',
  },
  {
    id: 'sur', name: 'Cancha Sur', type: 'outdoor',
    surface: 'Pasto sintético', capacity: 4, price: 400,
    slotMinutes: 90,
    description: 'Cancha exterior amplia, ideal para principiantes.',
  },
];
for (const c of courts) {
  await db.collection('courts').doc(c.id).set({
    branch_id: BRANCH_ID,
    name: c.name,
    type: c.type,
    surface: c.surface,
    capacity: c.capacity,
    price_per_hour: c.price,
    slot_minutes: c.slotMinutes,
    active: true,
    description: c.description,
    photo_url: '',
    blocks: [],
  });
}
console.log('✓ courts:', courts.length);

// ═══ trainers — instructores de padel (avatar = id de COACH_AVATAR_IDS
// en shared/coach-avatars.ts; la app los pinta con CoachAvatar) ═══
const trainers = [
  { id: 'padel-1', name: 'Andrés Cervantes', specialty: 'Técnica · Drive y víbora', avatar: 'tide', shift: 'MAÑANA', onDuty: true },
  { id: 'padel-2', name: 'Sofía Marín', specialty: 'Nivel inicial · Reglas y saque', avatar: 'rosa', shift: 'TARDE', onDuty: true },
  { id: 'padel-3', name: 'Diego Fuentes', specialty: 'Competitivo · Táctica de pares', avatar: 'ember', shift: 'NOCHE', onDuty: false },
];
for (const t of trainers) {
  await db.collection('trainers').doc(t.id).set({
    branch_ids: [BRANCH_ID],
    name: t.name,
    specialty: t.specialty,
    avatar: t.avatar,
    photo_url: '',
    shift: t.shift,
    is_on_duty: t.onDuty,
    active: true,
  });
}
console.log('✓ trainers:', trainers.length);

// ═══ staff auth + docs ═══
const staffDefs = [
  { email: `admin@${CLUB_DOMAIN}`, name: 'Admin del Club', role: 'ADMIN', branch: null },
  { email: `gerente@${CLUB_DOMAIN}`, name: 'Gerente Sede Central', role: 'MANAGER', branch: BRANCH_ID },
  { email: `recepcion@${CLUB_DOMAIN}`, name: 'Recepción', role: 'RECEPTIONIST', branch: BRANCH_ID },
];
for (const s of staffDefs) {
  const uid = await ensureUser(s.email, s.name);
  await db.collection('staff').doc(uid).set({
    name: s.name, role: s.role, branch_id: s.branch, active: true,
  });
}
console.log('✓ staff:', staffDefs.map((s) => s.email).join(', '));

// ═══ socios demo — SIN cuenta Auth: se reclaman desde la app con
// número CF-XXXXX + claim_pin (POST /api/members/claim). El PIN de
// prueba es 123456 para ambos. ═══
const members = [
  { num: 'CF-00001', name: 'Luis Rojas', contact: 'socio1@klayclub.mx', pin: '123456' },
  { num: 'CF-00002', name: 'Carla Mendoza', contact: 'socio2@klayclub.mx', pin: '654321' },
];
for (const m of members) {
  /// Doc id aleatorio — el socio aún no tiene auth_uid; el claim lo liga.
  const ref = db.collection('users').doc();
  await ref.set({
    branch_id: BRANCH_ID,
    name: m.name,
    avatar: null,
    photo_url: null,
    member_number: m.num,
    contact_email: m.contact,
    claim_pin: m.pin,
    claim_attempts: 0,
    email: null,
    auth_uid: null,
    membership_status: null,
    membership_plan_id: null,
    membership_until: null,
    first_name: null, middle_name: null,
    paternal_last_name: null, maternal_last_name: null,
    sex: null, birth_date: null, phone: null, id_number: null,
    qr_code: null, stripe_customer_id: null,
    last_checkin_at: null, active_checkin_id: null, active_checkin_branch: null,
    weekly_goal: 3, points: 0, goal_awarded_week: null,
    created_at: FieldValue.serverTimestamp(),
  });
}
console.log('✓ users:', members.length, '(claim: número + PIN 123456/654321)');

// ═══ rewards (catálogo fijo — textos padel) ═══
const rewards = [
  { id: 'cold-drink', name: 'Bebida fría', desc: 'Agua o bebida del bar después de tu partido', cost: 40, icon: 'cup' },
  { id: 'guest-pass', name: 'Pase de invitado', desc: 'Un acompañante juega gratis una hora', cost: 100, icon: 'users' },
  { id: 'clinic', name: 'Clínica de padel', desc: 'Sesión grupal de técnica con instructor', cost: 200, icon: 'dumbbell' },
  { id: 'night-slot', name: 'Slot nocturno gratis', desc: 'Una hora de cancha después de las 20:00', cost: 300, icon: 'calendar' },
  { id: 'merch', name: 'Kit KLAY Club', desc: 'Camiseta + muñequeras de la marca', cost: 500, icon: 'shirt' },
];
for (const r of rewards) {
  await db.collection('rewards').doc(r.id).set({
    name: r.name, description: r.desc, points_cost: r.cost,
    icon: r.icon, image_url: '', active: true,
    redeemed_count: 0,
    created_at: FieldValue.serverTimestamp(),
  });
}
console.log('✓ rewards:', rewards.length);

// ═══ promotions — banner + cupones temáticos padel ═══
await db.collection('promotions').doc('banner-1').set({
  type: 'banner', branch_id: null,
  title: 'Noches de padel -20%',
  subtitle: 'Reserva después de las 20:00 y lleva tu anticipo con descuento',
  badge: '-20%', image_url: 'https://picsum.photos/seed/padel-banner-1/900/500',
  created_at: Timestamp.fromMillis(now - DAY), expires_at: null,
});
const coupons = [
  { id: 'padel-1', title: 'Primera reserva -30%', desc: 'Descuento en tu primera cancha del club', badge: '-30%', code: 'PADEL30' },
  { id: 'padel-2', title: 'Cumpleaños gratis', desc: 'Una hora de cancha el día de tu cumpleaños', badge: '1 FREE', code: 'CUMPLE1' },
];
for (const c of coupons) {
  await db.collection('promotions').doc(c.id).set({
    type: 'coupon', branch_id: null, title: c.title, description: c.desc,
    badge: c.badge, code: c.code, plan_ids: ['ALL'],
    created_at: Timestamp.fromMillis(now - 2 * DAY), expires_at: null,
  });
}
console.log('✓ promotions: 1 banner +', coupons.length, 'cupones');

// ═══ sponsorAds — aliados del club ═══
const ads = [
  { id: 'ad1', advertiser: 'PadelShop MX', title: 'Palas -15% para socios', color: 0xff6366f1, ends: 30, imp: 1200, taps: 87 },
  { id: 'ad2', advertiser: 'Café Cancha', title: 'Cold brew 2x1 post-partido', color: 0xff22c55e, ends: 15, imp: 940, taps: 63 },
  { id: 'ad3', advertiser: 'FitPadel', title: 'Ropa deportiva -20%', color: 0xfff97316, ends: 45, imp: 2100, taps: 141 },
];
for (const a of ads) {
  await db.collection('sponsorAds').doc(a.id).set({
    advertiser: a.advertiser, title: a.title,
    subtitle: 'Solo con tu cuenta de socio', badge: 'ALIADO',
    brand_color: a.color, image_url: `https://picsum.photos/seed/${a.id}/700/400`,
    cta_label: 'Ver oferta', branch_id: BRANCH_ID, status: 'ACTIVE',
    ends_at: Timestamp.fromMillis(now + a.ends * DAY),
    impressions: a.imp, taps: a.taps,
    description: '', address: '', lat: 19.25, lng: -99.6, phone: '',
    socials: {}, photos: [],
    created_at: Timestamp.fromMillis(now - 10 * DAY),
  });
}
console.log('✓ sponsorAds:', ads.length);

console.log('\nListo — tenant', sa.project_id, 'sembrado.');
console.log('Staff demo (password ' + DEMO_PASSWORD + '):');
for (const s of staffDefs) console.log('  -', s.email, `(${s.role})`);
console.log('Socios demo (claim en la app):');
for (const m of members) console.log(`  - ${m.num} · PIN ${m.pin} · ${m.contact}`);
process.exit(0);
