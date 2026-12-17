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

const { session } = useAuth();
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
  if (!session.value) return;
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

onMounted(async () => {
  await load();
});
watch([tab, statusFilter, dateFilter, session], load);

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

const cancelTarget = ref<
  | { kind: 'booking'; row: BookingRow }
  | { kind: 'tour'; row: TourRow }
  | null
>(null);

async function confirmCancel(): Promise<void> {
  if (!cancelTarget.value || actionBusyId.value) return;
  const target = cancelTarget.value;
  if (target.kind === 'booking') {
    await cancelBooking(target.row);
  } else {
    await updateTourStatus(target.row, 'cancelled');
  }
  cancelTarget.value = null;
}

const kpis = computed(() => {
  const pending = bookings.value.filter((b) => b.status === 'pending_payment').length;
  const confirmed = bookings.value.filter((b) => b.status === 'confirmed').length;
  const balanceSum = bookings.value
    .filter((b) => b.status === 'confirmed')
    .reduce((acc, b) => acc + b.balanceMxn, 0);
  return { total: bookings.value.length, pending, confirmed, balanceSum };
});

const statusLabel: Record<string, string> = {
  pending_payment: 'Pendiente de pago',
  confirmed: 'Confirmada',
  cancelled: 'Cancelada',
  scheduled: 'Agendado',
  completed: 'Completado',
};

const statusDot: Record<string, string> = {
  pending_payment: 'bg-amber-500',
  confirmed: 'bg-emerald-500',
  cancelled: 'bg-red-500',
  scheduled: 'bg-amber-500',
  completed: 'bg-emerald-500',
};
</script>

<template>
  <div class="space-y-6">
    <!-- Header + Segmented Tabs -->
    <div class="flex flex-wrap items-center justify-between gap-4">
      <!-- <div>
        <h1 class="text-xl font-bold tracking-tight text-text-primary">Reservaciones</h1>
        <p class="text-xs text-text-muted">
          Gestión de reservas en línea, confirmación de anticipos, QRs y visitas guiadas.
        </p>
      </div> -->
      <div class="spectra-tabs">
        <button type="button" class="spectra-tab"
          :class="tab === 'bookings' ? 'spectra-tab-active' : 'spectra-tab-idle'"
          @click="tab = 'bookings'; statusFilter = 'all'">
          Canchas
        </button>
        <button type="button" class="spectra-tab" :class="tab === 'tours' ? 'spectra-tab-active' : 'spectra-tab-idle'"
          @click="tab = 'tours'; statusFilter = 'all'">
          Tours
        </button>
      </div>
    </div>

    <!-- Bento KPI Strip -->
    <div class="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
      <div class="spectra-card p-5">
        <p class="spectra-kpi-label">{{ tab === 'bookings' ? 'Total reservas' : 'Tours listados' }}</p>
        <p class="spectra-kpi-value mt-2 text-2xl">{{ tab === 'bookings' ? kpis.total : tours.length }}</p>
        <p class="mt-1 text-[11px] text-text-dim">Vista filtrada actual</p>
      </div>
      <div class="spectra-card p-5">
        <p class="spectra-kpi-label">Pendientes de pago</p>
        <p class="spectra-kpi-value mt-2 text-2xl text-amber-500">{{ kpis.pending }}</p>
        <p class="mt-1 text-[11px] text-text-dim">Apartados en retención o por confirmar</p>
      </div>
      <div class="spectra-card p-5">
        <p class="spectra-kpi-label">Confirmadas</p>
        <p class="spectra-kpi-value mt-2 text-2xl text-emerald-500">{{ kpis.confirmed }}</p>
        <p class="mt-1 text-[11px] text-text-dim">Con QR activo para recepción</p>
      </div>
      <div class="spectra-card p-5">
        <p class="spectra-kpi-label">Saldo por cobrar en club</p>
        <p class="spectra-kpi-value mt-2 text-2xl">${{ kpis.balanceSum.toLocaleString('es-MX') }}</p>
        <p class="mt-1 text-[11px] text-text-dim">Liquidación al llegar</p>
      </div>
    </div>

    <!-- Toolbar -->
    <div class="spectra-card flex flex-wrap items-center gap-3 p-3.5">
      <UInput v-model="search" placeholder="Buscar por folio, nombre, teléfono o correo…" class="min-w-[240px] flex-1"
        @keyup.enter="load" />
      <UInput v-if="tab === 'bookings'" v-model="dateFilter" type="date" class="w-44" />
      <select v-model="statusFilter"
        class="h-9 rounded-lg border border-stroke bg-base px-3 text-xs font-medium text-text-primary">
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
      <UButton variant="outline" color="neutral" size="sm" :loading="loading" @click="load">
        Actualizar
      </UButton>
    </div>

    <div v-if="feedback" class="spectra-panel px-4 py-3 text-xs font-medium"
      :class="feedback.type === 'ok' ? 'border-emerald-500/40 text-emerald-500' : 'border-red-500/40 text-red-500'">
      {{ feedback.text }}
    </div>

    <!-- Tabla Canchas -->
    <div v-if="tab === 'bookings'" class="spectra-card overflow-x-auto">
      <table class="w-full text-left text-sm">
        <thead class="border-b border-stroke">
          <tr>
            <th class="spectra-table-th">Folio</th>
            <th class="spectra-table-th">Cancha y horario</th>
            <th class="spectra-table-th">Jugador</th>
            <th class="spectra-table-th">Montos</th>
            <th class="spectra-table-th">Estado</th>
            <th class="spectra-table-th text-right">Acciones</th>
          </tr>
        </thead>
        <tbody class="divide-y divide-stroke">
          <tr v-if="!loading && bookings.length === 0">
            <td colspan="6" class="px-4 py-10 text-center text-xs text-text-dim">
              No hay reservaciones que coincidan con el filtro.
            </td>
          </tr>
          <tr v-for="row in bookings" :key="row.id" class="spectra-row">
            <td class="px-4 py-3 font-mono text-xs font-bold text-text-primary tabular-nums">
              {{ row.folio || row.id.slice(0, 8) }}
            </td>
            <td class="px-4 py-3">
              <p class="font-semibold text-text-primary">{{ row.courtName || row.courtId }}</p>
              <p class="text-xs text-text-dim tabular-nums">{{ row.date }} · {{ row.time }} ({{ Math.round(row.minutes /
                60)
                }}h)</p>
            </td>
            <td class="px-4 py-3">
              <p class="font-medium text-text-primary">{{ row.guestName || 'Socio app' }}</p>
              <p class="text-xs text-text-dim">
                {{ [row.guestPhone, row.guestEmail].filter(Boolean).join(' · ') || '—' }}
              </p>
            </td>
            <td class="px-4 py-3 text-xs tabular-nums">
              <p class="font-semibold text-text-primary">${{ row.totalMxn.toLocaleString('es-MX') }}</p>
              <p class="text-text-dim">Anticipo ${{ row.depositMxn.toLocaleString('es-MX') }} · Saldo ${{
                row.balanceMxn.toLocaleString('es-MX') }}</p>
            </td>
            <td class="px-4 py-3">
              <span class="inline-flex items-center gap-2 text-xs font-medium text-text-primary">
                <span class="size-2 rounded-full" :class="statusDot[row.status] ?? 'bg-text-dim'" />
                {{ statusLabel[row.status] ?? row.status }}
              </span>
            </td>
            <td class="px-4 py-3 text-right">
              <div class="inline-flex flex-wrap justify-end gap-1.5">
                <UButton v-if="row.status === 'pending_payment'" size="xs" color="primary"
                  :loading="actionBusyId === row.id" @click="confirmBooking(row)">
                  Confirmar
                </UButton>
                <UButton v-if="row.status === 'confirmed' && row.folio" size="xs" variant="outline" color="neutral"
                  @click="qrPreviewFolio = row.folio">
                  Ver QR
                </UButton>
                <UButton v-if="row.status !== 'cancelled'" size="xs" variant="outline" color="error"
                  :loading="actionBusyId === row.id" @click="cancelTarget = { kind: 'booking', row }">
                  Cancelar
                </UButton>
              </div>
            </td>
          </tr>
        </tbody>
      </table>
    </div>

    <!-- Tabla Tours -->
    <div v-else class="spectra-card overflow-x-auto">
      <table class="w-full text-left text-sm">
        <thead class="border-b border-stroke">
          <tr>
            <th class="spectra-table-th">Folio</th>
            <th class="spectra-table-th">Fecha</th>
            <th class="spectra-table-th">Visitante</th>
            <th class="spectra-table-th">Interés</th>
            <th class="spectra-table-th">Estado</th>
            <th class="spectra-table-th text-right">Acciones</th>
          </tr>
        </thead>
        <tbody class="divide-y divide-stroke">
          <tr v-if="!loading && tours.length === 0">
            <td colspan="6" class="px-4 py-10 text-center text-xs text-text-dim">
              No hay tours registrados.
            </td>
          </tr>
          <tr v-for="row in tours" :key="row.id" class="spectra-row">
            <td class="px-4 py-3 font-mono text-xs font-bold text-text-primary tabular-nums">{{ row.folio }}</td>
            <td class="px-4 py-3 text-xs text-text-muted tabular-nums">{{ row.date }} · {{ row.people }} pers.</td>
            <td class="px-4 py-3">
              <p class="font-medium text-text-primary">{{ row.name }}</p>
              <p class="text-xs text-text-dim">{{ row.phone }} · {{ row.email }}</p>
            </td>
            <td class="px-4 py-3 text-xs text-text-muted">{{ row.interest }}</td>
            <td class="px-4 py-3">
              <span class="inline-flex items-center gap-2 text-xs font-medium text-text-primary">
                <span class="size-2 rounded-full" :class="statusDot[row.status] ?? 'bg-text-dim'" />
                {{ statusLabel[row.status] ?? row.status }}
              </span>
            </td>
            <td class="px-4 py-3 text-right">
              <div class="inline-flex gap-1.5">
                <UButton v-if="row.status === 'scheduled'" size="xs" color="primary" :loading="actionBusyId === row.id"
                  @click="updateTourStatus(row, 'confirmed')">
                  Confirmar
                </UButton>
                <UButton v-if="row.status === 'confirmed'" size="xs" color="success" :loading="actionBusyId === row.id"
                  @click="updateTourStatus(row, 'completed')">
                  Completar
                </UButton>
                <UButton v-if="row.status !== 'cancelled' && row.status !== 'completed'" size="xs" variant="outline"
                  color="error" :loading="actionBusyId === row.id" @click="cancelTarget = { kind: 'tour', row }">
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
          <p class="spectra-kpi-label">QR de acceso</p>
          <h3 class="mt-1 font-mono text-xl font-bold text-text-primary tabular-nums">{{ qrPreviewFolio }}</h3>
          <div class="mx-auto mt-4 w-fit rounded-2xl border border-stroke bg-white p-3">
            <img v-if="qrPreviewFolio" :src="`/api/public/bookings/${encodeURIComponent(qrPreviewFolio)}/qr`"
              :alt="`QR ${qrPreviewFolio}`" class="size-48 object-contain" />
          </div>
          <UButton class="mt-5" variant="outline" color="neutral" @click="qrPreviewFolio = null">
            Cerrar
          </UButton>
        </div>
      </template>
    </UModal>

    <!-- Modal confirmar cancelación -->
    <UModal :open="Boolean(cancelTarget)" title="Confirmar cancelación"
      @update:open="(v) => { if (!v && !actionBusyId) cancelTarget = null }">
      <template #body>
        <div v-if="cancelTarget" class="space-y-4">
          <p class="text-sm text-text-muted">
            ¿Seguro que deseas cancelar
            {{ cancelTarget.kind === 'booking' ? 'la reserva' : 'el tour' }}
            <strong class="font-mono text-text-primary">{{ cancelTarget.row.folio || cancelTarget.row.id }}</strong>?
            Esta acción liberará el horario.
          </p>
          <div class="flex justify-end gap-2 pt-2">
            <UButton variant="outline" color="neutral" :disabled="Boolean(actionBusyId)" @click="cancelTarget = null">
              Volver
            </UButton>
            <UButton color="error" :loading="Boolean(actionBusyId)" @click="confirmCancel">
              Confirmar cancelación
            </UButton>
          </div>
        </div>
      </template>
    </UModal>
  </div>
</template>
