# Reglas de Manejo de Cuentas — Punto de Venta (`klayhub-crm`)

Para evitar que consumos de distintos jugadores, horarios o ventas directas se mezclen en recepción, el POS opera bajo **cuentas estrictamente aisladas**:

## 1. Aislamiento por clave de cuenta (`accountKey`)
- **`mostrador`:** cuenta única para ventas directas en barra o tienda sin reserva asociada.
- **`booking.id`:** cada reserva tiene su propia cuenta independiente identificada por el ID único de la reserva (**cancha + fecha + horario + jugador**).
  - Dos reservas en la misma cancha a distinto horario (ej. `Cancha 1 · 18:00` y `Cancha 1 · 19:00`) mantienen cuentas separadas y **nunca comparten carrito**.
  - Cambiar de cuenta en la franja superior cambia únicamente la vista activa; los artículos de las demás cuentas permanecen intactos.

## 2. Persistencia de cuentas abiertas
- Las cuentas con artículos en curso se respaldan en `localStorage` (`p30_pos_accounts_v1`) para evitar pérdida de comandas abiertas ante una recarga accidental del navegador.
- En la franja **Canchas de hoy**, toda cuenta con artículos muestra su badge de consumo abierto (`N art. · $Total`) y puede filtrarse con la pestaña **Cuentas abiertas**.

## 3. Liquidación de saldo de cancha
- Si la reserva seleccionada tiene saldo pendiente (`balanceMxn > 0`), el cajero decide mediante el interruptor **Incluir saldo de cancha** si cobra el saldo junto con el consumo en un solo ticket o si cobra únicamente el consumo de barra/tienda.

## 4. Cobro y limpieza independientes
- Al completar un cobro (`POST /api/pos/sales`), se descuenta stock en Firestore y se limpia **únicamente** la cuenta cobrada.
- Vaciar manualmente una cuenta con artículos requiere confirmación explícita mediante modal (`UModal`).
