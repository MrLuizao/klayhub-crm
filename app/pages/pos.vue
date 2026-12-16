<script setup lang="ts">
interface Product {
  id: string;
  branchId: string;
  name: string;
  barcode: string;
  category: 'bebidas' | 'alimentos' | 'merch' | 'renta';
  priceMxn: number;
  costMxn: number;
  stock: number;
  trackStock: boolean;
  active: boolean;
}

interface CartItem {
  product: Product;
  qty: number;
}

interface AttachedBooking {
  id: string;
  folio: string;
  courtName: string;
  guestName: string;
  balanceMxn: number;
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

const { session } = useAuth();
const canManageInventory = computed(
  () => session.value?.role === 'ADMIN' || session.value?.role === 'MANAGER',
);

const tab = ref<'caja' | 'inventario' | 'ventas'>('caja');
const products = ref<Product[]>([]);
const sales = ref<SaleRecord[]>([]);
const loading = ref(false);
const feedback = ref<{ type: 'ok' | 'err'; text: string } | null>(null);

const search = ref('');
const categoryFilter = ref('todos');
const categories = [
  { id: 'todos', label: 'Todos' },
  { id: 'bebidas', label: 'Bebidas' },
  { id: 'alimentos', label: 'Alimentos' },
  { id: 'merch', label: 'Mercancía' },
  { id: 'renta', label: 'Renta equipo' },
];

const categoryLabel: Record<string, string> = {
  bebidas: 'Bebidas',
  alimentos: 'Alimentos',
  merch: 'Mercancía',
  renta: 'Renta equipo',
};

const cart = ref<CartItem[]>([]);
const attachedBooking = ref<AttachedBooking | null>(null);
const bookingSearch = ref('');
const paymentMethod = ref<'cash' | 'card' | 'transfer'>('cash');
const cashReceived = ref<number>(0);
const charging = ref(false);
const ticketSale = ref<SaleRecord | null>(null);

const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Mexico_City' }).format(new Date());
const salesDate = ref(today);

const productModalOpen = ref(false);
const editingId = ref<string | null>(null);
const productForm = reactive({
  name: '',
  barcode: '',
  category: 'bebidas' as 'bebidas' | 'alimentos' | 'merch' | 'renta',
  priceMxn: 0,
  costMxn: 0,
  stock: 0,
  trackStock: true,
  active: true,
});
const savingProduct = ref(false);

async function loadProducts(): Promise<void> {
  loading.value = true;
  try {
    products.value = await $api<Product[]>('/api/pos/products');
  } catch {
    products.value = [];
  } finally {
    loading.value = false;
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
  await Promise.all([loadProducts(), loadSales()]);
});
watch(tab, (t) => {
  if (t === 'ventas') void loadSales();
  else void loadProducts();
});
watch(salesDate, loadSales);

const filteredProducts = computed(() => {
  const q = search.value.trim().toLowerCase();
  return products.value
    .filter((p) => (tab.value === 'caja' ? p.active : true))
    .filter((p) => (categoryFilter.value === 'todos' ? true : p.category === categoryFilter.value))
    .filter((p) => {
      if (!q) return true;
      return p.name.toLowerCase().includes(q) || p.barcode.toLowerCase().includes(q);
    });
});

function addToCart(p: Product): void {
  if (p.trackStock && p.stock <= 0) {
    feedback.value = { type: 'err', text: `Sin stock disponible para ${p.name}` };
    return;
  }
  const existing = cart.value.find((c) => c.product.id === p.id);
  if (existing) {
    if (p.trackStock && existing.qty + 1 > p.stock) {
      feedback.value = { type: 'err', text: `Stock máximo alcanzado (${p.stock})` };
      return;
    }
    existing.qty += 1;
  } else {
    cart.value.push({ product: p, qty: 1 });
  }
}

function onBarcodeEnter(): void {
  const q = search.value.trim().toLowerCase();
  if (!q) return;
  const exact = products.value.find((p) => p.active && p.barcode.toLowerCase() === q);
  if (exact) {
    addToCart(exact);
    search.value = '';
  } else if (filteredProducts.value.length === 1) {
    addToCart(filteredProducts.value[0]!);
    search.value = '';
  }
}

function changeQty(productId: string, delta: number): void {
  const idx = cart.value.findIndex((c) => c.product.id === productId);
  if (idx === -1) return;
  const item = cart.value[idx]!;
  const next = item.qty + delta;
  if (next <= 0) {
    cart.value.splice(idx, 1);
  } else if (!item.product.trackStock || next <= item.product.stock) {
    item.qty = next;
  }
}

async function attachBookingBalance(): Promise<void> {
  const q = bookingSearch.value.trim();
  if (!q) return;
  feedback.value = null;
  try {
    const rows = await $api<Array<AttachedBooking & { status: string }>>('/api/bookings', {
      query: { q },
    });
    const match = rows.find((r) => r.status === 'confirmed' && r.balanceMxn > 0);
    if (!match) {
      feedback.value = { type: 'err', text: 'No se encontró una reserva confirmada con saldo pendiente.' };
      return;
    }
    attachedBooking.value = match;
    bookingSearch.value = '';
  } catch {
    feedback.value = { type: 'err', text: 'Error al buscar la reserva' };
  }
}

const cartTotal = computed(() => {
  const prodSum = cart.value.reduce((acc, c) => acc + c.product.priceMxn * c.qty, 0);
  const bal = attachedBooking.value?.balanceMxn ?? 0;
  return Math.round((prodSum + bal) * 100) / 100;
});

watch(cartTotal, (val) => {
  if (cashReceived.value < val) cashReceived.value = val;
});

const cashChange = computed(() =>
  paymentMethod.value === 'cash'
    ? Math.max(0, Math.round((cashReceived.value - cartTotal.value) * 100) / 100)
    : 0,
);

async function checkout(): Promise<void> {
  if (charging.value || (cart.value.length === 0 && !attachedBooking.value)) return;
  charging.value = true;
  feedback.value = null;
  try {
    const res = await $api<{ ok: true; sale: SaleRecord }>('/api/pos/sales', {
      method: 'POST',
      body: {
        items: cart.value.map((c) => ({ productId: c.product.id, qty: c.qty })),
        bookingId: attachedBooking.value?.id || undefined,
        paymentMethod: paymentMethod.value,
        cashReceivedMxn: paymentMethod.value === 'cash' ? cashReceived.value : undefined,
      },
    });
    ticketSale.value = res.sale;
    cart.value = [];
    attachedBooking.value = null;
    cashReceived.value = 0;
    feedback.value = { type: 'ok', text: `Venta ${res.sale.folio} registrada por $${res.sale.totalMxn.toLocaleString('es-MX')} MXN.` };
    await Promise.all([loadProducts(), loadSales()]);
  } catch (e: unknown) {
    feedback.value = {
      type: 'err',
      text: e instanceof Error ? e.message : 'No se pudo completar la venta',
    };
  } finally {
    charging.value = false;
  }
}

function openNewProduct(): void {
  editingId.value = null;
  Object.assign(productForm, {
    name: '',
    barcode: '',
    category: 'bebidas',
    priceMxn: 0,
    costMxn: 0,
    stock: 0,
    trackStock: true,
    active: true,
  });
  productModalOpen.value = true;
}

function openEditProduct(p: Product): void {
  editingId.value = p.id;
  Object.assign(productForm, {
    name: p.name,
    barcode: p.barcode,
    category: p.category,
    priceMxn: p.priceMxn,
    costMxn: p.costMxn,
    stock: p.stock,
    trackStock: p.trackStock,
    active: p.active,
  });
  productModalOpen.value = true;
}

async function saveProduct(): Promise<void> {
  if (!productForm.name.trim() || savingProduct.value) return;
  savingProduct.value = true;
  try {
    if (editingId.value) {
      await $api(`/api/pos/products/${editingId.value}`, { method: 'PUT', body: productForm });
    } else {
      await $api('/api/pos/products', { method: 'POST', body: productForm });
    }
    productModalOpen.value = false;
    await loadProducts();
  } finally {
    savingProduct.value = false;
  }
}

async function deleteProduct(p: Product): Promise<void> {
  await $api(`/api/pos/products/${p.id}`, { method: 'DELETE' });
  await loadProducts();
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
  () => products.value.filter((p) => p.active && p.trackStock && p.stock <= 5).length,
);

function printTicket(): void {
  if (import.meta.client) window.print();
}
</script>

<template>
  <div class="space-y-6">
    <!-- Header + Segmented Tabs -->
    <div class="flex flex-wrap items-center justify-between gap-4 print:hidden">
      <div>
        <h1 class="text-xl font-bold tracking-tight text-text-primary">Punto de Venta</h1>
        <p class="text-xs text-text-muted">
          Barra, mercancía, renta de equipo y liquidación de saldo de canchas.
        </p>
      </div>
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
          v-if="canManageInventory"
          type="button"
          class="spectra-tab"
          :class="tab === 'inventario' ? 'spectra-tab-active' : 'spectra-tab-idle'"
          @click="tab = 'inventario'"
        >
          Inventario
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
    </div>

    <!-- Bento KPI Strip -->
    <div class="grid gap-4 sm:grid-cols-2 xl:grid-cols-4 print:hidden">
      <div class="spectra-card p-5">
        <p class="spectra-kpi-label">Ventas del día</p>
        <p class="spectra-kpi-value mt-2 text-2xl">${{ salesSummary.total.toLocaleString('es-MX') }}</p>
        <p class="mt-1 text-[11px] text-text-dim tabular-nums">{{ sales.length }} tickets emitidos</p>
      </div>
      <div class="spectra-card p-5">
        <p class="spectra-kpi-label">Ticket promedio</p>
        <p class="spectra-kpi-value mt-2 text-2xl">${{ salesSummary.avg.toLocaleString('es-MX') }}</p>
        <p class="mt-1 text-[11px] text-text-dim">Consumo promedio por cobro</p>
      </div>
      <div class="spectra-card p-5">
        <p class="spectra-kpi-label">Efectivo / Digital</p>
        <p class="spectra-kpi-value mt-2 text-2xl">
          ${{ salesSummary.byMethod.cash.toLocaleString('es-MX') }}
          <span class="text-sm font-normal text-text-dim">
            / ${{ (salesSummary.byMethod.card + salesSummary.byMethod.transfer).toLocaleString('es-MX') }}
          </span>
        </p>
        <p class="mt-1 text-[11px] text-text-dim">Corte en tiempo real</p>
      </div>
      <div class="spectra-card p-5">
        <p class="spectra-kpi-label">Catálogo activo</p>
        <p class="spectra-kpi-value mt-2 text-2xl">{{ products.filter((p) => p.active).length }}</p>
        <p class="mt-1 text-[11px]" :class="lowStockCount > 0 ? 'text-amber-500 font-medium' : 'text-text-dim'">
          {{ lowStockCount > 0 ? `${lowStockCount} con stock bajo` : 'Inventario saludable' }}
        </p>
      </div>
    </div>

    <div
      v-if="feedback"
      class="spectra-panel px-4 py-3 text-xs font-medium print:hidden"
      :class="feedback.type === 'ok' ? 'border-emerald-500/40 text-emerald-500' : 'border-red-500/40 text-red-500'"
    >
      {{ feedback.text }}
    </div>

    <!-- CAJA -->
    <div v-if="tab === 'caja'" class="grid gap-6 lg:grid-cols-[1fr_370px] print:hidden">
      <div class="space-y-4">
        <div class="spectra-card flex flex-wrap items-center gap-3 p-3.5">
          <UInput
            v-model="search"
            placeholder="Buscar producto o escanear código de barras (Enter)…"
            class="min-w-[220px] flex-1"
            @keyup.enter="onBarcodeEnter"
          />
          <div class="flex flex-wrap gap-1">
            <button
              v-for="cat in categories"
              :key="cat.id"
              type="button"
              class="rounded-lg px-3 py-1.5 text-xs font-semibold transition"
              :class="categoryFilter === cat.id ? 'bg-accent text-white' : 'text-text-muted hover:bg-surface-elevated hover:text-text-primary'"
              @click="categoryFilter = cat.id"
            >
              {{ cat.label }}
            </button>
          </div>
        </div>

        <div v-if="filteredProducts.length === 0" class="spectra-card p-12 text-center text-sm text-text-muted">
          No hay productos activos en esta categoría.
          <span v-if="canManageInventory"> Agrega productos desde <b>Inventario</b>.</span>
        </div>

        <div v-else class="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          <button
            v-for="p in filteredProducts"
            :key="p.id"
            type="button"
            class="spectra-card group flex flex-col justify-between p-4 text-left transition hover:border-accent"
            :class="p.trackStock && p.stock <= 0 ? 'opacity-50' : ''"
            @click="addToCart(p)"
          >
            <div>
              <div class="flex items-center justify-between gap-2">
                <span class="spectra-kpi-label">{{ categoryLabel[p.category] ?? p.category }}</span>
                <span v-if="p.trackStock" class="inline-flex items-center gap-1.5 text-[11px] text-text-dim tabular-nums">
                  <span
                    class="size-1.5 rounded-full"
                    :class="p.stock <= 0 ? 'bg-red-500' : p.stock <= 5 ? 'bg-amber-500' : 'bg-emerald-500'"
                  />
                  {{ p.stock }}
                </span>
              </div>
              <p class="mt-2 text-sm font-semibold text-text-primary group-hover:text-accent">{{ p.name }}</p>
            </div>
            <p class="mt-4 text-lg font-bold tracking-tight text-text-primary tabular-nums">
              ${{ p.priceMxn.toLocaleString('es-MX') }}
            </p>
          </button>
        </div>
      </div>

      <!-- CARRITO -->
      <aside class="spectra-card space-y-4 p-5 self-start lg:sticky lg:top-22">
        <div class="flex items-center justify-between border-b border-stroke pb-3">
          <h2 class="text-sm font-bold uppercase tracking-wider text-text-primary">Ticket actual</h2>
          <span class="text-xs text-text-dim tabular-nums">{{ cart.reduce((a, c) => a + c.qty, 0) }} art.</span>
        </div>

        <div class="flex gap-2">
          <UInput
            v-model="bookingSearch"
            placeholder="Folio reserva (ej. P30-...)…"
            size="sm"
            class="flex-1"
            @keyup.enter="attachBookingBalance"
          />
          <UButton size="sm" variant="outline" color="neutral" @click="attachBookingBalance">
            + Saldo
          </UButton>
        </div>

        <div v-if="attachedBooking" class="spectra-panel flex items-center justify-between px-3 py-2.5 text-xs">
          <div>
            <p class="font-semibold text-text-primary">Saldo {{ attachedBooking.folio }}</p>
            <p class="text-text-dim">{{ attachedBooking.courtName }} · {{ attachedBooking.guestName }}</p>
          </div>
          <div class="flex items-center gap-2">
            <b class="tabular-nums">${{ attachedBooking.balanceMxn.toLocaleString('es-MX') }}</b>
            <button type="button" class="text-red-500 hover:underline" @click="attachedBooking = null">Quitar</button>
          </div>
        </div>

        <div v-if="cart.length === 0 && !attachedBooking" class="py-8 text-center text-xs text-text-dim">
          Selecciona productos o escanea un código de barras.
        </div>

        <ul v-else class="divide-y divide-stroke">
          <li v-for="item in cart" :key="item.product.id" class="flex items-center justify-between gap-2 py-2.5 text-xs">
            <div class="min-w-0 flex-1">
              <p class="truncate font-semibold text-text-primary">{{ item.product.name }}</p>
              <p class="text-text-dim tabular-nums">${{ item.product.priceMxn.toLocaleString('es-MX') }} c/u</p>
            </div>
            <div class="flex items-center gap-1">
              <button
                type="button"
                class="grid size-6 place-items-center rounded-md border border-stroke text-text-muted hover:bg-surface-elevated"
                @click="changeQty(item.product.id, -1)"
              >-</button>
              <span class="w-6 text-center font-bold tabular-nums">{{ item.qty }}</span>
              <button
                type="button"
                class="grid size-6 place-items-center rounded-md border border-stroke text-text-muted hover:bg-surface-elevated"
                @click="changeQty(item.product.id, 1)"
              >+</button>
            </div>
            <span class="w-16 text-right font-semibold tabular-nums">
              ${{ (item.product.priceMxn * item.qty).toLocaleString('es-MX') }}
            </span>
          </li>
        </ul>

        <div class="space-y-3 border-t border-stroke pt-4">
          <div class="spectra-tabs grid w-full grid-cols-3">
            <button
              type="button"
              class="spectra-tab text-center"
              :class="paymentMethod === 'cash' ? 'spectra-tab-active' : 'spectra-tab-idle'"
              @click="paymentMethod = 'cash'"
            >
              Efectivo
            </button>
            <button
              type="button"
              class="spectra-tab text-center"
              :class="paymentMethod === 'card' ? 'spectra-tab-active' : 'spectra-tab-idle'"
              @click="paymentMethod = 'card'"
            >
              Tarjeta
            </button>
            <button
              type="button"
              class="spectra-tab text-center"
              :class="paymentMethod === 'transfer' ? 'spectra-tab-active' : 'spectra-tab-idle'"
              @click="paymentMethod = 'transfer'"
            >
              Transfer.
            </button>
          </div>

          <div v-if="paymentMethod === 'cash'" class="spectra-panel grid grid-cols-2 gap-3 p-3 text-xs">
            <div>
              <label class="spectra-kpi-label">Recibido</label>
              <UInput v-model.number="cashReceived" type="number" :min="0" size="sm" class="mt-1" />
            </div>
            <div>
              <label class="spectra-kpi-label">Cambio</label>
              <p class="mt-2 text-base font-bold text-emerald-500 tabular-nums">${{ cashChange.toLocaleString('es-MX') }}</p>
            </div>
          </div>

          <div class="flex items-center justify-between pt-1">
            <span class="text-sm font-semibold text-text-muted">Total</span>
            <span class="text-xl font-bold tracking-tight text-text-primary tabular-nums">${{ cartTotal.toLocaleString('es-MX') }} MXN</span>
          </div>

          <UButton
            class="w-full justify-center"
            color="primary"
            size="lg"
            :loading="charging"
            :disabled="cartTotal <= 0"
            @click="checkout"
          >
            Cobrar ${{ cartTotal.toLocaleString('es-MX') }}
          </UButton>
        </div>
      </aside>
    </div>

    <!-- INVENTARIO -->
    <div v-else-if="tab === 'inventario'" class="space-y-4 print:hidden">
      <div class="flex justify-end">
        <UButton color="primary" @click="openNewProduct">+ Nuevo producto</UButton>
      </div>
      <div class="spectra-card overflow-x-auto">
        <table class="w-full text-left text-sm">
          <thead class="border-b border-stroke">
            <tr>
              <th class="spectra-table-th">Producto</th>
              <th class="spectra-table-th">Categoría</th>
              <th class="spectra-table-th">Código</th>
              <th class="spectra-table-th">Precio</th>
              <th class="spectra-table-th">Stock</th>
              <th class="spectra-table-th text-right">Acciones</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-stroke">
            <tr v-for="p in products" :key="p.id" class="spectra-row">
              <td class="px-4 py-3 font-medium text-text-primary">{{ p.name }}</td>
              <td class="px-4 py-3 text-xs text-text-muted">{{ categoryLabel[p.category] ?? p.category }}</td>
              <td class="px-4 py-3 font-mono text-xs text-text-dim">{{ p.barcode || '—' }}</td>
              <td class="px-4 py-3 font-semibold tabular-nums">${{ p.priceMxn.toLocaleString('es-MX') }}</td>
              <td class="px-4 py-3 text-xs tabular-nums">
                <span v-if="p.trackStock" class="inline-flex items-center gap-1.5">
                  <span class="size-1.5 rounded-full" :class="p.stock <= 0 ? 'bg-red-500' : p.stock <= 5 ? 'bg-amber-500' : 'bg-emerald-500'" />
                  {{ p.stock }}
                </span>
                <span v-else class="text-text-dim">Sin control</span>
              </td>
              <td class="px-4 py-3 text-right">
                <div class="inline-flex gap-2">
                  <UButton size="xs" variant="outline" color="neutral" @click="openEditProduct(p)">Editar</UButton>
                  <UButton size="xs" variant="outline" color="error" @click="deleteProduct(p)">Eliminar</UButton>
                </div>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>

    <!-- VENTAS DEL DÍA -->
    <div v-else class="space-y-4 print:hidden">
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

    <!-- MODAL PRODUCTO -->
    <UModal :open="productModalOpen" @update:open="(v) => { productModalOpen = v }">
      <template #content>
        <form class="space-y-4 p-6" @submit.prevent="saveProduct">
          <h3 class="text-base font-bold text-text-primary">{{ editingId ? 'Editar producto' : 'Nuevo producto' }}</h3>
          <div class="grid gap-3 sm:grid-cols-2">
            <div class="sm:col-span-2">
              <label class="spectra-kpi-label">Nombre *</label>
              <UInput v-model="productForm.name" class="mt-1 w-full" required />
            </div>
            <div>
              <label class="spectra-kpi-label">Categoría</label>
              <select v-model="productForm.category" class="mt-1 h-9 w-full rounded-lg border border-stroke bg-base px-3 text-sm text-text-primary">
                <option value="bebidas">Bebidas</option>
                <option value="alimentos">Alimentos</option>
                <option value="merch">Mercancía</option>
                <option value="renta">Renta equipo</option>
              </select>
            </div>
            <div>
              <label class="spectra-kpi-label">Código de barras</label>
              <UInput v-model="productForm.barcode" class="mt-1 w-full" />
            </div>
            <div>
              <label class="spectra-kpi-label">Precio venta (MXN) *</label>
              <UInput v-model.number="productForm.priceMxn" type="number" step="0.01" class="mt-1 w-full" required />
            </div>
            <div>
              <label class="spectra-kpi-label">Costo (MXN)</label>
              <UInput v-model.number="productForm.costMxn" type="number" step="0.01" class="mt-1 w-full" />
            </div>
            <div>
              <label class="spectra-kpi-label">Stock</label>
              <UInput v-model.number="productForm.stock" type="number" class="mt-1 w-full" />
            </div>
            <label class="flex items-center gap-2 pt-5 text-xs text-text-muted">
              <input v-model="productForm.trackStock" type="checkbox" />
              Controlar inventario
            </label>
          </div>
          <div class="flex justify-end gap-2 pt-2">
            <UButton variant="outline" color="neutral" @click="productModalOpen = false">Cancelar</UButton>
            <UButton type="submit" color="primary" :loading="savingProduct">Guardar</UButton>
          </div>
        </form>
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
