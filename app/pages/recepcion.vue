<script setup lang="ts">
import { MapPin } from '@lucide/vue';

import type { Branch } from '#shared/types';

const { session } = useAuth();

/// El check-in se registra en la sede del staff; el admin (sin sede fija)
/// elige en cuál está operando.
const branches = ref<Branch[]>([]);
const activeBranchId = ref<string>(session.value?.branchId ?? '');

const branchItems = computed(() =>
  branches.value.map((b) => ({ label: b.name, value: b.id })),
);

/// Gerente y recepcionista operan su sede fija — ven el selector bloqueado.
const branchLocked = computed(() => !!session.value?.branchId);

const {
  handleScan,
  handlePartnerScan,
  recent,
  lastResult,
  submitting,
  loadRecent,
} = useCheckIns(() => activeBranchId.value);

watch(activeBranchId, () => {
  void loadRecent();
});

async function onDetect(code: string): Promise<void> {
  await handleScan(code);
}

async function onPartner(
  provider: 'wellhub' | 'totalpass',
  token: string,
): Promise<void> {
  await handlePartnerScan(provider, token);
}

onMounted(async () => {
  branches.value = await $api<Branch[]>('/api/branches');
  if (!activeBranchId.value) {
    activeBranchId.value = branches.value[0]?.id ?? '';
  }
  void loadRecent();
});
</script>

<template>
  <div class="space-y-6">
    <div class="grid grid-cols-1 gap-4 lg:grid-cols-12">
      <div class="flex flex-col gap-4 lg:col-span-7">
        <ScannerPanel @detect="onDetect" @partner="onPartner" />
        <ScanResultPanel :result="lastResult" :pending="submitting" />
      </div>

      <div class="flex flex-col gap-4 lg:col-span-5">
        <div class="spectra-card p-5">
          <p class="spectra-kpi-label">Sede en turno</p>
          <div class="mt-2 flex items-center gap-2">
            <MapPin class="h-4 w-4 shrink-0 text-accent" />
            <span class="text-sm font-bold text-text-primary">Operando en</span>
          </div>
          <USelectMenu
            v-model="activeBranchId"
            :items="branchItems"
            value-key="value"
            :disabled="branchLocked"
            class="mt-3 w-full"
          />
        </div>
        <CheckInsList :records="recent" />
      </div>
    </div>
  </div>
</template>
