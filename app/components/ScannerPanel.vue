<script setup lang="ts">
import { Building2, Keyboard, ScanLine } from '@lucide/vue';

import type { PartnerProvider } from '#shared/types';

const emit = defineEmits<{
  detect: [code: string];
  partner: [provider: PartnerProvider, token: string];
}>();

/// Modo de captura: credencial de socio o token de agregador
/// (Wellhub/TotalPass — el visitante genera el token en su app).
const mode = ref<'member' | PartnerProvider>('member');
const usbCode = ref('');
const usbInputRef = ref<HTMLInputElement | null>(null);

const modes = [
  { id: 'member' as const, label: 'Socio KLAY HUB', logo: '/brand/icon.svg' },
];

function submitUsb(): void {
  const code = usbCode.value.trim();
  if (!code) return;
  if (mode.value === 'member') emit('detect', code);
  else emit('partner', mode.value, code);
  usbCode.value = '';
  usbInputRef.value?.focus();
}

onMounted(() => {
  usbInputRef.value?.focus();
});
</script>

<template>
  <div class="spectra-card p-5">
    <div class="flex flex-wrap items-start justify-between gap-3">
      <div>
        <p class="spectra-kpi-label">Control de acceso · Lector QR / USB</p>
        <h2 class="mt-0.5 text-base font-bold text-text-primary">
          Registro de acceso
        </h2>
      </div>
      <span class="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/10 px-2.5 py-1 text-[10px] font-bold text-emerald-500">
        <span class="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-500" />
        Lector listo
      </span>
    </div>

    <div class="mt-3 flex flex-wrap gap-1.5">
      <button
        v-for="m in modes"
        :key="m.id"
        type="button"
        class="inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1 text-[10px] font-bold uppercase tracking-wider transition"
        :class="
          mode === m.id
            ? 'border-accent bg-accent/10 text-accent'
            : 'border-stroke bg-base text-text-dim hover:text-text-muted'
        "
        @click="mode = m.id"
      >
        <ScanLine class="h-3 w-3" />
        {{ m.label }}
      </button>
    </div>

    <form class="mt-4 space-y-2.5" @submit.prevent="submitUsb()">
      <label
        class="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wider text-text-dim"
      >
        <Building2 v-if="mode !== 'member'" class="h-3.5 w-3.5" />
        <Keyboard v-else class="h-3.5 w-3.5" />
        {{ mode === 'member' ? 'Entrada del lector o folio' : 'Token del agregador' }}
      </label>
      <div class="flex gap-2">
        <input
          ref="usbInputRef"
          v-model="usbCode"
          type="text"
          autocomplete="off"
          :placeholder="
            mode === 'member'
              ? 'Escanea el QR o escribe número de cliente…'
              : 'Escanea o teclea el token del día…'
          "
          class="min-w-0 flex-1 rounded-xl border border-stroke bg-base px-4 py-2.5 font-mono text-sm text-text-primary outline-none transition placeholder:text-text-dim focus:border-accent"
          @keydown.enter.prevent="submitUsb()"
        />
        <button
          type="submit"
          class="shrink-0 cursor-pointer rounded-xl bg-accent px-4 py-2.5 text-xs font-bold text-white transition hover:opacity-90"
        >
          Validar
        </button>
      </div>
      <p class="text-[11px] leading-relaxed text-text-dim">
        {{
          mode === 'member'
            ? 'El lector actúa como teclado: este campo permanece enfocado; escanea el QR o escribe el código y presiona Enter.'
            : 'El visitante genera el token en su app de Wellhub/TotalPass — escanéalo o téclalo y presiona Enter.'
        }}
      </p>
    </form>
  </div>
</template>
