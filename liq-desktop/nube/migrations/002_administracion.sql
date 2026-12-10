-- Administración de cuentas.
-- Una cuenta nueva queda SIN ACTIVAR (pagado_hasta NULL) y no puede ingresar hasta que un administrador
-- registre el pago. Cuando vence, tiene 7 días de gracia (con aviso en la app) y después se bloquea.
-- Los administradores nunca se bloquean.
--
-- Para hacer administrador a alguien (una sola vez, desde la consola de la base):
--   UPDATE usuarios SET admin = true WHERE lower(email) = 'tu@email.com';
ALTER TABLE usuarios
  ADD COLUMN admin        boolean NOT NULL DEFAULT false,
  ADD COLUMN pagado_hasta date;
