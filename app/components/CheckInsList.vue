<script setup lang="ts">
import type { CheckInRecord } from '#shared/types';

defineProps<{ records: CheckInRecord[] }>();

function timeOf(timestamp: number): string {
  return new Date(timestamp).toLocaleTimeString('es-MX', {
    hour: '2-digit',
    minute: '2-digit',
  });
}
</script>

<template>
  <div class="spectra-card overflow-hidden">
    <div class="flex items-center justify-between border-b border-stroke px-5 py-4">
      <div>
        <p class="spectra-kpi-label">Bitácora de recepción</p>
        <h2 class="mt-0.5 text-base font-bold text-text-primary">
          Registro de accesos
        </h2>
      </div>
      <span class="rounded-full border border-stroke bg-surface-elevated px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-text-dim">
        Últimos 5
      </span>
    </div>

    <ul v-if="records.length > 0" class="divide-y divide-stroke">
      <li
        v-for="record in records"
        :key="record.id"
        class="flex items-center gap-3 px-5 py-3.5"
      >
        <span
          class="h-2 w-2 shrink-0 rounded-full"
          :class="record.granted ? 'bg-emerald-400' : 'bg-red-400'"
        />
        <div class="min-w-0 flex-1">
          <button
            v-if="record.userId"
            type="button"
            class="block max-w-full cursor-pointer truncate text-xs font-bold text-text-primary transition hover:text-accent hover:underline"
            @click="navigateTo(`/clientes/${record.userId}`)"
          >
            {{ record.memberName }}
          </button>
          <p
            v-else
            class="flex max-w-full items-center gap-1.5 truncate text-xs font-bold text-text-primary"
          >
            {{ record.memberName }}
            <span
              class="shrink-0 rounded-full border border-accent/40 bg-accent/10 px-1.5 py-px text-[8px] font-black uppercase tracking-widest text-accent"
            >
              {{ (record.provider ?? 'member').toUpperCase() }}
            </span>
          </p>
          <p class="text-[11px] font-medium text-text-dim">
            {{ record.membershipType }} · {{ record.method.toUpperCase() }}
            <template v-if="!record.granted"> · {{ record.reason }}</template>
          </p>
        </div>
        <span class="font-mono text-[11px] text-text-dim tabular-nums">
          {{ timeOf(record.checkInAt) }}
        </span>
      </li>
    </ul>

    <div
      v-else
      class="px-5 py-10 text-center text-xs font-medium text-text-dim"
    >
      Sin registros todavía en esta sede.
    </div>
  </div>
</template>
