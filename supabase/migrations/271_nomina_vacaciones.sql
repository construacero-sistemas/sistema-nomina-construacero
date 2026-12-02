-- 271_nomina_vacaciones.sql
-- Registro de vacaciones por empleado y rango de fechas (desde..hasta, inclusive).
--
-- Regla acordada:
--   - Todo día dentro del rango (hábiles, sábados, domingos y feriados) sale en $0
--     en la nómina: no se da por trabajado ni genera descanso remunerado (art. 119).
--   - Los días de vacaciones no cuentan como falta ni hacen perder el descanso de
--     los días fuera del rango.
--   - Las vacaciones se pagan por fuera del sistema; el recibo guarda únicamente
--     el conteo informativo `dias_vacaciones`.
--
-- Idempotente. El Worker tolera que aún no exista la tabla o la columna mientras
-- se despliega.

CREATE TABLE IF NOT EXISTS public.nomina_vacaciones (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  empleado_id UUID NOT NULL REFERENCES public.clientes(id) ON DELETE RESTRICT,
  desde       DATE NOT NULL,
  hasta       DATE NOT NULL,
  nota        TEXT,
  anulada     BOOLEAN NOT NULL DEFAULT false,
  anulada_en  TIMESTAMPTZ,
  anulada_por UUID REFERENCES public.usuarios(id) ON DELETE SET NULL,
  cuenta_id   UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  creado_por  UUID REFERENCES public.usuarios(id) ON DELETE SET NULL,
  creado_en   TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT nomina_vacaciones_rango CHECK (hasta >= desde AND hasta - desde <= 366),
  CONSTRAINT nomina_vacaciones_nota_len CHECK (nota IS NULL OR char_length(nota) <= 300)
);

CREATE INDEX IF NOT EXISTS idx_nomina_vacaciones_cuenta_rango
  ON public.nomina_vacaciones(cuenta_id, desde, hasta)
  WHERE anulada = false;

CREATE INDEX IF NOT EXISTS idx_nomina_vacaciones_empleado
  ON public.nomina_vacaciones(cuenta_id, empleado_id);

ALTER TABLE public.nomina_vacaciones ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS nomina_vacaciones_tenant_restrictive ON public.nomina_vacaciones;
CREATE POLICY nomina_vacaciones_tenant_restrictive ON public.nomina_vacaciones
  AS RESTRICTIVE FOR ALL TO authenticated
  USING (cuenta_id = auth.uid())
  WITH CHECK (cuenta_id = auth.uid());

DROP POLICY IF EXISTS nomina_vacaciones_admin_all ON public.nomina_vacaciones;
CREATE POLICY nomina_vacaciones_admin_all ON public.nomina_vacaciones
  FOR ALL TO authenticated
  USING (get_rol_actual() = ANY(public.roles_capacidad('administrarNomina')))
  WITH CHECK (get_rol_actual() = ANY(public.roles_capacidad('administrarNomina')));

DROP POLICY IF EXISTS nomina_vacaciones_ver_select ON public.nomina_vacaciones;
CREATE POLICY nomina_vacaciones_ver_select ON public.nomina_vacaciones
  FOR SELECT TO authenticated
  USING (get_rol_actual() = ANY(public.roles_capacidad('verNomina')));

ALTER TABLE public.nomina_lineas
  ADD COLUMN IF NOT EXISTS dias_vacaciones SMALLINT NOT NULL DEFAULT 0;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'nomina_lineas_dias_vacaciones_no_negativo'
      AND conrelid = 'public.nomina_lineas'::regclass
  ) THEN
    ALTER TABLE public.nomina_lineas
      ADD CONSTRAINT nomina_lineas_dias_vacaciones_no_negativo CHECK (dias_vacaciones >= 0);
  END IF;
END $$;

COMMENT ON TABLE public.nomina_vacaciones IS
  'Rangos de vacaciones por empleado; todo día incluido (hábil, fin de semana o feriado) queda en $0 en la nómina.';

COMMENT ON COLUMN public.nomina_lineas.dias_vacaciones IS
  'Cantidad de días del período en los que el empleado estuvo de vacaciones (pagados fuera del sistema).';
