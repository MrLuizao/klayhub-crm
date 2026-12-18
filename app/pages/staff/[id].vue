<script setup lang="ts">
import { ArrowLeft, Download } from '@lucide/vue';

import type { Branch } from '#shared/types';

interface StaffPersonDetail {
  id: string;
  name: string;
  roleLabel: string;
  area: string;
  branchId: string;
  active: boolean;
  kind: 'staff';
}

interface StaffCheckLog {
  id: string;
  personId: string;
  personName: string;
  action: 'in' | 'out';
  branchId: string;
  geoStatus?: 'in_branch' | 'out_of_range' | 'no_gps';
  distanceMeters?: number | null;
  durationMinutes?: number | null;
  createdAt: number;
}

const route = useRoute();
const { session } = useAuth();

const staffDetail = ref<StaffPersonDetail | null>(null);
const branches = ref<Branch[]>([]);
const checkLogs = ref<StaffCheckLog[]>([]);
const pending = ref(true);

async function load(): Promise<void> {
  if (!session.value?.email) {
    pending.value = false;
    return;
  }
  pending.value = true;
  try {
    const sid = String(route.params.id ?? '');
    const [branchList, personRes, attRes] = await Promise.all([
      $api<Branch[]>('/api/branches').catch(() => []),
      $api<StaffPersonDetail>(`/api/staff/${sid}`).catch(() => null),
      $api<{ logs: StaffCheckLog[] }>('/api/staff/attendance').catch(() => ({
        logs: [],
      })),
    ]);
    branches.value = branchList;
    staffDetail.value = personRes;
    const personName = (personRes?.name ?? '').toLowerCase();
    checkLogs.value = (attRes.logs ?? []).filter(
      (l) => l.personId === sid || (personName && l.personName.toLowerCase() === personName),
    );
  } finally {
    pending.value = false;
  }
}

onMounted(() => {
  void load();
});

watch(
  () => session.value?.email,
  (email) => {
    if (email) void load();
  },
);

const checkDailySummary = computed(() => {
  const map = new Map<string, { label: string; inCount: number; outCount: number }>();
  for (const log of checkLogs.value) {
    const key = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Mexico_City',
    }).format(new Date(log.createdAt));
    const label = new Intl.DateTimeFormat('es-MX', {
      timeZone: 'America/Mexico_City',
      day: '2-digit',
      month: 'short',
    }).format(new Date(log.createdAt));
    const cur = map.get(key) ?? { label, inCount: 0, outCount: 0 };
    if (log.action === 'in') cur.inCount++;
    else cur.outCount++;
    map.set(key, cur);
  }
  return Array.from(map.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([, v]) => v);
});

const checkDailyMax = computed(() =>
  Math.max(
    1,
    ...checkDailySummary.value.map((d) => Math.max(d.inCount, d.outCount)),
  ),
);

const totalWorkedMinutes = computed(() =>
  checkLogs.value.reduce((sum, l) => sum + (l.durationMinutes ?? 0), 0),
);

function branchName(branchId: string): string {
  return branches.value.find((b) => b.id === branchId)?.name ?? branchId;
}

function downloadCsv(): void {
  if (!staffDetail.value) return;
  const personName = staffDetail.value.name;
  const rows = [
    ['Integrante', 'Puesto', 'Movimiento', 'Sede', 'Validación', 'Duración (min)', 'Fecha y hora'],
    ...checkLogs.value.map((l) => [
      personName,
      staffDetail.value?.roleLabel ?? 'Staff',
      l.action === 'in' ? 'Entrada' : 'Salida',
      branchName(l.branchId),
      l.geoStatus === 'in_branch'
        ? 'En sede'
        : l.geoStatus === 'out_of_range'
          ? `Fuera (${l.distanceMeters ?? '?'}m)`
          : 'PIN + IP',
      l.durationMinutes ? String(l.durationMinutes) : '',
      new Date(l.createdAt).toISOString(),
    ]),
  ];
  const csv = rows
    .map((r) => r.map((c) => `"${String(c).replaceAll('"', '""')}"`).join(','))
    .join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `asistencia-${personName.toLowerCase().replace(/\s+/g, '-')}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}
</script>

<template>
  <div v-if="pending" class="spectra-card p-10 text-center text-xs text-text-dim">
    Cargando perfil del integrante…
  </div>

  <div v-else-if="staffDetail" class="space-y-6">
    <div class="flex items-center justify-between gap-3">
      <button
        type="button"
        class="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-stroke bg-surface px-3.5 py-2 text-xs font-bold text-text-primary transition hover:border-accent"
        @click="navigateTo('/instructores')"
      >
        <ArrowLeft class="h-3.5 w-3.5" />
        Volver a Staff
      </button>
      <span
        class="rounded-full px-3 py-1 text-[10px] font-bold uppercase"
        :class="
          checkLogs[0]?.action === 'in'
            ? 'bg-emerald-500/15 text-emerald-500'
            : 'bg-surface-elevated text-text-dim'
        "
      >
        {{ checkLogs[0]?.action === 'in' ? 'En turno' : 'Fuera de turno' }}
      </span>
    </div>

    <div class="spectra-card flex flex-wrap items-center justify-between gap-4 p-6">
      <div class="flex items-center gap-4">
        <div class="flex h-16 w-16 shrink-0 items-center justify-center rounded-full border border-accent/30 bg-accent/15 text-base font-black text-white">
          {{
            staffDetail.name
              .split(' ')
              .slice(0, 2)
              .map((p) => p[0])
              .join('')
              .toUpperCase()
          }}
        </div>
        <div>
          <p class="spectra-kpi-label">{{ staffDetail.roleLabel }}</p>
          <h1 class="mt-0.5 text-xl font-bold text-text-primary">
            {{ staffDetail.name }}
          </h1>
          <p class="mt-0.5 text-xs text-text-dim">
            {{ staffDetail.area }} · {{ branchName(staffDetail.branchId) }}
          </p>
        </div>
      </div>
    </div>

    <section class="grid grid-cols-1 gap-4 lg:grid-cols-12">
      <div class="spectra-card flex flex-col justify-between p-5 lg:col-span-5">
        <div>
          <p class="spectra-kpi-label">Resumen de asistencia</p>
          <h3 class="mt-0.5 text-base font-bold text-text-primary">
            Métricas del integrante
          </h3>
          <div class="mt-4 grid grid-cols-3 gap-3">
            <div class="rounded-xl border border-stroke bg-base/60 p-3">
              <p class="text-[10px] font-semibold uppercase text-text-dim">Checadas</p>
              <p class="mt-1 text-lg font-bold text-text-primary tabular-nums">{{ checkLogs.length }}</p>
            </div>
            <div class="rounded-xl border border-stroke bg-base/60 p-3">
              <p class="text-[10px] font-semibold uppercase text-text-dim">Entradas</p>
              <p class="mt-1 text-lg font-bold text-emerald-500 tabular-nums">
                {{ checkLogs.filter((l) => l.action === 'in').length }}
              </p>
            </div>
            <div class="rounded-xl border border-stroke bg-base/60 p-3">
              <p class="text-[10px] font-semibold uppercase text-text-dim">Horas</p>
              <p class="mt-1 text-lg font-bold text-text-primary tabular-nums">
                {{ totalWorkedMinutes > 0 ? `${Math.floor(totalWorkedMinutes / 60)}h ${totalWorkedMinutes % 60}m` : '—' }}
              </p>
            </div>
          </div>
        </div>
        <button
          type="button"
          :disabled="checkLogs.length === 0"
          class="mt-4 inline-flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-xl bg-accent px-4 py-2 text-xs font-bold text-white transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
          @click="downloadCsv"
        >
          <Download class="h-3.5 w-3.5" />
          Descargar reporte CSV
        </button>
      </div>

      <div class="spectra-card p-5 lg:col-span-7">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p class="spectra-kpi-label">Actividad diaria</p>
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
          v-if="checkDailySummary.length === 0"
          class="mt-6 flex h-32 items-center justify-center text-xs text-text-dim"
        >
          Sin actividad suficiente para graficar
        </div>
        <div v-else class="mt-4 flex h-36 items-end gap-3 border-b border-stroke pb-2">
          <div
            v-for="day in checkDailySummary"
            :key="day.label"
            class="flex flex-1 flex-col items-center justify-end gap-1.5"
          >
            <div class="flex items-end gap-1">
              <div
                class="w-3 rounded-t-sm bg-emerald-500"
                :style="{ height: `${Math.max(6, Math.round((day.inCount / checkDailyMax) * 96))}px` }"
              />
              <div
                class="w-3 rounded-t-sm bg-amber-500"
                :style="{ height: `${Math.max(6, Math.round((day.outCount / checkDailyMax) * 96))}px` }"
              />
            </div>
            <span class="text-[10px] font-semibold text-text-dim">{{ day.label }}</span>
          </div>
        </div>
      </div>
    </section>

    <section class="spectra-card overflow-hidden">
      <div class="flex items-center justify-between border-b border-stroke px-5 py-3.5">
        <div>
          <p class="spectra-kpi-label">Control de asistencia</p>
          <h2 class="mt-0.5 text-base font-bold text-text-primary">
            Histórico de entradas y salidas
          </h2>
        </div>
        <span class="rounded-full border border-stroke bg-surface-elevated px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-text-dim">
          {{ checkLogs.length }} registros
        </span>
      </div>

      <div v-if="checkLogs.length === 0" class="px-5 py-8 text-center text-xs text-text-dim">
        Sin checadas registradas para este integrante todavía.
      </div>
      <div v-else class="divide-y divide-stroke">
        <div
          v-for="log in checkLogs"
          :key="log.id"
          class="flex flex-wrap items-center justify-between gap-3 px-5 py-3 text-xs"
        >
          <div class="flex items-center gap-2.5">
            <span
              class="rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase"
              :class="
                log.action === 'in'
                  ? 'bg-emerald-500/15 text-emerald-500'
                  : 'bg-amber-500/15 text-amber-500'
              "
            >
              {{ log.action === 'in' ? 'Entrada' : 'Salida' }}
            </span>
            <span class="font-semibold text-text-primary">
              {{ branchName(log.branchId) }}
            </span>
            <span
              v-if="log.durationMinutes"
              class="rounded-full border border-stroke bg-surface-elevated px-2 py-0.5 text-[10px] font-semibold text-text-muted tabular-nums"
            >
              {{ Math.floor(log.durationMinutes / 60) }}h {{ log.durationMinutes % 60 }}m
            </span>
          </div>

          <div class="flex items-center gap-2.5">
            <span
              class="rounded-full px-2 py-0.5 text-[10px] font-bold"
              :class="
                log.geoStatus === 'in_branch'
                  ? 'bg-emerald-500/15 text-emerald-500'
                  : log.geoStatus === 'out_of_range'
                    ? 'bg-red-500/15 text-red-500'
                    : 'bg-surface-elevated text-text-dim'
              "
            >
              {{
                log.geoStatus === 'in_branch'
                  ? 'En sede ✓'
                  : log.geoStatus === 'out_of_range'
                    ? `Fuera (${log.distanceMeters ?? '?'}m)`
                    : 'PIN + IP'
              }}
            </span>
            <span class="font-mono text-[11px] text-text-dim tabular-nums">
              {{
                new Intl.DateTimeFormat('es-MX', {
                  timeZone: 'America/Mexico_City',
                  day: '2-digit',
                  month: 'short',
                  hour: '2-digit',
                  minute: '2-digit',
                }).format(new Date(log.createdAt))
              }}
            </span>
          </div>
        </div>
      </div>
    </section>
  </div>

  <div v-else class="spectra-card p-10 text-center text-sm font-semibold text-text-dim">
    Integrante no encontrado
  </div>
</template>
