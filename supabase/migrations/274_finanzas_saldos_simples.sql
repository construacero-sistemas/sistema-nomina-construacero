-- 274_finanzas_saldos_simples.sql
-- Desacopla los recibos históricos de nómina (y partes legadas) del bloqueo
-- conciliacionPendiente en Finanzas: solo se marca pendiente si existen
-- movimientos activos de finanzas sin cuenta asignada (cuenta_custodia_id IS NULL).
BEGIN;

CREATE OR REPLACE FUNCTION public.finanzas_saldos_historicos(p_cuenta_id uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
  WITH ledger AS (
    SELECT m.*, CASE WHEN m.tipo = 'ingreso' THEN m.monto ELSE -m.monto END AS native_amount,
      CASE WHEN m.moneda = 'USD' THEN (CASE WHEN m.tipo = 'ingreso' THEN m.monto ELSE -m.monto END)
        WHEN m.cuenta_custodia_id IS NOT NULL AND m.tasa_registrada_en IS NOT NULL
          AND m.tasa_ves > 0 AND m.tasa_usd_ves > 0 THEN
          (CASE WHEN m.tipo = 'ingreso' THEN m.monto_ves ELSE -m.monto_ves END) / m.tasa_usd_ves
        ELSE NULL END AS usd_amount
    FROM public.finanzas_movimientos m WHERE m.cuenta_id = p_cuenta_id AND m.estado = 'activo'
  ), quality AS (
    SELECT EXISTS(SELECT 1 FROM ledger WHERE cuenta_custodia_id IS NULL) AS pending
  ), accounts AS (
    SELECT c.id,c.nombre,c.moneda,c.activo,coalesce(sum(l.native_amount),0) AS amount,
      coalesce(sum(l.usd_amount),0) AS usd_amount,count(l.id) FILTER(WHERE l.usd_amount IS NULL) = 0 AS valued
    FROM public.cuentas_custodia c LEFT JOIN ledger l ON l.cuenta_custodia_id = c.id AND l.moneda = c.moneda
    WHERE c.cuenta_id = p_cuenta_id GROUP BY c.id,c.nombre,c.moneda,c.activo
  ), unassigned AS (
    SELECT moneda,sum(native_amount) AS amount,count(*) AS entries FROM ledger WHERE cuenta_custodia_id IS NULL GROUP BY moneda
  )
  SELECT jsonb_build_object('schemaVersion',1,'corte',statement_timestamp(),
    'versionLibro',coalesce((SELECT version::text FROM public.finanzas_libro_version WHERE cuenta_id = p_cuenta_id),'0'),
    'conciliacionPendiente',(SELECT pending FROM quality),
    'cuentas',coalesce((SELECT jsonb_agg(jsonb_build_object('cuentaCustodiaId',a.id,'nombre',a.nombre,'moneda',a.moneda,'activo',a.activo,
      'saldoNativo',round(a.amount,6)::text,'valorUsd',CASE WHEN a.valued THEN round(a.usd_amount,6)::text ELSE NULL END,
      'valoracionCompleta',a.valued,'valoracionBase','tasas_historicas','conciliacion',CASE WHEN q.pending THEN 'pendiente' ELSE 'confirmada' END,
      'disponible',a.activo AND NOT q.pending) ORDER BY a.nombre,a.id) FROM accounts a CROSS JOIN quality q),'[]'::jsonb),
    'noAsignados',coalesce((SELECT jsonb_agg(jsonb_build_object('moneda',moneda,'saldoNativo',round(amount,6)::text,'movimientos',entries) ORDER BY moneda)
      FROM unassigned),'[]'::jsonb));
$function$;

REVOKE ALL ON FUNCTION public.finanzas_saldos_historicos(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.finanzas_saldos_historicos(UUID) TO service_role;

COMMIT;
