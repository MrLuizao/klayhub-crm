<script setup lang="ts">
import {
  Check,
  Clapperboard,
  Copy,
  Film,
  Radio,
  Settings2,
  Sparkles,
  Video,
} from '@lucide/vue';

interface CameraItem {
  id: string;
  name: string;
  courtId: string | null;
  branchId: string;
  streamUrl: string;
  streamType: 'demo' | 'iframe' | 'hls' | 'mjpeg' | 'mp4';
  clipEndpoint: string;
  active: boolean;
}

interface ClipItem {
  id: string;
  cameraId: string;
  cameraName: string;
  courtId: string | null;
  branchId: string;
  durationSec: number;
  status: string;
  clipUrl: string;
  createdAt: number;
}

const { session } = useAuth();
const canEdit = computed(
  () => session.value?.role === 'ADMIN' || session.value?.role === 'MANAGER',
);

const cameras = ref<CameraItem[]>([]);
const clips = ref<ClipItem[]>([]);
const loading = ref(true);
const clippingId = ref<string | null>(null);
const copiedClipId = ref<string | null>(null);
const feedback = ref<{ type: 'ok' | 'err'; text: string } | null>(null);

const nowLabel = ref('');
let clockTimer: ReturnType<typeof setInterval> | null = null;

function updateClock(): void {
  nowLabel.value = new Intl.DateTimeFormat('es-MX', {
    timeZone: 'America/Mexico_City',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).format(new Date());
}

const configOpen = ref(false);
const savingConfig = ref(false);
const editCam = ref<CameraItem>({
  id: '',
  name: '',
  courtId: null,
  branchId: 'metepec',
  streamUrl: '',
  streamType: 'demo',
  clipEndpoint: '',
  active: true,
});

const liveStreamsCount = computed(
  () => cameras.value.filter((c) => c.streamType !== 'demo' && c.streamUrl).length,
);

async function loadData(): Promise<void> {
  if (!session.value) return;
  loading.value = true;
  try {
    const [camRows, clipRows] = await Promise.all([
      $api<CameraItem[]>('/api/cameras'),
      $api<ClipItem[]>('/api/cameras/clips').catch(() => []),
    ]);
    cameras.value = camRows;
    clips.value = clipRows;
  } catch (e: unknown) {
    feedback.value = {
      type: 'err',
      text: e instanceof Error ? e.message : 'No se pudieron cargar las cámaras',
    };
  } finally {
    loading.value = false;
  }
}

function openConfig(cam: CameraItem): void {
  editCam.value = { ...cam };
  configOpen.value = true;
}

async function saveConfig(): Promise<void> {
  savingConfig.value = true;
  feedback.value = null;
  try {
    await $api('/api/cameras', {
      method: 'PUT',
      body: editCam.value,
    });
    configOpen.value = false;
    feedback.value = {
      type: 'ok',
      text: `Cámara "${editCam.value.name}" actualizada.`,
    };
    await loadData();
  } catch (e: unknown) {
    feedback.value = {
      type: 'err',
      text: e instanceof Error ? e.message : 'No se pudo guardar la configuración',
    };
  } finally {
    savingConfig.value = false;
  }
}

async function captureClip(cam: CameraItem): Promise<void> {
  if (clippingId.value) return;
  clippingId.value = cam.id;
  feedback.value = null;
  try {
    const res = await $api<{ id: string; status: string; durationSec: number }>(
      '/api/cameras/clip',
      {
        method: 'POST',
        body: {
          cameraId: cam.id,
          cameraName: cam.name,
          courtId: cam.courtId,
          branchId: cam.branchId,
          durationSec: 30,
        },
      },
    );
    feedback.value = {
      type: 'ok',
      text: `Clip de ${res.durationSec}s guardado para ${cam.name} (ID: ${res.id.slice(0, 8)}).`,
    };
    clips.value = await $api<ClipItem[]>('/api/cameras/clips').catch(() => clips.value);
  } catch (e: unknown) {
    feedback.value = {
      type: 'err',
      text: e instanceof Error ? e.message : 'No se pudo generar el clip',
    };
  } finally {
    clippingId.value = null;
  }
}

async function copyClipRef(clip: ClipItem): Promise<void> {
  const value = clip.clipUrl || `klayhub://clip/${clip.id}`;
  await navigator.clipboard.writeText(value);
  copiedClipId.value = clip.id;
  setTimeout(() => {
    if (copiedClipId.value === clip.id) copiedClipId.value = null;
  }, 1800);
}

function formatClipTime(ms: number): string {
  return new Intl.DateTimeFormat('es-MX', {
    timeZone: 'America/Mexico_City',
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(ms));
}

onMounted(() => {
  updateClock();
  clockTimer = setInterval(updateClock, 1000);
  void loadData();
});

onBeforeUnmount(() => {
  if (clockTimer) clearInterval(clockTimer);
});

watch(session, () => {
  void loadData();
});
</script>

<template>
  <div class="space-y-6">
    <!-- KPI strip Spectra -->
    <section class="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
      <div class="spectra-card p-5">
        <div class="flex items-start justify-between">
          <div>
            <p class="spectra-kpi-label">Cámaras activas</p>
            <p class="spectra-kpi-value mt-2 text-2xl">{{ cameras.length }}</p>
          </div>
          <div class="rounded-xl border border-stroke bg-surface-elevated p-2 text-text-muted">
            <Video class="h-4 w-4" />
          </div>
        </div>
        <p class="mt-3 text-[11px] font-medium text-text-dim">
          Canchas y acceso principal
        </p>
      </div>

      <div class="spectra-card p-5">
        <div class="flex items-start justify-between">
          <div>
            <p class="spectra-kpi-label">Streams conectados</p>
            <p class="spectra-kpi-value mt-2 text-2xl">
              {{ liveStreamsCount }}
              <span class="text-xs font-semibold text-text-dim">/ {{ cameras.length }}</span>
            </p>
          </div>
          <div class="rounded-xl border border-stroke bg-surface-elevated p-2 text-emerald-500">
            <Radio class="h-4 w-4" />
          </div>
        </div>
        <p class="mt-3 text-[11px] font-medium text-text-dim">
          {{ liveStreamsCount > 0 ? 'go2rtc / HLS activo' : 'Listo para enlazar RTSP' }}
        </p>
      </div>

      <div class="spectra-card p-5">
        <div class="flex items-start justify-between">
          <div>
            <p class="spectra-kpi-label">Clips de jugada</p>
            <p class="spectra-kpi-value mt-2 text-2xl">{{ clips.length }}</p>
          </div>
          <div class="rounded-xl border border-stroke bg-surface-elevated p-2 text-accent">
            <Clapperboard class="h-4 w-4" />
          </div>
        </div>
        <p class="mt-3 text-[11px] font-medium text-text-dim">
          Módulo extra de 30s por jugada
        </p>
      </div>

      <div class="spectra-card p-5">
        <div class="flex items-start justify-between">
          <div>
            <p class="spectra-kpi-label">Puente de video</p>
            <p class="mt-2 text-base font-bold text-text-primary">
              go2rtc + Tunnel
            </p>
          </div>
          <div class="rounded-xl border border-stroke bg-surface-elevated p-2 text-amber-500">
            <Sparkles class="h-4 w-4" />
          </div>
        </div>
        <p class="mt-3 text-[11px] font-medium text-text-dim">
          Sin abrir puertos en el club
        </p>
      </div>
    </section>

    <div
      v-if="feedback"
      class="rounded-xl border px-4 py-3 text-xs font-semibold"
      :class="
        feedback.type === 'ok'
          ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-500'
          : 'border-red-500/30 bg-red-500/10 text-red-500'
      "
    >
      {{ feedback.text }}
    </div>

    <!-- Cuadrícula de cámaras -->
    <section>
      <div class="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <p class="spectra-kpi-label">Monitoreo en vivo</p>
          <h2 class="mt-0.5 text-base font-bold text-text-primary">
            Cámaras del club
          </h2>
        </div>
        <span class="text-[11px] font-medium text-text-dim">
          Configura la URL WebRTC/HLS de cada cámara cuando conectes el NVR del club
        </span>
      </div>

      <div v-if="loading" class="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div
          v-for="i in 4"
          :key="i"
          class="spectra-card h-72 animate-pulse p-5"
        />
      </div>

      <div v-else class="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <article
          v-for="(cam, idx) in cameras"
          :key="cam.id"
          class="spectra-card overflow-hidden"
        >
          <div class="flex items-center justify-between border-b border-stroke px-4 py-3">
            <div class="flex items-center gap-2.5">
              <span
                class="h-2 w-2 rounded-full"
                :class="
                  cam.streamType !== 'demo' && cam.streamUrl
                    ? 'animate-pulse bg-emerald-500'
                    : 'bg-amber-500'
                "
              />
              <div>
                <h3 class="text-sm font-bold text-text-primary">
                  {{ cam.name }}
                </h3>
                <p class="text-[10px] font-semibold uppercase tracking-wider text-text-dim">
                  {{
                    cam.streamType !== 'demo' && cam.streamUrl
                      ? `${cam.streamType.toUpperCase()} · En vivo`
                      : 'Modo Demo · Listo para RTSP'
                  }}
                </p>
              </div>
            </div>

            <button
              v-if="canEdit"
              type="button"
              class="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-stroke bg-surface-elevated px-2.5 py-1.5 text-[11px] font-bold text-text-muted transition hover:border-accent hover:text-text-primary"
              @click="openConfig(cam)"
            >
              <Settings2 class="h-3.5 w-3.5" />
              Configurar
            </button>
          </div>

          <!-- Viewport de video -->
          <div class="relative aspect-video w-full overflow-hidden bg-[#060919]">
            <iframe
              v-if="cam.streamType === 'iframe' && cam.streamUrl"
              :src="cam.streamUrl"
              class="h-full w-full border-0"
              allow="autoplay; fullscreen"
            />
            <img
              v-else-if="cam.streamType === 'mjpeg' && cam.streamUrl"
              :src="cam.streamUrl"
              :alt="cam.name"
              class="h-full w-full object-cover"
            />
            <video
              v-else-if="cam.streamType === 'hls' && cam.streamUrl"
              :src="cam.streamUrl"
              autoplay
              muted
              playsinline
              controls
              class="h-full w-full object-cover"
            />
            <template v-else>
              <video
                :src="cam.streamUrl || `/demo-cams/cam-${(idx % 4) + 1}.mp4`"
                autoplay
                loop
                muted
                playsinline
                class="h-full w-full object-cover opacity-90"
              />
              <div class="pointer-events-none absolute inset-0 flex flex-col justify-between p-3 text-white">
                <div class="flex items-center justify-between text-[10px] font-mono">
                  <span class="inline-flex items-center gap-1.5 rounded-md bg-black/60 px-2 py-1 text-emerald-400">
                    <span class="h-1.5 w-1.5 animate-pulse rounded-full bg-red-500" />
                    REC · CAM-0{{ idx + 1 }}
                  </span>
                  <span class="rounded-md bg-black/60 px-2 py-1 text-white/85 tabular-nums">
                    {{ nowLabel }}
                  </span>
                </div>

                <div class="flex items-center justify-between text-[10px] font-mono text-white/75">
                  <span class="rounded-md bg-black/55 px-2 py-0.5">
                    1080p · Stream de muestra
                  </span>
                  <span class="rounded-md bg-black/55 px-2 py-0.5">
                    Buffer 30s activo
                  </span>
                </div>
              </div>
            </template>
          </div>

          <!-- Barra de acciones del extra (Clip 30s) -->
          <div class="flex items-center justify-between gap-3 border-t border-stroke px-4 py-3">
            <span class="text-[11px] text-text-dim">
              Extra comercializable: descarga de mejores jugadas
            </span>
            <button
              type="button"
              :disabled="clippingId === cam.id"
              class="inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-xl bg-accent px-3.5 py-2 text-xs font-bold text-white transition hover:opacity-90 disabled:opacity-50"
              @click="captureClip(cam)"
            >
              <Clapperboard class="h-3.5 w-3.5" />
              {{ clippingId === cam.id ? 'Guardando…' : 'Guardar clip (30s)' }}
            </button>
          </div>
        </article>
      </div>
    </section>

    <!-- Clips recientes -->
    <section class="spectra-card overflow-hidden">
      <div class="flex items-center justify-between border-b border-stroke px-5 py-3.5">
        <div>
          <p class="spectra-kpi-label">Módulo de jugadas</p>
          <h2 class="mt-0.5 text-base font-bold text-text-primary">
            Clips de 30s generados
          </h2>
        </div>
        <span class="rounded-full border border-stroke bg-surface-elevated px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-text-dim">
          Últimos 15
        </span>
      </div>

      <div v-if="clips.length === 0" class="px-5 py-8 text-center text-xs text-text-dim">
        Aún no hay clips guardados. Presiona "Guardar clip (30s)" en cualquier cámara para probar el flujo.
      </div>
      <div v-else class="divide-y divide-stroke">
        <div
          v-for="clip in clips"
          :key="clip.id"
          class="flex items-center justify-between gap-3 px-5 py-3 text-xs"
        >
          <div class="flex min-w-0 items-center gap-3">
            <div class="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-stroke bg-surface-elevated text-accent">
              <Film class="h-4 w-4" />
            </div>
            <div class="min-w-0">
              <p class="truncate font-bold text-text-primary">
                {{ clip.cameraName }} · {{ clip.durationSec }}s
              </p>
              <p class="text-[11px] text-text-dim">
                {{ formatClipTime(clip.createdAt) }} · ID {{ clip.id.slice(0, 8) }}
              </p>
            </div>
          </div>

          <div class="flex items-center gap-2">
            <span
              class="rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase"
              :class="
                clip.status === 'ready'
                  ? 'bg-emerald-500/15 text-emerald-500'
                  : 'bg-amber-500/15 text-amber-500'
              "
            >
              {{ clip.status === 'ready' ? 'Listo' : clip.status === 'queued' ? 'Procesando' : 'Demo' }}
            </span>
            <button
              type="button"
              class="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-stroke bg-surface-elevated px-2.5 py-1.5 text-[11px] font-bold text-text-primary transition hover:border-accent"
              @click="copyClipRef(clip)"
            >
              <Check v-if="copiedClipId === clip.id" class="h-3.5 w-3.5 text-emerald-500" />
              <Copy v-else class="h-3.5 w-3.5" />
              {{ copiedClipId === clip.id ? 'Copiado' : 'Copiar liga' }}
            </button>
          </div>
        </div>
      </div>
    </section>

    <!-- Modal de configuración de cámara -->
    <UModal v-model:open="configOpen">
      <template #content>
        <div class="space-y-4 bg-surface p-6">
          <div>
            <p class="spectra-kpi-label">Integración de hardware</p>
            <h3 class="mt-0.5 text-base font-bold text-text-primary">
              Configurar {{ editCam.name }}
            </h3>
          </div>

          <div class="space-y-3">
            <div>
              <label class="block text-xs font-semibold text-text-muted">
                Nombre visible
              </label>
              <input
                v-model="editCam.name"
                type="text"
                class="mt-1 w-full rounded-xl border border-stroke bg-base px-3 py-2 text-sm text-text-primary outline-none focus:border-accent"
              />
            </div>

            <div>
              <label class="block text-xs font-semibold text-text-muted">
                Tipo de stream
              </label>
              <select
                v-model="editCam.streamType"
                class="mt-1 w-full cursor-pointer rounded-xl border border-stroke bg-base px-3 py-2 text-sm text-text-primary outline-none focus:border-accent"
              >
                <option value="demo">Demo Pádel (video en vivo de muestra)</option>
                <option value="iframe">WebRTC / go2rtc (iframe)</option>
                <option value="mjpeg">IP Pública / MJPEG (img stream)</option>
                <option value="hls">HLS (.m3u8)</option>
                <option value="mp4">MP4 directo</option>
              </select>
            </div>

            <div>
              <label class="block text-xs font-semibold text-text-muted">
                URL del stream (go2rtc / MediaMTX / Cloudflare Tunnel)
              </label>
              <input
                v-model="editCam.streamUrl"
                type="url"
                placeholder="https://camaras.tuclub.com/stream.html?src=cancha1"
                class="mt-1 w-full rounded-xl border border-stroke bg-base px-3 py-2 font-mono text-xs text-text-primary outline-none focus:border-accent"
              />
            </div>

            <div>
              <label class="block text-xs font-semibold text-text-muted">
                Webhook para clips de 30s (opcional)
              </label>
              <input
                v-model="editCam.clipEndpoint"
                type="url"
                placeholder="https://camaras.tuclub.com/api/clip"
                class="mt-1 w-full rounded-xl border border-stroke bg-base px-3 py-2 font-mono text-xs text-text-primary outline-none focus:border-accent"
              />
            </div>
          </div>

          <div class="flex justify-end gap-2 border-t border-stroke pt-4">
            <button
              type="button"
              class="cursor-pointer rounded-xl border border-stroke bg-surface-elevated px-4 py-2 text-xs font-bold text-text-primary"
              @click="configOpen = false"
            >
              Cancelar
            </button>
            <button
              type="button"
              :disabled="savingConfig"
              class="cursor-pointer rounded-xl bg-accent px-4 py-2 text-xs font-bold text-white transition hover:opacity-90 disabled:opacity-50"
              @click="saveConfig"
            >
              {{ savingConfig ? 'Guardando…' : 'Guardar configuración' }}
            </button>
          </div>
        </div>
      </template>
    </UModal>
  </div>
</template>
