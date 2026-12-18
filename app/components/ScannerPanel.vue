<script setup lang="ts">
import { Keyboard } from '@lucide/vue';

import type { PartnerProvider } from '#shared/types';

const emit = defineEmits<{
  detect: [code: string];
  partner: [provider: PartnerProvider, token: string];
}>();

const mode = ref<'member' | PartnerProvider>('member');
const usbCode = ref('');
const usbInputRef = ref<HTMLInputElement | null>(null);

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

    <form class="mt-4 space-y-2.5" @submit.prevent="submitUsb()">
      <label class="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wider text-text-dim">
        <Keyboard class="h-3.5 w-3.5" />
        Entrada del lector o folio
      </label>
      <div class="flex gap-2">
        <input
          ref="usbInputRef"
          v-model="usbCode"
          type="text"
          autocomplete="off"
          placeholder="Escanea el QR o escribe número de cliente o folio…"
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
        El lector actúa como teclado: este campo permanece enfocado; escanea el QR o escribe el código y presiona Enter.
      </p>
    </form>
  </div>
</template>
