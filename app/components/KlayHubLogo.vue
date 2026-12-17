<script setup lang="ts">
const props = withDefaults(
  defineProps<{
    size?: 'sm' | 'md' | 'lg' | 'xl';
    showTagline?: boolean;
    tagline?: string;
    showIcon?: boolean;
    iconOnly?: boolean;
  }>(),
  {
    size: 'md',
    showTagline: true,
    tagline: 'GESTIÓN DE CLUB',
    showIcon: true,
    iconOnly: false,
  },
);

const iconSizes = {
  sm: 'h-8 w-8 rounded-lg p-1.5',
  md: 'h-10 w-10 rounded-xl p-2',
  lg: 'h-12 w-12 rounded-2xl p-2.5',
  xl: 'h-14 w-14 rounded-2xl p-3',
};

const textSizes = {
  sm: 'text-base',
  md: 'text-lg',
  lg: 'text-2xl',
  xl: 'text-3xl',
};

const tagSizes = {
  sm: 'text-[8px] tracking-[0.2em]',
  md: 'text-[9px] tracking-[0.25em]',
  lg: 'text-[10px] tracking-[0.25em]',
  xl: 'text-[11px] tracking-[0.3em]',
};
</script>

<template>
  <div class="flex items-center gap-3">
    <div
      v-if="showIcon"
      class="logo-gradient-bg flex shrink-0 items-center justify-center text-white"
      :class="iconSizes[size]"
      aria-hidden="true"
    >
      <svg
        xmlns="http://www.w3.org/2000/svg"
        viewBox="0 0 32 32"
        fill="none"
        class="h-full w-full"
      >
        <circle
          cx="16"
          cy="16"
          r="11"
          stroke="currentColor"
          stroke-width="2.2"
        />
        <path
          d="M8.5 8A10.5 10.5 0 0 1 8.5 24"
          stroke="currentColor"
          stroke-width="2"
          stroke-linecap="round"
        />
        <path
          d="M23.5 8A10.5 10.5 0 0 0 23.5 24"
          stroke="currentColor"
          stroke-width="2"
          stroke-linecap="round"
        />
      </svg>
    </div>

    <!-- Wordmark -->
    <div v-if="!iconOnly" class="min-w-0">
      <div class="flex items-baseline leading-none">
        <span
          class="font-black tracking-tight text-text-primary uppercase"
          :class="textSizes[size]"
        >
          KLAY<span class="logo-gradient-text font-black">HUB</span>
        </span>
      </div>
      <p
        v-if="showTagline"
        class="mt-1 font-bold uppercase text-text-dim leading-none"
        :class="tagSizes[size]"
      >
        {{ tagline }}
      </p>
    </div>
  </div>
</template>
