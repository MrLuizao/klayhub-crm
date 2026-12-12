#!/usr/bin/env node
// Carga inicial de navegación. No altera documentos existentes.
// Ejecutar explícitamente: node scripts/bootstrap-demo.mjs --apply
import { randomBytes } from 'node:crypto';
import { closeSync, openSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { cert, deleteApp, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { FieldValue, Timestamp, getFirestore } from 'firebase-admin/firestore';

const root = process.cwd();
const account = JSON.parse(readFileSync(resolve(root, 'service-account.json'), 'utf8'));
const app = initializeApp({ credential: cert(account) });
const db = getFirestore(app);
const auth = getAuth(app);
const credentialFile = resolve(root, '.staff-bootstrap-credentials.json');
const staff = [
  { email: 'admin@klayclub.example', name: 'Administración Demo', role: 'ADMIN', branchId: null },
  { email: 'gerente@klayclub.example', name: 'Gerencia Demo Toluca', role: 'MANAGER', branchId: 'toluca' },
  { email: 'recepcion@klayclub.example', name: 'Recepción Demo Metepec', role: 'RECEPTIONIST', branchId: 'metepec' },
];
const branches = [
  { id: 'toluca', name: 'KLAY Club · Toluca (demo)', address: 'Zona Centro, Toluca, Estado de México · sede de ejemplo', max: 64, lat: 19.291, lng: -99.655 },
  { id: 'metepec', name: 'KLAY Club · Metepec (demo)', address: 'Zona Centro, Metepec, Estado de México · sede de ejemplo', max: 48, lat: 19.252, lng: -99.605 },
];
const courts = [
  { id: 'toluca-central', branch: 'toluca', name: 'Cancha Central', type: 'indoor', surface: 'Pasto sintético', price: 450, description: 'Cancha techada con iluminación para partidos nocturnos.' },
  { id: 'toluca-norte', branch: 'toluca', name: 'Cancha Norte', type: 'outdoor', surface: 'Pasto sintético', price: 360, description: 'Cancha exterior con espacio para espectadores.' },
  { id: 'toluca-sur', branch: 'toluca', name: 'Cancha Sur', type: 'outdoor', surface: 'Pasto sintético', price: 390, description: 'Cancha exterior para partidos y entrenamientos.' },
  { id: 'metepec-central', branch: 'metepec', name: 'Cancha Metepec', type: 'indoor', surface: 'Pasto sintético', price: 480, description: 'Cancha techada con iluminación profesional.' },
  { id: 'metepec-jardin', branch: 'metepec', name: 'Cancha Jardín', type: 'outdoor', surface: 'Pasto sintético', price: 380, description: 'Cancha exterior con vista al jardín.' },
];
const instructors = [
  { id: 'instructor-andres', name: 'Andrés Cervantes', specialty: 'Técnica · drive y víbora', avatar: 'tide', shift: 'MAÑANA', branches: ['toluca'] },
  { id: 'instructor-sofia', name: 'Sofía Marín', specialty: 'Iniciación · saque y reglamento', avatar: 'rosa', shift: 'TARDE', branches: ['metepec'] },
  { id: 'instructor-diego', name: 'Diego Fuentes', specialty: 'Competencia · estrategia en parejas', avatar: 'ember', shift: 'NOCHE', branches: ['toluca', 'metepec'] },
];

try {
  const collections = ['branches', 'courts', 'trainers', 'staff', 'promotions', 'sponsorAds', 'rewards', 'plans'];
  const checks = await Promise.all([
    ...collections.map(async (name) => [name, !(await db.collection(name).limit(1).get()).empty]),
    db.doc('config/club').get().then((snapshot) => ['config/club', snapshot.exists]),
  ]);
  const occupied = checks.filter(([, exists]) => exists).map(([name]) => name);
  if (occupied.length) throw new Error(`Carga cancelada: ya hay datos en ${occupied.join(', ')}`);
  if (!process.argv.includes('--apply')) {
    console.log('Vista previa: 3 cuentas staff, 2 sedes, 5 canchas, 3 instructores, 1 plan y contenido demo.');
    console.log('No se modificó Firebase. Para confirmar: node scripts/bootstrap-demo.mjs --apply');
    process.exitCode = 0;
  } else {
    // Nunca reemplazar cuentas existentes ni contraseñas guardadas.
    for (const item of staff) {
      try {
        await auth.getUserByEmail(item.email);
        throw new Error(`La cuenta ${item.email} ya existe; carga cancelada`);
      } catch (error) {
        if (error.code !== 'auth/user-not-found') throw error;
      }
    }
    const credentials = staff.map((item) => ({
      ...item,
      password: randomBytes(24).toString('base64url'),
    }));
    const fd = openSync(credentialFile, 'wx', 0o600);
    try {
      writeFileSync(fd, JSON.stringify({ projectId: account.project_id, accounts: credentials }, null, 2));
    } finally {
      closeSync(fd);
    }

    const created = [];
    for (const item of credentials) {
      const user = await auth.createUser({
        email: item.email,
        password: item.password,
        displayName: item.name,
      });
      created.push({ ...item, uid: user.uid });
    }

    const batch = db.batch();
    const put = (path, data) => batch.create(db.doc(path), data);
    const open = { open: '07:00', close: '23:00' };
    put('config/brand', {
      name: 'KLAY Club · Demo', logo_url: '',
      colors: { primary: '#6d5df1', accent: '#8b5cf6', background: '#08080d' },
      timezone: 'America/Mexico_City', currency: 'MXN', socials: {},
    });
    put('config/club', {
      open_hours: { sun: open, mon: open, tue: open, wed: open, thu: open, fri: open, sat: open },
      slot_minutes: 60, cancellation_hours: 6, booking_window_days: 8,
      deposit_percent: 0, hold_minutes: 10, // Demo sin cobros Stripe.
    });
    put('config/ads', {
      enabled: false, // No aceptar compras hasta configurar Stripe.
      slots: {
        carousel: { enabled: true, price_per_week: 500 },
        list: { enabled: true, price_per_week: 250 },
      },
      notify: { global: [], by_branch: {} },
    });
    put('plans/demo-mensual', {
      name: 'DEMO · Plan mensual',
      price: 100,
      features: ['Acceso de prueba al club', 'Reservas de canchas por hora'],
      highlight: false,
      all_branches: false,
      stripe_product_id: null,
      stripe_price_id: null,
      active: true,
    });
    for (const branch of branches) put(`branches/${branch.id}`, {
      name: branch.name, image_url: `https://picsum.photos/seed/klay-${branch.id}/800/500`,
      address: branch.address, max_capacity: branch.max, current_capacity: 0,
      status: 'OPEN', open_minutes: 420, close_minutes: 1380,
      lat: branch.lat, lng: branch.lng,
    });
    for (const court of courts) put(`courts/${court.id}`, {
      branch_id: court.branch, name: court.name, type: court.type,
      surface: court.surface, capacity: 4, price_per_hour: court.price,
      slot_minutes: null, active: true, description: court.description,
      photo_url: '', blocks: [],
    });
    for (const instructor of instructors) put(`trainers/${instructor.id}`, {
      branch_ids: instructor.branches, name: instructor.name, specialty: instructor.specialty,
      avatar: instructor.avatar, photo_url: '', shift: instructor.shift,
      is_on_duty: true, active: true,
    });
    for (const person of created) put(`staff/${person.uid}`, {
      name: person.name, role: person.role, branch_id: person.branchId, active: true,
    });

    put('promotions/demo-banner', {
      type: 'banner', branch_id: null, title: 'DEMO · Noches de pádel',
      subtitle: 'Contenido de ejemplo; no representa una promoción vigente.',
      badge: 'DEMO', image_url: 'https://picsum.photos/seed/klay-padel-banner/900/500',
      created_at: FieldValue.serverTimestamp(), expires_at: null,
    });
    put('promotions/demo-coupon', {
      type: 'coupon', branch_id: null, title: 'DEMO · Beneficio de muestra',
      description: 'Código de ejemplo no canjeable. Configurar promociones reales desde el Hub.',
      badge: 'DEMO', code: 'DEMO-NOVALIDO', plan_ids: ['ALL'],
      created_at: FieldValue.serverTimestamp(), expires_at: null,
    });
    const ads = [
      { id: 'demo-padelshop', advertiser: 'DEMO · Tienda de Pádel', title: 'Explora equipo para tu próximo partido', color: 0xff6366f1, placement: 'carousel' },
      { id: 'demo-cafe', advertiser: 'DEMO · Café de Cancha', title: 'Un descanso después de jugar', color: 0xff22c55e, placement: 'list' },
    ];
    for (const ad of ads) put(`sponsorAds/${ad.id}`, {
      advertiser: ad.advertiser, title: ad.title, subtitle: 'Anuncio de muestra, sin oferta vigente',
      badge: 'DEMO', brand_color: ad.color, placement: ad.placement,
      image_url: `https://picsum.photos/seed/${ad.id}/700/400`,
      cta_label: 'Ver ejemplo', branch_id: null, status: 'ACTIVE',
      ends_at: Timestamp.fromMillis(Date.now() + 90 * 86_400_000),
      impressions: 0, taps: 0, description: 'Contenido de demostración.',
      address: '', lat: null, lng: null, phone: '', socials: {}, photos: [],
      created_at: FieldValue.serverTimestamp(),
    });
    for (const reward of [
      { id: 'demo-drink', name: 'DEMO · Bebida fría', points: 40, icon: 'cup' },
      { id: 'demo-clinic', name: 'DEMO · Clínica de pádel', points: 150, icon: 'dumbbell' },
    ]) put(`rewards/${reward.id}`, {
      name: reward.name, description: 'Recompensa de ejemplo; no canjeable en un club real.',
      points_cost: reward.points, icon: reward.icon, image_url: '', active: true,
      redeemed_count: 0, created_at: FieldValue.serverTimestamp(),
    });
    await batch.commit();
    console.log('Catálogo demo creado: 2 sedes, 5 canchas, 3 instructores, 1 plan, anuncios y promociones.');
    console.log(`Tres cuentas de staff creadas. Credenciales solo en ${credentialFile}`);
    console.log('No se crearon clientes, reservas ni pagos.');
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  await deleteApp(app);
}
