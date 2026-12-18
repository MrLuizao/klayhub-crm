<script setup lang="ts">
import {
  Activity,
  Clock,
  DoorClosed,
  DoorOpen,
  Layers,
  MapPin,
  Plus,
} from '@lucide/vue';

import type {
  Branch,
  ClassSchedule,
  ClubConfig,
  Court,
  CourtSlot,
  DayKey,
} from '#shared/types';
import { canAccess } from '~/composables/useAuth';

const { session, canEditBranch } = useAuth();
const isAdmin = computed(() => session.value?.role === 'ADMIN');
const canViewBranches = computed(() => canAccess(session.value?.role, '/sedes'));

const DAYS: { key: DayKey; label: string }[] = [
  { key: 'mon', label: 'Lunes' },
  { key: 'tue', label: 'Martes' },
  { key: 'wed', label: 'Miércoles' },
  { key: 'thu', label: 'Jueves' },
  { key: 'fri', label: 'Viernes' },
  { key: 'sat', label: 'Sábado' },
  { key: 'sun', label: 'Domingo' },
];

const branches = ref<Branch[]>([]);
const classes = ref<ClassSchedule[]>([]);
const courts = ref<Court[]>([]);
const club = ref<ClubConfig | null>(null);
const slotsByCourt = ref<Record<string, CourtSlot[]>>({});
const pending = ref(true);
const loadingSlots = ref(false);

/// ── Filtros de sedes ──
const branchFilter = ref<'todas' | 'OPEN' | 'CLOSED' | 'busy'>('todas');
const courtBranchFilter = ref<string>('todas');

const openCount = computed(
  () => branches.value.filter((b) => b.status === 'OPEN').length,
);
const totalCurrent = computed(() =>
  branches.value.reduce((sum, b) => sum + b.currentCapacity, 0),
);
const globalOccupancy = computed(() => {
  const max = branches.value.reduce((sum, b) => sum + b.maxCapacity, 0);
  return max > 0 ? Math.round((totalCurrent.value / max) * 100) : 0;
});
function occupancy(branch: Branch): number {
  return branch.maxCapacity > 0
    ? branch.currentCapacity / branch.maxCapacity
    : 0;
}
const busyCount = computed(
  () => branches.value.filter((b) => occupancy(b) > 0.8).length,
);
const closedCount = computed(
  () => branches.value.filter((b) => b.status === 'CLOSED').length,
);

const filteredBranches = computed(() => {
  switch (branchFilter.value) {
    case 'OPEN':
      return branches.value.filter((b) => b.status === 'OPEN');
    case 'CLOSED':
      return branches.value.filter((b) => b.status === 'CLOSED');
    case 'busy':
      return branches.value.filter((b) => occupancy(b) > 0.8);
    default:
      return branches.value;
  }
});

const filteredCourts = computed(() => {
  if (courtBranchFilter.value === 'todas') return courts.value;
  return courts.value.filter((c) => c.branchId === courtBranchFilter.value);
});

function toggleBranchFilter(
  key: 'todas' | 'OPEN' | 'CLOSED' | 'busy',
): void {
  branchFilter.value = branchFilter.value === key ? 'todas' : key;
}

function barColor(ratio: number): string {
  if (ratio < 0.5) return 'bg-emerald-400';
  if (ratio <= 0.8) return 'bg-amber-400';
  return 'bg-red-400';
}

function occupancyCls(ratio: number): string {
  if (ratio < 0.5)
    return 'border-emerald-400/30 bg-emerald-400/10 text-emerald-400';
  if (ratio <= 0.8)
    return 'border-amber-400/30 bg-amber-400/10 text-amber-400';
  return 'border-red-400/30 bg-red-400/10 text-red-400';
}

function classesAt(branchId: string): number {
  return classes.value.filter((c) => c.branchIds.includes(branchId)).length;
}

function branchName(branchId: string): string | null {
  return branches.value.find((b) => b.id === branchId)?.name ?? null;
}

function toTime(minutes: number): string {
  return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
}

/// ── Confirmación y alta de sede ──
const createModalOpen = ref(false);
const creatingBranch = ref(false);
const createBranchError = ref<string | null>(null);

const createForm = ref({
  name: '',
  address: '',
  lat: '',
  lng: '',
  imageUrl: '',
  maxCapacity: 100,
  openTime: '06:00',
  closeTime: '22:00',
  status: 'OPEN' as Branch['status'],
});

function parseCoord(raw: string): number | null {
  const value = Number(raw.trim());
  return raw.trim() !== '' && Number.isFinite(value) ? value : null;
}

const confirmOpen = ref(false);
const confirmTitle = ref('');
const confirmDescription = ref('');
const confirmAction = ref<(() => Promise<void>) | null>(null);
const confirming = ref(false);

function askConfirm(
  title: string,
  description: string,
  action: () => Promise<void>,
): void {
  confirmTitle.value = title;
  confirmDescription.value = description;
  confirmAction.value = action;
  confirmOpen.value = true;
}

async function runConfirm(): Promise<void> {
  if (!confirmAction.value || confirming.value) return;
  confirming.value = true;
  try {
    await confirmAction.value();
    confirmOpen.value = false;
  } finally {
    confirming.value = false;
  }
}

function toggleBranchStatus(branch: Branch): void {
  const next: Branch['status'] =
    branch.status === 'OPEN' ? 'CLOSED' : 'OPEN';
  askConfirm(
    next === 'CLOSED'
      ? `Cerrar la sede ${branch.name}`
      : `Abrir la sede ${branch.name}`,
    next === 'CLOSED'
      ? 'La sede se cerrará al público — los socios no podrán hacer check-in hasta reabrirla.'
      : 'La sede se abrirá al público y los socios podrán hacer check-in.',
    async () => {
      const updated = await $api<Branch>(`/api/branches/${branch.id}`, {
        method: 'PUT',
        body: { status: next },
      });
      const index = branches.value.findIndex((b) => b.id === branch.id);
      if (index !== -1) branches.value[index] = updated;
    },
  );
}

function submitBranch(): void {
  if (createForm.value.name.trim().length < 3) {
    createBranchError.value = 'El nombre es obligatorio (mín. 3 caracteres)';
    return;
  }
  if (createForm.value.maxCapacity < 1) {
    createBranchError.value = 'El aforo máximo debe ser al menos 1';
    return;
  }
  createBranchError.value = null;
  askConfirm(
    'Crear sede',
    `Se creará la sede "${createForm.value.name.trim()}" con aforo máximo ${createForm.value.maxCapacity} y horario ${createForm.value.openTime}–${createForm.value.closeTime}. ${createForm.value.status === 'OPEN' ? 'Quedará abierta al público.' : 'Quedará cerrada hasta que se active.'}`,
    async () => {
      creatingBranch.value = true;
      try {
        const branch = await $api<Branch>('/api/branches', {
          method: 'POST',
          body: {
            ...createForm.value,
            name: createForm.value.name.trim(),
            lat: parseCoord(createForm.value.lat),
            lng: parseCoord(createForm.value.lng),
          },
        });
        branches.value.push(branch);
        createForm.value = {
          name: '',
          address: '',
          lat: '',
          lng: '',
          imageUrl: '',
          maxCapacity: 100,
          openTime: '06:00',
          closeTime: '22:00',
          status: 'OPEN',
        };
        createModalOpen.value = false;
      } catch (cause) {
        createBranchError.value =
          cause instanceof Error ? cause.message : 'No se pudo crear la sede';
      } finally {
        creatingBranch.value = false;
      }
    },
  );
}

/// ── Canchas y slots ──
function todayCdmx(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Mexico_City',
  }).format(new Date());
}
function addDays(dateStr: string, n: number): string {
  const d = new Date(`${dateStr}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
const today = todayCdmx();
const date = ref(today);

const dateOptions = computed(() => {
  const n = club.value?.bookingWindowDays ?? 8;
  return Array.from({ length: n + 1 }, (_, i) => {
    const d = addDays(today, i);
    const label = new Intl.DateTimeFormat('es-MX', {
      weekday: 'short',
      day: 'numeric',
      timeZone: 'UTC',
    }).format(new Date(`${d}T12:00:00Z`));
    return { value: d, label: i === 0 ? 'Hoy' : label };
  });
});

async function loadSlots(): Promise<void> {
  loadingSlots.value = true;
  try {
    const active = courts.value.filter((c) => c.active);
    const results = await Promise.all(
      active.map((c) =>
        $api<{ slots: CourtSlot[] }>(`/api/courts/${c.id}/slots`, {
          query: { date: date.value },
        })
          .then((r) => [c.id, r.slots] as const)
          .catch(() => [c.id, [] as CourtSlot[]] as const),
      ),
    );
    slotsByCourt.value = Object.fromEntries(results);
  } finally {
    loadingSlots.value = false;
  }
}

onMounted(async () => {
  try {
    const [branchList, classList, courtList, cfg] = await Promise.all([
      $api<Branch[]>('/api/branches'),
      $api<ClassSchedule[]>('/api/classes'),
      $api<Court[]>('/api/courts', { query: { all: '1' } }),
      $api<ClubConfig>('/api/club', { query: { staff: '1' } }),
    ]);
    branches.value = branchList;
    classes.value = classList;
    courts.value = courtList;
    club.value = cfg;
    if (branchList[0]?.id) {
      form.value.branchId = branchList[0].id;
    }
    await loadSlots();
  } finally {
    pending.value = false;
  }
});
watch(date, loadSlots);

function slotClass(s: CourtSlot): string {
  if (s.available)
    return 'border-emerald-400/40 bg-emerald-400/10 text-emerald-300';
  if (s.reason === 'booked')
    return 'border-red-400/40 bg-red-400/10 text-red-300';
  if (s.reason === 'blocked')
    return 'border-amber-400/40 bg-amber-400/10 text-amber-300';
  return 'border-stroke bg-base text-text-dim opacity-50';
}
function summary(courtId: string): string {
  const s = slotsByCourt.value[courtId] ?? [];
  const free = s.filter((x) => x.available).length;
  const booked = s.filter((x) => x.reason === 'booked').length;
  return `${free} libres · ${booked} reservados`;
}
function money(n: number): string {
  return new Intl.NumberFormat('es-MX', {
    style: 'currency',
    currency: 'MXN',
    maximumFractionDigits: 0,
  }).format(n);
}

/// ── Nueva cancha ──
const createOpen = ref(false);
const creating = ref(false);
const createError = ref<string | null>(null);
const blank = () => ({
  branchId: branches.value[0]?.id ?? 'metepec',
  name: '',
  type: 'indoor' as 'indoor' | 'outdoor',
  surface: '',
  pricePerHour: 400,
  capacity: 4,
});
const form = ref(blank());

async function submitCourt(): Promise<void> {
  if (form.value.name.trim().length < 2) {
    createError.value = 'El nombre es obligatorio';
    return;
  }
  creating.value = true;
  createError.value = null;
  try {
    const created = await $api<Court>('/api/courts', {
      method: 'POST',
      body: form.value,
    });
    courts.value.push(created);
    form.value = blank();
    createOpen.value = false;
    await loadSlots();
  } catch (cause) {
    createError.value =
      cause instanceof Error ? cause.message : 'No se pudo crear la cancha';
  } finally {
    creating.value = false;
  }
}

/// ── Horario del club ──
const clubOpen = ref(false);
const savingClub = ref(false);
const clubError = ref<string | null>(null);
const clubForm = ref<ClubConfig | null>(null);

function openClub(): void {
  if (!club.value) return;
  clubForm.value = JSON.parse(JSON.stringify(club.value)) as ClubConfig;
  clubError.value = null;
  clubOpen.value = true;
}
function toggleDay(key: DayKey, on: boolean): void {
  if (!clubForm.value) return;
  clubForm.value.openHours[key] = on
    ? { open: '07:00', close: '23:00' }
    : null;
}
async function saveClub(): Promise<void> {
  if (!clubForm.value) return;
  savingClub.value = true;
  clubError.value = null;
  try {
    club.value = await $api<ClubConfig>('/api/club', {
      method: 'PUT',
      body: clubForm.value,
    });
    clubOpen.value = false;
    await loadSlots();
  } catch (cause) {
    clubError.value =
      cause instanceof Error ? cause.message : 'No se pudo guardar';
  } finally {
    savingClub.value = false;
  }
}

const inputCls =
  'w-full rounded-xl border border-stroke bg-base px-4 py-2.5 text-sm text-text-primary outline-none transition placeholder:text-text-dim focus:border-accent';
const labelCls = 'text-[10px] font-bold uppercase tracking-widest text-text-dim';
</script>

<template>
  <div class="space-y-8">
    <!-- Resumen de sedes -->
    <div class="grid grid-cols-2 gap-4 lg:grid-cols-4">
      <button
        class="cursor-pointer rounded-2xl border p-4 text-left transition"
        :class="
          branchFilter === 'todas'
            ? 'border-accent bg-accent/10'
            : 'border-stroke bg-surface hover:border-accent/50'
        "
        @click="toggleBranchFilter('todas')"
      >
        <div class="flex items-center gap-2">
          <Layers class="h-4 w-4 text-accent" />
          <p
            class="text-[10px] font-bold uppercase tracking-widest text-text-dim"
          >
            Todas las sedes
          </p>
        </div>
        <p class="mt-2 text-xl font-black text-text-primary">
          {{ branches.length }}
        </p>
        <p class="text-[10px] font-semibold text-text-dim">
          {{ totalCurrent }} personas · {{ globalOccupancy }}% aforo
        </p>
      </button>
      <button
        class="cursor-pointer rounded-2xl border p-4 text-left transition"
        :class="
          branchFilter === 'OPEN'
            ? 'border-emerald-400 bg-emerald-400/10'
            : 'border-stroke bg-surface hover:border-emerald-400/50'
        "
        @click="toggleBranchFilter('OPEN')"
      >
        <div class="flex items-center gap-2">
          <DoorOpen class="h-4 w-4 text-emerald-400" />
          <p
            class="text-[10px] font-bold uppercase tracking-widest text-text-dim"
          >
            Abiertas
          </p>
        </div>
        <p class="mt-2 text-xl font-black text-emerald-400">
          {{ openCount }}
        </p>
      </button>
      <button
        class="cursor-pointer rounded-2xl border p-4 text-left transition"
        :class="
          branchFilter === 'CLOSED'
            ? 'border-red-400 bg-red-400/10'
            : 'border-stroke bg-surface hover:border-red-400/50'
        "
        @click="toggleBranchFilter('CLOSED')"
      >
        <div class="flex items-center gap-2">
          <DoorClosed class="h-4 w-4 text-red-400" />
          <p
            class="text-[10px] font-bold uppercase tracking-widest text-text-dim"
          >
            Cerradas
          </p>
        </div>
        <p class="mt-2 text-xl font-black text-red-400">
          {{ closedCount }}
        </p>
      </button>
      <button
        class="cursor-pointer rounded-2xl border p-4 text-left transition"
        :class="
          branchFilter === 'busy'
            ? 'border-amber-400 bg-amber-400/10'
            : 'border-stroke bg-surface hover:border-amber-400/50'
        "
        @click="toggleBranchFilter('busy')"
      >
        <div class="flex items-center gap-2">
          <Activity class="h-4 w-4 text-amber-400" />
          <p
            class="text-[10px] font-bold uppercase tracking-widest text-text-dim"
          >
            Ocupación alta
          </p>
        </div>
        <p class="mt-2 text-xl font-black text-amber-400">
          {{ busyCount }}
        </p>
        <p class="text-[10px] font-semibold text-text-dim">
          &gt;80% de aforo
        </p>
      </button>
    </div>

    <!-- Sección Sedes -->
    <section>
      <div class="mb-3 flex items-center justify-between">
        <h2
          class="text-sm font-black uppercase tracking-widest text-text-muted"
        >
          Sedes
        </h2>
        <button
          v-if="isAdmin"
          class="flex cursor-pointer items-center gap-1.5 rounded-full bg-accent px-4 py-1.5 text-[11px] font-black text-base transition hover:opacity-90"
          @click="createModalOpen = true"
        >
          <Plus class="h-3.5 w-3.5" />
          Nueva sede
        </button>
      </div>
      <div class="overflow-hidden rounded-2xl border border-stroke bg-surface">
        <table class="w-full text-left">
          <thead>
            <tr
              class="border-b border-stroke text-[10px] uppercase tracking-widest text-text-dim"
            >
              <th class="px-5 py-3 font-bold">Sede</th>
              <th class="px-5 py-3 font-bold">Estado</th>
              <th class="px-5 py-3 font-bold">Horario</th>
              <th class="px-5 py-3 font-bold">Clases</th>
              <th class="px-5 py-3 font-bold">Aforo</th>
              <th class="px-5 py-3 font-bold">Ocupación</th>
              <th class="px-5 py-3 text-right font-bold">Activa</th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="branch in filteredBranches"
              :key="branch.id"
              class="border-t border-stroke"
            >
              <td class="px-5 py-3">
                <div class="flex items-center gap-3">
                  <img
                    :src="branch.imageUrl"
                    :alt="branch.name"
                    class="h-10 w-16 rounded-lg border border-stroke object-cover"
                  />
                  <div class="min-w-0">
                    <button
                      v-if="canViewBranches"
                      class="cursor-pointer text-xs font-black text-text-primary transition hover:text-accent hover:underline"
                      @click="navigateTo(`/sedes/${branch.id}`)"
                    >
                      {{ branch.name }}
                    </button>
                    <p
                      v-else
                      class="text-xs font-black text-text-primary"
                    >
                      {{ branch.name }}
                    </p>
                    <p
                      class="mt-0.5 flex items-center gap-1 truncate text-[10px] text-text-dim"
                    >
                      <MapPin class="h-3 w-3 shrink-0" />
                      {{ branch.address }}
                    </p>
                  </div>
                </div>
              </td>
              <td class="px-5 py-3">
                <span class="flex items-center gap-1.5">
                  <span
                    class="h-1.5 w-1.5 rounded-full"
                    :class="
                      branch.status === 'OPEN' ? 'bg-emerald-400' : 'bg-red-400'
                    "
                  />
                  <span
                    class="text-[10px] font-bold uppercase tracking-widest"
                    :class="
                      branch.status === 'OPEN'
                        ? 'text-emerald-400'
                        : 'text-red-400'
                    "
                  >
                    {{ branch.status === 'OPEN' ? 'Abierta' : 'Cerrada' }}
                  </span>
                </span>
              </td>
              <td class="px-5 py-3 font-mono text-[11px] text-text-muted">
                {{ toTime(branch.openMinutes) }}–{{ toTime(branch.closeMinutes) }}
              </td>
              <td class="px-5 py-3 text-sm font-bold text-text-primary">
                {{ classesAt(branch.id) }}
              </td>
              <td class="px-5 py-3">
                <p class="text-[11px] font-bold text-text-primary">
                  {{ branch.currentCapacity }}/{{ branch.maxCapacity }}
                </p>
                <div
                  class="mt-1 h-1.5 w-24 overflow-hidden rounded-full bg-base"
                >
                  <div
                    class="h-full rounded-full"
                    :class="barColor(occupancy(branch))"
                    :style="{
                      width: `${Math.min(100, Math.round(occupancy(branch) * 100))}%`,
                    }"
                  />
                </div>
              </td>
              <td class="px-5 py-3">
                <span
                  class="rounded-full border px-2.5 py-0.5 text-[10px] font-black"
                  :class="occupancyCls(occupancy(branch))"
                >
                  {{ Math.round(occupancy(branch) * 100) }}%
                </span>
              </td>
              <td class="px-5 py-3 text-right">
                <button
                  :disabled="!canEditBranch(branch.id)"
                  class="relative inline-flex h-6 w-11 rounded-full align-middle transition disabled:cursor-not-allowed disabled:opacity-50"
                  :class="
                    branch.status === 'OPEN'
                      ? 'bg-accent'
                      : 'bg-base border border-stroke'
                  "
                  :title="
                    canEditBranch(branch.id)
                      ? branch.status === 'OPEN'
                        ? 'Cerrar sede'
                        : 'Abrir sede'
                      : 'Solo el admin o el gerente de esta sede'
                  "
                  @click="canEditBranch(branch.id) && toggleBranchStatus(branch)"
                >
                  <span
                    class="absolute top-0.5 h-5 w-5 rounded-full transition-all"
                    :class="
                      branch.status === 'OPEN'
                        ? 'left-[22px] bg-base'
                        : 'left-0.5 bg-white'
                    "
                  />
                </button>
              </td>
            </tr>
          </tbody>
        </table>
        <p
          v-if="!pending && filteredBranches.length === 0"
          class="py-8 text-center text-xs font-semibold text-text-dim"
        >
          {{
            branchFilter === 'todas'
              ? 'Sin sedes registradas'
              : 'Sin sedes en este filtro'
          }}
        </p>
      </div>
    </section>

    <!-- Sección Canchas -->
    <section class="space-y-4">
      <div class="flex flex-wrap items-center justify-between gap-3">
        <div class="flex flex-wrap items-center gap-3">
          <h2
            class="text-sm font-black uppercase tracking-widest text-text-muted"
          >
            Canchas
          </h2>
          <div v-if="branches.length > 1" class="flex flex-wrap gap-1.5">
            <button
              class="cursor-pointer rounded-full border px-3 py-1 text-[11px] font-bold transition"
              :class="
                courtBranchFilter === 'todas'
                  ? 'border-accent bg-accent/15 text-accent'
                  : 'border-stroke bg-surface text-text-dim hover:text-text-muted'
              "
              @click="courtBranchFilter = 'todas'"
            >
              Todas
            </button>
            <button
              v-for="b in branches"
              :key="b.id"
              class="cursor-pointer rounded-full border px-3 py-1 text-[11px] font-bold transition"
              :class="
                courtBranchFilter === b.id
                  ? 'border-accent bg-accent/15 text-accent'
                  : 'border-stroke bg-surface text-text-dim hover:text-text-muted'
              "
              @click="courtBranchFilter = b.id"
            >
              {{ b.name }}
            </button>
          </div>
        </div>

        <div v-if="isAdmin" class="flex gap-2">
          <button
            class="flex cursor-pointer items-center gap-1.5 rounded-full border border-stroke bg-surface px-4 py-1.5 text-[11px] font-black text-text-muted transition hover:text-text-primary"
            @click="openClub"
          >
            <Clock class="h-3.5 w-3.5" />
            Horario del club
          </button>
          <button
            class="flex cursor-pointer items-center gap-1.5 rounded-full bg-accent px-4 py-1.5 text-[11px] font-black text-base transition hover:opacity-90"
            @click="createOpen = true"
          >
            <Plus class="h-3.5 w-3.5" />
            Nueva cancha
          </button>
        </div>
      </div>

      <div class="flex flex-wrap gap-2">
        <button
          v-for="opt in dateOptions"
          :key="opt.value"
          class="cursor-pointer rounded-full border px-4 py-1.5 text-xs font-bold capitalize transition"
          :class="
            date === opt.value
              ? 'border-accent bg-accent/15 text-accent'
              : 'border-stroke bg-surface text-text-dim hover:text-text-muted'
          "
          @click="date = opt.value"
        >
          {{ opt.label }}
        </button>
      </div>

      <div class="space-y-3">
        <div
          v-for="court in filteredCourts"
          :key="court.id"
          class="rounded-2xl border border-stroke bg-surface p-4"
          :class="{ 'opacity-60': !court.active }"
        >
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div class="min-w-0">
              <button
                type="button"
                class="cursor-pointer text-sm font-black text-text-primary transition hover:text-accent hover:underline"
                @click="navigateTo(`/canchas/${court.id}`)"
              >
                {{ court.name }}
              </button>
              <p class="text-[11px] text-text-dim">
                <template v-if="branchName(court.branchId)">
                  {{ branchName(court.branchId) }} ·
                </template>
                {{ court.type === 'indoor' ? 'Techada' : 'Exterior' }}
                <template v-if="court.surface"> · {{ court.surface }}</template>
                · {{ money(court.pricePerHour) }}/h ·
                slot {{ court.slotMinutes ?? club?.slotMinutes ?? 60 }} min
                <template v-if="!court.active"> · INACTIVA</template>
              </p>
            </div>
            <span v-if="court.active" class="text-[11px] font-bold text-text-muted">
              {{ summary(court.id) }}
            </span>
          </div>
          <div v-if="court.active" class="mt-3 flex flex-wrap gap-1.5">
            <span
              v-for="s in slotsByCourt[court.id] ?? []"
              :key="s.time"
              class="rounded-lg border px-2 py-1 text-[10px] font-bold"
              :class="slotClass(s)"
              :title="
                s.available
                  ? `${money(s.price)} · anticipo ${money(s.deposit)}`
                  : s.reason
              "
            >
              {{ s.time }}
            </span>
            <span
              v-if="!loadingSlots && (slotsByCourt[court.id] ?? []).length === 0"
              class="text-[11px] font-semibold text-text-dim"
            >
              Cerrado este día
            </span>
          </div>
        </div>
        <p
          v-if="!pending && filteredCourts.length === 0"
          class="py-10 text-center text-xs font-semibold text-text-dim"
        >
          Aún no hay canchas registradas
        </p>
      </div>
    </section>

    <!-- Modal Nueva Sede -->
    <UModal
      v-model:open="createModalOpen"
      title="Nueva sede"
      description="Se agregará al catálogo y quedará disponible para asignar clases, entrenadores y socios."
    >
      <template #body>
        <form class="space-y-3" @submit.prevent="submitBranch()">
          <input
            v-model="createForm.name"
            type="text"
            placeholder="Nombre de la sede"
            :class="inputCls"
          />
          <input
            v-model="createForm.address"
            type="text"
            placeholder="Dirección"
            :class="inputCls"
          />
          <div class="grid grid-cols-2 gap-3">
            <input
              v-model="createForm.lat"
              type="text"
              inputmode="decimal"
              placeholder="Latitud (ej. 19.2926)"
              :class="inputCls"
            />
            <input
              v-model="createForm.lng"
              type="text"
              inputmode="decimal"
              placeholder="Longitud (ej. -99.6572)"
              :class="inputCls"
            />
          </div>
          <ImagePicker
            v-model="createForm.imageUrl"
            label="Subir imagen de la sede (opcional)"
            @error="createBranchError = $event"
          />
          <div class="grid grid-cols-3 gap-3">
            <label class="block">
              <span :class="labelCls">Aforo máx.</span>
              <input
                v-model.number="createForm.maxCapacity"
                type="number"
                min="1"
                class="mt-1 w-full rounded-xl border border-stroke bg-base px-3 py-2 text-sm text-text-primary outline-none focus:border-accent"
              />
            </label>
            <label class="block">
              <span :class="labelCls">Abre</span>
              <input
                v-model="createForm.openTime"
                type="time"
                class="mt-1 w-full rounded-xl border border-stroke bg-base px-3 py-2 text-sm text-text-primary outline-none focus:border-accent"
              />
            </label>
            <label class="block">
              <span :class="labelCls">Cierra</span>
              <input
                v-model="createForm.closeTime"
                type="time"
                class="mt-1 w-full rounded-xl border border-stroke bg-base px-3 py-2 text-sm text-text-primary outline-none focus:border-accent"
              />
            </label>
          </div>
          <div class="flex items-center justify-between">
            <span class="text-[11px] font-bold text-text-muted">
              Sede abierta al público
            </span>
            <button
              type="button"
              class="relative h-6 w-11 cursor-pointer rounded-full transition"
              :class="
                createForm.status === 'OPEN'
                  ? 'bg-accent'
                  : 'bg-base border border-stroke'
              "
              @click="
                createForm.status =
                  createForm.status === 'OPEN' ? 'CLOSED' : 'OPEN'
              "
            >
              <span
                class="absolute top-0.5 h-5 w-5 rounded-full transition-all"
                :class="
                  createForm.status === 'OPEN'
                    ? 'left-[22px] bg-base'
                    : 'left-0.5 bg-white'
                "
              />
            </button>
          </div>
          <p v-if="createBranchError" class="text-[11px] font-bold text-red-400">
            {{ createBranchError }}
          </p>
        </form>
      </template>
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton
            label="Cancelar"
            color="neutral"
            variant="outline"
            @click="createModalOpen = false"
          />
          <UButton
            label="Crear sede"
            icon="i-lucide-plus"
            :loading="creatingBranch"
            @click="submitBranch"
          />
        </div>
      </template>
    </UModal>

    <!-- Modal Confirmar Sede -->
    <UModal
      v-model:open="confirmOpen"
      :title="confirmTitle"
      :description="confirmDescription"
    >
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton
            label="Cancelar"
            color="neutral"
            variant="outline"
            @click="confirmOpen = false"
          />
          <UButton
            label="Confirmar"
            :loading="confirming"
            @click="runConfirm"
          />
        </div>
      </template>
    </UModal>

    <!-- Modal Nueva Cancha -->
    <UModal
      v-model:open="createOpen"
      title="Nueva cancha"
      description="Se crea en la sede seleccionada."
    >
      <template #body>
        <form class="space-y-3" @submit.prevent="submitCourt">
          <label v-if="branches.length > 1" class="block">
            <span :class="labelCls">Sede</span>
            <select v-model="form.branchId" :class="[inputCls, 'mt-1']">
              <option v-for="b in branches" :key="b.id" :value="b.id">
                {{ b.name }}
              </option>
            </select>
          </label>
          <input
            v-model="form.name"
            type="text"
            placeholder="Nombre (ej. Cancha 1)"
            :class="inputCls"
          />
          <div class="grid grid-cols-2 gap-3">
            <label class="block">
              <span :class="labelCls">Tipo</span>
              <select v-model="form.type" :class="[inputCls, 'mt-1']">
                <option value="indoor">Techada</option>
                <option value="outdoor">Exterior</option>
              </select>
            </label>
            <label class="block">
              <span :class="labelCls">Superficie</span>
              <input
                v-model="form.surface"
                type="text"
                placeholder="Cristal, muro…"
                :class="[inputCls, 'mt-1']"
              />
            </label>
            <label class="block">
              <span :class="labelCls">Precio por hora (MXN)</span>
              <input
                v-model.number="form.pricePerHour"
                type="number"
                min="0"
                :class="[inputCls, 'mt-1']"
              />
            </label>
            <label class="block">
              <span :class="labelCls">Jugadores</span>
              <input
                v-model.number="form.capacity"
                type="number"
                min="1"
                max="10"
                :class="[inputCls, 'mt-1']"
              />
            </label>
          </div>
          <p v-if="createError" class="text-[11px] font-bold text-red-400">
            {{ createError }}
          </p>
        </form>
      </template>
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton
            label="Cancelar"
            color="neutral"
            variant="outline"
            @click="createOpen = false"
          />
          <UButton
            label="Crear cancha"
            :loading="creating"
            @click="submitCourt"
          />
        </div>
      </template>
    </UModal>

    <!-- Modal Horario del Club -->
    <UModal
      v-model:open="clubOpen"
      title="Horario del club"
      description="Horarios, duración de slot y política de reservas."
    >
      <template #body>
        <div v-if="clubForm" class="space-y-4">
          <div class="space-y-2">
            <div v-for="d in DAYS" :key="d.key" class="flex items-center gap-3">
              <label
                class="flex w-28 items-center gap-2 text-xs font-bold text-text-primary"
              >
                <input
                  type="checkbox"
                  :checked="!!clubForm.openHours[d.key]"
                  @change="
                    toggleDay(
                      d.key,
                      ($event.target as HTMLInputElement).checked,
                    )
                  "
                />
                {{ d.label }}
              </label>
              <template v-if="clubForm.openHours[d.key]">
                <input
                  v-model="clubForm.openHours[d.key]!.open"
                  type="time"
                  :class="[inputCls, '!py-1.5']"
                />
                <span class="text-text-dim">–</span>
                <input
                  v-model="clubForm.openHours[d.key]!.close"
                  type="time"
                  :class="[inputCls, '!py-1.5']"
                />
              </template>
              <span v-else class="text-[11px] font-semibold text-text-dim">
                Cerrado
              </span>
            </div>
          </div>
          <div class="grid grid-cols-2 gap-3">
            <label class="block">
              <span :class="labelCls">Duración del slot (min)</span>
              <input
                v-model.number="clubForm.slotMinutes"
                type="number"
                min="15"
                max="240"
                step="15"
                :class="[inputCls, 'mt-1']"
              />
            </label>
            <label class="block">
              <span :class="labelCls">Anticipo (%)</span>
              <input
                v-model.number="clubForm.depositPercent"
                type="number"
                min="0"
                max="100"
                :class="[inputCls, 'mt-1']"
              />
            </label>
            <label class="block">
              <span :class="labelCls">Cancelar con (horas)</span>
              <input
                v-model.number="clubForm.cancellationHours"
                type="number"
                min="0"
                max="168"
                :class="[inputCls, 'mt-1']"
              />
            </label>
            <label class="block">
              <span :class="labelCls">Días de anticipación</span>
              <input
                v-model.number="clubForm.bookingWindowDays"
                type="number"
                min="1"
                max="60"
                :class="[inputCls, 'mt-1']"
              />
            </label>
          </div>
          <p v-if="clubError" class="text-[11px] font-bold text-red-400">
            {{ clubError }}
          </p>
        </div>
      </template>
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton
            label="Cancelar"
            color="neutral"
            variant="outline"
            @click="clubOpen = false"
          />
          <UButton label="Guardar" :loading="savingClub" @click="saveClub" />
        </div>
      </template>
    </UModal>
  </div>
</template>
