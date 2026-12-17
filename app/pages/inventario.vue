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
  minStock: number;
  trackStock: boolean;
  active: boolean;
}

interface StockMovement {
  id: string;
  productId: string;
  productName: string;
  type: 'in' | 'out' | 'set';
  qtyDelta: number;
  previousStock: number;
  newStock: number;
  reason: string;
  note: string;
  staffEmail: string;
  createdAt: number;
}

const { session } = useAuth();
const canManage = computed(
  () => session.value?.role === 'ADMIN' || session.value?.role === 'MANAGER',
);

const tab = ref<'catalogo' | 'movimientos'>('catalogo');
const products = ref<Product[]>([]);
const movements = ref<StockMovement[]>([]);
const loading = ref(false);
const feedback = ref<{ type: 'ok' | 'err'; text: string } | null>(null);

const search = ref('');
const categoryFilter = ref<'todos' | 'bebidas' | 'alimentos' | 'merch' | 'renta'>('todos');
const stockFilter = ref<'todos' | 'low' | 'out' | 'inactive'>('todos');

const categories = [
  { id: 'todos' as const, label: 'Todos' },
  { id: 'bebidas' as const, label: 'Bebidas' },
  { id: 'alimentos' as const, label: 'Alimentos' },
  { id: 'merch' as const, label: 'Mercancía' },
  { id: 'renta' as const, label: 'Renta equipo' },
];

const categoryLabel: Record<string, string> = {
  bebidas: 'Bebidas',
  alimentos: 'Alimentos',
  merch: 'Mercancía',
  renta: 'Renta equipo',
};

const stockFilters = [
  { id: 'todos' as const, label: 'Todos' },
  { id: 'low' as const, label: 'Stock bajo' },
  { id: 'out' as const, label: 'Agotados' },
  { id: 'inactive' as const, label: 'Inactivos' },
];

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

async function loadMovements(): Promise<void> {
  if (!canManage.value) return;
  loading.value = true;
  try {
    movements.value = await $api<StockMovement[]>('/api/pos/movements');
  } catch {
    movements.value = [];
  } finally {
    loading.value = false;
  }
}

onMounted(async () => {
  await Promise.all([loadProducts(), loadMovements()]);
});

watch(tab, (t) => {
  if (t === 'movimientos') void loadMovements();
  else void loadProducts();
});

const kpis = computed(() => {
  const activeProducts = products.value.filter((p) => p.active);
  const inactiveCount = products.value.length - activeProducts.length;
  const lowOrOut = activeProducts.filter((p) => p.trackStock && p.stock <= p.minStock).length;
  const outCount = activeProducts.filter((p) => p.trackStock && p.stock <= 0).length;
  const costValue = activeProducts.reduce(
    (acc, p) => acc + (p.trackStock ? p.costMxn * p.stock : 0),
    0,
  );
  const retailValue = activeProducts.reduce(
    (acc, p) => acc + (p.trackStock ? p.priceMxn * p.stock : 0),
    0,
  );
  return {
    activeCount: activeProducts.length,
    inactiveCount,
    lowOrOut,
    outCount,
    costValue: Math.round(costValue),
    retailValue: Math.round(retailValue),
  };
});

const filteredProducts = computed(() => {
  const q = search.value.trim().toLowerCase();
  return products.value
    .filter((p) => (categoryFilter.value === 'todos' ? true : p.category === categoryFilter.value))
    .filter((p) => {
      if (stockFilter.value === 'low') return p.active && p.trackStock && p.stock > 0 && p.stock <= p.minStock;
      if (stockFilter.value === 'out') return p.active && p.trackStock && p.stock <= 0;
      if (stockFilter.value === 'inactive') return !p.active;
      return true;
    })
    .filter((p) => {
      if (!q) return true;
      return p.name.toLowerCase().includes(q) || p.barcode.toLowerCase().includes(q);
    });
});

function marginPercent(p: Product): number {
  if (p.priceMxn <= 0) return 0;
  return Math.round(((p.priceMxn - p.costMxn) / p.priceMxn) * 100);
}

// Modal de producto (crear/editar)
const productModalOpen = ref(false);
const editingId = ref<string | null>(null);
const savingProduct = ref(false);
const productForm = reactive({
  name: '',
  barcode: '',
  category: 'bebidas' as 'bebidas' | 'alimentos' | 'merch' | 'renta',
  priceMxn: 0,
  costMxn: 0,
  stock: 0,
  minStock: 5,
  trackStock: true,
  active: true,
});

function openNewProduct(): void {
  editingId.value = null;
  Object.assign(productForm, {
    name: '',
    barcode: '',
    category: 'bebidas',
    priceMxn: 0,
    costMxn: 0,
    stock: 0,
    minStock: 5,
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
    minStock: p.minStock ?? 5,
    trackStock: p.trackStock,
    active: p.active,
  });
  productModalOpen.value = true;
}

async function saveProduct(): Promise<void> {
  if (!productForm.name.trim() || savingProduct.value) return;
  savingProduct.value = true;
  feedback.value = null;
  try {
    if (editingId.value) {
      await $api(`/api/pos/products/${editingId.value}`, { method: 'PUT', body: productForm });
      feedback.value = { type: 'ok', text: `Producto "${productForm.name}" actualizado.` };
    } else {
      await $api('/api/pos/products', { method: 'POST', body: productForm });
      feedback.value = { type: 'ok', text: `Producto "${productForm.name}" creado.` };
    }
    productModalOpen.value = false;
    await loadProducts();
  } catch (e: unknown) {
    feedback.value = {
      type: 'err',
      text: e instanceof Error ? e.message : 'No se pudo guardar el producto',
    };
  } finally {
    savingProduct.value = false;
  }
}

const deleteTarget = ref<Product | null>(null);
const deletingProduct = ref(false);

function requestDeleteProduct(p: Product): void {
  deleteTarget.value = p;
}

async function confirmDeleteProduct(): Promise<void> {
  if (!deleteTarget.value || deletingProduct.value) return;
  deletingProduct.value = true;
  feedback.value = null;
  const target = deleteTarget.value;
  try {
    await $api(`/api/pos/products/${target.id}`, { method: 'DELETE' });
    deleteTarget.value = null;
    feedback.value = { type: 'ok', text: `Producto "${target.name}" eliminado.` };
    await loadProducts();
  } catch (e: unknown) {
    feedback.value = {
      type: 'err',
      text: e instanceof Error ? e.message : 'No se pudo eliminar el producto',
    };
  } finally {
    deletingProduct.value = false;
  }
}

// Modal de ajuste rápido de stock
const adjustModalOpen = ref(false);
const adjustTarget = ref<Product | null>(null);
const adjusting = ref(false);
const adjustForm = reactive({
  type: 'in' as 'in' | 'out' | 'set',
  qty: 1,
  reason: 'Compra / Reposición',
  note: '',
});

const reasonOptions: Record<'in' | 'out' | 'set', string[]> = {
  in: ['Compra / Reposición', 'Devolución de cliente', 'Ajuste positivo'],
  out: ['Merma / Caducado', 'Consumo interno', 'Dañado / Extravío'],
  set: ['Conteo físico', 'Corrección de inventario'],
};

function openAdjust(p: Product): void {
  adjustTarget.value = p;
  adjustForm.type = 'in';
  adjustForm.qty = 1;
  adjustForm.reason = 'Compra / Reposición';
  adjustForm.note = '';
  adjustModalOpen.value = true;
}

watch(
  () => adjustForm.type,
  (t) => {
    adjustForm.reason = reasonOptions[t][0]!;
    if (t === 'set' && adjustTarget.value) {
      adjustForm.qty = adjustTarget.value.stock;
    } else if (adjustForm.qty <= 0) {
      adjustForm.qty = 1;
    }
  },
);

const adjustPreviewStock = computed(() => {
  const current = adjustTarget.value?.stock ?? 0;
  const q = Math.max(0, Math.round(Number(adjustForm.qty) || 0));
  if (adjustForm.type === 'in') return current + q;
  if (adjustForm.type === 'out') return Math.max(0, current - q);
  return q;
});

async function submitAdjust(): Promise<void> {
  if (!adjustTarget.value || adjusting.value) return;
  adjusting.value = true;
  feedback.value = null;
  try {
    const res = await $api<{ ok: true; previousStock: number; newStock: number }>(
      `/api/pos/products/${adjustTarget.value.id}/adjust`,
      {
        method: 'POST',
        body: {
          type: adjustForm.type,
          qty: Math.round(Number(adjustForm.qty) || 0),
          reason: adjustForm.reason,
          note: adjustForm.note,
        },
      },
    );
    feedback.value = {
      type: 'ok',
      text: `${adjustTarget.value.name}: stock ${res.previousStock} → ${res.newStock}.`,
    };
    adjustModalOpen.value = false;
    await Promise.all([loadProducts(), loadMovements()]);
  } catch (e: unknown) {
    feedback.value = {
      type: 'err',
      text: e instanceof Error ? e.message : 'No se pudo ajustar el stock',
    };
  } finally {
    adjusting.value = false;
  }
}

function formatDateTime(ms: number): string {
  if (!ms) return '—';
  return new Intl.DateTimeFormat('es-MX', {
    dateStyle: 'short',
    timeStyle: 'short',
    timeZone: 'America/Mexico_City',
  }).format(new Date(ms));
}
</script>

<template>
  <div class="space-y-6">
    <!-- Encabezado -->
    <div class="flex flex-wrap items-center justify-between gap-4">
      <div>
        <h1 class="text-xl font-bold tracking-tight text-text-primary">Inventario</h1>
        <p class="text-xs text-text-muted">
          Catálogo de productos, niveles mínimos, valuación y bitácora de movimientos.
        </p>
      </div>

      <div class="flex items-center gap-3">
        <div class="spectra-tabs">
          <button
            type="button"
            class="spectra-tab"
            :class="tab === 'catalogo' ? 'spectra-tab-active' : 'spectra-tab-idle'"
            @click="tab = 'catalogo'"
          >
            Catálogo
          </button>
          <button
            type="button"
            class="spectra-tab"
            :class="tab === 'movimientos' ? 'spectra-tab-active' : 'spectra-tab-idle'"
            @click="tab = 'movimientos'"
          >
            Movimientos
          </button>
        </div>

        <UButton v-if="canManage" color="primary" @click="openNewProduct">
          + Nuevo producto
        </UButton>
      </div>
    </div>

    <!-- KPI Bento Strip -->
    <div class="grid grid-cols-2 gap-4 lg:grid-cols-4">
      <div class="spectra-card p-5">
        <p class="spectra-kpi-label">SKUs activos</p>
        <p class="spectra-kpi-value mt-2 tabular-nums">{{ kpis.activeCount }}</p>
        <p class="mt-1 text-[11px] text-text-dim tabular-nums">
          {{ kpis.inactiveCount }} inactivo{{ kpis.inactiveCount === 1 ? '' : 's' }}
        </p>
      </div>
      <div class="spectra-card p-5">
        <p class="spectra-kpi-label">Alertas de stock</p>
        <p class="spectra-kpi-value mt-2 flex items-center gap-2 tabular-nums">
          <span
            class="size-2.5 rounded-full"
            :class="kpis.outCount > 0 ? 'bg-red-500' : kpis.lowOrOut > 0 ? 'bg-amber-500' : 'bg-emerald-500'"
          />
          {{ kpis.lowOrOut }}
        </p>
        <p class="mt-1 text-[11px] text-text-dim tabular-nums">
          {{ kpis.outCount }} agotado{{ kpis.outCount === 1 ? '' : 's' }}
        </p>
      </div>
      <div class="spectra-card p-5">
        <p class="spectra-kpi-label">Valor al costo</p>
        <p class="spectra-kpi-value mt-2 tabular-nums">${{ kpis.costValue.toLocaleString('es-MX') }}</p>
        <p class="mt-1 text-[11px] text-text-dim">Capital invertido</p>
      </div>
      <div class="spectra-card p-5">
        <p class="spectra-kpi-label">Valor a precio venta</p>
        <p class="spectra-kpi-value mt-2 text-accent tabular-nums">${{ kpis.retailValue.toLocaleString('es-MX') }}</p>
        <p class="mt-1 text-[11px] text-text-dim">Potencial en piso</p>
      </div>
    </div>

    <div
      v-if="feedback"
      class="rounded-xl border px-4 py-3 text-sm"
      :class="
        feedback.type === 'ok'
          ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-500'
          : 'border-red-500/30 bg-red-500/10 text-red-500'
      "
    >
      {{ feedback.text }}
    </div>

    <!-- CATÁLOGO Y EXISTENCIAS -->
    <div v-if="tab === 'catalogo'" class="space-y-4">
      <!-- Barra de segmentación -->
      <div class="spectra-card flex flex-col gap-3 p-4">
        <div class="flex flex-wrap items-center justify-between gap-3">
          <UInput
            v-model="search"
            placeholder="Buscar por nombre o código de barras…"
            class="w-full sm:w-80"
          />

          <div class="flex flex-wrap gap-1.5">
            <button
              v-for="sf in stockFilters"
              :key="sf.id"
              type="button"
              class="rounded-lg border px-2.5 py-1 text-xs font-semibold transition"
              :class="
                stockFilter === sf.id
                  ? 'border-accent bg-accent/10 text-accent'
                  : 'border-stroke bg-surface-elevated/60 text-text-muted hover:text-text-primary'
              "
              @click="stockFilter = sf.id"
            >
              {{ sf.label }}
            </button>
          </div>
        </div>

        <div class="flex flex-wrap gap-1.5 border-t border-stroke pt-3">
          <button
            v-for="cat in categories"
            :key="cat.id"
            type="button"
            class="rounded-lg px-3 py-1.5 text-xs font-semibold transition"
            :class="
              categoryFilter === cat.id
                ? 'bg-accent text-white'
                : 'bg-surface-elevated text-text-muted hover:text-text-primary'
            "
            @click="categoryFilter = cat.id"
          >
            {{ cat.label }}
          </button>
        </div>
      </div>

      <!-- Tabla de inventario -->
      <div class="spectra-card overflow-x-auto">
        <table class="w-full text-left text-sm">
          <thead class="border-b border-stroke">
            <tr>
              <th class="spectra-table-th">Producto</th>
              <th class="spectra-table-th">Categoría</th>
              <th class="spectra-table-th">Costo / Venta</th>
              <th class="spectra-table-th">Stock / Mín.</th>
              <th class="spectra-table-th">Valor</th>
              <th class="spectra-table-th text-right">Acciones</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-stroke">
            <tr v-if="filteredProducts.length === 0">
              <td colspan="6" class="px-4 py-10 text-center text-xs text-text-dim">
                No hay productos que coincidan con los filtros seleccionados.
              </td>
            </tr>
            <tr v-for="p in filteredProducts" :key="p.id" class="spectra-row">
              <td class="px-4 py-3">
                <div class="flex items-center gap-2">
                  <span class="font-medium text-text-primary">{{ p.name }}</span>
                  <span
                    v-if="!p.active"
                    class="rounded border border-stroke bg-surface-elevated px-1.5 py-0.5 text-[10px] font-semibold uppercase text-text-dim"
                  >
                    Inactivo
                  </span>
                </div>
                <p class="mt-0.5 font-mono text-[11px] text-text-dim">{{ p.barcode || 'Sin código' }}</p>
              </td>
              <td class="px-4 py-3 text-xs text-text-muted">
                {{ categoryLabel[p.category] ?? p.category }}
              </td>
              <td class="px-4 py-3 tabular-nums">
                <div class="text-sm font-semibold text-text-primary">
                  ${{ p.priceMxn.toLocaleString('es-MX') }}
                </div>
                <div class="text-[11px] text-text-dim">
                  Costo ${{ p.costMxn.toLocaleString('es-MX') }} · {{ marginPercent(p) }}% margen
                </div>
              </td>
              <td class="px-4 py-3 text-xs tabular-nums">
                <span v-if="p.trackStock" class="inline-flex items-center gap-1.5">
                  <span
                    class="size-2 rounded-full"
                    :class="
                      p.stock <= 0
                        ? 'bg-red-500'
                        : p.stock <= p.minStock
                          ? 'bg-amber-500'
                          : 'bg-emerald-500'
                    "
                  />
                  <span class="font-semibold text-text-primary">{{ p.stock }}</span>
                  <span class="text-text-dim">/ mín. {{ p.minStock }}</span>
                </span>
                <span v-else class="text-text-dim">Sin control</span>
              </td>
              <td class="px-4 py-3 text-xs font-semibold text-text-primary tabular-nums">
                <span v-if="p.trackStock">
                  ${{ (p.priceMxn * p.stock).toLocaleString('es-MX') }}
                </span>
                <span v-else class="text-text-dim">—</span>
              </td>
              <td class="px-4 py-3 text-right">
                <div v-if="canManage" class="inline-flex gap-2">
                  <UButton
                    v-if="p.trackStock"
                    size="xs"
                    variant="outline"
                    color="primary"
                    @click="openAdjust(p)"
                  >
                    Ajustar
                  </UButton>
                  <UButton size="xs" variant="outline" color="neutral" @click="openEditProduct(p)">
                    Editar
                  </UButton>
                  <UButton size="xs" variant="outline" color="error" @click="requestDeleteProduct(p)">
                    Eliminar
                  </UButton>
                </div>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>

    <!-- MOVIMIENTOS (KARDEX) -->
    <div v-else class="space-y-4">
      <div class="flex justify-end">
        <UButton variant="outline" color="neutral" :loading="loading" @click="loadMovements">
          Actualizar movimientos
        </UButton>
      </div>
      <div class="spectra-card overflow-x-auto">
        <table class="w-full text-left text-sm">
          <thead class="border-b border-stroke">
            <tr>
              <th class="spectra-table-th">Fecha</th>
              <th class="spectra-table-th">Producto</th>
              <th class="spectra-table-th">Movimiento</th>
              <th class="spectra-table-th">Stock</th>
              <th class="spectra-table-th">Motivo</th>
              <th class="spectra-table-th">Responsable</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-stroke">
            <tr v-if="movements.length === 0">
              <td colspan="6" class="px-4 py-10 text-center text-xs text-text-dim">
                Aún no hay ajustes o entradas de inventario registradas.
              </td>
            </tr>
            <tr v-for="m in movements" :key="m.id" class="spectra-row">
              <td class="px-4 py-3 text-xs text-text-muted tabular-nums">
                {{ formatDateTime(m.createdAt) }}
              </td>
              <td class="px-4 py-3 font-medium text-text-primary">{{ m.productName }}</td>
              <td class="px-4 py-3 text-xs font-bold tabular-nums">
                <span
                  :class="
                    m.qtyDelta > 0
                      ? 'text-emerald-500'
                      : m.qtyDelta < 0
                        ? 'text-red-500'
                        : 'text-text-muted'
                  "
                >
                  {{ m.qtyDelta > 0 ? `+${m.qtyDelta}` : m.qtyDelta }}
                </span>
              </td>
              <td class="px-4 py-3 text-xs text-text-muted tabular-nums">
                {{ m.previousStock }} → <b class="text-text-primary">{{ m.newStock }}</b>
              </td>
              <td class="px-4 py-3 text-xs text-text-muted">
                <div>{{ m.reason }}</div>
                <div v-if="m.note" class="text-[11px] text-text-dim">{{ m.note }}</div>
              </td>
              <td class="px-4 py-3 text-xs text-text-dim">{{ m.staffEmail || '—' }}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>

    <!-- Modal ajuste rápido de stock -->
    <UModal v-model:open="adjustModalOpen" title="Ajustar stock">
      <template #body>
        <div v-if="adjustTarget" class="space-y-4">
          <div class="spectra-panel flex items-center justify-between p-3">
            <div>
              <p class="text-sm font-semibold text-text-primary">{{ adjustTarget.name }}</p>
              <p class="text-xs text-text-dim">Stock actual: <b class="tabular-nums">{{ adjustTarget.stock }}</b></p>
            </div>
            <div class="text-right">
              <p class="spectra-kpi-label">Nuevo stock</p>
              <p class="text-lg font-bold text-accent tabular-nums">{{ adjustPreviewStock }}</p>
            </div>
          </div>

          <div class="spectra-tabs grid w-full grid-cols-3">
            <button
              type="button"
              class="spectra-tab text-center"
              :class="adjustForm.type === 'in' ? 'spectra-tab-active' : 'spectra-tab-idle'"
              @click="adjustForm.type = 'in'"
            >
              + Entrada
            </button>
            <button
              type="button"
              class="spectra-tab text-center"
              :class="adjustForm.type === 'out' ? 'spectra-tab-active' : 'spectra-tab-idle'"
              @click="adjustForm.type = 'out'"
            >
              - Salida
            </button>
            <button
              type="button"
              class="spectra-tab text-center"
              :class="adjustForm.type === 'set' ? 'spectra-tab-active' : 'spectra-tab-idle'"
              @click="adjustForm.type = 'set'"
            >
              Conteo físico
            </button>
          </div>

          <div class="grid grid-cols-2 gap-3">
            <div>
              <label class="spectra-kpi-label">
                {{ adjustForm.type === 'set' ? 'Existencia real' : 'Cantidad' }}
              </label>
              <UInput v-model.number="adjustForm.qty" type="number" :min="adjustForm.type === 'set' ? 0 : 1" class="mt-1" />
            </div>
            <div>
              <label class="spectra-kpi-label">Motivo</label>
              <select
                v-model="adjustForm.reason"
                class="mt-1 w-full rounded-lg border border-stroke bg-surface px-3 py-2 text-sm text-text-primary"
              >
                <option v-for="r in reasonOptions[adjustForm.type]" :key="r" :value="r">{{ r }}</option>
              </select>
            </div>
          </div>

          <div>
            <label class="spectra-kpi-label">Nota (opcional)</label>
            <UInput v-model="adjustForm.note" placeholder="Ej. Factura proveedor #402" class="mt-1" />
          </div>

          <div class="flex justify-end gap-2 pt-2">
            <UButton variant="outline" color="neutral" @click="adjustModalOpen = false">Cancelar</UButton>
            <UButton color="primary" :loading="adjusting" @click="submitAdjust">Aplicar ajuste</UButton>
          </div>
        </div>
      </template>
    </UModal>

    <!-- Modal crear / editar producto -->
    <UModal v-model:open="productModalOpen" :title="editingId ? 'Editar producto' : 'Nuevo producto'">
      <template #body>
        <div class="space-y-4">
          <div class="grid grid-cols-2 gap-3">
            <div class="col-span-2">
              <label class="spectra-kpi-label">Nombre</label>
              <UInput v-model="productForm.name" placeholder="Ej. Bote de 3 pelotas" class="mt-1" />
            </div>
            <div>
              <label class="spectra-kpi-label">Categoría</label>
              <select
                v-model="productForm.category"
                class="mt-1 w-full rounded-lg border border-stroke bg-surface px-3 py-2 text-sm text-text-primary"
              >
                <option value="bebidas">Bebidas</option>
                <option value="alimentos">Alimentos</option>
                <option value="merch">Mercancía</option>
                <option value="renta">Renta equipo</option>
              </select>
            </div>
            <div>
              <label class="spectra-kpi-label">Código de barras</label>
              <UInput v-model="productForm.barcode" placeholder="750..." class="mt-1" />
            </div>
            <div>
              <label class="spectra-kpi-label">Precio venta (MXN)</label>
              <UInput v-model.number="productForm.priceMxn" type="number" :min="0" class="mt-1" />
            </div>
            <div>
              <label class="spectra-kpi-label">Costo (MXN)</label>
              <UInput v-model.number="productForm.costMxn" type="number" :min="0" class="mt-1" />
            </div>
            <div>
              <label class="spectra-kpi-label">Stock actual</label>
              <UInput v-model.number="productForm.stock" type="number" :min="0" class="mt-1" />
            </div>
            <div>
              <label class="spectra-kpi-label">Stock mínimo (alerta)</label>
              <UInput v-model.number="productForm.minStock" type="number" :min="0" class="mt-1" />
            </div>
          </div>

          <div class="flex flex-wrap gap-6 text-xs text-text-muted">
            <label class="flex items-center gap-2">
              <input v-model="productForm.trackStock" type="checkbox" />
              Controlar existencias
            </label>
            <label class="flex items-center gap-2">
              <input v-model="productForm.active" type="checkbox" />
              Activo en POS
            </label>
          </div>

          <div class="flex justify-end gap-2 pt-2">
            <UButton variant="outline" color="neutral" @click="productModalOpen = false">Cancelar</UButton>
            <UButton color="primary" :loading="savingProduct" @click="saveProduct">Guardar</UButton>
          </div>
        </div>
      </template>
    </UModal>

    <!-- Modal confirmar eliminación -->
    <UModal
      :open="Boolean(deleteTarget)"
      title="Eliminar producto"
      @update:open="(v) => { if (!v && !deletingProduct) deleteTarget = null }"
    >
      <template #body>
        <div v-if="deleteTarget" class="space-y-4">
          <p class="text-sm text-text-muted">
            ¿Seguro que deseas eliminar
            <strong class="text-text-primary">{{ deleteTarget.name }}</strong>
            del catálogo? Esta acción no se puede deshacer.
          </p>
          <div class="flex justify-end gap-2 pt-2">
            <UButton
              variant="outline"
              color="neutral"
              :disabled="deletingProduct"
              @click="deleteTarget = null"
            >
              Cancelar
            </UButton>
            <UButton
              color="error"
              :loading="deletingProduct"
              @click="confirmDeleteProduct"
            >
              Eliminar producto
            </UButton>
          </div>
        </div>
      </template>
    </UModal>
  </div>
</template>
