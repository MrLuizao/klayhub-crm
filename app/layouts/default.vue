<script setup lang="ts">
import {
  BarChart3,
  Bell,
  Bot,
  Boxes,
  Brain,
  CalendarCheck,
  CreditCard,
  Dumbbell,
  Gift,
  Handshake,
  LayoutDashboard,
  LogIn,
  LogOut,
  MapPin,
  Medal,
  Megaphone,
  MessageCircle,
  Moon,
  ScanLine,
  ShoppingBag,
  Sun,
  Users,
  Video,
  X,
} from '@lucide/vue';
import type { Component } from 'vue';
import type { Branch } from '#shared/types';
import type { StaffRole } from '~/composables/useAuth';

const route = useRoute();
const colorMode = useColorMode();
const isDark = computed(() => colorMode.value === 'dark');
function toggleTheme(): void {
  colorMode.preference = isDark.value ? 'light' : 'dark';
}
const { session, logout } = useAuth();
const { unreadCount, lastAlert, start, dismissAlert } = useSupportUnread();

const logoutConfirmOpen = ref(false);
/// Wipe de salida — espejo del login: el panel oscuro entra desde la
/// derecha, cubre la app y debajo se navega a /login.
const signingOut = ref(false);

async function confirmLogout(): Promise<void> {
  logoutConfirmOpen.value = false;
  signingOut.value = true;
  await new Promise((r) => setTimeout(r, 700));
  await logout();
}

/// Control personal de entrada y salida en el header para el usuario logueado.
const myClockedIn = ref(false);
const myClockAt = ref<number | null>(null);
const myHasPin = ref(false);
const myClockBusy = ref(false);
const myClockToast = ref<string | null>(null);

const clockModalOpen = ref(false);
const clockPin = ref('');
const clockNotes = ref('');
const clockError = ref<string | null>(null);
const clockCoords = ref<{ lat: number; lng: number } | null>(null);
const clockGeoState = ref<'checking' | 'ready' | 'unavailable'>('checking');

async function loadMyClockStatus(): Promise<void> {
  if (!session.value?.email || session.value.role === 'ADMIN') return;
  try {
    const res = await $api<{
      clockedIn: boolean;
      lastActionAt: number | null;
      hasPin: boolean;
    }>('/api/staff/my-status');
    myClockedIn.value = res.clockedIn;
    myClockAt.value = res.lastActionAt;
    myHasPin.value = res.hasPin;
  } catch {
    // No bloquear el layout si falla
  }
}

function captureClockLocation(): void {
  clockCoords.value = null;
  if (!import.meta.client || !('geolocation' in navigator)) {
    clockGeoState.value = 'unavailable';
    return;
  }
  clockGeoState.value = 'checking';
  navigator.geolocation.getCurrentPosition(
    (pos) => {
      clockCoords.value = {
        lat: pos.coords.latitude,
        lng: pos.coords.longitude,
      };
      clockGeoState.value = 'ready';
    },
    () => {
      clockGeoState.value = 'unavailable';
    },
    { enableHighAccuracy: true, timeout: 4500, maximumAge: 60_000 },
  );
}

function openClockModal(): void {
  clockPin.value = '';
  clockNotes.value = '';
  clockError.value = null;
  clockModalOpen.value = true;
  captureClockLocation();
}

async function submitMyClock(): Promise<void> {
  if (!session.value?.email || myClockBusy.value) return;
  if (!/^\d{4,6}$/.test(clockPin.value.trim())) {
    clockError.value = 'Ingresa un PIN numérico de 4 a 6 dígitos.';
    return;
  }
  myClockBusy.value = true;
  clockError.value = null;
  const nextAction = myClockedIn.value ? 'out' : 'in';
  const roleLabel =
    session.value.role === 'ADMIN'
      ? 'Administrador'
      : session.value.role === 'MANAGER'
        ? 'Gerente'
        : 'Recepción';
  try {
    const res = await $api<{
      action: 'in' | 'out';
      geoStatus: 'in_branch' | 'out_of_range' | 'no_gps';
      durationMinutes: number | null;
    }>('/api/staff/clock', {
      method: 'POST',
      body: {
        personName: session.value.name || session.value.email,
        roleLabel,
        kind: 'staff',
        action: nextAction,
        branchId: session.value.branchId ?? 'metepec',
        pin: clockPin.value.trim(),
        notes: clockNotes.value.trim(),
        lat: clockCoords.value?.lat ?? null,
        lng: clockCoords.value?.lng ?? null,
      },
    });
    myClockedIn.value = res.action === 'in';
    myHasPin.value = true;
    myClockAt.value = Date.now();
    clockModalOpen.value = false;
    myClockToast.value =
      res.action === 'in'
        ? 'Entrada registrada con PIN y sello de servidor'
        : `Salida registrada${res.durationMinutes ? ` · ${res.durationMinutes} min en turno` : ''}`;
    setTimeout(() => (myClockToast.value = null), 5000);
  } catch (e: unknown) {
    const msg =
      (e as { data?: { message?: string }; message?: string })?.data?.message ??
      (e instanceof Error ? e.message : 'No se pudo registrar la checada');
    clockError.value = msg;
  } finally {
    myClockBusy.value = false;
  }
}

onMounted(() => {
  void loadMyClockStatus();
});

watch(
  () => session.value?.email,
  () => {
    void loadMyClockStatus();
  },
);

type NavItem = {
  to: string;
  label: string;
  icon: Component;
  roles: StaffRole[];
};

const navGroups: { label: string | null; items: NavItem[] }[] = [
  {
    label: null,
    items: [
      {
        to: '/',
        label: 'Dashboard',
        icon: LayoutDashboard,
        roles: ['ADMIN', 'MANAGER', 'RECEPTIONIST'],
      },
      {
        to: '/recepcion',
        label: 'Recepción',
        icon: ScanLine,
        roles: ['ADMIN', 'MANAGER', 'RECEPTIONIST'],
      },
    ],
  },
  {
    label: 'Operación',
    items: [
      {
        to: '/canchas',
        label: 'Canchas',
        icon: MapPin,
        roles: ['ADMIN', 'MANAGER', 'RECEPTIONIST'],
      },
      {
        to: '/reservaciones',
        label: 'Reservaciones',
        icon: CalendarCheck,
        roles: ['ADMIN', 'MANAGER', 'RECEPTIONIST'],
      },
      {
        to: '/instructores',
        label: 'Staff',
        icon: Medal,
        roles: ['ADMIN', 'MANAGER'],
      },
      {
        to: '/camaras',
        label: 'Cámaras',
        icon: Video,
        roles: ['ADMIN', 'MANAGER', 'RECEPTIONIST'],
      },
    ],
  },
  {
    label: 'Punto de venta',
    items: [
      {
        to: '/pos',
        label: 'Caja',
        icon: ShoppingBag,
        roles: ['ADMIN', 'MANAGER', 'RECEPTIONIST'],
      },
      {
        to: '/inventario',
        label: 'Inventario',
        icon: Boxes,
        roles: ['ADMIN', 'MANAGER'],
      },
    ],
  },
  {
    label: 'Clientes',
    items: [
      {
        to: '/clientes',
        label: 'Clientes',
        icon: Users,
        roles: ['ADMIN', 'MANAGER', 'RECEPTIONIST'],
      },
      {
        to: '/membresias',
        label: 'Membresías',
        icon: CreditCard,
        // Recepción ve el catálogo (read-only) para cotizar altas.
        roles: ['ADMIN', 'MANAGER', 'RECEPTIONIST'],
      },
      {
        to: '/recompensas',
        label: 'Recompensas',
        icon: Gift,
        roles: ['ADMIN', 'MANAGER', 'RECEPTIONIST'],
      },
      {
        to: '/soporte',
        label: 'Soporte',
        icon: MessageCircle,
        roles: ['ADMIN', 'MANAGER', 'RECEPTIONIST'],
      },
      {
        to: '/piloto-ia',
        label: 'Piloto IA',
        icon: Bot,
        roles: ['ADMIN', 'MANAGER'],
      },
      {
        to: '/retencion',
        label: 'IA Reportes',
        icon: Brain,
        roles: ['ADMIN', 'MANAGER'],
      },
    ],
  },
  {
    label: 'Comercial',
    items: [
      {
        to: '/publicidad',
        label: 'Publicidad',
        icon: Handshake,
        roles: ['ADMIN', 'MANAGER'],
      },
      {
        to: '/cms',
        label: 'CMS & Push',
        icon: Megaphone,
        roles: ['ADMIN', 'MANAGER'],
      },
      {
        to: '/reportes',
        label: 'Reportes',
        icon: BarChart3,
        roles: ['ADMIN', 'MANAGER'],
      },
    ],
  },
];

const runtimeConfig = useRuntimeConfig();

const visibleGroups = computed(() =>
  navGroups
    .map((group) => ({
      ...group,
      items: group.items.filter((item) => {
        // Módulo de Retención: solo visible si el programador lo activó para este cliente
        if (item.to === '/retencion' && !runtimeConfig.public.features?.churnRetention) {
          return false;
        }
        // Módulo Piloto IA: solo visible si el programador activó AI_AUTOPILOT_ENABLED
        if (item.to === '/piloto-ia' && !runtimeConfig.public.features?.aiAutopilot) {
          return false;
        }
        // FASE B — check-in QR: oculto hasta activar FEATURE_CHECKIN_QR
        if (item.to === '/recepcion' && !runtimeConfig.public.features?.checkinQr) {
          return false;
        }
        return item.roles.includes(session.value?.role ?? 'RECEPTIONIST');
      }),
    }))
    .filter((group) => group.items.length > 0),
);

const navItems = navGroups.flatMap((group) => group.items);

function isNavActive(to: string): boolean {
  if (to === '/') return route.path === '/';
  if (to === '/canchas') {
    return (
      route.path === '/canchas' ||
      route.path.startsWith('/canchas/') ||
      route.path === '/sedes' ||
      route.path.startsWith('/sedes/')
    );
  }
  return route.path === to || route.path.startsWith(`${to}/`);
}

const pageTitle = computed(() => {
  const item = navItems.find((item) => isNavActive(item.to));
  return item?.label ?? 'KLAY HUB';
});

onMounted(() => {
  // Listener global de mensajes de soporte — vive mientras la sesión
  // esté activa, alimenta el badge del menú y el toast de alerta.
  start();
});
</script>

<template>
  <div class="min-h-screen bg-base">
    <aside class="fixed inset-y-0 left-0 z-30 hidden w-60 flex-col border-r border-stroke bg-surface md:flex">
      <div class="border-b border-stroke px-5 py-5">
        <NuxtLink to="/" class="group block">
          <KlayHubLogo size="md" tagline="GESTIÓN DE CLUB" />
        </NuxtLink>
      </div>

      <nav class="flex-1 space-y-5 overflow-y-auto px-3 py-5">
        <div v-for="group in visibleGroups" :key="group.label ?? 'main'">
          <p v-if="group.label" class="mb-1.5 px-3 text-[9px] font-black uppercase tracking-[0.2em] text-text-dim">
            {{ group.label }}
          </p>
          <div class="space-y-1">
            <NuxtLink v-for="item in group.items" :key="item.to" :to="item.to"
              class="flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-semibold transition" :class="isNavActive(item.to)
                ? 'text-text-primary font-bold'
                : 'text-text-muted hover:bg-surface-elevated hover:text-text-primary'
                ">
              <span class="h-4 w-1 rounded-full" :class="isNavActive(item.to)
                ? 'logo-gradient-bg'
                : 'bg-transparent'
                " />
              <component :is="item.icon" class="h-4 w-4" />
              {{ item.label }}
              <span v-if="item.to === '/soporte' && unreadCount > 0"
                class="ml-auto flex h-5 min-w-5 items-center justify-center rounded-full bg-red-500 px-1.5 text-[10px] font-black text-white">
                {{ unreadCount }}
              </span>
            </NuxtLink>
          </div>
        </div>
      </nav>

      <div class="border-t border-stroke px-4 py-4">
        <div class="flex items-center gap-3">
          <div
            class="flex h-9 w-9 items-center justify-center rounded-full bg-surface-elevated text-[11px] font-black text-text-primary border border-stroke">
            {{ (session?.name ?? 'ST').slice(0, 2).toUpperCase() }}
          </div>
          <div class="min-w-0 flex-1">
            <p class="truncate text-xs font-bold text-text-primary">
              {{ session?.name }}
            </p>
            <p class="truncate text-[10px] text-text-dim">
              {{ session?.email }}
            </p>
          </div>
          <button class="rounded-lg p-1.5 text-text-dim transition hover:bg-surface-elevated hover:text-accent"
            title="Cerrar sesión" @click="logoutConfirmOpen = true">
            <LogOut class="h-4 w-4" />
          </button>
        </div>
        <NuxtLink to="/legal/aviso-privacidad"
          class="mt-3 block text-center text-[10px] text-text-dim underline underline-offset-2 transition hover:text-text-primary">
          Aviso de privacidad
        </NuxtLink>
      </div>
    </aside>

    <div class="flex min-h-screen flex-col md:pl-60">
      <header
        class="sticky top-0 z-20 flex h-16 items-center gap-4 border-b border-stroke bg-surface/90 px-6 backdrop-blur">
        <h1 class="text-base font-black tracking-tight text-text-primary">{{ pageTitle }}</h1>
        <div class="ml-auto flex items-center gap-3">
          <span
            class="hidden rounded-full border border-stroke bg-base px-3 py-1 text-[10px] font-bold uppercase tracking-widest text-text-muted sm:inline-block">
            {{ ROLE_LABELS[session?.role ?? 'RECEPTIONIST']
            }}{{ session?.branchName ? ` · ${session.branchName}` : '' }}
          </span>
          <button type="button"
            class="flex cursor-pointer items-center justify-center rounded-xl border border-stroke bg-surface-elevated/60 p-2 text-text-muted transition hover:text-text-primary"
            :title="isDark ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro'"
            :aria-label="isDark ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro'" @click="toggleTheme">
            <ClientOnly>
              <Sun v-if="isDark" class="h-4 w-4" />
              <Moon v-else class="h-4 w-4" />
              <template #fallback>
                <Moon class="h-4 w-4" />
              </template>
            </ClientOnly>
          </button>
          <button v-if="session && session.role !== 'ADMIN'" type="button" :disabled="myClockBusy"
            class="flex cursor-pointer items-center gap-1.5 rounded-full border px-3.5 py-2 text-[10px] font-black uppercase tracking-widest transition disabled:opacity-50"
            :class="myClockedIn
                ? 'border-emerald-400/40 bg-emerald-400/10 text-emerald-400 hover:bg-emerald-400/20'
                : 'border-accent/40 bg-accent/10 text-accent hover:bg-accent/20'
              " :title="myClockedIn
                ? 'Registrar mi salida de turno'
                : 'Registrar mi entrada de turno'
              " @click="openClockModal">
            <LogOut v-if="myClockedIn" class="h-3.5 w-3.5" />
            <LogIn v-else class="h-3.5 w-3.5" />
            <span class="hidden sm:inline">
              {{ myClockedIn ? 'Checar salida' : 'Checar entrada' }}
            </span>
          </button>
          <!-- Avisos y avatar ocultos por ahora — sin uso real todavía.
          <button
            class="relative rounded-full border border-stroke bg-white/5 p-2 text-text-muted transition hover:text-text-primary"
            title="Avisos"
          >
            <Bell class="h-4 w-4" />
            <span
              class="absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full border-2 border-surface bg-accent"
            />
          </button>
          <div
            class="flex h-9 w-9 items-center justify-center rounded-full border border-stroke bg-white/5 text-xs font-black text-text-primary"
          >
            {{ (session?.name ?? 'ST').slice(0, 2).toUpperCase() }}
          </div>
          -->

        </div>
      </header>

      <main class="flex-1 px-6 py-6 lg:px-8">
        <slot />
      </main>
    </div>

    <UModal v-model:open="logoutConfirmOpen" title="Cerrar sesión"
      description="Saldrás del panel y tendrás que ingresar tus credenciales de nuevo.">
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton label="Cancelar" color="neutral" variant="outline" @click="logoutConfirmOpen = false" />
          <UButton label="Cerrar sesión" icon="i-lucide-log-out" color="primary" @click="confirmLogout()" />
        </div>
      </template>
    </UModal>

    <UModal v-model:open="clockModalOpen">
      <template #content>
        <form class="space-y-4 bg-surface p-6" @submit.prevent="submitMyClock">
          <div class="flex items-start justify-between gap-3">
            <div>
              <p class="spectra-kpi-label">Control de asistencia</p>
              <h3 class="mt-0.5 text-base font-bold text-text-primary">
                {{ myClockedIn ? 'Registrar salida de turno' : 'Registrar entrada de turno' }}
              </h3>
            </div>
            <span class="rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase" :class="clockGeoState === 'ready'
                ? 'bg-emerald-500/15 text-emerald-500'
                : 'bg-surface-elevated text-text-dim'
              ">
              {{
                clockGeoState === 'ready'
                  ? 'Ubicación verificada'
                  : clockGeoState === 'checking'
                    ? 'Ubicando…'
                    : 'Sin GPS (se registra IP)'
              }}
            </span>
          </div>

          <div class="rounded-xl border border-stroke bg-base/60 p-3 text-xs">
            <p class="font-bold text-text-primary">
              {{ session?.name || session?.email }}
            </p>
            <p class="mt-0.5 text-[11px] text-text-dim">
              {{ session?.branchName || 'Punto 30 · Metepec' }} · Hora sellada por servidor
            </p>
          </div>

          <div>
            <label class="block text-xs font-semibold text-text-muted">
              PIN personal de checada (4 a 6 dígitos)
            </label>
            <input v-model="clockPin" type="password" inputmode="numeric" maxlength="6" autocomplete="off"
              placeholder="••••"
              class="mt-1 w-full rounded-xl border border-stroke bg-base px-3.5 py-2.5 font-mono text-base tracking-[0.4em] text-text-primary outline-none focus:border-accent" />
            <p class="mt-1 text-[11px] text-text-dim">
              {{
                myHasPin
                  ? 'Ingresa tu PIN personal para firmar este registro.'
                  : 'Primera checada: este PIN quedará guardado como tu firma personal.'
              }}
            </p>
          </div>

          <div>
            <label class="block text-xs font-semibold text-text-muted">
              Nota u observación (opcional)
            </label>
            <input v-model="clockNotes" type="text" placeholder="Ej. Inicio turno matutino / Cierre de caja"
              class="mt-1 w-full rounded-xl border border-stroke bg-base px-3 py-2 text-xs text-text-primary outline-none focus:border-accent" />
          </div>

          <p v-if="clockError"
            class="rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs font-semibold text-red-500">
            {{ clockError }}
          </p>

          <div class="flex justify-end gap-2 border-t border-stroke pt-4">
            <button type="button"
              class="cursor-pointer rounded-xl border border-stroke bg-surface-elevated px-4 py-2 text-xs font-bold text-text-primary"
              @click="clockModalOpen = false">
              Cancelar
            </button>
            <button type="submit" :disabled="myClockBusy"
              class="cursor-pointer rounded-xl bg-accent px-4 py-2 text-xs font-bold text-white transition hover:opacity-90 disabled:opacity-50">
              {{
                myClockBusy
                  ? 'Validando…'
                  : myClockedIn
                    ? 'Confirmar salida'
                    : 'Confirmar entrada'
              }}
            </button>
          </div>
        </form>
      </template>
    </UModal>

    <div v-if="myClockToast"
      class="fixed bottom-5 right-5 z-50 rounded-xl border border-emerald-400/30 bg-surface px-4 py-3 text-xs font-bold text-emerald-400">
      {{ myClockToast }}
    </div>

    <!-- Toast de nuevo mensaje de soporte — click lleva a /soporte -->
    <Transition enter-active-class="transition duration-300 ease-out" enter-from-class="translate-y-4 opacity-0"
      enter-to-class="translate-y-0 opacity-100" leave-active-class="transition duration-200 ease-in"
      leave-from-class="translate-y-0 opacity-100" leave-to-class="translate-y-4 opacity-0">
      <NuxtLink v-if="lastAlert" to="/soporte"
        class="fixed bottom-5 right-5 z-50 flex w-80 cursor-pointer items-start gap-3 rounded-xl border border-accent/40 bg-surface p-4 shadow-2xl"
        @click="dismissAlert()">
        <div class="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-accent/20">
          <MessageCircle class="h-4 w-4 text-accent" />
        </div>
        <div class="min-w-0 flex-1">
          <p class="text-xs font-bold text-text-primary">
            Nuevo mensaje de {{ lastAlert.memberName }}
          </p>
          <p class="mt-0.5 truncate text-[11px] text-text-muted">
            {{ lastAlert.preview }}
          </p>
        </div>
        <button type="button"
          class="shrink-0 cursor-pointer rounded p-0.5 text-text-dim transition hover:text-text-primary"
          @click.prevent.stop="dismissAlert()">
          <X class="h-3.5 w-3.5" />
        </button>
      </NuxtLink>
    </Transition>

    <!-- Wipe de cierre de sesión — espejo del login: entra desde la
         derecha y cubre la app mientras se navega a /login -->
    <div
      class="pointer-events-none fixed inset-0 z-[60] translate-x-full bg-base transition-transform duration-700 ease-[cubic-bezier(0.7,0,0.25,1)]"
      :class="signingOut && 'translate-x-0'">
      <div class="absolute inset-x-0 bottom-0 h-2/3 bg-accent/10 blur-3xl" />
    </div>
  </div>
</template>
