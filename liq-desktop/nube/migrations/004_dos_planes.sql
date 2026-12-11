-- Quedan dos planes: Básico (hasta 3 profesionales, se puede probar gratis) y Profesional (hasta 5).
-- La prueba gratis ya no es un plan aparte: se activa el Básico con la fecha hasta la que dura la prueba.
UPDATE planes SET limite_profesionales = 5 WHERE id = 'profesional';
UPDATE usuarios SET plan = 'basico' WHERE plan = 'prueba';
ALTER TABLE usuarios ALTER COLUMN plan SET DEFAULT 'basico';
DELETE FROM planes WHERE id = 'prueba';
