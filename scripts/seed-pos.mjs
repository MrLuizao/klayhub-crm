#!/usr/bin/env node
/// Siembra productos y ventas de ejemplo para el POS de Punto 30 en Firestore.
/// Uso: node scripts/seed-pos.mjs
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { cert, initializeApp } from 'firebase-admin/app';
import { FieldValue, Timestamp, getFirestore } from 'firebase-admin/firestore';

const __dirname = dirname(fileURLToPath(import.meta.url));
const saPath = resolve(__dirname, '../service-account.json');
const sa = JSON.parse(readFileSync(saPath, 'utf8'));

const app = initializeApp({ credential: cert(sa) });
const db = getFirestore(app);

const BRANCH_ID = 'default';
const todayCdmx = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Mexico_City',
}).format(new Date());

const PRODUCTS = [
  // Bebidas
  { id: 'pos-beb-agua', name: 'Agua natural 600 ml', barcode: '750100000101', category: 'bebidas', price_mxn: 25, cost_mxn: 8, stock: 48, track_stock: true },
  { id: 'pos-beb-suero', name: 'Electrolit 625 ml', barcode: '750100000102', category: 'bebidas', price_mxn: 45, cost_mxn: 22, stock: 36, track_stock: true },
  { id: 'pos-beb-gatorade', name: 'Gatorade 600 ml', barcode: '750100000103', category: 'bebidas', price_mxn: 42, cost_mxn: 20, stock: 30, track_stock: true },
  { id: 'pos-beb-cafe', name: 'Café americano', barcode: '750100000104', category: 'bebidas', price_mxn: 50, cost_mxn: 14, stock: 99, track_stock: false },
  { id: 'pos-beb-smoothie', name: 'Smoothie proteína', barcode: '750100000105', category: 'bebidas', price_mxn: 95, cost_mxn: 35, stock: 99, track_stock: false },

  // Alimentos
  { id: 'pos-ali-barra', name: 'Barra proteica', barcode: '750100000201', category: 'alimentos', price_mxn: 55, cost_mxn: 28, stock: 24, track_stock: true },
  { id: 'pos-ali-panini', name: 'Panini de pavo y queso', barcode: '750100000202', category: 'alimentos', price_mxn: 115, cost_mxn: 48, stock: 12, track_stock: true },
  { id: 'pos-ali-fruta', name: 'Vaso de fruta fresca', barcode: '750100000203', category: 'alimentos', price_mxn: 45, cost_mxn: 18, stock: 16, track_stock: true },
  { id: 'pos-ali-nueces', name: 'Mix de nueces 80 g', barcode: '750100000204', category: 'alimentos', price_mxn: 60, cost_mxn: 26, stock: 20, track_stock: true },

  // Merch
  { id: 'pos-mer-pelotas', name: 'Bote 3 pelotas pádel', barcode: '750100000301', category: 'merch', price_mxn: 220, cost_mxn: 135, stock: 25, track_stock: true },
  { id: 'pos-mer-overgrip', name: 'Overgrip pro', barcode: '750100000302', category: 'merch', price_mxn: 90, cost_mxn: 40, stock: 40, track_stock: true },
  { id: 'pos-mer-munequera', name: 'Muñequera deportiva', barcode: '750100000303', category: 'merch', price_mxn: 180, cost_mxn: 85, stock: 15, track_stock: true },
  { id: 'pos-mer-gorra', name: 'Gorra Punto 30', barcode: '750100000304', category: 'merch', price_mxn: 450, cost_mxn: 210, stock: 10, track_stock: true },
  { id: 'pos-mer-playera', name: 'Playera dry-fit Punto 30', barcode: '750100000305', category: 'merch', price_mxn: 590, cost_mxn: 280, stock: 12, track_stock: true },

  // Renta
  { id: 'pos-ren-pala', name: 'Renta de pala (partido)', barcode: '750100000401', category: 'renta', price_mxn: 150, cost_mxn: 0, stock: 10, track_stock: false },
  { id: 'pos-ren-toalla', name: 'Renta de toalla', barcode: '750100000402', category: 'renta', price_mxn: 50, cost_mxn: 0, stock: 20, track_stock: false },
];

console.log(`Sembrando catálogo POS en proyecto ${sa.project_id} (fecha ${todayCdmx})...`);

for (const p of PRODUCTS) {
  await db.collection('products').doc(p.id).set(
    {
      branch_id: BRANCH_ID,
      name: p.name,
      barcode: p.barcode,
      category: p.category,
      price_mxn: p.price_mxn,
      cost_mxn: p.cost_mxn,
      stock: p.stock,
      track_stock: p.track_stock,
      active: true,
      created_by_uid: 'seed-pos',
      created_at: FieldValue.serverTimestamp(),
      updated_at: FieldValue.serverTimestamp(),
    },
    { merge: true },
  );
}
console.log(`✓ ${PRODUCTS.length} productos sembrados en products/`);

const now = Date.now();

const SALES_CLEAN = [
  {
    id: 'pos-demo-vta-1',
    folio: 'VTA-DEMO01',
    payment_method: 'cash',
    cash_received_mxn: 200,
    change_mxn: 55,
    total_mxn: 145,
    offsetMs: -5_400_000,
    items: [
      { productId: 'pos-beb-suero', name: 'Electrolit 625 ml', qty: 2, unitPriceMxn: 45, subtotalMxn: 90 },
      { productId: 'pos-ali-barra', name: 'Barra proteica', qty: 1, unitPriceMxn: 55, subtotalMxn: 55 },
    ],
  },
  {
    id: 'pos-demo-vta-2',
    folio: 'VTA-DEMO02',
    payment_method: 'card',
    cash_received_mxn: 0,
    change_mxn: 0,
    total_mxn: 370,
    offsetMs: -2_700_000,
    items: [
      { productId: 'pos-mer-pelotas', name: 'Bote 3 pelotas pádel', qty: 1, unitPriceMxn: 220, subtotalMxn: 220 },
      { productId: 'pos-ren-pala', name: 'Renta de pala (partido)', qty: 1, unitPriceMxn: 150, subtotalMxn: 150 },
    ],
  },
  {
    id: 'pos-demo-vta-3',
    folio: 'VTA-DEMO03',
    payment_method: 'transfer',
    cash_received_mxn: 0,
    change_mxn: 0,
    total_mxn: 165,
    offsetMs: -900_000,
    items: [
      { productId: 'pos-ali-panini', name: 'Panini de pavo y queso', qty: 1, unitPriceMxn: 115, subtotalMxn: 115 },
      { productId: 'pos-beb-cafe', name: 'Café americano', qty: 1, unitPriceMxn: 50, subtotalMxn: 50 },
    ],
  },
];

for (const s of SALES_CLEAN) {
  await db.collection('sales').doc(s.id).set(
    {
      folio: s.folio,
      branch_id: BRANCH_ID,
      sale_date: todayCdmx,
      items: s.items,
      booking_id: null,
      booking_folio: null,
      total_mxn: s.total_mxn,
      payment_method: s.payment_method,
      cash_received_mxn: s.cash_received_mxn,
      change_mxn: s.change_mxn,
      staff_uid: 'seed-pos',
      staff_email: 'recepcion@punto30.com.mx',
      created_at: Timestamp.fromMillis(now + s.offsetMs),
    },
    { merge: true },
  );
}
console.log(`✓ ${SALES_CLEAN.length} ventas de ejemplo sembradas en sales/ para hoy (${todayCdmx})`);
process.exit(0);
