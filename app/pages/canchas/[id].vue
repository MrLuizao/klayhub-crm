<script setup lang="ts">
import type { ClubConfig, Court, CourtBlock, CourtBookingRow } from '#shared/types';

const route = useRoute();
const id = String(route.params.id);
const { session } = useAuth();
const isAdmin = computed(() => session.value?.role === 'ADMIN');
const canEdit = computed(() => session.value?.role === 'ADMIN' || session.value?.role === 'MANAGER');

const court = ref<Court | null>(null);
const club = ref<ClubConfig | null>(null);
const pending = ref(true);
const loadError = ref<string | null>(null);

const form = ref({
  name: '',
  type: 'indoor' as 'indoor' | 'outdoor',
  surface: '',
  description: '',
  pricePerHour: 0,
  capacity: 4,
  slotMinutes: null as number | null,
  active: true,
});
const blocks = ref<CourtBlock[]>([]);
const saving = ref(false);
const saveMsg = ref<string | null>(null);
const saveError = ref<string | null>(null);

function hydrate(c: Court): void {
  court.value = c;
  form.value = {
    name: c.name,
    type: c.type,
    surface: c.surface,
    description: c.description,
    pricePerHour: c.pricePerHour,
    capacity: c.capacity,
    slotMinutes: c.slotMinutes,
    active: c.active,
  };
  blocks.value = c.blocks.map((b) => ({ ...b }));
}

const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Mexico_City' }).format(new Date());
const rosterDate = ref(today);
const roster = ref<CourtBookingRow[]>([]);
const loadingRoster = ref(false);

async function loadRoster(): Promise<void> {
  loadingRoster.value = true;
  try {
    roster.value = await $api<CourtBookingRow[]>(`/api/courts/${id}/roster`, {
      query: { date: rosterDate.value },
    });
  } catch {
    roster.value = [];
  } finally {
    loadingRoster.value = false;
  }
}

onMounted(async () => {
  try {
    const [c, cfg] = await Promise.all([
      $api<Court>(`/api/courts/${id}`),
      $api<ClubConfig>('/api/club', { query: { staff: '1' } }),
    ]);
    hydrate(c);
    club.value = cfg;
    await loadRoster();
  } catch (cause) {
    loadError.value = cause instanceof Error ? cause.message : 'Cancha no encontrada';
  } finally {
    pending.value = false;
  }
});
watch(rosterDate, loadRoster);

async function save(): Promise<void> {
  saving.value = true;
  saveMsg.value = null;
  saveError.value = null;
  try {
    hydrate(
      await $api<Court>(`/api/courts/${id}`, {
        method: 'PUT',
        body: { ...form.value, blocks: blocks.value },
      }),
    );
    saveMsg.value = 'Cambios guardados';
  } catch (cause) {
    saveError.value = cause instanceof Error ? cause.message : 'No se pudo guardar';
  } finally {
    saving.value = false;
  }
}

const newBlock = ref<CourtBlock>({ date: today, from: '09:00', to: '10:00', reason: '' });
function addBlock(): void {
  if (newBlock.value.to <= newBlock.value.from) {
    saveError.value = 'La hora final debe ser posterior a la inicial';
    return;
  }
  saveError.value = null;
  blocks.value.push({ ...newBlock.value });
  blocks.value.sort((a, b) => (a.date + a.from).localeCompare(b.date + b.from));
}
function removeBlock(i: number): void {
  blocks.value.splice(i, 1);
}
const upcomingBlocks = computed(() =>
  blocks.value.map((b, i) => ({ b, i })).filter(({ b }) => b.date >= today),
);

const deleteOpen = ref(false);
const deleting = ref(false);
const deleteError = ref<string | null>(null);
async function removeCourt(): Promise<void> {
  deleting.value = true;
  deleteError.value = null;
  try {
    await $api(`/api/courts/${id}`, { method: 'DELETE' });
    await navigateTo('/canchas');
  } catch (cause) {
    deleteError.value = cause instanceof Error ? cause.message : 'No se pudo eliminar';
  } finally {
    deleting.value = false;
  }
}

function money(n: number): string {
  return new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN', maximumFractionDigits: 0 }).format(n);
}
const inputCls =
  'w-full rounded-xl border border-stroke bg-base px-4 py-2.5 text-sm text-text-primary outline-none transition placeholder:text-text-dim focus:border-accent disabled:opacity-60';
const labelCls = 'text-[10px] font-bold uppercase tracking-widest text-text-dim';
const cardCls = 'rounded-2xl border border-stroke bg-surface p-5';
</script>

<template>
  <div class="space-y-6">
    <button
      type="button"
      class="cursor-pointer text-xs font-bold text-text-dim transition hover:text-accent"
      @click="navigateTo('/canchas')"
    >
      ← Canchas
    </button>

    <p v-if="loadError" class="text-sm font-bold text-red-400">{{ loadError }}</p>

    <template v-if="court">
      <section :class="cardCls">
        <h2 class="mb-4 text-sm font-black uppercase tracking-widest text-text-muted">Datos de la cancha</h2>
        <div class="grid gap-3 sm:grid-cols-2">
          <label class="block">
            <span :class="labelCls">Nombre</span>
            <input v-model="form.name" :disabled="!canEdit" type="text" :class="[inputCls, 'mt-1']" />
          </label>
          <label class="block">
            <span :class="labelCls">Superficie</span>
            <input v-model="form.surface" :disabled="!canEdit" type="text" :class="[inputCls, 'mt-1']" />
          </label>
          <label class="block">
            <span :class="labelCls">Tipo</span>
            <select v-model="form.type" :disabled="!canEdit" :class="[inputCls, 'mt-1']">
              <option value="indoor">Techada</option>
              <option value="outdoor">Exterior</option>
            </select>
          </label>
          <label class="block">
            <span :class="labelCls">Jugadores</span>
            <input v-model.number="form.capacity" :disabled="!canEdit" type="number" min="1" max="10" :class="[inputCls, 'mt-1']" />
          </label>
          <label class="block">
            <span :class="labelCls">Precio por hora (MXN)</span>
            <input v-model.number="form.pricePerHour" :disabled="!canEdit" type="number" min="0" :class="[inputCls, 'mt-1']" />
          </label>
          <label class="block">
            <span :class="labelCls">Slot propio (min) — vacío = {{ club?.slotMinutes ?? 60 }} del club</span>
            <input
              :value="form.slotMinutes ?? ''"
              :disabled="!canEdit"
              type="number"
              min="15"
              max="240"
              step="15"
              placeholder="Usar el del club"
              :class="[inputCls, 'mt-1']"
              @input="
                form.slotMinutes =
                  ($event.target as HTMLInputElement).value === ''
                    ? null
                    : Number(($event.target as HTMLInputElement).value)
              "
            />
          </label>
          <label class="block sm:col-span-2">
            <span :class="labelCls">Descripción</span>
            <textarea v-model="form.description" :disabled="!canEdit" rows="2" :class="[inputCls, 'mt-1']" />
          </label>
        </div>
        <label class="mt-3 flex items-center gap-2 text-xs font-bold text-text-primary">
          <input v-model="form.active" :disabled="!canEdit" type="checkbox" />
          Activa (reservable desde la app)
        </label>
        <p v-if="club" class="mt-3 text-[11px] text-text-dim">
          Anticipo del {{ club.depositPercent }}% ·
          {{ money((form.pricePerHour * (form.slotMinutes ?? club.slotMinutes)) / 60) }} por slot de
          {{ form.slotMinutes ?? club.slotMinutes }} min.
        </p>
      </section>

      <section :class="cardCls">
        <h2 class="mb-4 text-sm font-black uppercase tracking-widest text-text-muted">Bloqueos de horario</h2>
        <div v-if="canEdit" class="mb-4 grid items-end gap-2 sm:grid-cols-5">
          <input v-model="newBlock.date" type="date" :min="today" :class="inputCls" />
          <input v-model="newBlock.from" type="time" :class="inputCls" />
          <input v-model="newBlock.to" type="time" :class="inputCls" />
          <input v-model="newBlock.reason" type="text" placeholder="Motivo" :class="inputCls" />
          <UButton label="Añadir" color="neutral" variant="outline" @click="addBlock" />
        </div>
        <ul class="space-y-2">
          <li
            v-for="{ b, i } in upcomingBlocks"
            :key="`${b.date}${b.from}${i}`"
            class="flex items-center justify-between rounded-xl border border-stroke bg-base px-4 py-2 text-xs"
          >
            <span class="font-bold text-text-primary">{{ b.date }} · {{ b.from }}–{{ b.to }}</span>
            <span class="flex-1 px-4 text-text-dim">{{ b.reason || 'Sin motivo' }}</span>
            <button v-if="canEdit" class="cursor-pointer font-bold text-red-400" @click="removeBlock(i)">Quitar</button>
          </li>
        </ul>
        <p v-if="upcomingBlocks.length === 0" class="text-[11px] font-semibold text-text-dim">Sin bloqueos próximos</p>
        <p class="mt-2 text-[11px] text-text-dim">Los bloqueos se aplican al pulsar «Guardar cambios».</p>
      </section>

      <div v-if="canEdit" class="flex flex-wrap items-center gap-3">
        <UButton label="Guardar cambios" :loading="saving" @click="save" />
        <UButton v-if="isAdmin" label="Eliminar cancha" color="error" variant="outline" @click="deleteOpen = true" />
        <span v-if="saveMsg" class="text-[11px] font-bold text-emerald-400">{{ saveMsg }}</span>
        <span v-if="saveError" class="text-[11px] font-bold text-red-400">{{ saveError }}</span>
      </div>

      <section :class="cardCls">
        <div class="mb-4 flex items-center justify-between">
          <h2 class="text-sm font-black uppercase tracking-widest text-text-muted">Reservas del día</h2>
          <input v-model="rosterDate" type="date" :class="[inputCls, '!w-auto !py-1.5']" />
        </div>
        <ul class="space-y-2">
          <li
            v-for="r in roster"
            :key="r.id"
            class="flex flex-wrap items-center gap-3 rounded-xl border border-stroke bg-base px-4 py-2.5 text-xs"
          >
            <span class="w-24 font-black text-text-primary">{{ r.time }} · {{ r.minutes }}m</span>
            <button
              v-if="r.userId"
              class="cursor-pointer font-bold text-text-primary transition hover:text-accent"
              @click="navigateTo(`/clientes/${r.userId}`)"
            >
              {{ r.memberName || 'Cliente' }}
            </button>
            <span v-else class="font-bold text-text-primary">{{ r.memberName || 'Cliente' }}</span>
            <span
              class="rounded-full px-2 py-0.5 text-[10px] font-black"
              :class="r.status === 'confirmed' ? 'bg-emerald-400/15 text-emerald-300' : 'bg-amber-400/15 text-amber-300'"
            >
              {{ r.status === 'confirmed' ? 'Confirmada' : 'Esperando pago' }}
            </span>
            <span class="ml-auto text-text-dim">
              {{ money(r.price) }} · anticipo {{ money(r.deposit) }} ·
              <b class="text-text-primary">saldo {{ money(r.balance) }}</b>
            </span>
          </li>
        </ul>
        <p v-if="!loadingRoster && roster.length === 0" class="text-[11px] font-semibold text-text-dim">
          Sin reservas este día
        </p>
      </section>
    </template>

    <UModal
      v-model:open="deleteOpen"
      title="Eliminar cancha"
      description="Esta acción no se puede deshacer. Si tiene reservas futuras confirmadas, desactívala en su lugar."
    >
      <template #body>
        <p v-if="deleteError" class="text-[11px] font-bold text-red-400">{{ deleteError }}</p>
      </template>
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton label="Cancelar" color="neutral" variant="outline" @click="deleteOpen = false" />
          <UButton label="Eliminar" color="error" :loading="deleting" @click="removeCourt" />
        </div>
      </template>
    </UModal>
  </div>
</template>
