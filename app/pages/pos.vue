<script setup lang="ts">
import {
  Banknote,
  CalendarClock,
  CircleDot,
  CreditCard,
  CupSoda,
  Minus,
  Plus,
  QrCode,
  Search,
  ShoppingBag,
  Trash2,
  Utensils,
} from '@lucide/vue';

interface Product {
  id: string;
  branchId: string;
  name: string;
  barcode: string;
  category: 'bebidas' | 'alimentos' | 'merch' | 'renta';
  priceMxn: number;
  costMxn: number;
  stock: number;
  minStock?: number;
  trackStock: boolean;
  active: boolean;
}

interface CartItem {
  product: Product;
  qty: number;
}

interface TodayBooking {
  id: string;
  folio: string;
  courtName: string;
  date: string;
  time: string;
  status: string;
  guestName: string;
  balanceMxn: number;
  totalMxn: number;
}

interface SaleRecord {
  id: string;
  folio: string;
  date: string;
  items: Array<{ name: string; qty: number; unitPriceMxn: number; subtotalMxn: number }>;
  bookingFolio: string | null;
  totalMxn: number;
  paymentMethod: string;
  cashReceivedMxn: number;
  changeMxn: number;
  createdAt: number;
}

const STORAGE_KEY = 'p30_pos_accounts_v1';

const { session } = useAuth();
const canManageInventory = computed(
  () => session.value?.role === 'ADMIN' || session.value?.role === 'MANAGER',
);

const tab = ref<'caja' | 'ventas'>('caja');
const products = ref<Product[]>([]);
const todayBookings = ref<TodayBooking[]>([]);
const sales = ref<SaleRecord[]>([]);
const loading = ref(false);
const feedback = ref<{ type: 'ok' | 'err'; text: string } | null>(null);

const search = ref('');
const categoryFilter = ref<'todos' | 'bebidas' | 'alimentos' | 'merch' | 'renta'>('todos');
const bookingFilter = ref<'all' | 'open' | 'balance' | 'confirmed'>('all');

const categoryMeta: Record<string, { label: string; icon: Component }> = {
  bebidas: { label: 'Bebidas', icon: CupSoda },
  alimentos: { label: 'Alimentos', icon: Utensils },
  merch: { label: 'Mercancía', icon: ShoppingBag },
  renta: { label: 'Renta equipo', icon: CircleDot },
};

// Cuentas aisladas por clave ('mostrador' o booking.id) para no mezclar horarios ni clientes.
const activeAccountKey = ref<string>('mostrador');
const cartsByAccount = ref<Record<string, CartItem[]>>({});
const includeBalanceByAccount = ref<Record<string, boolean>>({});
const clearModalOpen = ref(false);

const paymentMethod = ref<'cash' | 'card' | 'transfer'>('cash');
const cashReceived = ref<number>(0);
const charging = ref(false);
const ticketSale = ref<SaleRecord | null>(null);

const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Mexico_City' }).format(new Date());
const salesDate = ref(today);

function persistAccounts(): void {
  if (!import.meta.client) return;
  try {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        carts: cartsByAccount.value,
        balances: includeBalanceByAccount.value,
      }),
    );
  } catch {
    // ignore storage quota errors
  }
}

function restoreAccounts(): void {
  if (!import.meta.client) return;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as {
      carts?: Record<string, CartItem[]>;
      balances?: Record<string, boolean>;
    };
    if (parsed.carts && typeof parsed.carts === 'object') {
      cartsByAccount.value = parsed.carts;
    }
    if (parsed.balances && typeof parsed.balances === 'object') {
      includeBalanceByAccount.value = parsed.balances;
    }
  } catch {
    // ignore malformed storage
  }
}

async function loadProducts(): Promise<void> {
  try {
    products.value = await $api<Product[]>('/api/pos/products');
  } catch {
    products.value = [];
  }
}

async function loadTodayBookings(): Promise<void> {
  try {
    const rows = await $api<TodayBooking[]>('/api/bookings', { query: { date: today } });
    todayBookings.value = rows
      .filter((b) => b.status !== 'cancelled')
      .sort((a, b) => a.time.localeCompare(b.time) || a.courtName.localeCompare(b.courtName, 'es'));
  } catch {
    todayBookings.value = [];
  }
}

async function loadSales(): Promise<void> {
  loading.value = true;
  try {
    sales.value = await $api<SaleRecord[]>('/api/pos/sales', {
      query: { date: salesDate.value },
    });
  } catch {
    sales.value = [];
  } finally {
    loading.value = false;
  }
}

onMounted(async () => {
  restoreAccounts();
  await Promise.all([loadProducts(), loadTodayBookings(), loadSales()]);
});

watch(tab, (t) => {
  if (t === 'ventas') void loadSales();
  else void Promise.all([loadProducts(), loadTodayBookings()]);
});
watch(salesDate, loadSales);

const activeProducts = computed(() => products.value.filter((p) => p.active));

const attachedBooking = computed<TodayBooking | null>(() => {
  if (activeAccountKey.value === 'mostrador') return null;
  return todayBookings.value.find((b) => b.id === activeAccountKey.value) ?? null;
});

const cart = computed<CartItem[]>(() => cartsByAccount.value[activeAccountKey.value] ?? []);

function accountSummary(key: string): { itemsCount: number; subtotal: number } {
  const list = cartsByAccount.value[key] ?? [];
  let itemsCount = 0;
  let subtotal = 0;
  for (const item of list) {
    itemsCount += item.qty;
    subtotal += item.product.priceMxn * item.qty;
  }
  return { itemsCount, subtotal: Math.round(subtotal * 100) / 100 };
}

const includeBookingBalance = computed<boolean>({
  get() {
    if (!attachedBooking.value || attachedBooking.value.balanceMxn <= 0) return false;
    return includeBalanceByAccount.value[attachedBooking.value.id] ?? true;
  },
  set(val: boolean) {
    if (!attachedBooking.value) return;
    includeBalanceByAccount.value = {
      ...includeBalanceByAccount.value,
      [attachedBooking.value.id]: val,
    };
    persistAccounts();
  },
});

const categoryTabs = computed(() => {
  const counts = {
    todos: activeProducts.value.length,
    bebidas: 0,
    alimentos: 0,
    merch: 0,
    renta: 0,
  };
  for (const p of activeProducts.value) {
    if (p.category in counts) counts[p.category] += 1;
  }
  return [
    { id: 'todos' as const, label: 'Todos', count: counts.todos },
    { id: 'bebidas' as const, label: 'Bebidas', count: counts.bebidas },
    { id: 'alimentos' as const, label: 'Alimentos', count: counts.alimentos },
    { id: 'merch' as const, label: 'Mercancía', count: counts.merch },
    { id: 'renta' as const, label: 'Renta equipo', count: counts.renta },
  ];
});

const filteredProducts = computed(() => {
  const q = search.value.trim().toLowerCase();
  return activeProducts.value
    .filter((p) => (categoryFilter.value === 'todos' ? true : p.category === categoryFilter.value))
    .filter((p) => {
      if (!q) return true;
      return p.name.toLowerCase().includes(q) || p.barcode.toLowerCase().includes(q);
    });
});

const bookingCounts = computed(() => ({
  all: todayBookings.value.length,
  open: todayBookings.value.filter((b) => accountSummary(b.id).itemsCount > 0).length,
  balance: todayBookings.value.filter((b) => b.balanceMxn > 0).length,
  confirmed: todayBookings.value.filter((b) => b.status === 'confirmed').length,
}));

const filteredBookings = computed(() => {
  return todayBookings.value.filter((b) => {
    if (bookingFilter.value === 'open') return accountSummary(b.id).itemsCount > 0;
    if (bookingFilter.value === 'balance') return b.balanceMxn > 0;
    if (bookingFilter.value === 'confirmed') return b.status === 'confirmed';
    return true;
  });
});

function cartQtyOf(productId: string): number {
  return cart.value.find((c) => c.product.id === productId)?.qty ?? 0;
}

function setActiveCart(next: CartItem[]): void {
  cartsByAccount.value = {
    ...cartsByAccount.value,
    [activeAccountKey.value]: next,
  };
  persistAccounts();
}

function addToCart(p: Product): void {
  feedback.value = null;
  if (p.trackStock && p.stock <= 0) {
    feedback.value = { type: 'err', text: `Sin stock disponible para ${p.name}` };
    return;
  }
  const current = [...cart.value];
  const idx = current.findIndex((c) => c.product.id === p.id);
  if (idx !== -1) {
    const existing = current[idx]!;
    if (p.trackStock && existing.qty + 1 > p.stock) {
      feedback.value = { type: 'err', text: `Stock máximo alcanzado (${p.stock})` };
      return;
    }
    current[idx] = { product: existing.product, qty: existing.qty + 1 };
  } else {
    current.push({ product: p, qty: 1 });
  }
  setActiveCart(current);
}

function onBarcodeEnter(): void {
  const q = search.value.trim().toLowerCase();
  if (!q) return;
  const exact = activeProducts.value.find((p) => p.barcode.toLowerCase() === q);
  if (exact) {
    addToCart(exact);
    search.value = '';
  } else if (filteredProducts.value.length === 1) {
    addToCart(filteredProducts.value[0]!);
    search.value = '';
  }
}

function changeQty(productId: string, delta: number): void {
  const current = [...cart.value];
  const idx = current.findIndex((c) => c.product.id === productId);
  if (idx === -1) {
    if (delta > 0) {
      const prod = activeProducts.value.find((p) => p.id === productId);
      if (prod) addToCart(prod);
    }
    return;
  }
  const item = current[idx]!;
  const next = item.qty + delta;
  if (next <= 0) {
    current.splice(idx, 1);
  } else if (!item.product.trackStock || next <= item.product.stock) {
    current[idx] = { product: item.product, qty: next };
  } else {
    feedback.value = { type: 'err', text: `Stock máximo alcanzado (${item.product.stock})` };
    return;
  }
  setActiveCart(current);
}

function selectAccount(key: string): void {
  activeAccountKey.value = key;
  feedback.value = null;
}

function requestClearOrder(): void {
  if (cart.value.length === 0) return;
  clearModalOpen.value = true;
}

function confirmClearOrder(): void {
  const nextCarts = { ...cartsByAccount.value };
  delete nextCarts[activeAccountKey.value];
  cartsByAccount.value = nextCarts;
  persistAccounts();
  cashReceived.value = 0;
  clearModalOpen.value = false;
  feedback.value = null;
}

const itemsSubtotal = computed(() =>
  Math.round(cart.value.reduce((acc, c) => acc + c.product.priceMxn * c.qty, 0) * 100) / 100,
);

const bookingBalanceToCharge = computed(() =>
  attachedBooking.value && attachedBooking.value.balanceMxn > 0 && includeBookingBalance.value
    ? attachedBooking.value.balanceMxn
    : 0,
);

const cartTotal = computed(
  () => Math.round((itemsSubtotal.value + bookingBalanceToCharge.value) * 100) / 100,
);

watch(cartTotal, (val) => {
  if (cashReceived.value < val) cashReceived.value = val;
});

const cashChange = computed(() =>
  paymentMethod.value === 'cash'
    ? Math.max(0, Math.round((cashReceived.value - cartTotal.value) * 100) / 100)
    : 0,
);

async function checkout(): Promise<void> {
  if (charging.value || (cart.value.length === 0 && bookingBalanceToCharge.value <= 0)) return;
  charging.value = true;
  feedback.value = null;
  const chargedKey = activeAccountKey.value;
  try {
    const res = await $api<{ ok: true; sale: SaleRecord }>('/api/pos/sales', {
      method: 'POST',
      body: {
        items: cart.value.map((c) => ({ productId: c.product.id, qty: c.qty })),
        bookingId: bookingBalanceToCharge.value > 0 ? attachedBooking.value?.id : undefined,
        paymentMethod: paymentMethod.value,
        cashReceivedMxn: paymentMethod.value === 'cash' ? cashReceived.value : undefined,
      },
    });
    ticketSale.value = res.sale;

    // Limpiar únicamente la cuenta recién cobrada; las demás permanecen intactas.
    const nextCarts = { ...cartsByAccount.value };
    delete nextCarts[chargedKey];
    cartsByAccount.value = nextCarts;
    persistAccounts();

    cashReceived.value = 0;
    feedback.value = {
      type: 'ok',
      text: `Venta ${res.sale.folio} registrada por $${res.sale.totalMxn.toLocaleString('es-MX')} MXN.`,
    };
    await Promise.all([loadProducts(), loadTodayBookings(), loadSales()]);
  } catch (e: unknown) {
    feedback.value = {
      type: 'err',
      text: e instanceof Error ? e.message : 'No se pudo completar la venta',
    };
  } finally {
    charging.value = false;
  }
}

const salesSummary = computed(() => {
  const byMethod = { cash: 0, card: 0, transfer: 0 };
  let total = 0;
  for (const s of sales.value) {
    total += s.totalMxn;
    if (s.paymentMethod === 'cash') byMethod.cash += s.totalMxn;
    else if (s.paymentMethod === 'card') byMethod.card += s.totalMxn;
    else if (s.paymentMethod === 'transfer') byMethod.transfer += s.totalMxn;
  }
  const avg = sales.value.length ? Math.round(total / sales.value.length) : 0;
  return { total, avg, byMethod };
});

const lowStockCount = computed(
  () => activeProducts.value.filter((p) => p.trackStock && p.stock <= (p.minStock ?? 5)).length,
);

function printTicket(): void {
  if (import.meta.client) window.print();
}
</script>

<template>
  <div class="space-y-5">
    <!-- Barra superior: Título + pestañas -->
    <div class="flex flex-wrap items-center justify-between gap-3 print:hidden">
      <div>
        <h1 class="text-xl font-bold tracking-tight text-text-primary">
          {{ tab === 'caja' ? 'Caja' : 'Ventas del día' }}
        </h1>
        <p class="text-xs text-text-muted">
          Cuentas independientes por horario y cancha, o venta directa en mostrador.
        </p>
      </div>

      <div class="flex items-center gap-3">
        <div class="spectra-tabs">
          <button
            type="button"
            class="spectra-tab"
            :class="tab === 'caja' ? 'spectra-tab-active' : 'spectra-tab-idle'"
            @click="tab = 'caja'"
          >
            Caja
          </button>
          <button
            type="button"
            class="spectra-tab"
            :class="tab === 'ventas' ? 'spectra-tab-active' : 'spectra-tab-idle'"
            @click="tab = 'ventas'"
          >
            Ventas del día
          </button>
        </div>

        <NuxtLink
          v-if="canManageInventory"
          to="/inventario"
          class="rounded-xl border border-stroke bg-surface px-3 py-2 text-xs font-semibold text-text-primary transition hover:bg-surface-elevated"
        >
          Inventario →
        </NuxtLink>
      </div>
    </div>

    <div
      v-if="feedback"
      class="rounded-xl border px-4 py-3 text-sm print:hidden"
      :class="
        feedback.type === 'ok'
          ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-500'
          : 'border-red-500/30 bg-red-500/10 text-red-500'
      "
    >
      {{ feedback.text }}
    </div>

    <!-- CAJA -->
    <div v-if="tab === 'caja'" class="grid gap-6 xl:grid-cols-[1fr_360px] print:hidden">
      <!-- Columna izquierda: Cuentas / Canchas de hoy + Catálogo visual -->
      <div class="min-w-0 space-y-6">
        <!-- Canchas / Cuentas activas de hoy -->
        <section class="space-y-3">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <h2 class="text-base font-bold tracking-tight text-text-primary">Cuentas por cancha y horario</h2>
            <div class="flex flex-wrap items-center gap-4 border-b border-stroke text-xs">
              <button
                type="button"
                class="border-b-2 pb-1.5 font-semibold transition"
                :class="
                  bookingFilter === 'all'
                    ? 'border-accent text-text-primary'
                    : 'border-transparent text-text-dim hover:text-text-primary'
                "
                @click="bookingFilter = 'all'"
              >
                Todas <span class="tabular-nums text-text-dim">({{ bookingCounts.all }})</span>
              </button>
              <button
                type="button"
                class="border-b-2 pb-1.5 font-semibold transition"
                :class="
                  bookingFilter === 'open'
                    ? 'border-accent text-text-primary'
                    : 'border-transparent text-text-dim hover:text-text-primary'
                "
                @click="bookingFilter = 'open'"
              >
                Cuentas abiertas <span class="tabular-nums text-text-dim">({{ bookingCounts.open }})</span>
              </button>
              <button
                type="button"
                class="border-b-2 pb-1.5 font-semibold transition"
                :class="
                  bookingFilter === 'balance'
                    ? 'border-accent text-text-primary'
                    : 'border-transparent text-text-dim hover:text-text-primary'
                "
                @click="bookingFilter = 'balance'"
              >
                Con saldo <span class="tabular-nums text-text-dim">({{ bookingCounts.balance }})</span>
              </button>
              <button
                type="button"
                class="border-b-2 pb-1.5 font-semibold transition"
                :class="
                  bookingFilter === 'confirmed'
                    ? 'border-accent text-text-primary'
                    : 'border-transparent text-text-dim hover:text-text-primary'
                "
                @click="bookingFilter = 'confirmed'"
              >
                Confirmadas <span class="tabular-nums text-text-dim">({{ bookingCounts.confirmed }})</span>
              </button>
            </div>
          </div>

          <div class="flex gap-3 overflow-x-auto pb-1">
            <!-- Cuenta Mostrador -->
            <button
              type="button"
              class="min-w-[175px] shrink-0 rounded-2xl border p-3.5 text-left transition"
              :class="
                activeAccountKey === 'mostrador'
                  ? 'border-accent bg-accent/10'
                  : 'border-stroke bg-surface hover:bg-surface-elevated'
              "
              @click="selectAccount('mostrador')"
            >
              <div class="flex items-center justify-between gap-2">
                <span class="text-xs font-bold text-text-primary">Mostrador</span>
                <span
                  v-if="accountSummary('mostrador').itemsCount > 0"
                  class="rounded-full bg-accent px-2 py-0.5 text-[10px] font-semibold text-white tabular-nums"
                >
                  {{ accountSummary('mostrador').itemsCount }} · ${{ accountSummary('mostrador').subtotal }}
                </span>
                <span v-else class="size-2 rounded-full" :class="activeAccountKey === 'mostrador' ? 'bg-accent' : 'bg-stroke'" />
              </div>
              <p class="mt-1 text-[11px] text-text-muted">Venta directa</p>
              <p class="mt-2.5 text-[11px] font-semibold text-text-dim">Sin reserva</p>
            </button>

            <!-- Cuentas por reserva (cancha + horario) -->
            <button
              v-for="b in filteredBookings"
              :key="b.id"
              type="button"
              class="min-w-[205px] shrink-0 rounded-2xl border p-3.5 text-left transition"
              :class="
                activeAccountKey === b.id
                  ? 'border-accent bg-accent/10'
                  : 'border-stroke bg-surface hover:bg-surface-elevated'
              "
              @click="selectAccount(b.id)"
            >
              <div class="flex items-center justify-between gap-2">
                <span class="font-mono text-xs font-bold text-text-primary tabular-nums">
                  {{ b.folio || b.id.slice(0, 8) }}
                </span>
                <span
                  class="rounded-full px-2 py-0.5 text-[10px] font-semibold tabular-nums"
                  :class="
                    b.balanceMxn > 0
                      ? 'bg-amber-500/15 text-amber-500'
                      : 'bg-emerald-500/15 text-emerald-500'
                  "
                >
                  {{ b.balanceMxn > 0 ? `Saldo $${b.balanceMxn}` : 'Pagada' }}
                </span>
              </div>
              <p class="mt-1 truncate text-xs font-medium text-text-primary">
                {{ b.courtName }} · <span class="tabular-nums">{{ b.time }}</span>
              </p>
              <div class="mt-1 flex items-center justify-between gap-2">
                <span class="truncate text-[11px] text-text-dim">
                  {{ b.guestName || 'Jugador' }}
                </span>
                <span
                  v-if="accountSummary(b.id).itemsCount > 0"
                  class="shrink-0 rounded-full bg-accent px-1.5 py-0.5 text-[10px] font-semibold text-white tabular-nums"
                >
                  {{ accountSummary(b.id).itemsCount }} · ${{ accountSummary(b.id).subtotal }}
                </span>
              </div>
            </button>

            <div
              v-if="filteredBookings.length === 0"
              class="flex min-w-[220px] items-center gap-2 rounded-2xl border border-dashed border-stroke px-4 py-3 text-xs text-text-dim"
            >
              <CalendarClock class="size-4 shrink-0" />
              Sin reservas en este filtro.
            </div>
          </div>
        </section>

        <!-- Catálogo visual con búsqueda, tabs y stepper inline -->
        <section class="space-y-4">
          <div class="flex flex-wrap items-center justify-between gap-3">
            <h2 class="text-base font-bold tracking-tight text-text-primary">Catálogo</h2>
            <div class="relative w-full sm:w-72">
              <Search class="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-text-dim" />
              <input
                v-model="search"
                type="text"
                placeholder="Buscar producto o código…"
                class="h-9 w-full rounded-xl border border-stroke bg-surface pl-9 pr-3 text-xs text-text-primary placeholder:text-text-dim focus:border-accent focus:outline-none"
                @keydown.enter.prevent="onBarcodeEnter"
              />
            </div>
          </div>

          <div class="flex flex-wrap gap-4 border-b border-stroke text-xs">
            <button
              v-for="cat in categoryTabs"
              :key="cat.id"
              type="button"
              class="border-b-2 pb-1.5 font-semibold transition"
              :class="
                categoryFilter === cat.id
                  ? 'border-accent text-text-primary'
                  : 'border-transparent text-text-dim hover:text-text-primary'
              "
              @click="categoryFilter = cat.id"
            >
              {{ cat.label }}
              <span class="tabular-nums text-text-dim">({{ cat.count }})</span>
            </button>
          </div>

          <div
            v-if="filteredProducts.length === 0"
            class="spectra-card p-10 text-center text-xs text-text-dim"
          >
            No se encontraron productos con ese filtro.
          </div>

          <div v-else class="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
            <div
              v-for="p in filteredProducts"
              :key="p.id"
              class="spectra-card flex flex-col items-center p-4 text-center transition"
              :class="[
                cartQtyOf(p.id) > 0 ? 'border-accent/60 ring-1 ring-accent/20' : '',
                p.trackStock && p.stock <= 0 ? 'opacity-50' : '',
              ]"
            >
              <div class="relative flex size-14 items-center justify-center rounded-2xl bg-surface-elevated text-accent">
                <component :is="categoryMeta[p.category]?.icon ?? ShoppingBag" class="size-6" />
                <span
                  v-if="p.trackStock"
                  class="absolute -right-2 -top-1.5 rounded-full border border-stroke bg-surface px-1.5 py-0.5 text-[10px] font-semibold tabular-nums"
                  :class="p.stock <= 0 ? 'text-red-500' : p.stock <= (p.minStock ?? 5) ? 'text-amber-500' : 'text-text-dim'"
                >
                  {{ p.stock }}
                </span>
              </div>

              <h3 class="mt-3 line-clamp-2 min-h-[2.25rem] text-sm font-semibold text-text-primary">
                {{ p.name }}
              </h3>

              <p class="mt-1 text-base font-bold text-text-primary tabular-nums">
                ${{ p.priceMxn.toLocaleString('es-MX') }}
              </p>

              <!-- Stepper inline - qty + -->
              <div class="mt-3 flex items-center gap-3">
                <button
                  type="button"
                  class="flex size-8 items-center justify-center rounded-lg border border-stroke bg-surface-elevated text-text-muted transition hover:text-text-primary disabled:opacity-40"
                  :disabled="cartQtyOf(p.id) <= 0"
                  aria-label="Quitar uno"
                  @click="changeQty(p.id, -1)"
                >
                  <Minus class="size-3.5" />
                </button>
                <span class="w-6 text-center text-sm font-bold text-text-primary tabular-nums">
                  {{ cartQtyOf(p.id) }}
                </span>
                <button
                  type="button"
                  class="flex size-8 items-center justify-center rounded-lg transition disabled:opacity-40"
                  :class="
                    cartQtyOf(p.id) > 0
                      ? 'bg-accent text-white hover:opacity-90'
                      : 'border border-stroke bg-surface-elevated text-text-primary hover:border-accent hover:text-accent'
                  "
                  :disabled="p.trackStock && (p.stock <= 0 || cartQtyOf(p.id) >= p.stock)"
                  aria-label="Agregar uno"
                  @click="addToCart(p)"
                >
                  <Plus class="size-3.5" />
                </button>
              </div>
            </div>
          </div>
        </section>
      </div>

      <!-- Columna derecha: Cuenta activa -->
      <aside class="spectra-card flex h-fit flex-col justify-between space-y-5 p-5 xl:sticky xl:top-6">
        <div class="space-y-4">
          <div class="flex items-start justify-between gap-2 border-b border-stroke pb-3">
            <div class="min-w-0">
              <p class="spectra-kpi-label">Cuenta activa</p>
              <h2 class="mt-0.5 truncate text-base font-bold text-text-primary">
                {{ attachedBooking ? `${attachedBooking.courtName} · ${attachedBooking.time}` : 'Mostrador' }}
              </h2>
              <p class="mt-0.5 truncate text-xs text-text-dim">
                {{
                  attachedBooking
                    ? `${attachedBooking.folio} · ${attachedBooking.guestName || 'Jugador'}`
                    : 'Venta directa en recepción'
                }}
              </p>
            </div>
            <button
              v-if="cart.length > 0"
              type="button"
              class="rounded-lg p-1.5 text-text-dim transition hover:bg-surface-elevated hover:text-red-500"
              title="Vaciar esta cuenta"
              @click="requestClearOrder"
            >
              <Trash2 class="size-4" />
            </button>
          </div>

          <!-- Saldo de cancha (si la reserva tiene saldo pendiente) -->
          <div
            v-if="attachedBooking && attachedBooking.balanceMxn > 0"
            class="spectra-panel flex items-center justify-between gap-2 p-3 text-xs"
          >
            <label class="flex items-center gap-2 text-text-primary">
              <input v-model="includeBookingBalance" type="checkbox" />
              <span>Incluir saldo de cancha</span>
            </label>
            <span class="font-bold text-amber-500 tabular-nums">
              ${{ attachedBooking.balanceMxn.toLocaleString('es-MX') }}
            </span>
          </div>

          <!-- Lista de artículos -->
          <div>
            <p class="spectra-kpi-label mb-2">Artículos</p>
            <p
              v-if="cart.length === 0 && bookingBalanceToCharge <= 0"
              class="py-6 text-center text-xs text-text-dim"
            >
              Sin artículos en esta cuenta. Agrega productos del catálogo.
            </p>
            <ul v-else class="max-h-64 space-y-2.5 overflow-y-auto pr-1">
              <li
                v-for="item in cart"
                :key="item.product.id"
                class="flex items-center justify-between gap-2 text-xs"
              >
                <div class="min-w-0 flex-1">
                  <span class="font-semibold text-text-primary tabular-nums">{{ item.qty }}x</span>
                  <span class="ml-1.5 text-text-muted">{{ item.product.name }}</span>
                </div>
                <span class="font-semibold text-text-primary tabular-nums">
                  ${{ (item.product.priceMxn * item.qty).toLocaleString('es-MX') }}
                </span>
              </li>
            </ul>
          </div>
        </div>

        <!-- Resumen y método de pago -->
        <div class="space-y-4 border-t border-stroke pt-4">
          <div class="space-y-1.5 text-xs">
            <div class="flex justify-between text-text-muted">
              <span>Consumo</span>
              <span class="tabular-nums">${{ itemsSubtotal.toLocaleString('es-MX') }}</span>
            </div>
            <div v-if="bookingBalanceToCharge > 0" class="flex justify-between text-text-muted">
              <span>Saldo cancha</span>
              <span class="tabular-nums">${{ bookingBalanceToCharge.toLocaleString('es-MX') }}</span>
            </div>
            <div class="flex items-center justify-between border-t border-stroke pt-2 text-sm font-bold text-text-primary">
              <span>Total a cobrar</span>
              <span class="text-lg tabular-nums">${{ cartTotal.toLocaleString('es-MX') }} MXN</span>
            </div>
          </div>

          <div>
            <p class="spectra-kpi-label mb-2">Método de pago</p>
            <div class="grid grid-cols-3 gap-2">
              <button
                type="button"
                class="flex flex-col items-center gap-1 rounded-xl border py-2.5 text-[11px] font-semibold transition"
                :class="
                  paymentMethod === 'cash'
                    ? 'border-accent bg-accent/10 text-accent'
                    : 'border-stroke bg-surface-elevated/50 text-text-muted hover:text-text-primary'
                "
                @click="paymentMethod = 'cash'"
              >
                <Banknote class="size-4" />
                Efectivo
              </button>
              <button
                type="button"
                class="flex flex-col items-center gap-1 rounded-xl border py-2.5 text-[11px] font-semibold transition"
                :class="
                  paymentMethod === 'card'
                    ? 'border-accent bg-accent/10 text-accent'
                    : 'border-stroke bg-surface-elevated/50 text-text-muted hover:text-text-primary'
                "
                @click="paymentMethod = 'card'"
              >
                <CreditCard class="size-4" />
                Tarjeta
              </button>
              <button
                type="button"
                class="flex flex-col items-center gap-1 rounded-xl border py-2.5 text-[11px] font-semibold transition"
                :class="
                  paymentMethod === 'transfer'
                    ? 'border-accent bg-accent/10 text-accent'
                    : 'border-stroke bg-surface-elevated/50 text-text-muted hover:text-text-primary'
                "
                @click="paymentMethod = 'transfer'"
              >
                <QrCode class="size-4" />
                Transfer.
              </button>
            </div>
          </div>

          <div v-if="paymentMethod === 'cash'" class="spectra-panel grid grid-cols-2 gap-3 p-3 text-xs">
            <div>
              <label class="spectra-kpi-label">Recibido</label>
              <UInput v-model.number="cashReceived" type="number" :min="0" size="sm" class="mt-1" />
            </div>
            <div>
              <label class="spectra-kpi-label">Cambio</label>
              <p class="mt-2 text-base font-bold text-emerald-500 tabular-nums">
                ${{ cashChange.toLocaleString('es-MX') }}
              </p>
            </div>
          </div>

          <UButton
            class="w-full justify-center"
            color="primary"
            size="lg"
            :loading="charging"
            :disabled="cartTotal <= 0"
            @click="checkout"
          >
            Cobrar ${{ cartTotal.toLocaleString('es-MX') }} MXN
          </UButton>
        </div>
      </aside>
    </div>

    <!-- VENTAS DEL DÍA -->
    <div v-else class="space-y-4 print:hidden">
      <div class="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div class="spectra-card p-5">
          <p class="spectra-kpi-label">Ventas del día</p>
          <p class="spectra-kpi-value mt-2 text-2xl tabular-nums">${{ salesSummary.total.toLocaleString('es-MX') }}</p>
          <p class="mt-1 text-[11px] text-text-dim tabular-nums">{{ sales.length }} tickets emitidos</p>
        </div>
        <div class="spectra-card p-5">
          <p class="spectra-kpi-label">Ticket promedio</p>
          <p class="spectra-kpi-value mt-2 text-2xl tabular-nums">${{ salesSummary.avg.toLocaleString('es-MX') }}</p>
          <p class="mt-1 text-[11px] text-text-dim">Consumo promedio por cobro</p>
        </div>
        <div class="spectra-card p-5">
          <p class="spectra-kpi-label">Efectivo / Digital</p>
          <p class="spectra-kpi-value mt-2 text-2xl tabular-nums">
            ${{ salesSummary.byMethod.cash.toLocaleString('es-MX') }}
            <span class="text-sm font-normal text-text-dim">
              / ${{ (salesSummary.byMethod.card + salesSummary.byMethod.transfer).toLocaleString('es-MX') }}
            </span>
          </p>
          <p class="mt-1 text-[11px] text-text-dim">Corte por método</p>
        </div>
        <div class="spectra-card p-5">
          <p class="spectra-kpi-label">Alertas stock bajo</p>
          <p class="spectra-kpi-value mt-2 flex items-center gap-2 text-2xl tabular-nums">
            <span class="size-2.5 rounded-full" :class="lowStockCount > 0 ? 'bg-amber-500' : 'bg-emerald-500'" />
            {{ lowStockCount }}
          </p>
          <p class="mt-1 text-[11px] text-text-dim">Productos por debajo del mínimo</p>
        </div>
      </div>

      <div class="spectra-card flex flex-wrap items-center justify-between gap-4 p-4">
        <div class="flex items-center gap-3">
          <UInput v-model="salesDate" type="date" class="w-44" />
          <UButton variant="outline" color="neutral" :loading="loading" @click="loadSales">Actualizar</UButton>
        </div>
        <div class="flex flex-wrap gap-5 text-xs tabular-nums">
          <span class="text-text-muted">Efectivo <b class="text-text-primary">${{ salesSummary.byMethod.cash.toLocaleString('es-MX') }}</b></span>
          <span class="text-text-muted">Tarjeta <b class="text-text-primary">${{ salesSummary.byMethod.card.toLocaleString('es-MX') }}</b></span>
          <span class="text-text-muted">Transfer <b class="text-text-primary">${{ salesSummary.byMethod.transfer.toLocaleString('es-MX') }}</b></span>
          <span class="text-sm font-bold text-accent">Total ${{ salesSummary.total.toLocaleString('es-MX') }}</span>
        </div>
      </div>

      <div class="spectra-card overflow-x-auto">
        <table class="w-full text-left text-sm">
          <thead class="border-b border-stroke">
            <tr>
              <th class="spectra-table-th">Folio</th>
              <th class="spectra-table-th">Artículos</th>
              <th class="spectra-table-th">Método</th>
              <th class="spectra-table-th">Total</th>
              <th class="spectra-table-th text-right">Ticket</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-stroke">
            <tr v-if="sales.length === 0">
              <td colspan="5" class="px-4 py-10 text-center text-xs text-text-dim">Sin ventas registradas en esta fecha.</td>
            </tr>
            <tr v-for="s in sales" :key="s.id" class="spectra-row">
              <td class="px-4 py-3 font-mono text-xs font-bold text-text-primary tabular-nums">{{ s.folio }}</td>
              <td class="px-4 py-3 text-xs text-text-muted">{{ s.items.map((i) => `${i.qty}x ${i.name}`).join(', ') }}</td>
              <td class="px-4 py-3 text-xs uppercase text-text-dim">{{ s.paymentMethod }}</td>
              <td class="px-4 py-3 font-semibold tabular-nums">${{ s.totalMxn.toLocaleString('es-MX') }}</td>
              <td class="px-4 py-3 text-right">
                <UButton size="xs" variant="outline" color="neutral" @click="ticketSale = s">Ver ticket</UButton>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>

    <!-- Modal confirmar vaciado de cuenta -->
    <UModal v-model:open="clearModalOpen" title="Vaciar cuenta">
      <template #body>
        <div class="space-y-4">
          <p class="text-sm text-text-muted">
            ¿Seguro que deseas vaciar los artículos de la cuenta
            <strong class="text-text-primary">
              {{ attachedBooking ? `${attachedBooking.courtName} · ${attachedBooking.time}` : 'Mostrador' }}
            </strong>?
          </p>
          <div class="flex justify-end gap-2 pt-2">
            <UButton variant="outline" color="neutral" @click="clearModalOpen = false">Cancelar</UButton>
            <UButton color="error" @click="confirmClearOrder">Vaciar cuenta</UButton>
          </div>
        </div>
      </template>
    </UModal>

    <!-- MODAL TICKET IMPRIMIBLE -->
    <UModal :open="Boolean(ticketSale)" @update:open="(v) => { if (!v) ticketSale = null }">
      <template #content>
        <div v-if="ticketSale" class="mx-auto w-full max-w-xs space-y-3 p-6 font-mono text-xs text-text-primary">
          <div class="text-center">
            <p class="text-sm font-black uppercase">Punto 30 · Pádel</p>
            <p class="text-text-dim">Ticket {{ ticketSale.folio }}</p>
            <p class="text-text-dim">{{ ticketSale.date }}</p>
          </div>
          <div class="space-y-1 border-y border-dashed border-stroke py-2">
            <div v-for="(item, idx) in ticketSale.items" :key="idx" class="flex justify-between gap-2">
              <span>{{ item.qty }}x {{ item.name }}</span>
              <span class="tabular-nums">${{ item.subtotalMxn.toLocaleString('es-MX') }}</span>
            </div>
          </div>
          <div class="space-y-1">
            <div class="flex justify-between text-sm font-bold">
              <span>TOTAL</span>
              <span class="tabular-nums">${{ ticketSale.totalMxn.toLocaleString('es-MX') }} MXN</span>
            </div>
            <div class="flex justify-between text-text-dim">
              <span>Método</span>
              <span class="uppercase">{{ ticketSale.paymentMethod }}</span>
            </div>
            <div v-if="ticketSale.paymentMethod === 'cash'" class="flex justify-between text-text-dim tabular-nums">
              <span>Recibido / Cambio</span>
              <span>${{ ticketSale.cashReceivedMxn }} / ${{ ticketSale.changeMxn }}</span>
            </div>
          </div>
          <div class="flex gap-2 pt-3 print:hidden">
            <UButton class="flex-1 justify-center" color="primary" @click="printTicket">Imprimir</UButton>
            <UButton variant="outline" color="neutral" @click="ticketSale = null">Cerrar</UButton>
          </div>
        </div>
      </template>
    </UModal>
  </div>
</template>
