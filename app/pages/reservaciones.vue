<script setup lang="ts">
interface BookingRow {
  id: string;
  folio: string;
  courtId: string;
  courtName: string;
  branchId: string;
  date: string;
  time: string;
  minutes: number;
  status: string;
  paymentStatus: string;
  source: string;
  guestName: string;
  guestEmail: string;
  guestPhone: string;
  totalMxn: number;
  depositMxn: number;
  balanceMxn: number;
}

interface TourRow {
  id: string;
  folio: string;
  name: string;
  email: string;
  phone: string;
  date: string;
  people: number;
  interest: string;
  status: string;
}

const tab = ref<'bookings' | 'tours'>('bookings');
const statusFilter = ref('all');
const dateFilter = ref('');
const search = ref('');
const loading = ref(false);
const actionBusyId = ref<string | null>(null);
const feedback = ref<{ type: 'ok' | 'err'; text: string } | null>(null);
const qrPreviewFolio = ref<string | null>(null);

const bookings = ref<BookingRow[]>([]);
const tours = ref<TourRow[]>([]);

async function load(): Promise<void> {
  loading.value = true;
  try {
    if (tab.value === 'bookings') {
      bookings.value = await $api<BookingRow[]>('/api/bookings', {
        query: {
          status: statusFilter.value,
          ...(dateFilter.value ? { date: dateFilter.value } : {}),
          ...(search.value.trim() ? { q: search.value.trim() } : {}),
        },
      });
    } else {
      tours.value = await $api<TourRow[]>('/api/tours', {
        query: {
          status: statusFilter.value,
          ...(search.value.trim() ? { q: search.value.trim() } : {}),
        },
      });
    }
  } catch (e: unknown) {
    feedback.value = {
      type: 'err',
      text: e instanceof Error ? e.message : 'No se pudieron cargar las reservaciones',
    };
  } finally {
    loading.value = false;
  }
}

onMounted(load);
watch([tab, statusFilter, dateFilter], load);

async function confirmBooking(row: BookingRow): Promise<void> {
  if (actionBusyId.value) return;
  actionBusyId.value = row.id;
  feedback.value = null;
  try {
    await $api(`/api/bookings/${row.id}/confirm`, { method: 'POST' });
    feedback.value = {
      type: 'ok',
      text: `Reserva ${row.folio || row.id} confirmada. Se generó el QR y se envió la notificación.`,
    };
    await load();
  } catch (e: unknown) {
    feedback.value = {
      type: 'err',
      text: e instanceof Error ? e.message : 'No se pudo confirmar la reserva',
    };
  } finally {
    actionBusyId.value = null;
  }
}

async function cancelBooking(row: BookingRow): Promise<void> {
  if (actionBusyId.value) return;
  actionBusyId.value = row.id;
  feedback.value = null;
  try {
    await $api(`/api/bookings/${row.id}/cancel`, { method: 'POST' });
    feedback.value = {
      type: 'ok',
      text: `Reserva ${row.folio || row.id} cancelada.`,
    };
    await load();
  } catch (e: unknown) {
    feedback.value = {
      type: 'err',
      text: e instanceof Error ? e.message : 'No se pudo cancelar la reserva',
    };
  } finally {
    actionBusyId.value = null;
  }
}

async function updateTourStatus(row: TourRow, status: 'confirmed' | 'completed' | 'cancelled'): Promise<void> {
  if (actionBusyId.value) return;
  actionBusyId.value = row.id;
  feedback.value = null;
  try {
    await $api(`/api/tours/${row.id}/status`, { method: 'POST', body: { status } });
    feedback.value = { type: 'ok', text: `Tour ${row.folio} actualizado.` };
    await load();
  } catch (e: unknown) {
    feedback.value = {
      type: 'err',
      text: e instanceof Error ? e.message : 'No se pudo actualizar el tour',
    };
  } finally {
    actionBusyId.value = null;
  }
}

const statusLabel: Record<string, string> = {
  pending_payment: 'Pendiente de pago',
  confirmed: 'Confirmada',
  cancelled: 'Cancelada',
  scheduled: 'Agendado',
  completed: 'Completado',
};

const statusColor: Record<string, 'warning' | 'success' | 'error' | 'neutral'> = {
  pending_payment: 'warning',
  confirmed: 'success',
  cancelled: 'error',
  scheduled: 'warning',
  completed: 'success',
};
</script>

<template>
  <div class="space-y-6">
    <div class="flex flex-wrap items-center justify-between gap-4">
      <div>
        <h1 class="text-2xl font-black tracking-tight text-text-primary">Reservaciones</h1>
        <p class="text-sm text-text-secondary">
          Confirma anticipos recibidos, revisa folios QR y gestiona visitas guiadas.
        </p>
      </div>
      <div class="flex gap-2">
        <UButton
          :color="tab === 'bookings' ? 'primary' : 'neutral'"
          :variant="tab === 'bookings' ? 'solid' : 'outline'"
          @click="tab = 'bookings'; statusFilter = 'all'"
        >
          Canchas
        </UButton>
        <UButton
          :color="tab === 'tours' ? 'primary' : 'neutral'"
          :variant="tab === 'tours' ? 'solid' : 'outline'"
          @click="tab = 'tours'; statusFilter = 'all'"
        >
          Tours
        </UButton>
      </div>
    </div>

    <div class="flex flex-wrap items-center gap-3 rounded-xl border border-border bg-surface p-4">
      <UInput
        v-model="search"
        placeholder="Buscar por folio, nombre, teléfono o correo…"
        class="min-w-[240px] flex-1"
        @keyup.enter="load"
      />
      <UInput
        v-if="tab === 'bookings'"
        v-model="dateFilter"
        type="date"
        class="w-44"
      />
      <select
        v-model="statusFilter"
        class="h-9 rounded-lg border border-border bg-background px-3 text-sm text-text-primary"
      >
        <option value="all">Todos los estados</option>
        <template v-if="tab === 'bookings'">
          <option value="pending_payment">Pendiente de pago</option>
          <option value="confirmed">Confirmadas</option>
          <option value="cancelled">Canceladas</option>
        </template>
        <template v-else>
          <option value="scheduled">Agendados</option>
          <option value="confirmed">Confirmados</option>
          <option value="completed">Completados</option>
          <option value="cancelled">Cancelados</option>
        </template>
      </select>
      <UButton variant="outline" color="neutral" :loading="loading" @click="load">
        Actualizar
      </UButton>
    </div>

    <div
      v-if="feedback"
      class="rounded-xl border px-4 py-3 text-sm"
      :class="feedback.type === 'ok' ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300' : 'border-red-500/40 bg-red-500/10 text-red-300'"
    >
      {{ feedback.text }}
    </div>

    <!-- Tabla Canchas -->
    <div v-if="tab === 'bookings'" class="overflow-x-auto rounded-xl border border-border bg-surface">
      <table class="w-full text-left text-sm">
        <thead class="border-b border-border text-xs uppercase text-text-secondary">
          <tr>
            <th class="px-4 py-3">Folio</th>
            <th class="px-4 py-3">Cancha y horario</th>
            <th class="px-4 py-3">Jugador</th>
            <th class="px-4 py-3">Montos</th>
            <th class="px-4 py-3">Estado</th>
            <th class="px-4 py-3 text-right">Acciones</th>
          </tr>
        </thead>
        <tbody class="divide-y divide-border">
          <tr v-if="!loading && bookings.length === 0">
            <td colspan="6" class="px-4 py-8 text-center text-text-secondary">
              No hay reservaciones que coincidan con el filtro.
            </td>
          </tr>
          <tr v-for="row in bookings" :key="row.id" class="hover:bg-white/[0.02]">
            <td class="px-4 py-3 font-mono text-xs font-bold">
              {{ row.folio || row.id.slice(0, 8) }}
            </td>
            <td class="px-4 py-3">
              <p class="font-semibold text-text-primary">{{ row.courtName || row.courtId }}</p>
              <p class="text-xs text-text-secondary">{{ row.date }} · {{ row.time }} ({{ Math.round(row.minutes / 60) }}h)</p>
            </td>
            <td class="px-4 py-3">
              <p class="font-medium text-text-primary">{{ row.guestName || 'Socio app' }}</p>
              <p class="text-xs text-text-secondary">
                {{ [row.guestPhone, row.guestEmail].filter(Boolean).join(' · ') || '—' }}
              </p>
            </td>
            <td class="px-4 py-3 text-xs">
              <p>Total: <b>${{ row.totalMxn.toLocaleString('es-MX') }}</b></p>
              <p class="text-text-secondary">Anticipo: ${{ row.depositMxn.toLocaleString('es-MX') }}</p>
            </td>
            <td class="px-4 py-3">
              <UBadge :color="statusColor[row.status] ?? 'neutral'" variant="subtle">
                {{ statusLabel[row.status] ?? row.status }}
              </UBadge>
            </td>
            <td class="px-4 py-3 text-right">
              <div class="inline-flex flex-wrap justify-end gap-2">
                <UButton
                  v-if="row.status === 'pending_payment'"
                  size="xs"
                  color="primary"
                  :loading="actionBusyId === row.id"
                  @click="confirmBooking(row)"
                >
                  Confirmar
                </UButton>
                <UButton
                  v-if="row.status === 'confirmed' && row.folio"
                  size="xs"
                  variant="outline"
                  color="neutral"
                  @click="qrPreviewFolio = row.folio"
                >
                  Ver QR
                </UButton>
                <UButton
                  v-if="row.status !== 'cancelled'"
                  size="xs"
                  variant="outline"
                  color="error"
                  :loading="actionBusyId === row.id"
                  @click="cancelBooking(row)"
                >
                  Cancelar
                </UButton>
              </div>
            </td>
          </tr>
        </tbody>
      </table>
    </div>

    <!-- Tabla Tours -->
    <div v-else class="overflow-x-auto rounded-xl border border-border bg-surface">
      <table class="w-full text-left text-sm">
        <thead class="border-b border-border text-xs uppercase text-text-secondary">
          <tr>
            <th class="px-4 py-3">Folio</th>
            <th class="px-4 py-3">Fecha</th>
            <th class="px-4 py-3">Visitante</th>
            <th class="px-4 py-3">Interés</th>
            <th class="px-4 py-3">Estado</th>
            <th class="px-4 py-3 text-right">Acciones</th>
          </tr>
        </thead>
        <tbody class="divide-y divide-border">
          <tr v-if="!loading && tours.length === 0">
            <td colspan="6" class="px-4 py-8 text-center text-text-secondary">
              No hay tours registrados.
            </td>
          </tr>
          <tr v-for="row in tours" :key="row.id" class="hover:bg-white/[0.02]">
            <td class="px-4 py-3 font-mono text-xs font-bold">{{ row.folio }}</td>
            <td class="px-4 py-3 text-xs">{{ row.date }} · {{ row.people }} pers.</td>
            <td class="px-4 py-3">
              <p class="font-medium text-text-primary">{{ row.name }}</p>
              <p class="text-xs text-text-secondary">{{ row.phone }} · {{ row.email }}</p>
            </td>
            <td class="px-4 py-3 text-xs text-text-secondary">{{ row.interest }}</td>
            <td class="px-4 py-3">
              <UBadge :color="statusColor[row.status] ?? 'neutral'" variant="subtle">
                {{ statusLabel[row.status] ?? row.status }}
              </UBadge>
            </td>
            <td class="px-4 py-3 text-right">
              <div class="inline-flex gap-2">
                <UButton
                  v-if="row.status === 'scheduled'"
                  size="xs"
                  color="primary"
                  :loading="actionBusyId === row.id"
                  @click="updateTourStatus(row, 'confirmed')"
                >
                  Confirmar
                </UButton>
                <UButton
                  v-if="row.status === 'confirmed'"
                  size="xs"
                  color="success"
                  :loading="actionBusyId === row.id"
                  @click="updateTourStatus(row, 'completed')"
                >
                  Completar
                </UButton>
                <UButton
                  v-if="row.status !== 'cancelled' && row.status !== 'completed'"
                  size="xs"
                  variant="outline"
                  color="error"
                  :loading="actionBusyId === row.id"
                  @click="updateTourStatus(row, 'cancelled')"
                >
                  Cancelar
                </UButton>
              </div>
            </td>
          </tr>
        </tbody>
      </table>
    </div>

    <!-- Modal QR -->
    <UModal :open="Boolean(qrPreviewFolio)" @update:open="(v) => { if (!v) qrPreviewFolio = null }">
      <template #content>
        <div class="p-6 text-center">
          <p class="text-xs font-bold uppercase tracking-widest text-text-secondary">QR de acceso</p>
          <h3 class="mt-1 font-mono text-xl font-black text-text-primary">{{ qrPreviewFolio }}</h3>
          <div class="mx-auto mt-4 w-fit rounded-2xl bg-white p-3">
            <img
              v-if="qrPreviewFolio"
              :src="`/api/public/bookings/${encodeURIComponent(qrPreviewFolio)}/qr`"
              :alt="`QR ${qrPreviewFolio}`"
              class="size-48 object-contain"
            />
          </div>
          <UButton class="mt-5" variant="outline" color="neutral" @click="qrPreviewFolio = null">
            Cerrar
          </UButton>
        </div>
      </template>
    </UModal>
  </div>
</template>
