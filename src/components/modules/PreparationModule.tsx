import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  History,
  RotateCcw,
  ShieldAlert,
  SlidersHorizontal,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { useNexus } from '../../context/NexusContext';
import { buildRowTraceability } from '../../engine/analyticalIntelligence';
import { buildDataTable, parseNumberSafe } from '../../engine/dataEngine';
import {
  anonymizeColumn,
  applyDateDurationFeature,
  applyDateExtraction,
  applyDerivedFeature,
  applyMissingValueHandling,
  applyOneHotEncoding,
  applyScaling,
  applyWinsorization,
  detectDataLeakage,
  dropColumnsFromTable,
  removeDuplicates,
} from '../../engine/prepEngine';
import { computeHistogram, computeNumericStats, extractNumericValues, formatCompact } from '../../engine/statsEngine';
import { DataTable, TransformationRecord } from '../../types/nexus';
import {
  EmptyState,
  GuidedBanner,
  ModuleFlowFooter,
  PrimaryButton,
  SectionHeader,
  StatusNotice,
} from '../ui/CommonUi';
import { HelpTooltip } from '../ui/HelpTooltip';

const SELECT_CLS =
  'px-2.5 py-2 text-xs rounded-lg border border-[#E4E4E7] dark:border-[#2C303F] bg-[#FAF9F7] dark:bg-[#0B0C10] text-[#171717] dark:text-[#F4F4F6] focus:outline-none focus:ring-2 focus:ring-[#A6192E]/35';

const MISSING_METHOD_META: Record<
  'drop_rows' | 'mean' | 'median' | 'mode' | 'category_unknown',
  { label: string; pros: string; cons: string }
> = {
  median: {
    label: 'Imputar mediana (numérica)',
    pros: 'Conserva todos los registros y resiste valores atípicos extremos.',
    cons: 'Reduce ligeramente la varianza de la variable.',
  },
  mean: {
    label: 'Imputar media (numérica)',
    pros: 'Mantiene el promedio global sin eliminar filas.',
    cons: 'Sensible a valores atípicos; puede desplazar distribuciones sesgadas.',
  },
  mode: {
    label: 'Imputar moda (más frecuente)',
    pros: 'Útil para variables categóricas o discretas sin perder registros.',
    cons: 'Concentra aún más casos en la categoría dominante.',
  },
  category_unknown: {
    label: 'Crear categoría "Sin dato"',
    pros: 'Preserva explícitamente el hecho de que faltaba el dato.',
    cons: 'Agrega una nueva categoría en tablas y codificaciones.',
  },
  drop_rows: {
    label: 'Eliminar registros con faltantes',
    pros: 'Deja solo registros completos sin estimar valores.',
    cons: 'Reduce el tamaño muestral y puede sesgar si los faltantes no son aleatorios.',
  },
};

const SCALING_META: Record<
  'minmax' | 'zscore' | 'log1p',
  { pros: string; cons: string }
> = {
  zscore: {
    pros: 'Centra media en 0 y desviación en 1; recomendado para K-Means y Regresión Logística.',
    cons: 'No acota extremos a un rango fijo [0, 1].',
  },
  minmax: {
    pros: 'Escala exactamente todos los valores al intervalo [0, 1].',
    cons: 'Sensible si existen valores atípicos muy alejados.',
  },
  log1p: {
    pros: 'Comprime colas largas derechas y reduce asimetría positiva.',
    cons: 'Solo aplica cuando todos los valores son >= 0.',
  },
};

export function PreparationModule() {
  const { activeProject, updateActiveProject, updateTableInProject, setActiveModule, settings } = useNexus();
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const [missCol, setMissCol] = useState('');
  const [missMethod, setMissMethod] = useState<'drop_rows' | 'mean' | 'median' | 'mode' | 'category_unknown'>('median');

  const [scaleCol, setScaleCol] = useState('');
  const [scaleMethod, setScaleMethod] = useState<'minmax' | 'zscore' | 'log1p'>('zscore');
  const [lastScaledPreview, setLastScaledPreview] = useState<{ origCol: string; newCol: string } | null>(null);
  const [outlierCol, setOutlierCol] = useState('');

  const [oheCol, setOheCol] = useState('');
  const [dateCol, setDateCol] = useState('');
  const [durStartCol, setDurStartCol] = useState('');
  const [durEndCol, setDurEndCol] = useState('');
  const [durName, setDurName] = useState('duracion_dias');
  const [featName, setFeatName] = useState('');
  const [featLeft, setFeatLeft] = useState('');
  const [featOp, setFeatOp] = useState<'add' | 'sub' | 'mul' | 'div' | 'gt_threshold'>('div');
  const [featRight, setFeatRight] = useState('');

  const [dropCol, setDropCol] = useState('');
  const [leakTarget, setLeakTarget] = useState('');

  const table = useMemo(() => {
    if (!activeProject || activeProject.tables.length === 0) return null;
    return activeProject.tables[0];
  }, [activeProject]);

  const numericCols = useMemo(
    () =>
      table
        ? table.columns.filter((c) => c.type === 'numeric_continuous' || c.type === 'numeric_discrete')
        : [],
    [table]
  );

  const baseNumericCols = useMemo(
    () => numericCols.filter((c) => !/(_zscore|_minmax|_log1p)$/i.test(c.name)),
    [numericCols]
  );

  const catCols = useMemo(
    () =>
      table
        ? table.columns.filter((c) => c.type === 'categorical_nominal' || c.type === 'categorical_ordinal')
        : [],
    [table]
  );

  const temporalCols = useMemo(() => (table ? table.columns.filter((c) => c.type === 'temporal') : []), [table]);

  const leakageWarnings = useMemo(() => {
    if (!table) return [];
    return detectDataLeakage(table, leakTarget || undefined);
  }, [table, leakTarget]);

  const numericDiagnostics = useMemo(() => {
    if (!table || !activeProject) return [];
    return numericCols
      .map((c) => {
        const stats = computeNumericStats(table, c, activeProject.business.rules);
        return stats ? { col: c, stats } : null;
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);
  }, [table, numericCols, activeProject]);

  const missingColsDiagnostic = useMemo(
    () => (table ? table.columns.filter((c) => c.missingCount > 0) : []),
    [table]
  );

  const outlierColsDiagnostic = useMemo(
    () => numericDiagnostics.filter((d) => d.stats.outliersIqrCount > 0),
    [numericDiagnostics]
  );

  const skewedColsDiagnostic = useMemo(
    () => numericDiagnostics.filter((d) => d.stats.skewness !== null && Math.abs(d.stats.skewness) > 1.2),
    [numericDiagnostics]
  );

  const missingPreview = useMemo(() => {
    if (!table || !missCol) return null;
    const colMeta = table.columns.find((c) => c.name === missCol);
    if (!colMeta) return null;
    const isNum = colMeta.type === 'numeric_continuous' || colMeta.type === 'numeric_discrete' || colMeta.type === 'binary';
    const numStat = isNum ? computeNumericStats(table, colMeta) : null;
    let fillPreview = 'Eliminación de filas';
    if (missMethod === 'mean') fillPreview = numStat ? formatCompact(numStat.mean) : 'Requiere variable numérica';
    else if (missMethod === 'median') fillPreview = numStat ? formatCompact(numStat.median) : 'Requiere variable numérica';
    else if (missMethod === 'mode') fillPreview = colMeta.sampleValues[0] || 'Moda observada';
    else if (missMethod === 'category_unknown') fillPreview = '"Sin dato"';
    return {
      missingCount: colMeta.missingCount,
      missingPct: colMeta.missingPct,
      fillPreview,
      sample: colMeta.sampleValues.slice(0, 3),
    };
  }, [table, missCol, missMethod]);

  const outlierPreview = useMemo(() => {
    if (!table || !outlierCol) return null;
    const dec = table.decimalSeparator || '.';
    const nums = table.rows
      .map((r) => parseNumberSafe(r[outlierCol], dec))
      .filter((n): n is number => n !== null)
      .sort((a, b) => a - b);
    if (nums.length < 5) return null;
    const lo = nums[Math.floor((nums.length - 1) * 0.01)];
    const hi = nums[Math.floor((nums.length - 1) * 0.99)];
    const affected = nums.filter((v) => v < lo || v > hi).length;
    return { lo, hi, affected, total: nums.length };
  }, [table, outlierCol]);

  const scalingCompareCharts = useMemo(() => {
    if (!table || !lastScaledPreview) return null;
    const origVals = extractNumericValues(table, lastScaledPreview.origCol);
    const newVals = extractNumericValues(table, lastScaledPreview.newCol);
    if (origVals.length === 0 || newVals.length === 0) return null;
    const origMeta = table.columns.find((c) => c.name === lastScaledPreview.origCol);
    const newMeta = table.columns.find((c) => c.name === lastScaledPreview.newCol);
    return {
      before: computeHistogram(origVals, 10),
      after: computeHistogram(newVals, 10),
      beforeStats: origMeta ? computeNumericStats(table, origMeta) : null,
      afterStats: newMeta ? computeNumericStats(table, newMeta) : null,
    };
  }, [table, lastScaledPreview]);

  if (!activeProject || !table) {
    return (
      <EmptyState
        icon={SlidersHorizontal}
        title="Sin base de datos activa"
        description="Carga una base de datos o genera datos sintéticos para iniciar la preparación y transformación."
        actionLabel="Ir a Carga y comprensión de datos"
        onAction={() => setActiveModule('data')}
      />
    );
  }

  const compact = settings.mode === 'professional';
  const sectorName = activeProject.business.sector;

  const runTransform = (fn: () => { table: DataTable; record: TransformationRecord }) => {
    setError(null);
    setSuccessMsg(null);
    try {
      const snapshot = table.rows.map((r) => ({ ...r }));
      const { table: updated, record } = fn();
      updateTableInProject(updated, snapshot);
      updateActiveProject((prev) => ({
        ...prev,
        transformations: [...prev.transformations, record],
      }));
      setSuccessMsg(record.resultSummary);
      return updated;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error aplicando transformación.');
      return null;
    }
  };

  const handleRestoreOriginal = () => {
    const snap = activeProject.tableSnapshots[table.id];
    if (!snap) return;
    const restored = buildDataTable({
      name: table.name,
      sourceType: table.sourceType,
      rawRows: snap.map((r) => ({ ...r })),
      headers: Object.keys(snap[0] || {}),
      isSynthetic: table.isSynthetic,
      syntheticNote: table.syntheticNote,
      sampling: table.sampling,
      provenance: table.provenance,
    });
    updateTableInProject({
      ...restored,
      id: table.id,
      understanding: table.understanding,
      version: table.version + 1,
    });
    setLastScaledPreview(null);
    setSuccessMsg(`Base "${table.name}" restaurada al estado previo a las transformaciones.`);
  };

  const tableHistory = activeProject.transformations.filter((tr) => tr.tableId === table.id);

  return (
    <div className={`${compact ? 'space-y-4' : 'space-y-6'} animate-settle`}>
      <SectionHeader
        kicker="Fase 3 · CRISP-DM"
        title="05. Preparación y transformación de datos"
        subtitle="Diagnóstico asistido de calidad, impacto previo antes de aplicar cambios, tratamiento de atípicos, escalado, ingeniería de variables y control de Data Leakage."
        actions={
          <>
            <div className="px-3 py-1.5 text-xs font-mono rounded-lg border border-[#E4E4E7] dark:border-[#2C303F] bg-white dark:bg-[#13151C] text-[#52525B] dark:text-[#A1A1AA]">
              {table.name} · v{table.version} · Calidad {table.qualityScore}%
            </div>
            {activeProject.tableSnapshots[table.id] && (
              <PrimaryButton variant="secondary" onClick={handleRestoreOriginal}>
                <RotateCcw className="w-4 h-4" />
                Revertir cambios
              </PrimaryButton>
            )}
          </>
        }
      />

      <GuidedBanner
        title="Preparación guiada sin decisiones a ciegas"
        description={`Trazabilidad vigente: ${buildRowTraceability(activeProject, table).reconciliationSummary}. Antes de aplicar cada ajuste verás impacto real, ventajas y consecuencias. Los valores atípicos nunca se eliminan automáticamente, y NEXUS ajusta escaladores solo sobre entrenamiento al modelar.`}
      />

      {error && <StatusNotice variant="error" message={error} />}
      {successMsg && <StatusNotice variant="success" title="Transformación registrada" message={successMsg} />}

      {/* Guided Diagnostic Summary Card */}
      <div className="rounded-2xl border border-[#E4E4E7] dark:border-[#242733] bg-white dark:bg-[#13151C] p-6 space-y-4">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-[#A6192E] dark:text-[#E14D63]" />
            <h2 className="text-base font-semibold text-[#171717] dark:text-[#F4F4F6]">
              Diagnóstico automático de la base activa
            </h2>
          </div>
          <span className="text-xs font-mono tabular-nums text-[#71717A]">
            {table.rowCount.toLocaleString('es-CO')} filas · {table.columns.length} columnas
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
          <div className="rounded-xl border border-[#E4E4E7] dark:border-[#242733] bg-[#FAF9F7] dark:bg-[#0D0F14] p-4 space-y-1.5">
            <div className="font-semibold text-[#171717] dark:text-[#F4F4F6]">Valores faltantes</div>
            {missingColsDiagnostic.length === 0 ? (
              <div className="text-emerald-700 dark:text-emerald-400 flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5" /> Sin celdas vacías detectadas
              </div>
            ) : (
              <>
                <div className="text-amber-700 dark:text-amber-400 font-medium">
                  {missingColsDiagnostic.length} columna(s) con vacíos
                </div>
                <div className="text-[11px] text-[#71717A] leading-relaxed">
                  Ej: {missingColsDiagnostic.slice(0, 2).map((c) => `${c.name} (${c.missingCount})`).join(', ')}. Selecciona abajo si imputar o etiquetar.
                </div>
              </>
            )}
          </div>

          <div className="rounded-xl border border-[#E4E4E7] dark:border-[#242733] bg-[#FAF9F7] dark:bg-[#0D0F14] p-4 space-y-1.5">
            <div className="font-semibold text-[#171717] dark:text-[#F4F4F6]">Registros duplicados</div>
            {table.duplicateCount === 0 ? (
              <div className="text-emerald-700 dark:text-emerald-400 flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5" /> 0 filas idénticas repetidas
              </div>
            ) : (
              <>
                <div className="text-amber-700 dark:text-amber-400 font-medium">
                  {table.duplicateCount} fila(s) repetidas
                </div>
                <div className="text-[11px] text-[#71717A] leading-relaxed">
                  Pueden inflar conteos o distorsionar métricas si no representan eventos distintos.
                </div>
              </>
            )}
          </div>

          <div className="rounded-xl border border-[#E4E4E7] dark:border-[#242733] bg-[#FAF9F7] dark:bg-[#0D0F14] p-4 space-y-1.5">
            <div className="font-semibold text-[#171717] dark:text-[#F4F4F6] flex items-center gap-1">
              Valores atípicos <HelpTooltip conceptKey="outliers" sector={sectorName} />
            </div>
            {outlierColsDiagnostic.length === 0 ? (
              <div className="text-emerald-700 dark:text-emerald-400 flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5" /> Sin extremos fuera de 1.5×IQR
              </div>
            ) : (
              <>
                <div className="text-amber-700 dark:text-amber-400 font-medium">
                  {outlierColsDiagnostic.length} variable(s) con extremos
                </div>
                <div className="text-[11px] text-[#71717A] leading-relaxed">
                  Ej: {outlierColsDiagnostic.slice(0, 2).map((d) => `${d.col.name} (${d.stats.outliersIqrCount})`).join(', ')}. Evalúa winsorizar solo si son errores o sesgan modelos.
                </div>
              </>
            )}
          </div>

          <div className="rounded-xl border border-[#E4E4E7] dark:border-[#242733] bg-[#FAF9F7] dark:bg-[#0D0F14] p-4 space-y-1.5">
            <div className="font-semibold text-[#171717] dark:text-[#F4F4F6]">Asimetría y escalas</div>
            {skewedColsDiagnostic.length === 0 ? (
              <div className="text-emerald-700 dark:text-emerald-400 flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5" /> Asimetría moderada
              </div>
            ) : (
              <>
                <div className="text-[#171717] dark:text-[#F4F4F6] font-medium">
                  {skewedColsDiagnostic.length} variable(s) muy asimétricas
                </div>
                <div className="text-[11px] text-[#71717A] leading-relaxed">
                  Ej: {skewedColsDiagnostic.slice(0, 2).map((d) => d.col.name).join(', ')}. Considera Z-score o log(1+X) para K-Means y regresión.
                </div>
              </>
            )}
          </div>
        </div>
      </div>

      {/* Leakage Prevention Inspector */}
      <div className="rounded-2xl border border-[#E4E4E7] dark:border-[#242733] bg-white dark:bg-[#13151C] p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-[#A6192E]/10 dark:bg-[#A6192E]/20 flex items-center justify-center shrink-0">
              <ShieldAlert className="w-4 h-4 text-[#A6192E] dark:text-[#E14D63]" />
            </div>
            <div>
              <div className="flex items-center gap-1.5">
                <h2 className="text-base font-semibold text-[#171717] dark:text-[#F4F4F6]">
                  Detector preventivo de Data Leakage
                </h2>
                <HelpTooltip conceptKey="data_leakage" sector={sectorName} />
              </div>
              <p className="text-xs text-[#71717A] dark:text-[#A1A1AA]">
                Identifica identificadores, puntajes precalculados y variables que filtran información del futuro.
              </p>
            </div>
          </div>
          <select value={leakTarget} onChange={(e) => setLeakTarget(e.target.value)} className={SELECT_CLS}>
            <option value="">Variable objetivo (opcional)...</option>
            {table.columns.map((c) => (
              <option key={c.name} value={c.name}>
                Objetivo: {c.name}
              </option>
            ))}
          </select>
        </div>

        {leakageWarnings.length === 0 ? (
          <div className="text-xs text-emerald-700 dark:text-emerald-400 font-medium">
            No se detectan alertas obvias de fuga por nombre o tipo de identificador en &quot;{table.name}&quot;.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {leakageWarnings.map((w, i) => (
              <div
                key={i}
                className="p-3.5 rounded-xl border border-amber-300/70 dark:border-amber-700/60 bg-[#FAF9F7] dark:bg-[#0D0F14] text-xs"
              >
                <div className="font-semibold flex items-center gap-1.5 text-amber-800 dark:text-amber-300">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                  {w.column} · {w.severity === 'high' ? 'Riesgo alto' : 'Riesgo medio'}
                </div>
                <div className="mt-1 text-[#171717] dark:text-[#F4F4F6]">{w.reason}</div>
                <div className="mt-0.5 text-[#71717A] dark:text-[#A1A1AA]">{w.recommendation}</div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Transformation Studio Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* 1. Missing Values & Duplicates */}
        <div className="rounded-2xl border border-[#E4E4E7] dark:border-[#242733] bg-white dark:bg-[#13151C] p-6 space-y-4">
          <h2 className="text-base font-semibold text-[#171717] dark:text-[#F4F4F6]">
            1. Valores faltantes y duplicados
          </h2>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <select value={missCol} onChange={(e) => setMissCol(e.target.value)} className={SELECT_CLS}>
              <option value="">Selecciona variable...</option>
              {table.columns.map((c) => (
                <option key={c.name} value={c.name}>
                  {c.name} ({c.missingCount} falt.)
                </option>
              ))}
            </select>
            <select
              value={missMethod}
              onChange={(e) => setMissMethod(e.target.value as typeof missMethod)}
              className={SELECT_CLS}
            >
              {Object.entries(MISSING_METHOD_META).map(([k, v]) => (
                <option key={k} value={k}>
                  {v.label}
                </option>
              ))}
            </select>
            <PrimaryButton
              variant="secondary"
              disabled={!missCol}
              onClick={() => runTransform(() => applyMissingValueHandling(table, missCol, missMethod))}
              className="text-xs"
            >
              Aplicar ajuste
            </PrimaryButton>
          </div>

          <div className="rounded-xl bg-[#FAF9F7] dark:bg-[#0D0F14] border border-[#E4E4E7] dark:border-[#242733] p-3.5 text-xs space-y-1">
            {missingPreview && (
              <div className="font-medium text-[#171717] dark:text-[#F4F4F6] pb-1 border-b border-[#E4E4E7] dark:border-[#242733]">
                Vista previa: afectará <span className="font-mono">{missingPreview.missingCount}</span> filas (
                {missingPreview.missingPct.toFixed(1)}%) → valor aplicado: <span className="font-mono">{missingPreview.fillPreview}</span>
                {missingPreview.sample.length > 0 && (
                  <span className="text-[#71717A] font-normal"> · ejemplos actuales: {missingPreview.sample.join(', ')}</span>
                )}
              </div>
            )}
            <div>
              <span className="font-semibold text-emerald-700 dark:text-emerald-400">Ventaja: </span>
              <span className="text-[#52525B] dark:text-[#A1A1AA]">{MISSING_METHOD_META[missMethod].pros}</span>
            </div>
            <div>
              <span className="font-semibold text-amber-700 dark:text-amber-400">Consecuencia: </span>
              <span className="text-[#52525B] dark:text-[#A1A1AA]">{MISSING_METHOD_META[missMethod].cons}</span>
            </div>
          </div>

          <div className="pt-3 border-t border-[#E4E4E7] dark:border-[#242733] flex items-center justify-between gap-2">
            <div className="text-xs text-[#71717A] dark:text-[#A1A1AA]">
              Registros exactamente duplicados:{' '}
              <span className="font-mono tabular-nums font-semibold text-[#171717] dark:text-[#F4F4F6]">
                {table.duplicateCount}
              </span>
            </div>
            <PrimaryButton
              variant="secondary"
              disabled={table.duplicateCount === 0}
              onClick={() => runTransform(() => removeDuplicates(table))}
              className="!py-1.5 !px-3 text-xs"
            >
              Eliminar duplicados
            </PrimaryButton>
          </div>
        </div>

        {/* 2. Outliers (Winsorization) */}
        <div className="rounded-2xl border border-[#E4E4E7] dark:border-[#242733] bg-white dark:bg-[#13151C] p-6 space-y-4">
          <div className="flex items-center gap-1.5">
            <h2 className="text-base font-semibold text-[#171717] dark:text-[#F4F4F6]">
              2. Tratamiento de valores atípicos
            </h2>
            <HelpTooltip conceptKey="winsorization" sector={sectorName} />
          </div>
          <p className="text-xs text-[#71717A] dark:text-[#A1A1AA]">
            La Winsorización acota los valores por debajo del P1 o por encima del P99 sin borrar clientes ni observaciones.
          </p>
          <div className="flex gap-2.5">
            <select value={outlierCol} onChange={(e) => setOutlierCol(e.target.value)} className={`flex-1 ${SELECT_CLS}`}>
              <option value="">Selecciona variable numérica...</option>
              {baseNumericCols.map((c) => {
                const st = computeNumericStats(table, c);
                return (
                  <option key={c.name} value={c.name}>
                    {c.name} (IQR atíp: {st?.outliersIqrCount ?? 0}, Z&gt;3: {st?.outliersZCount ?? 0})
                  </option>
                );
              })}
            </select>
            <PrimaryButton
              variant="secondary"
              disabled={!outlierCol}
              onClick={() => runTransform(() => applyWinsorization(table, outlierCol, 0.01, 0.99))}
              className="text-xs"
            >
              Winsorizar (1%–99%)
            </PrimaryButton>
          </div>

          <div className="rounded-xl bg-[#FAF9F7] dark:bg-[#0D0F14] border border-[#E4E4E7] dark:border-[#242733] p-3.5 text-xs space-y-1">
            {outlierPreview ? (
              <div className="font-medium text-[#171717] dark:text-[#F4F4F6] pb-1 border-b border-[#E4E4E7] dark:border-[#242733]">
                Impacto previo: se acotarán <span className="font-mono">{outlierPreview.affected}</span> de{' '}
                <span className="font-mono">{outlierPreview.total}</span> registros al rango [
                <span className="font-mono">{formatCompact(outlierPreview.lo)}</span>,{' '}
                <span className="font-mono">{formatCompact(outlierPreview.hi)}</span>].
              </div>
            ) : (
              <div className="text-[#71717A]">Selecciona una variable para ver el rango de acotamiento exacto antes de aplicar.</div>
            )}
            <div>
              <span className="font-semibold text-emerald-700 dark:text-emerald-400">Ventaja: </span>
              <span className="text-[#52525B] dark:text-[#A1A1AA]">Conserva el tamaño muestral y evita distorsión en promedios, regresiones y K-Means.</span>
            </div>
            <div>
              <span className="font-semibold text-amber-700 dark:text-amber-400">Consecuencia: </span>
              <span className="text-[#52525B] dark:text-[#A1A1AA]">Atenúa casos VIP extremos; si deseas analizarlos intactos, puedes omitir este paso.</span>
            </div>
          </div>
        </div>

        {/* 3. Explicit Normalization & Standardization + Before/After Comparison */}
        <div className="rounded-2xl border border-[#E4E4E7] dark:border-[#242733] bg-white dark:bg-[#13151C] p-6 space-y-4 lg:col-span-2">
          <div>
            <div className="flex items-center gap-1.5">
              <h2 className="text-base font-semibold text-[#171717] dark:text-[#F4F4F6]">
                3. Normalización Min-Max [0, 1], Estandarización Z-score y Log
              </h2>
              <HelpTooltip conceptKey="scaling" sector={sectorName} />
            </div>
            <p className="text-xs text-[#71717A] dark:text-[#A1A1AA] mt-0.5">
              Min-Max: <code className="font-mono">(X - mín) / (máx - mín)</code> · Z-score:{' '}
              <code className="font-mono">(X - media) / desv_est</code> · Logarítmica:{' '}
              <code className="font-mono">ln(1 + X)</code>. Crea una columna derivada para comparar antes y después sin sobrescribir la original (no re-escala fechas ni IDs).
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <select value={scaleCol} onChange={(e) => setScaleCol(e.target.value)} className={SELECT_CLS}>
              <option value="">Variable numérica base...</option>
              {baseNumericCols.map((c) => (
                <option key={c.name} value={c.name}>
                  {c.name}
                </option>
              ))}
            </select>
            <select
              value={scaleMethod}
              onChange={(e) => setScaleMethod(e.target.value as typeof scaleMethod)}
              className={SELECT_CLS}
            >
              <option value="zscore">Estandarización Z-score</option>
              <option value="minmax">Normalización Min-Max [0, 1]</option>
              <option value="log1p">Transformación logarítmica ln(1+X)</option>
            </select>
            <PrimaryButton
              disabled={!scaleCol}
              onClick={() => {
                const res = runTransform(() => applyScaling(table, scaleCol, scaleMethod, true));
                if (res) setLastScaledPreview({ origCol: scaleCol, newCol: `${scaleCol}_${scaleMethod}` });
              }}
              className="text-xs"
            >
              Transformar y comparar antes/después
            </PrimaryButton>
          </div>

          <div className="rounded-xl bg-[#FAF9F7] dark:bg-[#0D0F14] border border-[#E4E4E7] dark:border-[#242733] px-3.5 py-2.5 text-xs flex flex-wrap gap-x-6 gap-y-1">
            <span>
              <strong className="text-emerald-700 dark:text-emerald-400">Ventaja:</strong> {SCALING_META[scaleMethod].pros}
            </span>
            <span>
              <strong className="text-amber-700 dark:text-amber-400">Consideración:</strong> {SCALING_META[scaleMethod].cons}
            </span>
          </div>

          {scalingCompareCharts && lastScaledPreview && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-4 border-t border-[#E4E4E7] dark:border-[#242733]">
              <div className="p-4 rounded-xl bg-[#FAF9F7] dark:bg-[#0D0F14] border border-[#E4E4E7] dark:border-[#242733] space-y-2">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-medium text-[#52525B] dark:text-[#A1A1AA]">
                    Antes: <span className="font-mono">{lastScaledPreview.origCol}</span>
                  </span>
                  {scalingCompareCharts.beforeStats && (
                    <span className="font-mono text-[11px] text-[#71717A]">
                      [{formatCompact(scalingCompareCharts.beforeStats.min)}, {formatCompact(scalingCompareCharts.beforeStats.max)}] · μ={formatCompact(scalingCompareCharts.beforeStats.mean)}
                    </span>
                  )}
                </div>
                <div className="h-44">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={scalingCompareCharts.before}>
                      <CartesianGrid strokeDasharray="3 3" strokeOpacity={0.15} />
                      <XAxis dataKey="label" tick={{ fontSize: 9 }} />
                      <YAxis tick={{ fontSize: 10 }} />
                      <Tooltip />
                      <Bar dataKey="count" fill="#71717A" radius={[3, 3, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>
              <div className="p-4 rounded-xl bg-[#FAF9F7] dark:bg-[#0D0F14] border border-[#E4E4E7] dark:border-[#242733] space-y-2">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-medium text-[#A6192E] dark:text-[#E14D63]">
                    Después: <span className="font-mono">{lastScaledPreview.newCol}</span>
                  </span>
                  {scalingCompareCharts.afterStats && (
                    <span className="font-mono text-[11px] text-[#71717A]">
                      [{formatCompact(scalingCompareCharts.afterStats.min)}, {formatCompact(scalingCompareCharts.afterStats.max)}] · μ={formatCompact(scalingCompareCharts.afterStats.mean)}
                    </span>
                  )}
                </div>
                <div className="h-44">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={scalingCompareCharts.after}>
                      <CartesianGrid strokeDasharray="3 3" strokeOpacity={0.15} />
                      <XAxis dataKey="label" tick={{ fontSize: 9 }} />
                      <YAxis tick={{ fontSize: 10 }} />
                      <Tooltip />
                      <Bar dataKey="count" fill="#A6192E" radius={[3, 3, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* 4. Encoding, Date Extraction & Feature Engineering */}
        <div className="rounded-2xl border border-[#E4E4E7] dark:border-[#242733] bg-white dark:bg-[#13151C] p-6 space-y-4">
          <h2 className="text-base font-semibold text-[#171717] dark:text-[#F4F4F6]">
            4. Codificación e ingeniería de características
          </h2>

          <div className="flex gap-2">
            <select value={oheCol} onChange={(e) => setOheCol(e.target.value)} className={`flex-1 ${SELECT_CLS}`}>
              <option value="">Codificación One-Hot (categórica)...</option>
              {catCols.map((c) => (
                <option key={c.name} value={c.name}>
                  {c.name} ({c.uniqueCount} categorías)
                </option>
              ))}
            </select>
            <PrimaryButton
              variant="secondary"
              disabled={!oheCol}
              onClick={() => runTransform(() => applyOneHotEncoding(table, oheCol))}
              className="text-xs"
            >
              One-Hot
            </PrimaryButton>
          </div>

          <div className="flex gap-2">
            <select value={dateCol} onChange={(e) => setDateCol(e.target.value)} className={`flex-1 ${SELECT_CLS}`}>
              <option value="">Extraer año/mes/día de fecha...</option>
              {temporalCols.map((c) => (
                <option key={c.name} value={c.name}>
                  {c.name}
                </option>
              ))}
            </select>
            <PrimaryButton
              variant="secondary"
              disabled={!dateCol}
              onClick={() => runTransform(() => applyDateExtraction(table, dateCol))}
              className="text-xs"
            >
              Extraer fechas
            </PrimaryButton>
          </div>

          {temporalCols.length >= 2 && (
            <div className="pt-3 border-t border-[#E4E4E7] dark:border-[#242733] space-y-2">
              <div className="text-xs font-medium text-[#52525B] dark:text-[#A1A1AA]">
                Calcular duración entre dos fechas (en días)
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                <select value={durStartCol} onChange={(e) => setDurStartCol(e.target.value)} className={SELECT_CLS}>
                  <option value="">Fecha inicio...</option>
                  {temporalCols.map((c) => (
                    <option key={c.name} value={c.name}>
                      {c.name}
                    </option>
                  ))}
                </select>
                <select value={durEndCol} onChange={(e) => setDurEndCol(e.target.value)} className={SELECT_CLS}>
                  <option value="">Fecha fin...</option>
                  {temporalCols.map((c) => (
                    <option key={c.name} value={c.name}>
                      {c.name}
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  value={durName}
                  onChange={(e) => setDurName(e.target.value)}
                  placeholder="duracion_dias"
                  className={SELECT_CLS}
                />
                <PrimaryButton
                  variant="secondary"
                  disabled={!durStartCol || !durEndCol || durStartCol === durEndCol}
                  onClick={() => runTransform(() => applyDateDurationFeature(table, durStartCol, durEndCol, durName))}
                  className="text-xs"
                >
                  Calcular días
                </PrimaryButton>
              </div>
            </div>
          )}

          <div className="pt-3 border-t border-[#E4E4E7] dark:border-[#242733] space-y-2.5">
            <div className="text-xs font-medium text-[#52525B] dark:text-[#A1A1AA]">Crear variable derivada</div>
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
              <input
                type="text"
                value={featName}
                onChange={(e) => setFeatName(e.target.value)}
                placeholder="Nombre"
                className={SELECT_CLS}
              />
              <select value={featLeft} onChange={(e) => setFeatLeft(e.target.value)} className={SELECT_CLS}>
                <option value="">Var A...</option>
                {numericCols.map((c) => (
                  <option key={c.name} value={c.name}>
                    {c.name}
                  </option>
                ))}
              </select>
              <select
                value={featOp}
                onChange={(e) => setFeatOp(e.target.value as typeof featOp)}
                className={SELECT_CLS}
              >
                <option value="div">/ (División)</option>
                <option value="mul">* (Producto)</option>
                <option value="add">+ (Suma)</option>
                <option value="sub">- (Resta)</option>
                <option value="gt_threshold">&gt; Umbral (Binaria)</option>
              </select>
              <input
                type="text"
                value={featRight}
                onChange={(e) => setFeatRight(e.target.value)}
                placeholder="Columna o #..."
                className={SELECT_CLS}
              />
              <PrimaryButton
                variant="secondary"
                disabled={!featName || !featLeft || !featRight}
                onClick={() => runTransform(() => applyDerivedFeature(table, featName, featLeft, featOp, featRight))}
                className="text-xs"
              >
                Crear
              </PrimaryButton>
            </div>
          </div>
        </div>

        {/* 5. Privacy, Anonymization & Drop Column */}
        <div className="rounded-2xl border border-[#E4E4E7] dark:border-[#242733] bg-white dark:bg-[#13151C] p-6 space-y-4">
          <h2 className="text-base font-semibold text-[#171717] dark:text-[#F4F4F6]">
            5. Privacidad, anonimización y selección de variables
          </h2>
          <p className="text-xs text-[#71717A] dark:text-[#A1A1AA]">
            Seudonimiza identificadores sensibles localmente o elimina variables redundantes (puedes revertir con &quot;Revertir cambios&quot;).
          </p>
          <div className="flex flex-wrap gap-2">
            <select value={dropCol} onChange={(e) => setDropCol(e.target.value)} className={`flex-1 ${SELECT_CLS}`}>
              <option value="">Selecciona variable...</option>
              {table.columns.map((c) => (
                <option key={c.name} value={c.name}>
                  {c.name} ({c.type})
                </option>
              ))}
            </select>
            <PrimaryButton
              variant="secondary"
              disabled={!dropCol}
              onClick={() => runTransform(() => anonymizeColumn(table, dropCol))}
              className="text-xs"
            >
              Anonimizar
            </PrimaryButton>
            <PrimaryButton
              variant="danger"
              disabled={!dropCol}
              onClick={() => {
                runTransform(() => dropColumnsFromTable(table, [dropCol]));
                setDropCol('');
              }}
              className="text-xs"
            >
              <Trash2 className="w-3.5 h-3.5" /> Eliminar
            </PrimaryButton>
          </div>
        </div>
      </div>

      {/* Transformation History Log */}
      <div className="rounded-2xl border border-[#E4E4E7] dark:border-[#242733] bg-white dark:bg-[#13151C] p-6 space-y-4">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2">
            <History className="w-4 h-4 text-[#A6192E] dark:text-[#E14D63]" />
            <h2 className="text-base font-semibold text-[#171717] dark:text-[#F4F4F6]">
              Historial de transformaciones ({tableHistory.length})
            </h2>
          </div>
          {activeProject.tableSnapshots[table.id] && (
            <PrimaryButton variant="secondary" onClick={handleRestoreOriginal} className="!py-1.5 !px-3 text-xs">
              <RotateCcw className="w-3.5 h-3.5" />
              Revertir último bloque
            </PrimaryButton>
          )}
        </div>
        {tableHistory.length === 0 ? (
          <p className="text-xs text-[#71717A]">Sin transformaciones registradas sobre esta base aún.</p>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-[#E4E4E7] dark:border-[#242733]">
            <table className="w-full text-xs text-left">
              <thead className="bg-[#FAF9F7] dark:bg-[#0D0F14]">
                <tr className="border-b border-[#E4E4E7] dark:border-[#242733] text-[11px] font-medium text-[#71717A] dark:text-[#A1A1AA]">
                  <th className="py-2.5 px-3">Hora</th>
                  <th className="py-2.5 px-3">Operación</th>
                  <th className="py-2.5 px-3">Variable</th>
                  <th className="py-2.5 px-3 text-right">Filas afectadas</th>
                  <th className="py-2.5 px-3">Justificación y resultado</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E4E4E7] dark:divide-[#242733]">
                {tableHistory.map((tr) => (
                  <tr key={tr.id} className="hover:bg-[#FAF9F7] dark:hover:bg-[#181B24]/60">
                    <td className="py-2.5 px-3 font-mono tabular-nums text-[#71717A]">
                      {new Date(tr.timestamp).toLocaleTimeString('es-CO')}
                    </td>
                    <td className="py-2.5 px-3 font-mono">{tr.type}</td>
                    <td className="py-2.5 px-3 font-mono font-semibold">{tr.column}</td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums">{tr.affectedRows}</td>
                    <td className="py-2.5 px-3">
                      <div className="text-[#171717] dark:text-[#F4F4F6]">{tr.resultSummary}</div>
                      <div className="text-[11px] text-[#71717A]">{tr.justification}</div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <ModuleFlowFooter
        stepNumber={5}
        prevModule="eda"
        prevLabel="Análisis exploratorio"
        nextModule="ml"
        nextLabel="Continuar a Machine Learning"
        nextHint="Entrena modelos de segmentación, predicción, clasificación o reglas de asociación."
      />
    </div>
  );
}
