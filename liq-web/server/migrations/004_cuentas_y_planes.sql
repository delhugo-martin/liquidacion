-- Cuentas con plan y pago, igual que en la versión de escritorio.
--
-- Una cuenta nueva queda SIN ACTIVAR (pagado_hasta NULL) y no puede ingresar hasta que un administrador
-- registre el pago. Cuando vence, tiene 7 días de gracia (con aviso) y después se bloquea; sus datos no se tocan.
-- Los administradores nunca se bloquean. Para hacer administrador a alguien: npm run hacer-admin -- tu@email.com
--
-- ⚠ Las cuentas que ya existían también quedan sin activar hasta que un administrador las active.

CREATE TABLE planes (
  id                    text PRIMARY KEY,
  nombre                text NOT NULL,
  limite_profesionales  int  NOT NULL CHECK (limite_profesionales > 0)
);
INSERT INTO planes (id, nombre, limite_profesionales) VALUES
  ('basico', 'Básico', 3),
  ('profesional', 'Profesional', 5);

ALTER TABLE usuarios
  ADD COLUMN plan               text NOT NULL DEFAULT 'basico' REFERENCES planes(id),
  -- Cuántos profesionales tiene. Se guarda acá porque el administrador no puede ver (ni contar) los datos de otros.
  ADD COLUMN profesionales      int  NOT NULL DEFAULT 0 CHECK (profesionales >= 0),
  ADD COLUMN admin              boolean NOT NULL DEFAULT false,
  ADD COLUMN pagado_hasta       date,
  -- Ingresó con una contraseña temporal: tiene que elegir una nueva antes de seguir.
  ADD COLUMN debe_cambiar_clave boolean NOT NULL DEFAULT false,
  -- Última vez que descargó una copia de seguridad.
  ADD COLUMN ultima_copia       timestamptz;

-- Contar los profesionales que ya había. Row Level Security obliga a hacerlo usuario por usuario.
DO $$
DECLARE u uuid;
BEGIN
  FOR u IN SELECT id FROM usuarios LOOP
    PERFORM set_config('app.usuario_id', u::text, true);
    UPDATE usuarios SET profesionales = (SELECT count(*) FROM profesionales) WHERE id = u;
  END LOOP;
  PERFORM set_config('app.usuario_id', '', true);
END $$;
