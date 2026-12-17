# Reglas UX/UI del CRM — Estándar *Spectra* (`klayhub-crm`)

Toda nueva pantalla, tarjeta, tabla o componente dentro de `klayhub-crm` **debe** seguir estas reglas para mantener coherencia visual y soporte completo de **Modo Claro y Modo Oscuro**.

---

## 1. Tokens semánticos obligatorios (Light & Dark)

Las variables CSS están definidas en [app/assets/css/main.css](../app/assets/css/main.css) para `:root` (Light) y `html.dark` (Dark).

- **Fondos:** `bg-base`, `bg-surface`, `bg-surface-elevated`.
- **Bordes:** `border-stroke` (nunca `border-border` ni `border-white/10`).
- **Textos:** `text-text-primary`, `text-text-muted`, `text-text-dim`.
- **Acento (Azul profundo):** `bg-accent`, `text-accent`, `border-accent` (`#1d4ed8` en Light, `#2563eb` en Dark).
- **Marca / Tema configurable:** usar `.logo-gradient-bg` y `.logo-gradient-text` (respaldados por `--spectra-brand-fill` / `--spectra-brand-text`). Por defecto son **sólidos sin degradado**; si un cliente requiere degradado, se sobreescriben esas dos variables en el tema sin tocar componentes.
- **Prohibido:** hardcodear `#08080d`, `#0f0f17`, degradados violeta/rosa (`#6d5df1`, `#ec4899`), `bg-white/5`, `hover:bg-white/[...]` o `text-white` sobre fondos neutros (rompe el modo claro). Solo usar `text-white` sobre `bg-accent`, `.logo-gradient-bg` o fondos de color sólido.

---

## 2. Jerarquía y componentes estándar

| Elemento | Clase / Patrón obligatorio |
| :--- | :--- |
| **Contenedor principal / tarjeta** | `.spectra-card` (`rounded-2xl border border-stroke bg-surface`) |
| **Sub-panel interior / resumen** | `.spectra-panel` (`rounded-xl border border-stroke bg-surface-elevated/60`) |
| **KPI Bento Strip** | Grid de 4 tarjetas `.spectra-card p-5` arriba de la vista con `.spectra-kpi-label` + `.spectra-kpi-value` |
| **Pestañas de vista** | `.spectra-tabs` con `.spectra-tab` (`.spectra-tab-active` / `.spectra-tab-idle`), nunca botones sueltos |
| **Encabezado de tabla** | `.spectra-table-th` (`11px uppercase tracking-[0.08em] text-text-dim`) |
| **Filas de tabla** | `.spectra-row` (`hover:bg-surface-elevated/60`) |
| **Indicador de estado** | Punto de color `size-2 rounded-full` (`emerald-500`, `amber-500`, `red-500`) + texto limpio en `text-text-primary` |

---

## 3. Tipografía, números y estados

- **Números alineados:** aplicar `tabular-nums` en **todos** los precios, totales, stocks, folios y conteos.
- **Encabezados de página:** `text-xl font-bold tracking-tight text-text-primary` + subtítulo breve en `text-xs text-text-muted`.
- **Estados vacíos:** centrados dentro de `.spectra-card`, sin iconos gigantes ni copy genérico.
- **Impresión:** ocultar toolbars, headers y botones de acción con `print:hidden` en modales o vistas de ticket.

---

## 4. Interacción, cursor y confirmaciones

- **Cursor pointer obligatorio:** todo elemento clickeable (`<a href>`, `<button>`, `<select>`, `<summary>`, `[role="button"]`, `[role="link"]`, `[role="tab"]`, checkboxes/radios, `label[for]` y tarjetas/filas interactivas) **debe** mostrar `cursor: pointer` (cubierto globalmente en [app/assets/css/main.css](../app/assets/css/main.css); elementos deshabilitados usan `cursor: not-allowed`).
- **Confirmación en acciones destructivas:** toda acción destructiva o irreversible (eliminar productos, socios, canchas, sedes, planes, anuncios, cupones, notificaciones o cancelar reservas/tours) **debe** abrir un modal de confirmación (`UModal`) antes de ejecutarse, mostrando el nombre/folio del elemento afectado y un botón explícito de confirmación. Nunca ejecutar `DELETE` o cancelaciones al primer clic.
