-- 272: hora extra nocturna configurable (hora de corte y precio en USD).
--
-- Regla del usuario (02/12/2026): las horas extras que caen a partir de cierta
-- hora (por defecto 20:00 / 8:00 PM) se pagan a un monto fijo en USD (por defecto
-- $5.00), ambos editables en Configuración → «Reglas de pago y de la ley».
--
--   1. `configuracion_negocio.nomina_hora_extra_nocturna_desde` (HH:MM, default '20:00')
--      y `nomina_monto_hora_extra_nocturna_usd` (default 5.00; NULL = desactivado).
--   2. Al calcular el período, cada recibo guarda cuántas de sus horas extras fueron
--      nocturnas (`horas_extra_nocturnas`), cuánto sumaron (`monto_extra_nocturna_usd`)
--      y la hora de corte aplicada (`hora_extra_nocturna_desde_snap`), de modo que
--      cambiar la regla después no altera recibos ya pagados ni sus PDFs.
--   `monto_extra_usd` sigue siendo el total combinado de extras (normales + nocturnas)
--   para que todas las sumas y la Hoja Semanal cuadren sin cambios.
--
-- Idempotente.

ALTER TABLE public.configuracion_negocio
  ADD COLUMN IF NOT EXISTS nomina_hora_extra_nocturna_desde TEXT NOT NULL DEFAULT '20:00',
  ADD COLUMN IF NOT EXISTS nomina_monto_hora_extra_nocturna_usd NUMERIC(10,2) DEFAULT 5.00;

ALTER TABLE public.nomina_lineas
  ADD COLUMN IF NOT EXISTS horas_extra_nocturnas NUMERIC(8,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS monto_extra_nocturna_usd NUMERIC(12,4) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS hora_extra_nocturna_desde_snap TEXT;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'config_nomina_hora_extra_nocturna_desde_formato'
      AND conrelid = 'public.configuracion_negocio'::regclass
  ) THEN
    ALTER TABLE public.configuracion_negocio
      ADD CONSTRAINT config_nomina_hora_extra_nocturna_desde_formato
      CHECK (nomina_hora_extra_nocturna_desde ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$');
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'config_nomina_monto_extra_nocturna_rango'
      AND conrelid = 'public.configuracion_negocio'::regclass
  ) THEN
    ALTER TABLE public.configuracion_negocio
      ADD CONSTRAINT config_nomina_monto_extra_nocturna_rango
      CHECK (nomina_monto_hora_extra_nocturna_usd IS NULL
        OR (nomina_monto_hora_extra_nocturna_usd > 0 AND nomina_monto_hora_extra_nocturna_usd <= 10000));
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'nomina_lineas_extra_nocturna_no_negativos'
      AND conrelid = 'public.nomina_lineas'::regclass
  ) THEN
    ALTER TABLE public.nomina_lineas
      ADD CONSTRAINT nomina_lineas_extra_nocturna_no_negativos
      CHECK (horas_extra_nocturnas >= 0 AND monto_extra_nocturna_usd >= 0);
  END IF;
END $$;

COMMENT ON COLUMN public.configuracion_negocio.nomina_hora_extra_nocturna_desde IS
  'Hora de corte (HH:MM, por defecto 20:00) a partir de la cual las horas extras se pagan con la tarifa nocturna.';
COMMENT ON COLUMN public.configuracion_negocio.nomina_monto_hora_extra_nocturna_usd IS
  'Monto fijo en USD por cada hora extra a partir de nomina_hora_extra_nocturna_desde (default 5.00). NULL = desactivado (usa la tarifa normal).';
COMMENT ON COLUMN public.nomina_lineas.horas_extra_nocturnas IS
  'Subconjunto de horas_extra que cayeron a partir de la hora de corte nocturna al calcular el período.';
COMMENT ON COLUMN public.nomina_lineas.monto_extra_nocturna_usd IS
  'Monto USD correspondiente a horas_extra_nocturnas (incluido dentro de monto_extra_usd).';
COMMENT ON COLUMN public.nomina_lineas.hora_extra_nocturna_desde_snap IS
  'Hora de corte nocturna (HH:MM) vigente al calcular el recibo, para trazabilidad en pantalla y PDF.';
