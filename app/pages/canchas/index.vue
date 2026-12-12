<script setup lang="ts">
import { Clock, Plus } from '@lucide/vue';

import type { ClubConfig, Court, CourtSlot, DayKey } from '#shared/types';

const { session } = useAuth();
const isAdmin = computed(() => session.value?.role === 'ADMIN');

const DAYS: { key: DayKey; label: string }[] = [
  { key: 'mon', label: 'Lunes' },
  { key: 'tue', label: 'Martes' },
  { key: 'wed', label: 'Miércoles' },
  { key: 'thu', label: 'Jueves' },
  { key: 'fri', label: 'Viernes' },
  { key: 'sat', label: 'Sábado' },
  { key: 'sun', label: 'Domingo' },
];

const courts = ref<Court[]>([]);
const club = ref<ClubConfig | null>(null);
const slotsByCourt = ref<Record<string, CourtSlot[]>>({});
const pending = ref(true);
const loadingSlots = ref(false);

function todayCdmx(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Mexico_City' }).format(new Date());
}
function addDays(date: string, n: number): string {
  const d = new Date(`${date}T12:00:00Z`);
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
        $api<{ slots: CourtSlot[] }>(`/api/courts/${c.id}/slots`, { query: { date: date.value } })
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
    const [list, cfg] = await Promise.all([
      $api<Court[]>('/api/courts', { query: { all: '1' } }),
      $api<ClubConfig>('/api/club', { query: { staff: '1' } }),
    ]);
    courts.value = list;
    club.value = cfg;
    await loadSlots();
  } finally {
    pending.value = false;
  }
});
watch(date, loadSlots);

function slotClass(s: CourtSlot): string {
  if (s.available) return 'border-emerald-400/40 bg-emerald-400/10 text-emerald-300';
  if (s.reason === 'booked') return 'border-red-400/40 bg-red-400/10 text-red-300';
  if (s.reason === 'blocked') return 'border-amber-400/40 bg-amber-400/10 text-amber-300';
  return 'border-stroke bg-base text-text-dim opacity-50';
}
function summary(courtId: string): string {
  const s = slotsByCourt.value[courtId] ?? [];
  const free = s.filter((x) => x.available).length;
  const booked = s.filter((x) => x.reason === 'booked').length;
  return `${free} libres · ${booked} reservados`;
}
function money(n: number): string {
  return new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN', maximumFractionDigits: 0 }).format(n);
}

/// ── Nueva cancha ──
const createOpen = ref(false);
const creating = ref(false);
const createError = ref<string | null>(null);
const blank = () => ({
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
    const created = await $api<Court>('/api/courts', { method: 'POST', body: form.value });
    courts.value.push(created);
    form.value = blank();
    createOpen.value = false;
    await loadSlots();
  } catch (cause) {
    createError.value = cause instanceof Error ? cause.message : 'No se pudo crear la cancha';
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
  clubForm.value.openHours[key] = on ? { open: '07:00', close: '23:00' } : null;
}
async function saveClub(): Promise<void> {
  if (!clubForm.value) return;
  savingClub.value = true;
  clubError.value = null;
  try {
    club.value = await $api<ClubConfig>('/api/club', { method: 'PUT', body: clubForm.value });
    clubOpen.value = false;
    await loadSlots();
  } catch (cause) {
    clubError.value = cause instanceof Error ? cause.message : 'No se pudo guardar';
  } finally {
    savingClub.value = false;
  }
}

const inputCls =
  'w-full rounded-xl border border-stroke bg-base px-4 py-2.5 text-sm text-text-primary outline-none transition placeholder:text-text-dim focus:border-accent';
const labelCls = 'text-[10px] font-bold uppercase tracking-widest text-text-dim';
</script>

<template>
  <div class="space-y-6">
    <section class="flex flex-wrap items-center justify-between gap-3">
      <div class="flex flex-wrap gap-2">
        <button
          v-for="opt in dateOptions"
          :key="opt.value"
          class="rounded-full border px-4 py-1.5 text-xs font-bold capitalize transition"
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
    </section>

    <section class="space-y-3">
      <div
        v-for="court in courts"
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
            :title="s.available ? `${money(s.price)} · anticipo ${money(s.deposit)}` : s.reason"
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
        v-if="!pending && courts.length === 0"
        class="py-10 text-center text-xs font-semibold text-text-dim"
      >
        Aún no hay canchas registradas
      </p>
    </section>

    <UModal v-model:open="createOpen" title="Nueva cancha" description="Se crea en la sede del club.">
      <template #body>
        <form class="space-y-3" @submit.prevent="submitCourt">
          <input v-model="form.name" type="text" placeholder="Nombre (ej. Cancha 1)" :class="inputCls" />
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
              <input v-model="form.surface" type="text" placeholder="Cristal, muro…" :class="[inputCls, 'mt-1']" />
            </label>
            <label class="block">
              <span :class="labelCls">Precio por hora (MXN)</span>
              <input v-model.number="form.pricePerHour" type="number" min="0" :class="[inputCls, 'mt-1']" />
            </label>
            <label class="block">
              <span :class="labelCls">Jugadores</span>
              <input v-model.number="form.capacity" type="number" min="1" max="10" :class="[inputCls, 'mt-1']" />
            </label>
          </div>
          <p v-if="createError" class="text-[11px] font-bold text-red-400">{{ createError }}</p>
        </form>
      </template>
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton label="Cancelar" color="neutral" variant="outline" @click="createOpen = false" />
          <UButton label="Crear cancha" :loading="creating" @click="submitCourt" />
        </div>
      </template>
    </UModal>

    <UModal v-model:open="clubOpen" title="Horario del club" description="Horarios, duración de slot y política de reservas.">
      <template #body>
        <div v-if="clubForm" class="space-y-4">
          <div class="space-y-2">
            <div v-for="d in DAYS" :key="d.key" class="flex items-center gap-3">
              <label class="flex w-28 items-center gap-2 text-xs font-bold text-text-primary">
                <input
                  type="checkbox"
                  :checked="!!clubForm.openHours[d.key]"
                  @change="toggleDay(d.key, ($event.target as HTMLInputElement).checked)"
                />
                {{ d.label }}
              </label>
              <template v-if="clubForm.openHours[d.key]">
                <input v-model="clubForm.openHours[d.key]!.open" type="time" :class="[inputCls, '!py-1.5']" />
                <span class="text-text-dim">–</span>
                <input v-model="clubForm.openHours[d.key]!.close" type="time" :class="[inputCls, '!py-1.5']" />
              </template>
              <span v-else class="text-[11px] font-semibold text-text-dim">Cerrado</span>
            </div>
          </div>
          <div class="grid grid-cols-2 gap-3">
            <label class="block">
              <span :class="labelCls">Duración del slot (min)</span>
              <input v-model.number="clubForm.slotMinutes" type="number" min="15" max="240" step="15" :class="[inputCls, 'mt-1']" />
            </label>
            <label class="block">
              <span :class="labelCls">Anticipo (%)</span>
              <input v-model.number="clubForm.depositPercent" type="number" min="0" max="100" :class="[inputCls, 'mt-1']" />
            </label>
            <label class="block">
              <span :class="labelCls">Cancelar con (horas)</span>
              <input v-model.number="clubForm.cancellationHours" type="number" min="0" max="168" :class="[inputCls, 'mt-1']" />
            </label>
            <label class="block">
              <span :class="labelCls">Días de anticipación</span>
              <input v-model.number="clubForm.bookingWindowDays" type="number" min="1" max="60" :class="[inputCls, 'mt-1']" />
            </label>
          </div>
          <p v-if="clubError" class="text-[11px] font-bold text-red-400">{{ clubError }}</p>
        </div>
      </template>
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton label="Cancelar" color="neutral" variant="outline" @click="clubOpen = false" />
          <UButton label="Guardar" :loading="savingClub" @click="saveClub" />
        </div>
      </template>
    </UModal>
  </div>
</template>
