<script setup lang="ts">
import {
  Clock,
  LogIn,
  LogOut,
  Plus,
  UserCheck,
  Users,
} from '@lucide/vue';

import { coachAvatarSrc } from '#shared/coach-avatars';
import type { Branch, Trainer } from '#shared/types';

interface StaffDirectoryPerson {
  id: string;
  name: string;
  roleLabel: string;
  area: string;
  branchId: string;
  kind: 'staff';
  active: boolean;
}

interface StaffAttendanceLog {
  id: string;
  personId: string;
  personName: string;
  roleLabel: string;
  kind: 'staff' | 'trainer';
  action: 'in' | 'out';
  branchId: string;
  notes: string;
  createdAt: number;
}

interface UnifiedPerson {
  id: string;
  name: string;
  subtitle: string;
  roleLabel: string;
  kind: 'trainer' | 'staff';
  branchId: string;
  avatar?: string | null;
  isOnDuty: boolean;
  lastActionAt: number | null;
  trainer?: Trainer;
}

const { session } = useAuth();
const canManage = computed(
  () => session.value?.role === 'ADMIN' || session.value?.role === 'MANAGER',
);

const branches = ref<Branch[]>([]);
const trainers = ref<Trainer[]>([]);
const staffMembers = ref<StaffDirectoryPerson[]>([]);
const logs = ref<StaffAttendanceLog[]>([]);
const pending = ref(true);
const clockingId = ref<string | null>(null);
const filter = ref<'all' | 'trainer' | 'staff'>('all');
const feedback = ref<{ type: 'ok' | 'err'; text: string } | null>(null);

const newStaffOpen = ref(false);
const savingStaff = ref(false);
const newStaff = ref({
  name: '',
  roleLabel: 'Recepción',
  area: 'Operación',
  branchId: 'metepec',
});

async function loadAll(): Promise<void> {
  if (!session.value?.email) {
    pending.value = false;
    return;
  }
  pending.value = true;
  try {
    const [branchList, trainerList, attendanceRes] = await Promise.all([
      $api<Branch[]>('/api/branches').catch(() => []),
      $api<Trainer[]>('/api/trainers').catch(() => []),
      $api<{ staffMembers: StaffDirectoryPerson[]; logs: StaffAttendanceLog[] }>(
        '/api/staff/attendance',
      ).catch(() => ({ staffMembers: [], logs: [] })),
    ]);
    branches.value = branchList;
    trainers.value = trainerList;
    staffMembers.value = attendanceRes.staffMembers ?? [];
    logs.value = attendanceRes.logs ?? [];
    if (!newStaff.value.branchId && branchList[0]?.id) {
      newStaff.value.branchId = branchList[0].id;
    }
  } finally {
    pending.value = false;
  }
}

onMounted(() => {
  void loadAll();
});

watch(
  () => session.value?.email,
  (email) => {
    if (email) void loadAll();
  },
);

function branchName(branchId: string): string {
  return branches.value.find((b) => b.id === branchId)?.name ?? 'Punto 30';
}

function latestLogFor(personId: string): StaffAttendanceLog | undefined {
  return logs.value.find((l) => l.personId === personId);
}

const unifiedStaff = computed<UnifiedPerson[]>(() => {
  const trainerRows: UnifiedPerson[] = trainers.value.map((t) => {
    const last = latestLogFor(t.id);
    return {
      id: t.id,
      name: t.name,
      subtitle: t.specialty || 'Entrenador de pádel',
      roleLabel: 'Coach',
      kind: 'trainer',
      branchId: t.branchIds[0] ?? 'metepec',
      avatar: t.avatar,
      isOnDuty: t.isOnDuty,
      lastActionAt: last?.createdAt ?? null,
      trainer: t,
    };
  });

  const opsRows: UnifiedPerson[] = staffMembers.value.map((s) => {
    const last = latestLogFor(s.id);
    return {
      id: s.id,
      name: s.name,
      subtitle: s.area || 'Operación del club',
      roleLabel: s.roleLabel,
      kind: 'staff',
      branchId: s.branchId,
      avatar: null,
      isOnDuty: last?.action === 'in',
      lastActionAt: last?.createdAt ?? null,
    };
  });

  return [...trainerRows, ...opsRows];
});

const trainerRows = computed(() =>
  unifiedStaff.value.filter((p) => p.kind === 'trainer'),
);
const opsRows = computed(() =>
  unifiedStaff.value.filter((p) => p.kind === 'staff'),
);

const filteredStaff = computed(() => {
  if (filter.value === 'all') return unifiedStaff.value;
  return unifiedStaff.value.filter((p) => p.kind === filter.value);
});

const onDutyCount = computed(
  () => unifiedStaff.value.filter((p) => p.isOnDuty).length,
);

const todayKey = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Mexico_City',
}).format(new Date());

const checksTodayCount = computed(() =>
  logs.value.filter((l) => {
    const day = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Mexico_City',
    }).format(new Date(l.createdAt));
    return day === todayKey;
  }).length,
);

const coachesOnDutyCount = computed(
  () => trainers.value.filter((t) => t.isOnDuty).length,
);

async function clockPerson(person: UnifiedPerson): Promise<void> {
  if (clockingId.value) return;
  const nextAction = person.isOnDuty ? 'out' : 'in';
  clockingId.value = person.id;
  feedback.value = null;
  try {
    await $api('/api/staff/clock', {
      method: 'POST',
      body: {
        personId: person.id,
        personName: person.name,
        roleLabel: person.roleLabel,
        kind: person.kind,
        action: nextAction,
        branchId: person.branchId,
      },
    });
    feedback.value = {
      type: 'ok',
      text:
        nextAction === 'in'
          ? `Entrada registrada para ${person.name}.`
          : `Salida registrada para ${person.name}.`,
    };
    await loadAll();
  } catch (e: unknown) {
    feedback.value = {
      type: 'err',
      text: e instanceof Error ? e.message : 'No se pudo registrar la checada',
    };
  } finally {
    clockingId.value = null;
  }
}

async function createStaffMember(): Promise<void> {
  if (!newStaff.value.name.trim() || savingStaff.value) return;
  savingStaff.value = true;
  feedback.value = null;
  try {
    await $api('/api/staff/member', {
      method: 'POST',
      body: newStaff.value,
    });
    newStaffOpen.value = false;
    newStaff.value.name = '';
    feedback.value = {
      type: 'ok',
      text: 'Integrante de staff agregado correctamente.',
    };
    await loadAll();
  } catch (e: unknown) {
    feedback.value = {
      type: 'err',
      text: e instanceof Error ? e.message : 'No se pudo agregar al integrante',
    };
  } finally {
    savingStaff.value = false;
  }
}

function formatTime(ms: number | null): string {
  if (!ms) return 'Sin registro';
  return new Intl.DateTimeFormat('es-MX', {
    timeZone: 'America/Mexico_City',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(ms));
}

function formatDateTime(ms: number): string {
  return new Intl.DateTimeFormat('es-MX', {
    timeZone: 'America/Mexico_City',
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(ms));
}
</script>

<template>
  <div class="space-y-6">
    <!-- KPIs de Staff Spectra -->
    <section class="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
      <div class="spectra-card p-5">
        <div class="flex items-start justify-between">
          <div>
            <p class="spectra-kpi-label">Total Staff</p>
            <p class="spectra-kpi-value mt-2 text-2xl">{{ unifiedStaff.length }}</p>
          </div>
          <div class="rounded-xl border border-stroke bg-surface-elevated p-2 text-text-muted">
            <Users class="h-4 w-4" />
          </div>
        </div>
        <p class="mt-3 text-[11px] font-medium text-text-dim">
          Coaches y personal operativo
        </p>
      </div>

      <div class="spectra-card p-5">
        <div class="flex items-start justify-between">
          <div>
            <p class="spectra-kpi-label">En turno ahora</p>
            <p class="spectra-kpi-value mt-2 text-2xl">{{ onDutyCount }}</p>
          </div>
          <div class="rounded-xl border border-stroke bg-surface-elevated p-2 text-emerald-500">
            <UserCheck class="h-4 w-4" />
          </div>
        </div>
        <p class="mt-3 text-[11px] font-medium text-text-dim">
          Personal activo en sede
        </p>
      </div>

      <div class="spectra-card p-5">
        <div class="flex items-start justify-between">
          <div>
            <p class="spectra-kpi-label">Checadas hoy</p>
            <p class="spectra-kpi-value mt-2 text-2xl">{{ checksTodayCount }}</p>
          </div>
          <div class="rounded-xl border border-stroke bg-surface-elevated p-2 text-accent">
            <Clock class="h-4 w-4" />
          </div>
        </div>
        <p class="mt-3 text-[11px] font-medium text-text-dim">
          Entradas y salidas del día
        </p>
      </div>

      <div class="spectra-card p-5">
        <div class="flex items-start justify-between">
          <div>
            <p class="spectra-kpi-label">Coaches activos</p>
            <p class="spectra-kpi-value mt-2 text-2xl">
              {{ coachesOnDutyCount }}
              <span class="text-xs font-semibold text-text-dim">/ {{ trainers.length }}</span>
            </p>
          </div>
          <div class="rounded-xl border border-stroke bg-surface-elevated p-2 text-amber-500">
            <LogIn class="h-4 w-4" />
          </div>
        </div>
        <p class="mt-3 text-[11px] font-medium text-text-dim">
          Sincronizados con la app
        </p>
      </div>
    </section>

    <div
      v-if="feedback"
      class="rounded-xl border px-4 py-3 text-xs font-semibold"
      :class="
        feedback.type === 'ok'
          ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-500'
          : 'border-red-500/30 bg-red-500/10 text-red-500'
      "
    >
      {{ feedback.text }}
    </div>

    <!-- Barra de filtros + altas -->
    <div class="flex flex-wrap items-center justify-between gap-3">
      <div class="spectra-tabs">
        <button
          type="button"
          class="spectra-tab cursor-pointer"
          :class="filter === 'all' ? 'spectra-tab-active' : 'spectra-tab-idle'"
          @click="filter = 'all'"
        >
          Todos ({{ unifiedStaff.length }})
        </button>
        <button
          type="button"
          class="spectra-tab cursor-pointer"
          :class="filter === 'trainer' ? 'spectra-tab-active' : 'spectra-tab-idle'"
          @click="filter = 'trainer'"
        >
          Entrenadores ({{ trainers.length }})
        </button>
        <button
          type="button"
          class="spectra-tab cursor-pointer"
          :class="filter === 'staff' ? 'spectra-tab-active' : 'spectra-tab-idle'"
          @click="filter = 'staff'"
        >
          Operación ({{ staffMembers.length }})
        </button>
      </div>

      <div v-if="canManage" class="flex flex-wrap items-center gap-2">
        <button
          type="button"
          class="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-stroke bg-surface px-3.5 py-2 text-xs font-bold text-text-primary transition hover:border-accent"
          @click="newStaffOpen = true"
        >
          <Plus class="h-3.5 w-3.5" />
          Nuevo personal
        </button>
        <button
          type="button"
          class="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-accent px-3.5 py-2 text-xs font-bold text-white transition hover:opacity-90"
          @click="navigateTo('/instructores/nuevo')"
        >
          <Plus class="h-3.5 w-3.5" />
          Nuevo coach
        </button>
      </div>
    </div>

    <!-- Grid de personal y control de entrada/salida -->
    <div
      v-if="pending"
      class="spectra-card p-8 text-center text-xs font-semibold text-text-dim"
    >
      Cargando personal del club…
    </div>

    <div
      v-else-if="filteredStaff.length === 0"
      class="spectra-card p-8 text-center text-xs font-semibold text-text-dim"
    >
      No hay integrantes registrados en esta categoría.
    </div>

    <div v-else class="space-y-6">
      <!-- Sección 1: Entrenadores (sincronizados con la App móvil) -->
      <section v-if="filter !== 'staff' && trainerRows.length > 0" class="space-y-3">
        <div class="flex items-center justify-between">
          <div>
            <p class="spectra-kpi-label">App móvil y clases</p>
            <h2 class="mt-0.5 text-base font-bold text-text-primary">
              Entrenadores ({{ trainerRows.length }})
            </h2>
          </div>
        </div>

        <div class="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
          <div
            v-for="person in trainerRows"
            :key="`trainer-${person.id}`"
            class="spectra-card flex flex-col justify-between p-5"
          >
            <div>
              <div class="flex items-start justify-between gap-3">
                <div class="flex min-w-0 items-center gap-3.5">
                  <img
                    v-if="person.avatar && coachAvatarSrc(person.avatar)"
                    :src="coachAvatarSrc(person.avatar)!"
                    :alt="person.name"
                    class="h-12 w-12 shrink-0 rounded-full border border-stroke object-cover"
                  />
                  <div
                    v-else
                    class="flex h-12 w-12 shrink-0 items-center justify-center rounded-full border border-stroke bg-surface-elevated text-xs font-black text-white"
                  >
                    {{
                      person.name
                        .split(' ')
                        .slice(0, 2)
                        .map((p) => p[0])
                        .join('')
                        .toUpperCase()
                    }}
                  </div>
                  <div class="min-w-0">
                    <button
                      type="button"
                      class="block max-w-full cursor-pointer truncate text-left text-sm font-bold text-text-primary transition hover:text-accent hover:underline"
                      @click="navigateTo(`/instructores/${person.id}`)"
                    >
                      {{ person.name }}
                    </button>
                    <p class="truncate text-[11px] text-text-dim">
                      {{ person.subtitle }}
                    </p>
                  </div>
                </div>

                <span
                  class="shrink-0 rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase"
                  :class="
                    person.isOnDuty
                      ? 'bg-emerald-500/15 text-emerald-500'
                      : 'bg-surface-elevated text-text-dim'
                  "
                >
                  {{ person.isOnDuty ? 'En turno' : 'Fuera' }}
                </span>
              </div>

              <div class="mt-4 flex items-center justify-between text-[11px]">
                <span class="rounded-full border border-stroke bg-base px-2.5 py-0.5 font-semibold text-text-muted">
                  Coach · {{ branchName(person.branchId) }}
                </span>
                <span class="text-text-dim tabular-nums">
                  Últ. checada: {{ formatTime(person.lastActionAt) }}
                </span>
              </div>
            </div>

            <div class="mt-4 flex items-center justify-between border-t border-stroke pt-3 text-[11px]">
              <span class="text-text-dim">Disponibilidad en app y clases</span>
              <button
                type="button"
                :disabled="clockingId === person.id"
                class="cursor-pointer font-bold text-accent transition hover:underline disabled:opacity-50"
                @click="clockPerson(person)"
              >
                {{
                  clockingId === person.id
                    ? 'Actualizando…'
                    : person.isOnDuty
                      ? 'Pausar turno'
                      : 'Activar turno'
                }}
              </button>
            </div>
          </div>
        </div>
      </section>

      <!-- Sección 2: Personal operativo (solo CRM / control de asistencia) -->
      <section v-if="filter !== 'trainer' && opsRows.length > 0" class="space-y-3">
        <div class="flex items-center justify-between">
          <div>
            <p class="spectra-kpi-label">Operación interna del club</p>
            <h2 class="mt-0.5 text-base font-bold text-text-primary">
              Personal operativo ({{ opsRows.length }})
            </h2>
          </div>
        </div>

        <div class="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
          <div
            v-for="person in opsRows"
            :key="`staff-${person.id}`"
            class="spectra-card flex flex-col justify-between p-5"
          >
            <div>
              <div class="flex items-start justify-between gap-3">
                <div class="flex min-w-0 items-center gap-3.5">
                  <div class="flex h-12 w-12 shrink-0 items-center justify-center rounded-full border border-accent/30 bg-accent/15 text-xs font-black text-white">
                    {{
                      person.name
                        .split(' ')
                        .slice(0, 2)
                        .map((p) => p[0])
                        .join('')
                        .toUpperCase()
                    }}
                  </div>
                  <div class="min-w-0">
                    <button
                      type="button"
                      class="block max-w-full cursor-pointer truncate text-left text-sm font-bold text-text-primary transition hover:text-accent hover:underline"
                      @click="navigateTo(`/staff/${person.id}`)"
                    >
                      {{ person.name }}
                    </button>
                    <p class="truncate text-[11px] text-text-dim">
                      {{ person.subtitle }}
                    </p>
                  </div>
                </div>

                <span
                  class="shrink-0 rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase"
                  :class="
                    person.isOnDuty
                      ? 'bg-emerald-500/15 text-emerald-500'
                      : 'bg-surface-elevated text-text-dim'
                  "
                >
                  {{ person.isOnDuty ? 'En turno' : 'Fuera' }}
                </span>
              </div>

              <div class="mt-4 flex items-center justify-between text-[11px]">
                <span class="rounded-full border border-stroke bg-base px-2.5 py-0.5 font-semibold text-text-muted">
                  {{ person.roleLabel }} · {{ branchName(person.branchId) }}
                </span>
                <span class="text-text-dim tabular-nums">
                  Últ. checada: {{ formatTime(person.lastActionAt) }}
                </span>
              </div>
            </div>

            <div class="mt-4 flex items-center justify-between border-t border-stroke pt-3 text-[11px]">
              <span class="text-text-dim">Check-in desde su sesión</span>
              <button
                type="button"
                class="cursor-pointer font-bold text-accent transition hover:underline"
                @click="navigateTo(`/staff/${person.id}`)"
              >
                Ver historial
              </button>
            </div>
          </div>
        </div>
      </section>
    </div>

    <!-- Modal Nuevo Personal Operativo -->
    <UModal v-model:open="newStaffOpen">
      <template #content>
        <div class="space-y-4 bg-surface p-6">
          <div>
            <p class="spectra-kpi-label">Alta de personal</p>
            <h3 class="mt-0.5 text-base font-bold text-text-primary">
              Agregar integrante al Staff
            </h3>
          </div>

          <div class="space-y-3">
            <div>
              <label class="block text-xs font-semibold text-text-muted">
                Nombre completo
              </label>
              <input
                v-model="newStaff.name"
                type="text"
                placeholder="Ej. Sofía Ramírez"
                class="mt-1 w-full rounded-xl border border-stroke bg-base px-3 py-2 text-sm text-text-primary outline-none focus:border-accent"
              />
            </div>

            <div class="grid grid-cols-2 gap-3">
              <div>
                <label class="block text-xs font-semibold text-text-muted">
                  Puesto
                </label>
                <select
                  v-model="newStaff.roleLabel"
                  class="mt-1 w-full cursor-pointer rounded-xl border border-stroke bg-base px-3 py-2 text-sm text-text-primary outline-none focus:border-accent"
                >
                  <option value="Recepción">Recepción</option>
                  <option value="Caja / Barra POS">Caja / Barra POS</option>
                  <option value="Mantenimiento">Mantenimiento</option>
                  <option value="Gerencia">Gerencia</option>
                </select>
              </div>
              <div>
                <label class="block text-xs font-semibold text-text-muted">
                  Área
                </label>
                <input
                  v-model="newStaff.area"
                  type="text"
                  placeholder="Operación"
                  class="mt-1 w-full rounded-xl border border-stroke bg-base px-3 py-2 text-sm text-text-primary outline-none focus:border-accent"
                />
              </div>
            </div>
          </div>

          <div class="flex justify-end gap-2 border-t border-stroke pt-4">
            <button
              type="button"
              class="cursor-pointer rounded-xl border border-stroke bg-surface-elevated px-4 py-2 text-xs font-bold text-text-primary"
              @click="newStaffOpen = false"
            >
              Cancelar
            </button>
            <button
              type="button"
              :disabled="savingStaff || !newStaff.name.trim()"
              class="cursor-pointer rounded-xl bg-accent px-4 py-2 text-xs font-bold text-white transition hover:opacity-90 disabled:opacity-50"
              @click="createStaffMember"
            >
              {{ savingStaff ? 'Guardando…' : 'Guardar integrante' }}
            </button>
          </div>
        </div>
      </template>
    </UModal>
  </div>
</template>
