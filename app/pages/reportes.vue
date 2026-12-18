<script setup lang="ts">
import { Download, FileBarChart, Play } from '@lucide/vue';

import type {
  AdsReportResponse,
  Branch,
  CheckInsReport,
  PaymentsReport,
} from '#shared/types';

const { session } = useAuth();
const isAdmin = computed(() => session.value?.role === 'ADMIN');

const branches = ref<Branch[]>([]);
const pending = ref(true);
const generating = ref(false);

type ReportType = 'payments' | 'checkins' | 'ads' | 'staff';

interface StaffAttendanceReportRow {
  id: string;
  personId: string;
  personName: string;
  roleLabel: string;
  kind: 'staff' | 'trainer';
  action: 'in' | 'out';
  branchId: string;
  notes: string;
  geoStatus?: 'in_branch' | 'out_of_range' | 'no_gps';
  distanceMeters?: number | null;
  durationMinutes?: number | null;
  createdAt: number;
}

/// Gerente y admin ven los mismos reportes — el gerente siempre está
/// limitado a su sede (reportBranches + selectedBranch fijo).
const reportTypes = computed(() => [
  { label: 'Pagos por rango de fechas', value: 'payments' as const },
  { label: 'Check-ins por rango de fechas', value: 'checkins' as const },
  { label: 'Publicidad de aliados', value: 'ads' as const },
  { label: 'Asistencia de Staff (Entradas y Salidas)', value: 'staff' as const },
]);

/// El gerente solo genera reportes de su propia sede.
const reportBranches = computed(() =>
  isAdmin.value || !session.value?.branchId
    ? branches.value
    : branches.value.filter((b) => b.id === session.value?.branchId),
);

const reportType = ref<ReportType>('payments');
const fromDate = ref('');
const toDate = ref('');
const selectedBranch = ref(session.value?.branchId ?? 'todas');
const generated = ref(false);

const paymentsReport = ref<PaymentsReport | null>(null);
const checkInsReport = ref<CheckInsReport | null>(null);
const adsReport = ref<AdsReportResponse | null>(null);
const staffReport = ref<StaffAttendanceReportRow[] | null>(null);

const staffDailyChart = computed(() => {
  const rows = staffReport.value ?? [];
  const map = new Map<string, { label: string; inCount: number; outCount: number }>();
  for (const r of rows) {
    const key = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Mexico_City',
    }).format(new Date(r.createdAt));
    const label = new Intl.DateTimeFormat('es-MX', {
      timeZone: 'America/Mexico_City',
      day: '2-digit',
      month: 'short',
    }).format(new Date(r.createdAt));
    const cur = map.get(key) ?? { label, inCount: 0, outCount: 0 };
    if (r.action === 'in') cur.inCount++;
    else cur.outCount++;
    map.set(key, cur);
  }
  return Array.from(map.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([, v]) => v);
});

const staffDailyMax = computed(() =>
  Math.max(
    1,
    ...staffDailyChart.value.map((d) => Math.max(d.inCount, d.outCount)),
  ),
);

const staffByPerson = computed(() => {
  const rows = staffReport.value ?? [];
  const map = new Map<string, { name: string; role: string; count: number; minutes: number }>();
  for (const r of rows) {
    const cur = map.get(r.personName) ?? {
      name: r.personName,
      role: r.roleLabel,
      count: 0,
      minutes: 0,
    };
    cur.count++;
    cur.minutes += r.durationMinutes ?? 0;
    map.set(r.personName, cur);
  }
  return Array.from(map.values()).sort((a, b) => b.count - a.count);
});

const staffPersonMax = computed(() =>
  Math.max(1, ...staffByPerson.value.map((p) => p.count)),
);

/// Las cards "Recaudado por plan" filtran la tabla de detalle de pagos —
/// el filtro guarda el planId y la card muestra el nombre resuelto.
const paymentPlanFilter = ref('todos');

const filteredPayments = computed(() => {
  const report = paymentsReport.value;
  if (!report) return [];
  if (paymentPlanFilter.value === 'todos') return report.payments;
  return report.payments.filter((p) => p.planId === paymentPlanFilter.value);
});

const paymentPlanFilterName = computed(
  () =>
    paymentsReport.value?.stats.byPlan.find(
      (r) => r.planId === paymentPlanFilter.value,
    )?.plan ?? '',
);

function togglePaymentPlan(planId: string): void {
  paymentPlanFilter.value =
    paymentPlanFilter.value === planId ? 'todos' : planId;
}

onMounted(async () => {
  try {
    branches.value = await $api<Branch[]>('/api/branches');
    const today = new Date();
    toDate.value = toInputDate(today);
    const weekAgo = new Date(today);
    weekAgo.setDate(weekAgo.getDate() - 7);
    fromDate.value = toInputDate(weekAgo);
  } finally {
    pending.value = false;
  }
});

function toInputDate(d: Date): string {
  return d.toISOString().slice(0, 10);
}

function applyPreset(days: number): void {
  const end = new Date();
  const start = new Date();
  start.setDate(start.getDate() - days);
  fromDate.value = toInputDate(start);
  toDate.value = toInputDate(end);
}

/// El chip queda marcado solo si el rango actual coincide exactamente con el preset.
const activePreset = computed<number | null>(() => {
  if (toDate.value !== toInputDate(new Date())) return null;
  for (const days of [0, 7, 30]) {
    const start = new Date();
    start.setDate(start.getDate() - days);
    if (fromDate.value === toInputDate(start)) return days;
  }
  return null;
});

function rangeMs(): { from: number; to: number } {
  const from = fromDate.value ? new Date(`${fromDate.value}T00:00:00`).getTime() : 0;
  const to = toDate.value ? new Date(`${toDate.value}T23:59:59`).getTime() : Date.now();
  return { from, to };
}

async function generate(): Promise<void> {
  if (generating.value) return;
  generating.value = true;
  paymentPlanFilter.value = 'todos';
  const { from, to } = rangeMs();
  const qs = `from=${from}&to=${to}&branchId=${selectedBranch.value}`;
  try {
    if (reportType.value === 'payments') {
      paymentsReport.value = await $api<PaymentsReport>(
        `/api/reports/payments?${qs}`,
      );
      checkInsReport.value = null;
      adsReport.value = null;
      staffReport.value = null;
    } else if (reportType.value === 'checkins') {
      checkInsReport.value = await $api<CheckInsReport>(
        `/api/reports/checkins?${qs}`,
      );
      paymentsReport.value = null;
      adsReport.value = null;
      staffReport.value = null;
    } else if (reportType.value === 'ads') {
      adsReport.value = await $api<AdsReportResponse>(
        `/api/reports/ads?${qs}`,
      );
      paymentsReport.value = null;
      checkInsReport.value = null;
      staffReport.value = null;
    } else {
      const res = await $api<{ logs: StaffAttendanceReportRow[] }>(
        '/api/staff/attendance',
      );
      staffReport.value = (res.logs ?? []).filter((l) => {
        const inRange = (!from || l.createdAt >= from) && (!to || l.createdAt <= to);
        const inBranch =
          selectedBranch.value === 'todas' || l.branchId === selectedBranch.value;
        return inRange && inBranch;
      });
      paymentsReport.value = null;
      checkInsReport.value = null;
      adsReport.value = null;
    }
    generated.value = true;
  } finally {
    generating.value = false;
  }
}

watch(reportType, () => {
  generated.value = false;
});

function branchName(branchId: string): string {
  return branches.value.find((b) => b.id === branchId)?.name ?? '—';
}

function planColor(plan: string): 'primary' | 'info' | 'neutral' {
  const normalized = plan.toLowerCase();
  if (normalized.includes('black')) return 'primary';
  if (normalized.includes('plus')) return 'info';
  return 'neutral';
}

function formatDate(ts: number): string {
  return new Date(ts).toLocaleDateString('es-MX', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function exportCsv(): void {
  let rows: string[][];
  let filename: string;
  if (reportType.value === 'payments' && paymentsReport.value) {
    filename = 'reporte-pagos.csv';
    rows = [
      ['Socio', 'Nº socio', 'Plan', 'Sede', 'Método', 'Monto (MXN)', 'Estado', 'Fecha'],
      ...filteredPayments.value.map((p) => [
        p.memberName,
        p.memberNumber ?? '',
        p.plan,
        branchName(p.branchId),
        p.method,
        String(p.amount),
        p.status,
        new Date(p.createdAt).toISOString(),
      ]),
    ];
  } else if (reportType.value === 'checkins' && checkInsReport.value) {
    filename = 'reporte-checkins.csv';
    rows = [
      ['Socio', 'Sede', 'Método', 'Resultado', 'Fecha'],
      ...checkInsReport.value.checkIns.map((c) => [
        c.memberName,
        branchName(c.branchId),
        c.method,
        c.granted ? 'OK' : 'DENEGADO',
        new Date(c.checkInAt).toISOString(),
      ]),
    ];
  } else if (reportType.value === 'ads' && adsReport.value) {
    filename = 'reporte-ads.csv';
    rows = [
      [
        'Anunciante',
        'Anuncio',
        'Sede',
        'Estado',
        'Vigencia',
        'Impresiones',
        'Taps',
        'CTR %',
      ],
      ...adsReport.value.ads.map((ad) => [
        ad.advertiser,
        ad.title,
        ad.branchId ? branchName(ad.branchId) : 'Todas las sedes',
        ad.status,
        new Date(ad.endsAt).toISOString().slice(0, 10),
        String(ad.impressions),
        String(ad.taps),
        ad.impressions > 0
          ? ((ad.taps / ad.impressions) * 100).toFixed(1)
          : '0',
      ]),
    ];
  } else if (reportType.value === 'staff' && staffReport.value) {
    filename = 'reporte-asistencia-staff.csv';
    rows = [
      ['Personal', 'Puesto', 'Sede', 'Movimiento', 'Validación', 'Duración (min)', 'Fecha'],
      ...staffReport.value.map((r) => [
        r.personName,
        r.roleLabel,
        branchName(r.branchId),
        r.action === 'in' ? 'Entrada' : 'Salida',
        r.geoStatus === 'in_branch'
          ? 'En sede'
          : r.geoStatus === 'out_of_range'
            ? `Fuera (${r.distanceMeters ?? '?'}m)`
            : 'PIN + IP',
        r.durationMinutes ? String(r.durationMinutes) : '',
        new Date(r.createdAt).toISOString(),
      ]),
    ];
  } else {
    return;
  }
  const csv = rows
    .map((r) => r.map((cell) => `"${String(cell).replaceAll('"', '""')}"`).join(','))
    .join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
</script>

<template>
  <div class="space-y-6">
    <section class="rounded-2xl border border-stroke bg-surface p-5">
      <div class="flex items-center gap-3">
        <div
          class="flex h-10 w-10 items-center justify-center rounded-xl bg-accent/15 text-accent"
        >
          <FileBarChart class="h-5 w-5" />
        </div>
        <div>
          <h2 class="text-sm font-black text-text-primary">Generar reporte</h2>
          <p class="text-[10px] font-semibold text-text-dim">
            Selecciona el tipo, el rango de fechas y la sede.
          </p>
        </div>
      </div>

      <div class="mt-4 grid grid-cols-1 gap-3 md:grid-cols-4">
        <label class="block md:col-span-2">
          <span
            class="text-[10px] font-bold uppercase tracking-widest text-text-dim"
          >
            Tipo de reporte
          </span>
          <USelectMenu
            v-model="reportType"
            :items="reportTypes"
            value-key="value"
            class="mt-1 w-full"
          />
        </label>
        <label class="block">
          <span
            class="text-[10px] font-bold uppercase tracking-widest text-text-dim"
          >
            Desde
          </span>
          <input
            v-model="fromDate"
            type="date"
            class="mt-1 w-full rounded-xl border border-stroke bg-base px-3 py-2 text-sm text-text-primary outline-none focus:border-accent"
          />
        </label>
        <label class="block">
          <span
            class="text-[10px] font-bold uppercase tracking-widest text-text-dim"
          >
            Hasta
          </span>
          <input
            v-model="toDate"
            type="date"
            class="mt-1 w-full rounded-xl border border-stroke bg-base px-3 py-2 text-sm text-text-primary outline-none focus:border-accent"
          />
        </label>
      </div>

      <div class="mt-3 flex flex-wrap items-center gap-2">
        <button
          v-for="preset in [
            { label: 'Hoy', days: 0 },
            { label: '7 días', days: 7 },
            { label: '30 días', days: 30 },
          ]"
          :key="preset.days"
          class="cursor-pointer rounded-full border px-3 py-1 text-[10px] font-bold transition"
          :class="
            activePreset === preset.days
              ? 'border-sky-400 bg-sky-400/15 text-sky-400'
              : 'border-stroke bg-base text-text-muted hover:border-sky-400/60 hover:text-sky-400'
          "
          @click="applyPreset(preset.days)"
        >
          {{ preset.label }}
        </button>
        <span class="mx-1 h-4 w-px bg-stroke" />
        <button
          v-if="isAdmin"
          class="cursor-pointer rounded-full border px-3 py-1 text-[10px] font-bold transition"
          :class="
            selectedBranch === 'todas'
              ? 'border-accent bg-accent/15 text-accent'
              : 'border-stroke bg-surface text-text-dim hover:text-text-muted'
          "
          @click="selectedBranch = 'todas'"
        >
          Todas las sedes
        </button>
        <button
          v-for="branch in reportBranches"
          :key="branch.id"
          class="cursor-pointer rounded-full border px-3 py-1 text-[10px] font-bold transition"
          :class="
            selectedBranch === branch.id
              ? 'border-accent bg-accent/15 text-accent'
              : 'border-stroke bg-surface text-text-dim hover:text-text-muted'
          "
          @click="selectedBranch = branch.id"
        >
          {{ branch.name }}
        </button>
      </div>

      <div class="mt-4 flex justify-end">
        <button
          class="flex h-10 cursor-pointer items-center gap-2 rounded-full bg-accent px-5 text-[11px] font-black text-base transition hover:opacity-90 disabled:opacity-50"
          :disabled="generating"
          @click="generate"
        >
          <Play class="h-3.5 w-3.5" />
          {{ generating ? 'Generando…' : 'Generar reporte' }}
        </button>
      </div>
    </section>

    <template v-if="generated && paymentsReport">
      <div class="grid grid-cols-2 gap-4 md:grid-cols-4">
        <div class="rounded-2xl border border-stroke bg-surface p-4 text-center">
          <p class="text-[10px] font-bold uppercase tracking-widest text-text-dim">
            Pagos
          </p>
          <p class="mt-1 text-xl font-black text-text-primary">
            {{ paymentsReport.stats.total }}
          </p>
        </div>
        <div class="rounded-2xl border border-stroke bg-surface p-4 text-center">
          <p class="text-[10px] font-bold uppercase tracking-widest text-text-dim">
            Aprobados
          </p>
          <p class="mt-1 text-xl font-black text-emerald-400">
            {{ paymentsReport.stats.approved }}
          </p>
        </div>
        <div class="rounded-2xl border border-stroke bg-surface p-4 text-center">
          <p class="text-[10px] font-bold uppercase tracking-widest text-text-dim">
            Rechazados
          </p>
          <p class="mt-1 text-xl font-black text-red-400">
            {{ paymentsReport.stats.declined }}
          </p>
        </div>
        <div class="rounded-2xl border border-stroke bg-surface p-4 text-center">
          <p class="text-[10px] font-bold uppercase tracking-widest text-text-dim">
            Recaudado
          </p>
          <p class="mt-1 text-xl font-black text-text-primary">
            $ {{ paymentsReport.stats.amountApproved }}
          </p>
        </div>
      </div>

      <section v-if="paymentsReport.stats.byPlan.length">
        <h2
          class="mb-3 text-sm font-black uppercase tracking-widest text-text-muted"
        >
          Recaudado por plan
        </h2>
        <div class="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <button
            v-for="row in paymentsReport.stats.byPlan"
            :key="row.planId"
            type="button"
            class="flex cursor-pointer items-center justify-between rounded-2xl border px-4 py-3 transition"
            :class="
              paymentPlanFilter === row.planId
                ? 'border-accent bg-accent/10'
                : 'border-stroke bg-surface hover:border-accent/50'
            "
            @click="togglePaymentPlan(row.planId)"
          >
            <UBadge
              :color="planColor(row.plan)"
              variant="subtle"
              size="sm"
              :label="row.plan"
            />
            <div class="text-right">
              <p class="text-sm font-black text-text-primary">
                $ {{ row.amount }}
              </p>
              <p class="text-[10px] text-text-dim">{{ row.count }} pagos</p>
            </div>
          </button>
        </div>
        <p
          v-if="paymentPlanFilter !== 'todos'"
          class="mt-2 text-[10px] font-semibold text-text-dim"
        >
          Filtrando por {{ paymentPlanFilterName }} — toca la card de nuevo
          para ver todos.
        </p>
      </section>

      <section>
        <div class="mb-3 flex items-center justify-between">
          <h2
            class="text-sm font-black uppercase tracking-widest text-text-muted"
          >
            Detalle de pagos
          </h2>
          <button
            class="flex cursor-pointer items-center gap-1.5 rounded-full border border-stroke px-3 py-1.5 text-[10px] font-black text-text-muted transition hover:border-accent hover:text-accent"
            @click="exportCsv"
          >
            <Download class="h-3.5 w-3.5" />
            Exportar CSV
          </button>
        </div>
        <div class="overflow-hidden rounded-2xl border border-stroke bg-surface">
          <table class="w-full text-left">
            <thead>
              <tr
                class="border-b border-stroke text-[10px] uppercase tracking-widest text-text-dim"
              >
                <th class="px-5 py-3 font-bold">Socio</th>
                <th class="px-5 py-3 font-bold">Plan</th>
                <th class="px-5 py-3 font-bold">Sede</th>
                <th class="px-5 py-3 font-bold">Método</th>
                <th class="px-5 py-3 font-bold">Monto</th>
                <th class="px-5 py-3 font-bold">Estado</th>
                <th class="px-5 py-3 text-right font-bold">Fecha</th>
              </tr>
            </thead>
            <tbody>
              <tr
                v-for="payment in filteredPayments"
                :key="payment.id"
                class="border-t border-stroke"
              >
                <td class="px-5 py-3">
                  <div class="flex items-center gap-3">
                    <img
                      v-if="payment.memberPhotoUrl"
                      :src="payment.memberPhotoUrl"
                      :alt="payment.memberName"
                      class="h-9 w-9 rounded-full border border-stroke object-cover"
                    />
                    <div>
                      <button
                        class="cursor-pointer text-xs font-bold text-text-primary transition hover:text-accent hover:underline"
                        @click="navigateTo(`/clientes/${payment.memberId}`)"
                      >
                        {{ payment.memberName }}
                      </button>
                      <p
                        v-if="payment.memberNumber"
                        class="font-mono text-[10px] text-text-dim"
                      >
                        {{ payment.memberNumber }}
                      </p>
                    </div>
                  </div>
                </td>
                <td class="px-5 py-3">
                  <UBadge
                    :color="planColor(payment.plan)"
                    variant="subtle"
                    size="sm"
                    :label="payment.plan"
                  />
                </td>
                <td class="px-5 py-3 text-[11px] text-text-muted">
                  {{ branchName(payment.branchId) }}
                </td>
                <td class="px-5 py-3 font-mono text-[10px] text-text-dim">
                  {{ payment.method }}
                </td>
                <td class="px-5 py-3 text-sm font-black text-text-primary">
                  $ {{ payment.amount }}
                </td>
                <td class="px-5 py-3">
                  <span
                    class="rounded-full border px-2.5 py-0.5 text-[10px] font-black"
                    :class="
                      payment.status === 'APPROVED'
                        ? 'border-emerald-400/30 bg-emerald-400/10 text-emerald-400'
                        : 'border-red-400/30 bg-red-400/10 text-red-400'
                    "
                  >
                    {{ payment.status === 'APPROVED' ? 'APROBADO' : 'RECHAZADO' }}
                  </span>
                </td>
                <td class="px-5 py-3 text-right font-mono text-[10px] text-text-dim">
                  {{ formatDate(payment.createdAt) }}
                </td>
              </tr>
            </tbody>
          </table>
          <p
            v-if="filteredPayments.length === 0"
            class="py-8 text-center text-xs font-semibold text-text-dim"
          >
            {{
              paymentPlanFilter === 'todos'
                ? 'Sin pagos en el rango seleccionado'
                : `Sin pagos del plan ${paymentPlanFilterName}`
            }}
          </p>
        </div>
      </section>
    </template>

    <template v-else-if="generated && checkInsReport">
      <div class="grid grid-cols-2 gap-4 md:grid-cols-4">
        <div class="rounded-2xl border border-stroke bg-surface p-4 text-center">
          <p class="text-[10px] font-bold uppercase tracking-widest text-text-dim">
            Check-ins
          </p>
          <p class="mt-1 text-xl font-black text-text-primary">
            {{ checkInsReport.stats.total }}
          </p>
        </div>
        <div class="rounded-2xl border border-stroke bg-surface p-4 text-center">
          <p class="text-[10px] font-bold uppercase tracking-widest text-text-dim">
            Permitidos
          </p>
          <p class="mt-1 text-xl font-black text-emerald-400">
            {{ checkInsReport.stats.granted }}
          </p>
        </div>
        <div class="rounded-2xl border border-stroke bg-surface p-4 text-center">
          <p class="text-[10px] font-bold uppercase tracking-widest text-text-dim">
            Denegados
          </p>
          <p class="mt-1 text-xl font-black text-red-400">
            {{ checkInsReport.stats.denied }}
          </p>
        </div>
        <div class="rounded-2xl border border-stroke bg-surface p-4 text-center">
          <p class="text-[10px] font-bold uppercase tracking-widest text-text-dim">
            Socios únicos
          </p>
          <p class="mt-1 text-xl font-black text-text-primary">
            {{ checkInsReport.stats.uniqueMembers }}
          </p>
        </div>
      </div>

      <section>
        <div class="mb-3 flex items-center justify-between">
          <h2
            class="text-sm font-black uppercase tracking-widest text-text-muted"
          >
            Detalle de check-ins
          </h2>
          <button
            class="flex cursor-pointer items-center gap-1.5 rounded-full border border-stroke px-3 py-1.5 text-[10px] font-black text-text-muted transition hover:border-accent hover:text-accent"
            @click="exportCsv"
          >
            <Download class="h-3.5 w-3.5" />
            Exportar CSV
          </button>
        </div>
        <div class="overflow-hidden rounded-2xl border border-stroke bg-surface">
          <table class="w-full text-left">
            <thead>
              <tr
                class="border-b border-stroke text-[10px] uppercase tracking-widest text-text-dim"
              >
                <th class="px-5 py-3 font-bold">Socio</th>
                <th class="px-5 py-3 font-bold">Sede</th>
                <th class="px-5 py-3 font-bold">Método</th>
                <th class="px-5 py-3 font-bold">Resultado</th>
                <th class="px-5 py-3 text-right font-bold">Fecha</th>
              </tr>
            </thead>
            <tbody>
              <tr
                v-for="record in checkInsReport.checkIns"
                :key="record.id"
                class="border-t border-stroke"
              >
                <td class="px-5 py-3">
                  <button
                    class="cursor-pointer text-xs font-bold text-text-primary transition hover:text-accent hover:underline"
                    @click="navigateTo(`/clientes/${record.userId}`)"
                  >
                    {{ record.memberName }}
                  </button>
                </td>
                <td class="px-5 py-3 text-[11px] text-text-muted">
                  {{ branchName(record.branchId) }}
                </td>
                <td class="px-5 py-3 font-mono text-[10px] uppercase text-text-dim">
                  {{ record.method }}
                </td>
                <td class="px-5 py-3">
                  <span
                    class="rounded-full border px-2.5 py-0.5 text-[10px] font-black"
                    :class="
                      record.granted
                        ? 'border-emerald-400/30 bg-emerald-400/10 text-emerald-400'
                        : 'border-red-400/30 bg-red-400/10 text-red-400'
                    "
                  >
                    {{ record.granted ? 'OK' : 'DENEGADO' }}
                  </span>
                </td>
                <td class="px-5 py-3 text-right font-mono text-[10px] text-text-dim">
                  {{ formatDate(record.checkInAt) }}
                </td>
              </tr>
            </tbody>
          </table>
          <p
            v-if="checkInsReport.checkIns.length === 0"
            class="py-8 text-center text-xs font-semibold text-text-dim"
          >
            Sin check-ins en el rango seleccionado
          </p>
        </div>
      </section>
    </template>

    <template v-else-if="generated && adsReport">
      <div class="grid grid-cols-2 gap-4 md:grid-cols-4">
        <div class="rounded-2xl border border-stroke bg-surface p-4 text-center">
          <p class="text-[10px] font-bold uppercase tracking-widest text-text-dim">
            Impresiones
          </p>
          <p class="mt-1 text-xl font-black text-text-primary">
            {{ adsReport.stats.impressions.toLocaleString('es-MX') }}
          </p>
        </div>
        <div class="rounded-2xl border border-stroke bg-surface p-4 text-center">
          <p class="text-[10px] font-bold uppercase tracking-widest text-text-dim">
            Taps
          </p>
          <p class="mt-1 text-xl font-black text-text-primary">
            {{ adsReport.stats.taps.toLocaleString('es-MX') }}
          </p>
        </div>
        <div class="rounded-2xl border border-stroke bg-surface p-4 text-center">
          <p class="text-[10px] font-bold uppercase tracking-widest text-text-dim">
            CTR global
          </p>
          <p class="mt-1 text-xl font-black text-accent">
            {{ adsReport.stats.ctr }}%
          </p>
        </div>
        <div class="rounded-2xl border border-stroke bg-surface p-4 text-center">
          <p class="text-[10px] font-bold uppercase tracking-widest text-text-dim">
            Audiencia promos
          </p>
          <p class="mt-1 text-xl font-black text-text-primary">
            {{ adsReport.stats.optedInMembers.toLocaleString('es-MX') }}
          </p>
          <p class="text-[9px] text-text-dim">socios con promos de aliados</p>
        </div>
      </div>

      <section>
        <div class="mb-3 flex items-center justify-between">
          <h2
            class="text-sm font-black uppercase tracking-widest text-text-muted"
          >
            Rendimiento por anuncio
          </h2>
          <button
            class="flex cursor-pointer items-center gap-1.5 rounded-full border border-stroke px-3 py-1.5 text-[10px] font-black text-text-muted transition hover:border-accent hover:text-accent"
            @click="exportCsv"
          >
            <Download class="h-3.5 w-3.5" />
            Exportar CSV
          </button>
        </div>
        <div class="overflow-hidden rounded-2xl border border-stroke bg-surface">
          <table class="w-full text-left">
            <thead>
              <tr
                class="border-b border-stroke text-[10px] uppercase tracking-widest text-text-dim"
              >
                <th class="px-5 py-3 font-bold">Anuncio</th>
                <th class="px-5 py-3 font-bold">Sede</th>
                <th class="px-5 py-3 font-bold">Vigencia</th>
                <th class="px-5 py-3 font-bold">Estado</th>
                <th class="px-5 py-3 font-bold">Impresiones</th>
                <th class="px-5 py-3 font-bold">Taps</th>
                <th class="px-5 py-3 text-right font-bold">CTR</th>
              </tr>
            </thead>
            <tbody>
              <tr
                v-for="ad in adsReport.ads"
                :key="ad.id"
                class="border-t border-stroke"
              >
                <td class="px-5 py-3">
                  <div class="flex items-center gap-3">
                    <img
                      :src="ad.imageUrl"
                      :alt="ad.title"
                      class="h-9 w-14 rounded-lg border border-stroke object-cover"
                    />
                    <div>
                      <p class="text-xs font-bold text-text-primary">
                        {{ ad.advertiser }}
                      </p>
                      <p class="text-[10px] text-text-dim">{{ ad.title }}</p>
                    </div>
                  </div>
                </td>
                <td class="px-5 py-3 text-[11px] text-text-muted">
                  {{ ad.branchId ? branchName(ad.branchId) : 'Todas' }}
                </td>
                <td class="px-5 py-3 font-mono text-[10px] text-text-dim">
                  {{ new Date(ad.endsAt).toLocaleDateString('es-MX') }}
                </td>
                <td class="px-5 py-3">
                  <span
                    class="rounded-full border px-2.5 py-0.5 text-[10px] font-black"
                    :class="
                      ad.status === 'ACTIVE'
                        ? 'border-emerald-400/30 bg-emerald-400/10 text-emerald-400'
                        : 'border-stroke bg-base text-text-dim'
                    "
                  >
                    {{ ad.status === 'ACTIVE' ? 'ACTIVO' : 'PAUSADO' }}
                  </span>
                </td>
                <td class="px-5 py-3 text-[11px] font-bold text-text-primary">
                  {{ ad.impressions.toLocaleString('es-MX') }}
                </td>
                <td class="px-5 py-3 text-[11px] font-bold text-text-primary">
                  {{ ad.taps.toLocaleString('es-MX') }}
                </td>
                <td class="px-5 py-3 text-right">
                  <span
                    class="rounded-full bg-accent/15 px-2 py-0.5 text-[10px] font-black text-accent"
                  >
                    {{
                      ad.impressions > 0
                        ? ((ad.taps / ad.impressions) * 100).toFixed(1) + '%'
                        : '—'
                    }}
                  </span>
                </td>
              </tr>
            </tbody>
          </table>
          <p
            v-if="adsReport.ads.length === 0"
            class="py-8 text-center text-xs font-semibold text-text-dim"
          >
            Sin anuncios en el rango seleccionado
          </p>
        </div>
        <p class="mt-2 text-[10px] text-text-dim">
          Este reporte es el que el comercial le muestra al anunciante para
          justificar el costo del espacio publicitario.
        </p>
      </section>
    </template>

    <template v-else-if="generated && staffReport">
      <section class="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div class="spectra-card p-5">
          <p class="spectra-kpi-label">Total checadas</p>
          <p class="spectra-kpi-value mt-2 text-2xl">{{ staffReport.length }}</p>
        </div>
        <div class="spectra-card p-5">
          <p class="spectra-kpi-label">Entradas registradas</p>
          <p class="spectra-kpi-value mt-2 text-2xl text-emerald-500">
            {{ staffReport.filter((r) => r.action === 'in').length }}
          </p>
        </div>
        <div class="spectra-card p-5">
          <p class="spectra-kpi-label">Salidas registradas</p>
          <p class="spectra-kpi-value mt-2 text-2xl text-amber-500">
            {{ staffReport.filter((r) => r.action === 'out').length }}
          </p>
        </div>
      </section>

      <section class="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <!-- Gráfica diaria Entradas vs Salidas -->
        <div class="spectra-card p-5 lg:col-span-7">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p class="spectra-kpi-label">Tendencia del periodo</p>
              <h3 class="mt-0.5 text-base font-bold text-text-primary">
                Entradas y salidas por día
              </h3>
            </div>
            <div class="flex items-center gap-3 text-[11px] font-semibold text-text-muted">
              <span class="flex items-center gap-1.5">
                <span class="h-2 w-2 rounded-full bg-emerald-500" />
                Entradas
              </span>
              <span class="flex items-center gap-1.5">
                <span class="h-2 w-2 rounded-full bg-amber-500" />
                Salidas
              </span>
            </div>
          </div>

          <div
            v-if="staffDailyChart.length === 0"
            class="mt-6 flex h-36 items-center justify-center text-xs text-text-dim"
          >
            Sin datos suficientes en este rango
          </div>
          <div v-else class="mt-5 flex h-40 items-end gap-3 border-b border-stroke pb-2">
            <div
              v-for="day in staffDailyChart"
              :key="day.label"
              class="flex flex-1 flex-col items-center justify-end gap-1.5"
            >
              <div class="flex items-end gap-1">
                <div
                  class="w-3 rounded-t-sm bg-emerald-500 transition-all"
                  :style="{
                    height: `${Math.max(6, Math.round((day.inCount / staffDailyMax) * 108))}px`,
                  }"
                  :title="`${day.label}: ${day.inCount} entradas`"
                />
                <div
                  class="w-3 rounded-t-sm bg-amber-500 transition-all"
                  :style="{
                    height: `${Math.max(6, Math.round((day.outCount / staffDailyMax) * 108))}px`,
                  }"
                  :title="`${day.label}: ${day.outCount} salidas`"
                />
              </div>
              <span class="text-[10px] font-semibold text-text-dim">
                {{ day.label }}
              </span>
            </div>
          </div>
        </div>

        <!-- Ranking de actividad por integrante -->
        <div class="spectra-card p-5 lg:col-span-5">
          <p class="spectra-kpi-label">Participación del equipo</p>
          <h3 class="mt-0.5 text-base font-bold text-text-primary">
            Checadas por integrante
          </h3>

          <div
            v-if="staffByPerson.length === 0"
            class="mt-6 flex h-36 items-center justify-center text-xs text-text-dim"
          >
            Sin registros en este rango
          </div>
          <div v-else class="mt-4 space-y-3">
            <div v-for="p in staffByPerson.slice(0, 5)" :key="p.name">
              <div class="flex items-center justify-between text-xs">
                <span class="truncate font-bold text-text-primary">
                  {{ p.name }}
                  <span class="ml-1 font-normal text-text-dim">· {{ p.role }}</span>
                </span>
                <span class="shrink-0 font-bold text-text-primary tabular-nums">
                  {{ p.count }}
                  <span v-if="p.minutes > 0" class="text-[10px] font-medium text-text-dim">
                    ({{ Math.floor(p.minutes / 60) }}h {{ p.minutes % 60 }}m)
                  </span>
                </span>
              </div>
              <div class="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-surface-elevated">
                <div
                  class="h-full rounded-full bg-accent"
                  :style="{ width: `${Math.round((p.count / staffPersonMax) * 100)}%` }"
                />
              </div>
            </div>
          </div>
        </div>
      </section>

      <section class="spectra-card overflow-hidden">
        <div class="overflow-x-auto">
          <table class="w-full text-left text-xs">
            <thead class="border-b border-stroke bg-surface-elevated/60 text-[10px] font-bold uppercase tracking-wider text-text-dim">
              <tr>
                <th class="px-5 py-3">Personal</th>
                <th class="px-5 py-3">Puesto</th>
                <th class="px-5 py-3">Sede</th>
                <th class="px-5 py-3">Movimiento</th>
                <th class="px-5 py-3">Validación</th>
                <th class="px-5 py-3">Duración</th>
                <th class="px-5 py-3 text-right">Fecha y hora</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-stroke">
              <tr v-for="row in staffReport" :key="row.id" class="hover:bg-base/40">
                <td class="px-5 py-3 font-bold text-text-primary">{{ row.personName }}</td>
                <td class="px-5 py-3 text-text-muted">{{ row.roleLabel }}</td>
                <td class="px-5 py-3 text-text-muted">{{ branchName(row.branchId) }}</td>
                <td class="px-5 py-3">
                  <span
                    class="rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase"
                    :class="
                      row.action === 'in'
                        ? 'bg-emerald-500/15 text-emerald-500'
                        : 'bg-amber-500/15 text-amber-500'
                    "
                  >
                    {{ row.action === 'in' ? 'Entrada' : 'Salida' }}
                  </span>
                </td>
                <td class="px-5 py-3">
                  <span
                    class="rounded-full px-2 py-0.5 text-[10px] font-bold"
                    :class="
                      row.geoStatus === 'in_branch'
                        ? 'bg-emerald-500/15 text-emerald-500'
                        : row.geoStatus === 'out_of_range'
                          ? 'bg-red-500/15 text-red-500'
                          : 'bg-surface-elevated text-text-dim'
                    "
                  >
                    {{
                      row.geoStatus === 'in_branch'
                        ? 'En sede ✓'
                        : row.geoStatus === 'out_of_range'
                          ? `Fuera (${row.distanceMeters ?? '?'}m)`
                          : 'PIN + IP'
                    }}
                  </span>
                </td>
                <td class="px-5 py-3 text-text-muted tabular-nums">
                  {{
                    row.durationMinutes
                      ? `${Math.floor(row.durationMinutes / 60)}h ${row.durationMinutes % 60}m`
                      : '—'
                  }}
                </td>
                <td class="px-5 py-3 text-right font-mono text-[11px] text-text-dim">
                  {{
                    new Intl.DateTimeFormat('es-MX', {
                      timeZone: 'America/Mexico_City',
                      day: '2-digit',
                      month: 'short',
                      hour: '2-digit',
                      minute: '2-digit',
                    }).format(new Date(row.createdAt))
                  }}
                </td>
              </tr>
            </tbody>
          </table>
          <p
            v-if="staffReport.length === 0"
            class="py-8 text-center text-xs font-semibold text-text-dim"
          >
            Sin checadas de personal en el rango seleccionado
          </p>
        </div>
      </section>
    </template>

    <div
      v-else-if="!pending"
      class="rounded-2xl border border-dashed border-stroke bg-surface p-10 text-center"
    >
      <FileBarChart class="mx-auto h-8 w-8 text-text-dim" />
      <p class="mt-3 text-xs font-semibold text-text-dim">
        Configura el tipo, el rango de fechas y la sede, luego genera el
        reporte.
      </p>
    </div>
  </div>
</template>
