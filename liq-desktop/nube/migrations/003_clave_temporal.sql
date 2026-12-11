-- Recuperar la cuenta: el administrador le genera una contraseña temporal (desde "Administrar cuentas")
-- y al ingresar con ella la app obliga a elegir una nueva antes de seguir.
ALTER TABLE usuarios
  ADD COLUMN debe_cambiar_clave boolean NOT NULL DEFAULT false;
