<script setup lang="ts">
import { ArrowLeft, Check, Download, Pencil, Power, X } from '@lucide/vue';

import { COACH_AVATAR_IDS, coachAvatarSrc } from '#shared/coach-avatars';
import type { Branch, ClassSchedule, TrainerDetail } from '#shared/types';

const route = useRoute();
const router = useRouter();
const { session, canEditInBranches, isAtMyBranch } = useAuth();
const isAdmin = computed(() => session.value?.role === 'ADMIN');
const canViewBranches = computed(() =>
  canAccess(session.value?.role, '/sedes'),
);
interface TrainerCheckLog {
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

interface StaffPersonDetail {
  id: string;
  name: string;
  roleLabel: string;
  area: string;
  branchId: string;
  active: boolean;
  kind: 'staff';
}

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

function downloadPersonCsv(): void {
  const personName =
    detail.value?.trainer.name ?? staffDetail.value?.name ?? 'staff';
  const roleLabel =
    detail.value ? 'Coach' : (staffDetail.value?.roleLabel ?? 'Staff');
  const rows = [
    ['Integrante', 'Puesto', 'Movimiento', 'Sede', 'Validación', 'Duración (min)', 'Fecha y hora'],
    ...checkLogs.value.map((l) => [
      personName,
      roleLabel,
      l.action === 'in' ? 'Entrada' : 'Salida',
      branches.value.find((b) => b.id === l.branchId)?.name ?? l.branchId,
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

const detail = ref<TrainerDetail | null>(null);
const staffDetail = ref<StaffPersonDetail | null>(null);
const branches = ref<Branch[]>([]);
const allClasses = ref<ClassSchedule[]>([]);
const checkLogs = ref<TrainerCheckLog[]>([]);
const pending = ref(true);
const saving = ref(false);

const editing = ref(false);
const editForm = ref({
  name: '',
  specialty: '',
  shift: 'TARDE',
  branchIds: [] as string[],
  classIds: [] as string[],
  avatar: '',
});

const shiftItems = ['MAÑANA', 'TARDE', 'NOCHE'].map((s) => ({
  label: shiftLabel(s),
  value: s,
}));

/// Admin edita cualquier coach; gerente solo los asignados a su sede.
const canManageTrainer = computed(() =>
  detail.value ? canEditInBranches(detail.value.trainer.branchIds) : false,
);

/// El gerente solo puede asignar/quitar el coach en su propia sede.
const branchItems = computed(() =>
  branches.value
    .filter((b) => canEditInBranches([b.id]))
    .map((b) => ({ label: b.name, value: b.id })),
);

const editingClassId = ref<string | null>(null);
const classForm = ref({
  name: '',
  room: '',
  start: '06:00',
  end: '07:00',
  capacity: 20,
  booked: 0,
});

onMounted(async () => {
  try {
    const tid = String(route.params.id ?? '');
    const [branchList, classList, attRes] = await Promise.all([
      $api<Branch[]>('/api/branches'),
      $api<ClassSchedule[]>('/api/classes'),
      $api<{ logs: TrainerCheckLog[] }>('/api/staff/attendance').catch(() => ({
        logs: [],
      })),
    ]);
    branches.value = branchList;
    allClasses.value = classList;

    if (route.query.kind === 'staff' || tid.startsWith('sim-staff-')) {
      staffDetail.value = await $api<StaffPersonDetail>(`/api/staff/${tid}`).catch(
        () => null,
      );
    } else {
      try {
        detail.value = await $api<TrainerDetail>(`/api/trainers/${tid}`);
      } catch {
        staffDetail.value = await $api<StaffPersonDetail>(`/api/staff/${tid}`).catch(
          () => null,
        );
      }
    }

    const personName = (
      detail.value?.trainer.name ??
      staffDetail.value?.name ??
      ''
    ).toLowerCase();
    checkLogs.value = (attRes.logs ?? []).filter(
      (l) => l.personId === tid || (personName && l.personName.toLowerCase() === personName),
    );
  } finally {
    pending.value = false;
  }
});

const trainer = computed(() => detail.value?.trainer ?? null);

/// Clases que este rol puede asignar/quitar: admin todas; gerente solo las
/// exclusivas de su sede (el coach es dato global de la clase). Las ya
/// asignadas no editables quedan fuera de la lista pero se conservan.
const assignableClasses = computed(() =>
  allClasses.value.filter((c) =>
    isAdmin.value ? true : canEditInBranches(c.branchIds),
  ),
);

function toggleClassId(classId: string): void {
  const ids = editForm.value.classIds;
  const index = ids.indexOf(classId);
  if (index === -1) ids.push(classId);
  else ids.splice(index, 1);
}

const editingClass = computed(
  () =>
    detail.value?.classes.find((c) => c.id === editingClassId.value) ?? null,
);

const saveModalOpen = ref(false);
const saveModalTitle = ref('');
const saveModalDescription = ref('');
const saveModalEmpty = ref(false);
const saveModalAction = ref<(() => Promise<void>) | null>(null);

function confirmSave(
  title: string,
  changes: string[],
  action: () => Promise<void>,
): void {
  saveModalTitle.value = title;
  saveModalDescription.value = changes.length
    ? `${changes.join('. ')}.`
    : 'No se detectaron cambios respecto a los datos actuales.';
  saveModalEmpty.value = changes.length === 0;
  saveModalAction.value = action;
  saveModalOpen.value = true;
}

async function runSave(): Promise<void> {
  if (!saveModalAction.value) return;
  await saveModalAction.value();
  saveModalOpen.value = false;
}

const trainerChanges = computed<string[]>(() => {
  const t = detail.value?.trainer;
  if (!t) return [];
  const changes: string[] = [];
  if (editForm.value.name !== t.name)
    changes.push(
      `Nombre: '${t.name}' → '${editForm.value.name}' — sus clases pasarán a mostrar el nuevo nombre de coach`,
    );
  if (editForm.value.specialty !== t.specialty)
    changes.push('Se actualizará la especialidad');
  if (editForm.value.shift !== t.shift)
    changes.push(
      `Turno: ${shiftLabel(t.shift)} → ${shiftLabel(editForm.value.shift)}`,
    );
  if (isAdmin.value && editForm.value.avatar !== (t.avatar ?? ''))
    changes.push('Se actualizará el avatar');
  const before = [...t.branchIds].sort().join(',');
  const after = [...editForm.value.branchIds].sort().join(',');
  if (before !== after) {
    const names = editForm.value.branchIds.map(branchName).join(', ');
    changes.push(
      names
        ? `Quedará asignado a: ${names}`
        : 'Quedará sin sedes asignadas',
    );
  }
  const currentClassIds = new Set(detail.value!.classes.map((c) => c.id));
  const assigned = editForm.value.classIds.filter(
    (id) => !currentClassIds.has(id),
  );
  const removed = detail.value!.classes
    .filter((c) => !editForm.value.classIds.includes(c.id))
    .map((c) => c.name);
  if (assigned.length)
    changes.push(
      `Se le asignarán: ${assigned.map((id) => allClasses.value.find((c) => c.id === id)?.name ?? id).join(', ')}`,
    );
  if (removed.length)
    changes.push(`Se le quitarán: ${removed.join(', ')} — quedarán sin coach`);
  return changes;
});

const classChanges = computed<string[]>(() => {
  const c = editingClass.value;
  if (!c) return [];
  const changes: string[] = [];
  if (classForm.value.name !== c.name)
    changes.push(`Nombre: '${c.name}' → '${classForm.value.name}'`);
  const local = classBaseline(c);
  if (classForm.value.room !== local.room)
    changes.push(`Sala: ${local.room} → ${classForm.value.room}`);
  if (
    toMinutes(classForm.value.start) !== local.startMinutes ||
    toMinutes(classForm.value.end) !== local.endMinutes
  )
    changes.push(
      `Horario: ${hhmm(local.startMinutes)}–${hhmm(local.endMinutes)} → ${classForm.value.start}–${classForm.value.end}`,
    );
  if (classForm.value.capacity !== c.capacity)
    changes.push(`Capacidad: ${c.capacity} → ${classForm.value.capacity}`);
  if (classForm.value.booked !== c.booked)
    changes.push(`Inscritos: ${c.booked} → ${classForm.value.booked}`);
  if (classForm.value.booked > classForm.value.capacity)
    changes.push('Los inscritos exceden la capacidad — se ajustarán al máximo');
  return changes;
});

function branchName(branchId: string): string {
  return branches.value.find((b) => b.id === branchId)?.name ?? '—';
}

function shiftMeta(shift: string): { dot: string; text: string } {
  switch (shift) {
    case 'MAÑANA':
      return { dot: 'bg-amber-400', text: 'text-amber-400' };
    case 'NOCHE':
      return { dot: 'bg-violet-400', text: 'text-violet-400' };
    default:
      return { dot: 'bg-accent', text: 'text-accent' };
  }
}

function hhmm(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

function toMinutes(time: string): number {
  const [h, m] = time.split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
}

function occupancy(gymClass: { booked: number; capacity: number }): number {
  return gymClass.capacity > 0 ? gymClass.booked / gymClass.capacity : 0;
}

function barColor(ratio: number): string {
  if (ratio < 0.5) return 'bg-emerald-400';
  if (ratio <= 0.8) return 'bg-amber-400';
  return 'bg-red-400';
}

function startEdit(): void {
  if (!detail.value) return;
  editForm.value = {
    name: detail.value.trainer.name,
    specialty: detail.value.trainer.specialty,
    shift: detail.value.trainer.shift,
    branchIds: [...detail.value.trainer.branchIds],
    classIds: detail.value.classes.map((c) => c.id),
    avatar: detail.value.trainer.avatar ?? '',
  };
  editing.value = true;
}

async function saveTrainer(): Promise<void> {
  if (!detail.value || saving.value) return;
  saving.value = true;
  try {
    /// El avatar es campo global (admin-only) — no enviarlo a gerentes
    /// o el server rechaza por llave no permitida.
    const { avatar, ...managerForm } = editForm.value;
    await $api(`/api/trainers/${detail.value.trainer.id}/update`, {
      method: 'POST',
      body: isAdmin.value ? editForm.value : managerForm,
    });
    /// Recargar para reflejar también las clases reasignadas.
    detail.value = await $api<TrainerDetail>(
      `/api/trainers/${detail.value.trainer.id}`,
    );
    editing.value = false;
  } finally {
    saving.value = false;
  }
}

/// Valores de horario/sala que edita cada rol: admin toca los base;
/// gerente los de su propia sede (override local).
function classBaseline(c: ClassSchedule) {
  return classTimeAt(c, isAdmin.value ? null : session.value?.branchId);
}

function startEditClass(gymClass: ClassSchedule): void {
  const local = classBaseline(gymClass);
  editingClassId.value = gymClass.id;
  classForm.value = {
    name: gymClass.name,
    room: local.room,
    start: hhmm(local.startMinutes),
    end: hhmm(local.endMinutes),
    capacity: gymClass.capacity,
    booked: gymClass.booked,
  };
}

async function saveClass(): Promise<void> {
  if (!detail.value || !editingClassId.value || saving.value) return;
  saving.value = true;
  try {
    const updated = await $api<ClassSchedule>(
      `/api/classes/${editingClassId.value}`,
      {
        method: 'PUT',
        body: isAdmin.value
          ? {
              name: classForm.value.name,
              room: classForm.value.room,
              startMinutes: toMinutes(classForm.value.start),
              endMinutes: toMinutes(classForm.value.end),
              capacity: classForm.value.capacity,
              booked: classForm.value.booked,
            }
          : {
              /// El gerente solo escribe el horario/sala de su propia sede.
              branchTime: {
                branchId: session.value?.branchId,
                startMinutes: toMinutes(classForm.value.start),
                endMinutes: toMinutes(classForm.value.end),
                room: classForm.value.room,
              },
            },
      },
    );
    const index = detail.value.classes.findIndex((c) => c.id === updated.id);
    if (index !== -1) detail.value.classes[index] = updated;
    editingClassId.value = null;
  } finally {
    saving.value = false;
  }
}

const dutyModalOpen = ref(false);
const togglingDuty = ref(false);

const dutyDescription = computed(() => {
  const t = detail.value?.trainer;
  if (!t) return '';
  return t.isOnDuty
    ? `${t.name} se marcará como fuera de turno y dejará de aparecer como disponible en la app.`
    : `${t.name} se marcará en turno y aparecerá como disponible en la app.`;
});

async function runToggleDuty(): Promise<void> {
  if (!detail.value || togglingDuty.value) return;
  togglingDuty.value = true;
  try {
    const updated = await $api<{ isOnDuty: boolean }>(
      `/api/trainers/${detail.value.trainer.id}/duty`,
      { method: 'POST' },
    );
    detail.value = {
      ...detail.value,
      trainer: { ...detail.value.trainer, isOnDuty: updated.isOnDuty },
    };
    dutyModalOpen.value = false;
  } finally {
    togglingDuty.value = false;
  }
}
</script>

<template>
  <div
    v-if="pending"
    class="rounded-2xl border border-stroke bg-surface p-10 text-center text-sm font-semibold text-text-dim"
  >
    Cargando entrenador…
  </div>

  <div v-else-if="detail" class="space-y-6">
    <button
      type="button"
      class="inline-flex cursor-pointer items-center gap-2 text-xs font-black uppercase tracking-widest text-text-muted transition hover:text-accent"
      @click="router.back()"
    >
      <ArrowLeft class="h-4 w-4 text-accent" />
      Volver
    </button>

    <div class="flex items-center gap-4">
      <img
        v-if="coachAvatarSrc(detail.trainer.avatar)"
        :src="coachAvatarSrc(detail.trainer.avatar)!"
        :alt="detail.trainer.name"
        class="h-20 w-20 rounded-2xl border border-stroke object-cover"
      />
      <div
        v-else
        class="flex h-20 w-20 items-center justify-center rounded-2xl border border-stroke bg-base text-xl font-black text-accent"
      >
        {{
          detail.trainer.name
            .split(' ')
            .slice(0, 2)
            .map((p) => p[0])
            .join('')
        }}
      </div>
      <div class="min-w-0 flex-1">
        <h1 class="text-xl font-black text-text-primary">
          {{ detail.trainer.name }}
        </h1>
        <p class="mt-1 text-[11px] text-text-dim">
          {{ detail.trainer.specialty }}
        </p>
        <p class="mt-0.5 flex items-center gap-1.5">
          <span
            class="h-1.5 w-1.5 rounded-full"
            :class="detail.trainer.isOnDuty ? 'bg-emerald-400' : 'bg-text-dim'"
          />
          <span
            class="text-[10px] font-bold uppercase tracking-widest"
            :class="
              detail.trainer.isOnDuty ? 'text-emerald-400' : 'text-text-dim'
            "
          >
            {{ detail.trainer.isOnDuty ? 'En turno' : 'Fuera de turno' }}
          </span>
        </p>
      </div>
      <button
        v-if="isAtMyBranch(detail.trainer.branchIds)"
        class="flex shrink-0 cursor-pointer items-center gap-1.5 rounded-full border px-4 py-1.5 text-[11px] font-black transition"
        :class="
          detail.trainer.isOnDuty
            ? 'border-red-400/40 bg-red-400/10 text-red-400 hover:bg-red-400/20'
            : 'border-emerald-400/40 bg-emerald-400/10 text-emerald-400 hover:bg-emerald-400/20'
        "
        @click="dutyModalOpen = true"
      >
        <Power class="h-3.5 w-3.5" />
        {{ detail.trainer.isOnDuty ? 'Finalizar turno' : 'Iniciar turno' }}
      </button>
    </div>

    <section class="rounded-2xl border border-stroke bg-surface p-5">
      <div class="flex items-center justify-between">
        <h2
          class="text-[10px] font-bold uppercase tracking-widest text-text-dim"
        >
          Información
        </h2>
        <button
          v-if="!editing && canManageTrainer"
          class="flex cursor-pointer items-center gap-1.5 rounded-full border border-stroke px-3 py-1 text-[10px] font-black text-text-muted transition hover:border-accent hover:text-accent"
          @click="startEdit"
        >
          <Pencil class="h-3 w-3" />
          Editar
        </button>
      </div>

      <div v-if="!editing" class="mt-4 grid grid-cols-3 gap-4">
        <div>
          <p
            class="text-[10px] font-bold uppercase tracking-widest text-text-dim"
          >
            Especialidad
          </p>
          <p class="mt-1 text-sm font-black text-text-primary">
            {{ detail.trainer.specialty }}
          </p>
        </div>
        <div>
          <p
            class="text-[10px] font-bold uppercase tracking-widest text-text-dim"
          >
            Turno
          </p>
          <p class="mt-1 flex items-center gap-1.5">
            <span
              class="h-1.5 w-1.5 rounded-full"
              :class="shiftMeta(detail.trainer.shift).dot"
            />
            <span
              class="text-sm font-black"
              :class="shiftMeta(detail.trainer.shift).text"
            >
              {{ shiftLabel(detail.trainer.shift) }}
            </span>
          </p>
        </div>
        <div>
          <p
            class="text-[10px] font-bold uppercase tracking-widest text-text-dim"
          >
            Sedes
          </p>
          <div class="mt-1 flex flex-wrap gap-1.5">
            <button
              v-for="bid in detail.trainer.branchIds"
              :key="bid"
              type="button"
              :disabled="!canViewBranches"
              class="rounded-full border border-stroke bg-base px-2.5 py-0.5 text-[10px] font-bold text-text-muted transition"
              :class="
                canViewBranches
                  ? 'cursor-pointer hover:border-accent hover:text-accent'
                  : 'cursor-default'
              "
              @click="canViewBranches && navigateTo(`/sedes/${bid}`)"
            >
              {{ branchName(bid) }}
            </button>
            <span
              v-if="detail.trainer.branchIds.length === 0"
              class="text-sm font-black text-text-primary"
            >
              —
            </span>
          </div>
        </div>
      </div>

      <div v-else class="mt-4 space-y-3">
        <div class="grid grid-cols-2 gap-3">
          <label class="block">
            <span
              class="text-[10px] font-bold uppercase tracking-widest text-text-dim"
            >
              Nombre
            </span>
            <input
              v-model="editForm.name"
              type="text"
              class="mt-1 w-full rounded-xl border border-stroke bg-base px-3 py-2 text-sm text-text-primary outline-none focus:border-accent"
            />
          </label>
          <label class="block">
            <span
              class="text-[10px] font-bold uppercase tracking-widest text-text-dim"
            >
              Especialidad
            </span>
            <input
              v-model="editForm.specialty"
              type="text"
              class="mt-1 w-full rounded-xl border border-stroke bg-base px-3 py-2 text-sm text-text-primary outline-none focus:border-accent"
            />
          </label>
          <label class="block">
            <span
              class="text-[10px] font-bold uppercase tracking-widest text-text-dim"
            >
              Turno
            </span>
            <USelectMenu
              v-model="editForm.shift"
              :items="shiftItems"
              value-key="value"
              class="mt-1 w-full"
            />
          </label>
          <label class="block">
            <span
              class="text-[10px] font-bold uppercase tracking-widest text-text-dim"
            >
              Sedes
            </span>
            <USelectMenu
              v-model="editForm.branchIds"
              :items="branchItems"
              value-key="value"
              multiple
              placeholder="Seleccionar sedes…"
              class="mt-1 w-full"
            />
          </label>
          <div v-if="isAdmin" class="col-span-2 block">
            <span
              class="text-[10px] font-bold uppercase tracking-widest text-text-dim"
            >
              Avatar
            </span>
            <div class="mt-2 grid grid-cols-6 gap-2">
              <button
                v-for="id in COACH_AVATAR_IDS"
                :key="id"
                type="button"
                class="cursor-pointer overflow-hidden rounded-full border-2 transition"
                :class="
                  editForm.avatar === id
                    ? 'border-accent'
                    : 'border-stroke hover:border-text-dim'
                "
                @click="editForm.avatar = id"
              >
                <img
                  :src="`/avatars/coaches/${id}.svg`"
                  :alt="`Avatar ${id}`"
                  class="aspect-square w-full"
                />
              </button>
            </div>
          </div>
          <div class="col-span-2 block">
            <span
              class="text-[10px] font-bold uppercase tracking-widest text-text-dim"
            >
              Clases
            </span>
            <p class="mt-1 text-[10px] text-text-dim">
              {{
                isAdmin
                  ? 'Asigna o quita clases — una clase quitada queda sin coach.'
                  : 'Solo puedes asignar clases exclusivas de tu sede; las compartidas se conservan como están.'
              }}
            </p>
            <div
              v-if="assignableClasses.length === 0"
              class="mt-2 rounded-xl border border-dashed border-stroke p-3 text-center text-[11px] font-semibold text-text-dim"
            >
              No hay clases disponibles para asignar.
            </div>
            <div v-else class="mt-2 grid grid-cols-2 gap-2">
              <button
                v-for="gymClass in assignableClasses"
                :key="gymClass.id"
                type="button"
                class="cursor-pointer rounded-xl border px-3 py-2 text-left transition"
                :class="
                  editForm.classIds.includes(gymClass.id)
                    ? 'border-accent bg-accent/10'
                    : 'border-stroke bg-base hover:border-text-dim'
                "
                @click="toggleClassId(gymClass.id)"
              >
                <div class="flex items-center justify-between gap-2">
                  <p class="truncate text-xs font-black text-text-primary">
                    {{ gymClass.name }}
                  </p>
                  <span
                    class="shrink-0 text-[9px] font-bold text-text-dim"
                  >
                    Coach: {{ gymClass.coach }}
                  </span>
                </div>
                <p class="mt-0.5 text-[10px] font-semibold text-text-dim">
                  {{ gymClass.branchIds.map(branchName).join(', ') }}
                </p>
              </button>
            </div>
          </div>
        </div>
        <div class="flex justify-end gap-2 pt-1">
          <button
            class="flex h-9 cursor-pointer items-center gap-1.5 rounded-full border border-stroke px-4 text-[11px] font-black text-text-muted transition hover:text-text-primary"
            @click="editing = false"
          >
            <X class="h-3.5 w-3.5" />
            Cancelar
          </button>
          <button
            class="flex h-9 cursor-pointer items-center gap-1.5 rounded-full bg-accent px-4 text-[11px] font-black text-base transition hover:opacity-90 disabled:opacity-50"
            :disabled="saving"
            @click="
              confirmSave(
                'Guardar cambios del entrenador',
                trainerChanges,
                saveTrainer,
              )
            "
          >
            <Check class="h-3.5 w-3.5" />
            Guardar
          </button>
        </div>
      </div>
    </section>

    <section>
      <h2
        class="mb-3 text-sm font-black uppercase tracking-widest text-text-muted"
      >
        Clases asignadas
      </h2>
      <div class="space-y-3">
        <div
          v-for="gymClass in detail.classes"
          :key="gymClass.id"
          class="rounded-2xl border border-stroke bg-surface p-4"
        >
          <template v-if="editingClassId === gymClass.id">
            <p v-if="!isAdmin" class="mb-2 text-[11px] font-semibold text-text-dim">
              Solo puedes ajustar el horario y la sala de tu sede.
            </p>
            <div class="grid grid-cols-2 gap-3">
              <label v-if="isAdmin" class="block">
                <span
                  class="text-[10px] font-bold uppercase tracking-widest text-text-dim"
                >
                  Nombre
                </span>
                <input
                  v-model="classForm.name"
                  type="text"
                  class="mt-1 w-full rounded-xl border border-stroke bg-base px-3 py-2 text-xs text-text-primary outline-none focus:border-accent"
                />
              </label>
              <label class="block">
                <span
                  class="text-[10px] font-bold uppercase tracking-widest text-text-dim"
                >
                  Sala{{ isAdmin ? '' : ' (mi sede)' }}
                </span>
                <input
                  v-model="classForm.room"
                  type="text"
                  class="mt-1 w-full rounded-xl border border-stroke bg-base px-3 py-2 text-sm text-text-primary outline-none focus:border-accent"
                />
              </label>
              <label class="block">
                <span
                  class="text-[10px] font-bold uppercase tracking-widest text-text-dim"
                >
                  Inicio
                </span>
                <input
                  v-model="classForm.start"
                  type="time"
                  class="mt-1 w-full rounded-xl border border-stroke bg-base px-3 py-2 text-sm text-text-primary outline-none focus:border-accent"
                />
              </label>
              <label class="block">
                <span
                  class="text-[10px] font-bold uppercase tracking-widest text-text-dim"
                >
                  Fin
                </span>
                <input
                  v-model="classForm.end"
                  type="time"
                  class="mt-1 w-full rounded-xl border border-stroke bg-base px-3 py-2 text-sm text-text-primary outline-none focus:border-accent"
                />
              </label>
              <label v-if="isAdmin" class="block">
                <span
                  class="text-[10px] font-bold uppercase tracking-widest text-text-dim"
                >
                  Capacidad
                </span>
                <input
                  v-model.number="classForm.capacity"
                  type="number"
                  min="1"
                  class="mt-1 w-full rounded-xl border border-stroke bg-base px-3 py-2 text-sm text-text-primary outline-none focus:border-accent"
                />
              </label>
              <label v-if="isAdmin" class="block">
                <span
                  class="text-[10px] font-bold uppercase tracking-widest text-text-dim"
                >
                  Inscritos
                </span>
                <input
                  v-model.number="classForm.booked"
                  type="number"
                  min="0"
                  class="mt-1 w-full rounded-xl border border-stroke bg-base px-3 py-2 text-sm text-text-primary outline-none focus:border-accent"
                />
              </label>
            </div>
            <div class="mt-3 flex justify-end gap-2">
              <button
                class="flex h-9 cursor-pointer items-center gap-1.5 rounded-full border border-stroke px-3 text-[11px] font-black text-text-muted transition hover:text-text-primary"
                @click="editingClassId = null"
              >
                <X class="h-3.5 w-3.5" />
                Cancelar
              </button>
              <button
                class="flex h-9 cursor-pointer items-center gap-1.5 rounded-full bg-accent px-4 text-[11px] font-black text-base transition hover:opacity-90"
                :disabled="saving"
                @click="
                  confirmSave(
                    'Guardar cambios de la clase',
                    classChanges,
                    saveClass,
                  )
                "
              >
                <Check class="h-3.5 w-3.5" />
                Guardar
              </button>
            </div>
          </template>

          <template v-else>
            <div class="flex items-center gap-3">
              <div class="w-16 text-center">
                <p class="text-sm font-black text-text-primary">
                  {{ hhmm(gymClass.startMinutes) }}
                </p>
                <p class="text-[10px] font-semibold text-text-dim">
                  {{ hhmm(gymClass.endMinutes) }}
                </p>
              </div>
              <div class="h-10 w-px bg-stroke" />
              <div class="min-w-0 flex-1">
                <button
                  type="button"
                  class="block max-w-full cursor-pointer truncate text-sm font-black text-text-primary transition hover:text-accent hover:underline"
                  @click="navigateTo(`/canchas/${gymClass.id}`)"
                >
                  {{ gymClass.name }}
                </button>
                <p class="truncate text-[11px] text-text-dim">
                  {{
                    gymClass.branchIds.map(branchName).join(' · ')
                  }}
                  · {{ gymClass.room }}
                </p>
              </div>
              <div class="w-28">
                <div
                  class="flex items-center justify-between text-[10px] font-bold text-text-dim"
                >
                  <span>{{ gymClass.booked }}/{{ gymClass.capacity }}</span>
                  <span>
                    {{
                      Math.round(
                        (gymClass.booked / Math.max(1, gymClass.capacity)) *
                          100,
                      )
                    }}%
                  </span>
                </div>
                <div class="mt-1 h-1.5 overflow-hidden rounded-full bg-base">
                  <div
                    class="h-full rounded-full"
                    :class="barColor(occupancy(gymClass))"
                    :style="{
                      width: `${Math.min(100, Math.round(occupancy(gymClass) * 100))}%`,
                    }"
                  />
                </div>
              </div>
              <button
                v-if="isAtMyBranch(gymClass.branchIds)"
                class="flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-full border border-stroke text-text-muted transition hover:border-accent hover:text-accent"
                title="Editar clase"
                @click="startEditClass(gymClass)"
              >
                <Pencil class="h-3.5 w-3.5" />
              </button>
            </div>
          </template>
        </div>
      </div>
      <p
        v-if="detail.classes.length === 0"
        class="py-6 text-center text-xs font-semibold text-text-dim"
      >
        Sin clases asignadas
      </p>
    </section>

    <!-- Histórico de entradas y salidas del coach -->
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
          @click="downloadPersonCsv"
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
              {{ branches.find((b) => b.id === log.branchId)?.name ?? log.branchId }}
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

    <UModal
      v-model:open="dutyModalOpen"
      title="Cambiar estado de turno"
      :description="dutyDescription"
    >
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton
            label="Cancelar"
            color="neutral"
            variant="outline"
            @click="dutyModalOpen = false"
          />
          <UButton
            :label="
              detail.trainer.isOnDuty
                ? 'Marcar fuera de turno'
                : 'Marcar en turno'
            "
            :color="detail.trainer.isOnDuty ? 'warning' : 'primary'"
            :loading="togglingDuty"
            @click="runToggleDuty"
          />
        </div>
      </template>
    </UModal>

    <UModal
      v-model:open="saveModalOpen"
      :title="saveModalTitle"
      :description="saveModalDescription"
    >
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton
            label="Cancelar"
            color="neutral"
            variant="outline"
            @click="saveModalOpen = false"
          />
          <UButton
            label="Confirmar cambios"
            :disabled="saveModalEmpty"
            :loading="saving"
            @click="runSave"
          />
        </div>
      </template>
    </UModal>

  </div>

  <!-- Detalle de personal operativo (Recepción / Caja / Mantenimiento / Gerencia) -->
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
            {{ staffDetail.area }} · {{ branches.find((b) => b.id === staffDetail?.branchId)?.name ?? 'Punto 30' }}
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
          @click="downloadPersonCsv"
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
              {{ branches.find((b) => b.id === log.branchId)?.name ?? log.branchId }}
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

  <div
    v-else
    class="rounded-2xl border border-stroke bg-surface p-10 text-center text-sm font-semibold text-text-dim"
  >
    Integrante no encontrado
  </div>
</template>
