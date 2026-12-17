<script setup lang="ts">
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Brain,
  CalendarCheck2,
  CheckCircle2,
  Clock3,
  DollarSign,
  Flame,
  ShoppingBag,
  Sparkles,
  User,
  Users,
} from '@lucide/vue';

const {
  branches,
  recentCheckIns,
  traffic,
  branchTraffic,
  kpis: staticKpis,
  pending,
  start,
  stop,
  adjust,
  setCapacity,
  adjusting,
} = useDashboardRealtime();
const { closing } = useCloseDay();
const { session } = useAuth();
const runtimeConfig = useRuntimeConfig();

/// Acceso a IA y configuración
const isAiEnabled = computed(
  () => Boolean(runtimeConfig.public.features?.churnRetention),
);
const canViewAi = computed(
  () => session.value?.role === 'ADMIN' || session.value?.role === 'MANAGER',
);

const aiKpis = ref({
  highRisk: 0,
  mediumRisk: 0,
  lowRisk: 0,
  totalActive: 0,
  savedRevenue30d: 0,
  recoveredMembers30d: 0,
});
const aiTopMembers = ref<any[]>([]);
const aiLoading = ref(true);

const opsBookings = ref<any[]>([]);
const opsSales = ref<any[]>([]);
const opsLoading = ref(true);

const todayKey = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Mexico_City',
}).format(new Date());

async function loadOpsData(): Promise<void> {
  opsLoading.value = true;
  try {
    const [bookingsRes, salesRes] = await Promise.all([
      $api<any>('/api/bookings').catch(() => ({ bookings: [] })),
      $api<any>('/api/pos/sales', { query: { limit: 50 } }).catch(() => ({ sales: [] })),
    ]);
    opsBookings.value = Array.isArray(bookingsRes?.bookings)
      ? bookingsRes.bookings
      : Array.isArray(bookingsRes)
        ? bookingsRes
        : [];
    opsSales.value = Array.isArray(salesRes?.sales)
      ? salesRes.sales
      : Array.isArray(salesRes)
        ? salesRes
        : [];
  } finally {
    opsLoading.value = false;
  }
}

const todayBookings = computed(() =>
  opsBookings.value.filter(
    (b) => (b.slot_date || b.date || '').slice(0, 10) === todayKey,
  ),
);

const confirmedBookingsToday = computed(() =>
  todayBookings.value.filter((b) => b.status === 'confirmed'),
);

const bookingsRevenueToday = computed(() =>
  confirmedBookingsToday.value.reduce(
    (sum, b) => sum + Number(b.total_mxn ?? b.amount_mxn ?? b.price_mxn ?? 0),
    0,
  ),
);

const todaySales = computed(() =>
  opsSales.value.filter((s) => {
    const raw = s.created_at?._seconds
      ? new Date(s.created_at._seconds * 1000).toISOString().slice(0, 10)
      : String(s.created_at || s.date || '').slice(0, 10);
    return raw === todayKey;
  }),
);

const posRevenueToday = computed(() =>
  todaySales.value.reduce((sum, s) => sum + Number(s.total_mxn ?? 0), 0),
);

const totalRevenueToday = computed(
  () => bookingsRevenueToday.value + posRevenueToday.value,
);

const avgTicketToday = computed(() => {
  const count = confirmedBookingsToday.value.length + todaySales.value.length;
  return count > 0 ? Math.round(totalRevenueToday.value / count) : 0;
});

const trafficMax = computed(() =>
  Math.max(1, ...traffic.value.map((p) => p.value)),
);

function formatMoney(amount: number): string {
  return new Intl.NumberFormat('es-MX', {
    style: 'currency',
    currency: 'MXN',
    maximumFractionDigits: 0,
  }).format(amount || 0);
}

function formatTime(ms: number): string {
  return new Intl.DateTimeFormat('es-MX', {
    timeZone: 'America/Mexico_City',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(ms));
}

function branchName(branchId: string): string {
  return branches.value.find((b) => b.id === branchId)?.name ?? branchId;
}

async function loadAiData(): Promise<void> {
  if (!isAiEnabled.value || !canViewAi.value) return;
  aiLoading.value = true;
  try {
    const res = await $api<any>('/api/analytics/churn-members', {
      query: { risk_level: 'all', limit: 6 },
    });
    if (res.kpis) {
      aiKpis.value = res.kpis;
    }
    if (res.members) {
      aiTopMembers.value = res.members
        .filter((m: any) => m.churn_risk_level === 'high' || m.combined_risk >= 0.5)
        .slice(0, 3);
    }
  } catch (err) {
    console.error('Error cargando métricas IA en Dashboard:', err);
  } finally {
    aiLoading.value = false;
  }
}

/// Todos ven el aforo de todas las sedes; editarlo es admin (cualquiera)
/// o gerente de la sede — recepcionista es solo lectura.
function canAdjust(branchId: string): boolean {
  const role = session.value?.role;
  if (role === 'ADMIN') return true;
  return role === 'MANAGER' && branchId === session.value?.branchId;
}

onMounted(() => {
  start();
  void loadAiData();
  void loadOpsData();
});
onBeforeUnmount(() => stop());

const trafficValues = computed(() =>
  traffic.value.map((point) => point.value),
);

function sliceSpark(values: number[], offset: number): number[] {
  if (values.length < 6) return values;
  return values.slice(offset, offset + 9);
}

/// membersToday se calcula en vivo desde el listener de check-ins
const membersToday = computed(() =>
  recentCheckIns.value.filter((c) => c.granted).length,
);

/// Aforo promedio calculado en vivo desde branches
const avgOccupancy = computed(() => {
  if (branches.value.length === 0) return 0;
  const sum = branches.value.reduce(
    (acc, b) => acc + b.currentCapacity / Math.max(1, b.maxCapacity),
    0,
  );
  return Math.round((sum / branches.value.length) * 100);
});

/// Sede más concurrida en vivo
const busiestBranch = computed(() => {
  if (branches.value.length === 0) return '—';
  const sorted = [...branches.value].sort(
    (a, b) =>
      b.currentCapacity / Math.max(1, b.maxCapacity) -
      a.currentCapacity / Math.max(1, a.maxCapacity),
  );
  return sorted[0]?.name ?? '—';
});

const kpis = computed(() => {
  const values = trafficValues.value;
  return [
    {
      label: 'Socios hoy',
      value: String(membersToday.value),
      trend: staticKpis.value?.trends.membersToday ?? 0,
      spark: sliceSpark(values, 0),
      icon: Users,
    },
    {
      label: 'Aforo promedio',
      value: `${avgOccupancy.value}%`,
      trend: staticKpis.value?.trends.avgOccupancy ?? 0,
      spark: sliceSpark(values, 1),
      icon: Activity,
    },
    {
      label: 'Sede más concurrida',
      value: busiestBranch.value,
      trend: staticKpis.value?.trends.busiestBranch ?? 0,
      spark: sliceSpark(values, 2),
      icon: Flame,
    },
    {
      label: 'Hora pico estimada',
      value: staticKpis.value?.peakHour ?? '—',
      trend: staticKpis.value?.trends.peakHour ?? 0,
      spark: sliceSpark(values, 3),
      icon: Clock3,
    },
  ];
});
/// Si hay más de 4 sedes, se distribuyen en filas de 3 columnas;
/// si son 4 o menos, se muestran hasta en 4 columnas.
const branchesGridClass = computed(() =>
  branches.value.length > 4
    ? 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3'
    : 'grid-cols-1 sm:grid-cols-2 xl:grid-cols-4',
);
</script>

<template>
  <div class="space-y-6">
    <section class="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
      <template v-if="pending && branches.length === 0">
        <div
          v-for="i in 4"
          :key="i"
          class="animate-pulse rounded-2xl border border-stroke bg-surface p-5"
        >
          <div class="flex items-start justify-between">
            <div class="h-3 w-20 rounded bg-surface-elevated" />
            <div class="h-8 w-8 rounded-xl bg-surface-elevated" />
          </div>
          <div class="mt-4 h-8 w-16 rounded bg-surface-elevated" />
          <div class="mt-3 h-6 w-full rounded bg-surface-elevated" />
        </div>
      </template>
      <StatCard
        v-for="kpi in kpis"
        v-else
        :key="kpi.label"
        :label="kpi.label"
        :value="kpi.value"
        :trend="kpi.trend"
        :spark="kpi.spark"
        :icon="kpi.icon"
      />
    </section>

    <!-- Si hay 1 sola sucursal: Aforo (4 cols) + Ocupación e ingresos (8 cols) alineados -->
    <section
      v-if="branches.length <= 1"
      class="grid grid-cols-1 gap-4 lg:grid-cols-12"
    >
      <div class="flex flex-col lg:col-span-4">
        <div class="mb-3 flex items-center justify-between">
          <h2 class="spectra-kpi-label">
            Aforo en vivo
          </h2>
          <span class="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-widest text-text-dim">
            <span class="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-400" />
            Tiempo real
          </span>
        </div>

        <div
          v-if="pending && branches.length === 0"
          class="flex-1 animate-pulse rounded-2xl border border-stroke bg-surface p-5"
        >
          <div class="flex items-start justify-between">
            <div class="space-y-2">
              <div class="h-4 w-24 rounded bg-surface-elevated" />
              <div class="h-3 w-32 rounded bg-surface-elevated" />
            </div>
            <div class="h-5 w-14 rounded-full bg-surface-elevated" />
          </div>
          <div class="mt-4 h-7 w-16 rounded bg-surface-elevated" />
          <div class="mt-2 h-2 rounded-full bg-surface-elevated" />
        </div>
        <BranchCard
          v-else-if="branches[0]"
          :branch="branches[0]"
          :traffic="branchTraffic[branches[0].id]"
          :can-adjust="canAdjust(branches[0].id)"
          :busy="adjusting.includes(branches[0].id)"
          :closing="closing.includes(branches[0].id)"
          class="flex-1"
          @adjust="(delta: number) => adjust(branches[0]!.id, delta)"
          @set="(value: number) => setCapacity(branches[0]!.id, value)"
        />
      </div>

      <!-- Gráfica principal de ocupación por hora -->
      <div class="spectra-card flex flex-col justify-between p-5 lg:col-span-8">
        <div>
          <div class="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p class="spectra-kpi-label">Ocupación e ingresos del día</p>
              <div class="mt-1 flex items-baseline gap-2.5">
                <h2 class="spectra-kpi-value text-2xl">
                  {{ formatMoney(totalRevenueToday) }}
                </h2>
                <span class="rounded-full bg-emerald-500/10 px-2 py-0.5 text-[10px] font-bold text-emerald-500">
                  Hoy · Tiempo real
                </span>
              </div>
            </div>
            <div class="flex items-center gap-4 text-xs">
              <span class="flex items-center gap-1.5 font-semibold text-text-muted">
                <span class="h-2 w-2 rounded-full bg-accent" />
                Afluencia por hora
              </span>
            </div>
          </div>

          <div class="mt-5 flex h-40 items-end gap-1.5 border-b border-stroke pb-2">
            <div
              v-if="traffic.length === 0"
              class="flex h-full w-full items-center justify-center text-xs text-text-dim"
            >
              Sin registros de tráfico por hora todavía
            </div>
            <div
              v-for="point in traffic"
              v-else
              :key="point.hour"
              class="group flex flex-1 flex-col items-center justify-end gap-1.5"
            >
              <span class="text-[10px] font-bold text-text-dim opacity-0 transition group-hover:opacity-100 tabular-nums">
                {{ point.value }}
              </span>
              <div
                class="w-full max-w-[26px] rounded-t-md bg-accent/80 transition-all group-hover:bg-accent"
                :style="{
                  height: `${Math.max(8, Math.round((point.value / trafficMax) * 110))}px`,
                }"
              />
            </div>
          </div>

          <div v-if="traffic.length > 0" class="mt-1.5 flex justify-between text-[10px] font-semibold text-text-dim tabular-nums">
            <span>{{ traffic[0]?.hour }}</span>
            <span>{{ traffic[Math.floor(traffic.length / 2)]?.hour }}</span>
            <span>{{ traffic[traffic.length - 1]?.hour }}</span>
          </div>
        </div>

        <div class="mt-4 grid grid-cols-3 gap-3 border-t border-stroke pt-4">
          <div>
            <p class="text-[10px] font-semibold uppercase tracking-wider text-text-dim">
              Reservas hoy
            </p>
            <p class="mt-0.5 text-sm font-bold text-text-primary tabular-nums">
              {{ formatMoney(bookingsRevenueToday) }}
            </p>
          </div>
          <div>
            <p class="text-[10px] font-semibold uppercase tracking-wider text-text-dim">
              Caja POS hoy
            </p>
            <p class="mt-0.5 text-sm font-bold text-text-primary tabular-nums">
              {{ formatMoney(posRevenueToday) }}
            </p>
          </div>
          <div>
            <p class="text-[10px] font-semibold uppercase tracking-wider text-text-dim">
              Ticket promedio
            </p>
            <p class="mt-0.5 text-sm font-bold text-text-primary tabular-nums">
              {{ formatMoney(avgTicketToday) }}
            </p>
          </div>
        </div>
      </div>
    </section>

    <!-- Multi-sucursal: rejilla completa de sedes + gráfica arriba -->
    <template v-else>
      <section>
        <div class="mb-3 flex items-center justify-between">
          <h2 class="spectra-kpi-label">
            Aforo en vivo por sucursal
          </h2>
          <span class="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-widest text-text-dim">
            <span class="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-400" />
            Tiempo real
          </span>
        </div>

        <div class="grid gap-4" :class="branchesGridClass">
          <BranchCard
            v-for="branch in branches"
            :key="branch.id"
            :branch="branch"
            :traffic="branchTraffic[branch.id]"
            :can-adjust="canAdjust(branch.id)"
            :busy="adjusting.includes(branch.id)"
            :closing="closing.includes(branch.id)"
            @adjust="(delta: number) => adjust(branch.id, delta)"
            @set="(value: number) => setCapacity(branch.id, value)"
          />
        </div>
      </section>

      <section class="spectra-card p-5">
        <div class="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p class="spectra-kpi-label">Ocupación e ingresos del día</p>
            <div class="mt-1 flex items-baseline gap-2.5">
              <h2 class="spectra-kpi-value text-2xl">
                {{ formatMoney(totalRevenueToday) }}
              </h2>
              <span class="rounded-full bg-emerald-500/10 px-2 py-0.5 text-[10px] font-bold text-emerald-500">
                Hoy · Tiempo real
              </span>
            </div>
          </div>
          <span class="flex items-center gap-1.5 text-xs font-semibold text-text-muted">
            <span class="h-2 w-2 rounded-full bg-accent" />
            Afluencia por hora
          </span>
        </div>
        <div class="mt-5 flex h-36 items-end gap-1.5 border-b border-stroke pb-2">
          <div
            v-for="point in traffic"
            :key="point.hour"
            class="group flex flex-1 flex-col items-center justify-end gap-1.5"
          >
            <div
              class="w-full max-w-[26px] rounded-t-md bg-accent/80 transition-all group-hover:bg-accent"
              :style="{
                height: `${Math.max(8, Math.round((point.value / trafficMax) * 100))}px`,
              }"
            />
          </div>
        </div>
      </section>
    </template>

    <!-- Fila inferior Spectra: Resumen operativo (5 cols) + Actividad reciente (7 cols) -->
    <section class="grid grid-cols-1 gap-4 lg:grid-cols-12">
      <!-- Resumen operativo del día -->
      <div class="spectra-card flex flex-col justify-between p-5 lg:col-span-5">
        <div>
          <p class="spectra-kpi-label">Resumen operativo hoy</p>
          <p class="mt-1 text-base font-bold text-text-primary">
            Pulso del club
          </p>

          <div class="mt-4 space-y-3.5">
            <div>
              <div class="flex items-center justify-between text-xs">
                <span class="flex items-center gap-1.5 font-semibold text-text-muted">
                  <CalendarCheck2 class="h-3.5 w-3.5 text-accent" />
                  Reservas confirmadas
                </span>
                <span class="font-bold text-text-primary tabular-nums">
                  {{ confirmedBookingsToday.length }}
                </span>
              </div>
              <div class="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-surface-elevated">
                <div
                  class="h-full rounded-full bg-accent"
                  :style="{
                    width: `${Math.min(100, confirmedBookingsToday.length * 12)}%`,
                  }"
                />
              </div>
            </div>

            <div>
              <div class="flex items-center justify-between text-xs">
                <span class="flex items-center gap-1.5 font-semibold text-text-muted">
                  <Users class="h-3.5 w-3.5 text-emerald-500" />
                  Check-ins concedidos
                </span>
                <span class="font-bold text-text-primary tabular-nums">
                  {{ membersToday }}
                </span>
              </div>
              <div class="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-surface-elevated">
                <div
                  class="h-full rounded-full bg-emerald-500"
                  :style="{
                    width: `${Math.min(100, membersToday * 8)}%`,
                  }"
                />
              </div>
            </div>

            <div>
              <div class="flex items-center justify-between text-xs">
                <span class="flex items-center gap-1.5 font-semibold text-text-muted">
                  <ShoppingBag class="h-3.5 w-3.5 text-amber-500" />
                  Ventas POS
                </span>
                <span class="font-bold text-text-primary tabular-nums">
                  {{ todaySales.length }}
                </span>
              </div>
              <div class="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-surface-elevated">
                <div
                  class="h-full rounded-full bg-amber-500"
                  :style="{
                    width: `${Math.min(100, todaySales.length * 10)}%`,
                  }"
                />
              </div>
            </div>
          </div>
        </div>

        <div class="mt-5 grid grid-cols-2 gap-2 border-t border-stroke pt-4">
          <NuxtLink
            to="/reservaciones"
            class="flex cursor-pointer items-center justify-center rounded-xl border border-stroke bg-surface-elevated px-3 py-2 text-xs font-bold text-text-primary transition hover:border-accent"
          >
            Ver reservas
          </NuxtLink>
          <NuxtLink
            to="/pos"
            class="flex cursor-pointer items-center justify-center rounded-xl bg-accent px-3 py-2 text-xs font-bold text-white transition hover:opacity-90"
          >
            Abrir POS
          </NuxtLink>
        </div>
      </div>

      <!-- Actividad reciente en tiempo real -->
      <div class="spectra-card flex flex-col overflow-hidden lg:col-span-7">
        <div class="flex items-center justify-between border-b border-stroke px-5 py-3.5">
          <div>
            <p class="spectra-kpi-label">Actividad en tiempo real</p>
            <p class="mt-0.5 text-base font-bold text-text-primary">
              Últimos accesos registrados
            </p>
          </div>
          <NuxtLink
            to="/recepcion"
            class="cursor-pointer text-xs font-bold text-accent transition hover:underline"
          >
            Ver bitácora
          </NuxtLink>
        </div>

        <div
          v-if="recentCheckIns.length === 0"
          class="flex flex-1 items-center justify-center px-5 py-10 text-center text-xs text-text-dim"
        >
          Aún no hay accesos registrados hoy.
        </div>
        <div v-else class="divide-y divide-stroke">
          <div
            v-for="item in recentCheckIns.slice(0, 6)"
            :key="item.id"
            class="flex items-center justify-between gap-3 px-5 py-3 text-xs"
          >
            <div class="min-w-0">
              <p class="truncate font-bold text-text-primary">
                {{ item.memberName || 'Cliente' }}
              </p>
              <p class="text-[11px] text-text-dim">
                {{ branchName(item.branchId) }} · {{ formatTime(item.checkInAt) }}
              </p>
            </div>
            <span
              class="shrink-0 rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase"
              :class="
                item.granted
                  ? 'bg-emerald-500/15 text-emerald-500'
                  : 'bg-red-500/15 text-red-500'
              "
            >
              {{ item.granted ? 'Concedido' : 'Denegado' }}
            </span>
          </div>
        </div>
      </div>
    </section>

    <!-- Bloque de Métricas IA · Diagnóstico de Retención y Salud de Socios -->
    <section v-if="isAiEnabled && canViewAi" class="space-y-4">
      <div class="flex flex-wrap items-center justify-between gap-3">
        <div class="flex items-center gap-2.5">
          <div class="flex h-8 w-8 items-center justify-center rounded-xl bg-accent/15 text-accent">
            <Brain class="h-4 w-4" />
          </div>
          <div>
            <div class="flex items-center gap-2">
              <h2 class="spectra-kpi-label">
                Diagnóstico de Retención IA
              </h2>
              <span class="rounded-full border border-accent/30 bg-accent/10 px-2 py-0.5 text-[10px] font-black text-accent">
                Modelo ML + Gemini
              </span>
            </div>
          </div>
        </div>

        <NuxtLink
          to="/retencion"
          class="flex cursor-pointer items-center gap-1.5 rounded-full border border-stroke bg-surface px-4 py-1.5 text-[11px] font-bold text-text-muted transition hover:border-accent hover:text-text-primary"
        >
          <span>Ir a IA Reportes</span>
          <ArrowRight class="h-3.5 w-3.5" />
        </NuxtLink>
      </div>

      <!-- Tarjetas de Métricas IA -->
      <div class="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <!-- Ingresos Salvados -->
        <div class="rounded-2xl border border-emerald-500/30 bg-emerald-500/5 p-4 transition hover:border-emerald-500/50">
          <div class="flex items-center justify-between">
            <div class="flex items-center gap-2">
              <div class="rounded-xl bg-emerald-500/15 p-2 text-emerald-400">
                <DollarSign class="h-4 w-4" />
              </div>
              <p class="text-[10px] font-bold uppercase tracking-widest text-text-dim">
                Ingresos Salvados
              </p>
            </div>
            <span class="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[9px] font-black text-emerald-400">
              30 DÍAS
            </span>
          </div>
          <p class="mt-3 text-2xl font-black text-emerald-400">
            {{ formatMoney(aiKpis.savedRevenue30d) }}
          </p>
          <p class="mt-1 text-[11px] font-semibold text-text-dim">
            {{ aiKpis.recoveredMembers30d }} socios recuperados
          </p>
        </div>

        <!-- Riesgo Alto -->
        <div class="rounded-2xl border border-red-500/30 bg-red-500/5 p-4 transition hover:border-red-500/50">
          <div class="flex items-center justify-between">
            <div class="flex items-center gap-2">
              <div class="rounded-xl bg-red-500/15 p-2 text-red-400">
                <AlertTriangle class="h-4 w-4" />
              </div>
              <p class="text-[10px] font-bold uppercase tracking-widest text-text-dim">
                Riesgo Alto
              </p>
            </div>
            <span class="rounded-full bg-red-500/15 px-2 py-0.5 text-[9px] font-black text-red-400">
              URGENTE
            </span>
          </div>
          <p class="mt-3 text-2xl font-black text-red-400">
            {{ aiKpis.highRisk }}
          </p>
          <p class="mt-1 text-[11px] font-semibold text-text-dim">
            &gt;65% prob. de deserción
          </p>
        </div>

        <!-- Riesgo Medio -->
        <div class="rounded-2xl border border-amber-500/30 bg-amber-500/5 p-4 transition hover:border-amber-500/50">
          <div class="flex items-center justify-between">
            <div class="flex items-center gap-2">
              <div class="rounded-xl bg-amber-500/15 p-2 text-amber-400">
                <User class="h-4 w-4" />
              </div>
              <p class="text-[10px] font-bold uppercase tracking-widest text-text-dim">
                Riesgo Medio
              </p>
            </div>
            <span class="rounded-full bg-amber-500/15 px-2 py-0.5 text-[9px] font-black text-amber-400">
              ALERTA
            </span>
          </div>
          <p class="mt-3 text-2xl font-black text-amber-400">
            {{ aiKpis.mediumRisk }}
          </p>
          <p class="mt-1 text-[11px] font-semibold text-text-dim">
            35–65% asistencia a la baja
          </p>
        </div>

        <!-- Tasa de Retención / Fidelizados -->
        <div class="rounded-2xl border border-stroke bg-surface p-4 transition hover:border-accent/40">
          <div class="flex items-center justify-between">
            <div class="flex items-center gap-2">
              <div class="rounded-xl bg-accent/15 p-2 text-accent">
                <CheckCircle2 class="h-4 w-4" />
              </div>
              <p class="text-[10px] font-bold uppercase tracking-widest text-text-dim">
                Fidelizados
              </p>
            </div>
            <span class="rounded-full bg-accent/15 px-2 py-0.5 text-[9px] font-black text-accent">
              SALUDABLE
            </span>
          </div>
          <p class="mt-3 text-2xl font-black text-text-primary">
            {{ aiKpis.lowRisk }}
            <span class="text-xs font-bold text-text-dim">/ {{ aiKpis.totalActive }}</span>
          </p>
          <p class="mt-1 text-[11px] font-semibold text-text-dim">
            {{ ((aiKpis.lowRisk / Math.max(1, aiKpis.totalActive)) * 100).toFixed(0) }}% retención estable
          </p>
        </div>
      </div>

      <!-- Ticker de Atención Rápida con Socios en Mayor Riesgo -->
      <div v-if="aiTopMembers.length" class="overflow-hidden rounded-2xl border border-stroke bg-surface">
        <div class="flex items-center justify-between border-b border-stroke px-5 py-3">
          <div class="flex items-center gap-2">
            <span class="text-xs font-black uppercase tracking-wider text-text-primary">
              Atención recomendada por IA
            </span>
            <span class="rounded-full bg-red-500/15 px-2 py-0.5 text-[10px] font-black text-red-400">
              {{ aiKpis.highRisk }} requieren contacto
            </span>
          </div>
          <span class="text-[11px] font-medium text-text-dim">
            Jugadas contextuales sugeridas
          </span>
        </div>

        <div class="divide-y divide-stroke">
          <div
            v-for="m in aiTopMembers"
            :key="m.id"
            class="flex flex-col gap-3 p-4 transition hover:bg-base/40 sm:flex-row sm:items-center sm:justify-between"
          >
            <div class="flex items-center gap-3">
              <div class="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-red-500/15 text-xs font-black text-red-400">
                {{ (m.combined_risk * 100).toFixed(0) }}%
              </div>
              <div>
                <div class="flex flex-wrap items-center gap-2">
                  <NuxtLink :to="`/clientes/${m.id}`" class="text-xs font-black text-text-primary transition hover:text-accent">
                    {{ m.name }}
                  </NuxtLink>
                  <span class="rounded-full border border-stroke bg-base px-2 py-0.5 text-[9px] font-bold text-text-muted">
                    {{ branchName(m.branch_id) }}
                  </span>
                  <span
                    v-if="m.days_since_last_visit >= 7"
                    class="rounded-full bg-red-500/10 px-2 py-0.5 text-[9px] font-bold text-red-400"
                  >
                    {{ m.days_since_last_visit }}d sin asistir
                  </span>
                </div>
                <p class="mt-0.5 text-[11px] text-text-dim">
                  {{ m.churn_top_factors?.[0] || 'Patrón de baja asistencia detectado por el modelo' }}
                </p>
              </div>
            </div>

            <NuxtLink
              to="/retencion"
              class="flex shrink-0 cursor-pointer items-center gap-1.5 rounded-full bg-accent px-4 py-1.5 text-[11px] font-black text-base transition hover:opacity-90"
            >
              <Sparkles class="h-3.5 w-3.5" />
              <span>Ejecutar Jugada</span>
            </NuxtLink>
          </div>
        </div>
      </div>
    </section>
  </div>
</template>
