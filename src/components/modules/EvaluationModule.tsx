import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Award,
  BarChart3,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Layers,
  Scale,
} from 'lucide-react';
import { useNexus } from '../../context/NexusContext';
import { validateModelEvidence } from '../../engine/analyticalIntelligence';
import { computeTableMetrics } from '../../engine/dataEngine';
import {
  ALGORITHM_META,
  analyzeModelRun,
  buildComparableGroups,
  ErrorCostPreference,
  getSegmentDisplayName,
} from '../../engine/mlGuide';
import { ModelRun } from '../../types/nexus';
import { ContextualMlAiBar } from '../assistant/ContextualMlAiBar';
import { EmptyState, ModuleFlowFooter, PrimaryButton, SectionHeader, StatusNotice } from '../ui/CommonUi';
import { HelpTooltip } from '../ui/HelpTooltip';

const COST_PREFERENCES: Array<{ id: ErrorCostPreference; label: string; hint: string }> = [
  {
    id: 'balanced',
    label: 'Equilibrio integral',
    hint: 'Pondera desempeño equilibrado entre clases o menor error global fuera de muestra.',
  },
  {
    id: 'avoid_fn',
    label: 'No dejar escapar eventos reales (menor FN)',
    hint: 'Prioriza cobertura (Recall) cuando perder un caso positivo cuesta mucho más que una alerta extra.',
  },
  {
    id: 'avoid_fp',
    label: 'Evitar falsas alarmas (menor FP)',
    hint: 'Prioriza precisión cuando el presupuesto de contacto o intervención es limitado.',
  },
  {
    id: 'interpretability',
    label: 'Priorizar reglas explicables',
    hint: 'Favorece modelos auditables con reglas explícitas o coeficientes simples.',
  },
];

export function EvaluationModule() {
  const { activeProject, updateTableInProject, setActiveModule, settings } = useNexus();
  const isGuided = settings.mode === 'guided';

  const [selectedRunId, setSelectedRunId] = useState<string>('');
  const [costPreference, setCostPreference] = useState<ErrorCostPreference>('balanced');
  const [expandedMetrics, setExpandedMetrics] = useState<Record<string, boolean>>({});
  const [message, setMessage] = useState<string | null>(null);
  const [metricFocus, setMetricFocus] = useState<string | undefined>(undefined);

  const runs = activeProject?.modelRuns ?? [];

  const activeRun: ModelRun | null = useMemo(() => {
    if (runs.length === 0) return null;
    if (selectedRunId) {
      const found = runs.find((r) => r.id === selectedRunId);
      if (found) return found;
    }
    return runs[0];
  }, [runs, selectedRunId]);

  const comparableGroups = useMemo(
    () => buildComparableGroups(runs, costPreference),
    [runs, costPreference]
  );

  const activeTable = activeProject?.tables[0];

  const analysis = useMemo(() => {
    if (!activeRun || !activeProject) return null;
    return analyzeModelRun(activeRun, activeProject.business, activeTable);
  }, [activeRun, activeProject, activeTable]);

  const activeEvidence = useMemo(() => {
    if (!activeRun || !activeProject) return null;
    return activeRun.evidenceValidation || validateModelEvidence(activeRun, activeTable, activeProject.business);
  }, [activeRun, activeProject, activeTable]);

  if (!activeProject || runs.length === 0 || !activeRun || !analysis) {
    return (
      <EmptyState
        icon={BarChart3}
        title="Sin modelos ejecutados para evaluar"
        description="Ejecuta al menos un modelo en Machine Learning para analizar su desempeño frente a referentes reales y comparar alternativas."
        actionLabel="Ir a Machine Learning"
        onAction={() => setActiveModule('ml')}
      />
    );
  }

  const handleEnrichFromEval = (run: ModelRun) => {
    const map = run.details.assignmentsByRowIndex as Record<number, number> | undefined;
    if (!map) return;
    const tbl = activeProject.tables.find((t) => t.id === run.tableId);
    if (!tbl) return;

    const clustersList = (run.details.clusters as Array<{ cluster: number }>) || [];
    const labelByCluster: Record<number, string> = {};
    const usedLabels = new Set<string>();
    for (const c of clustersList) {
      let lbl = getSegmentDisplayName(run, c.cluster);
      if (usedLabels.has(lbl)) {
        lbl = `${lbl} (#${c.cluster})`;
      }
      usedLabels.add(lbl);
      labelByCluster[c.cluster] = lbl;
    }

    const colName = `cluster_k${run.metrics.selectedK}`;
    const snap = tbl.rows.map((r) => ({ ...r }));
    const newRows = tbl.rows.map((r, idx) => ({
      ...r,
      [colName]: map[idx] !== undefined ? labelByCluster[map[idx]] || `Segmento ${map[idx]}` : null,
    }));
    const sampleLabels = Object.values(labelByCluster).slice(0, 4);
    const cols = tbl.columns.some((c) => c.name === colName)
      ? tbl.columns.map((c) =>
          c.name === colName
            ? {
                ...c,
                sampleValues: sampleLabels,
                description: `Segmento asignado por ${run.name}: ${Object.values(labelByCluster).join(', ')}`,
                analyticalUtility: 'Variable categórica de segmentación generada por K-Means',
              }
            : c
        )
      : [
          ...tbl.columns,
          {
            name: colName,
            detectedType: 'categorical_nominal' as const,
            type: 'categorical_nominal' as const,
            isFactor: true,
            missingCount: 0,
            missingPct: 0,
            uniqueCount: Number(run.metrics.selectedK),
            sampleValues: sampleLabels,
            description: `Segmento asignado por ${run.name}: ${Object.values(labelByCluster).join(', ')}`,
            analyticalUtility: 'Variable categórica de segmentación generada por K-Means',
          },
        ];
    const { duplicateCount, qualityScore } = computeTableMetrics(newRows, cols);
    updateTableInProject(
      {
        ...tbl,
        rows: newRows,
        columns: cols,
        duplicateCount,
        qualityScore,
        version: tbl.version + 1,
        updatedAt: new Date().toISOString(),
      },
      snap
    );
    setMessage(
      `Columna "${colName}" guardada en "${tbl.name}" con los nombres de cada segmento (${Object.values(labelByCluster).join(', ')}).`
    );
  };

  const activeGroup = comparableGroups.find((g) => g.runs.some((r) => r.id === activeRun.id));
  const kmeansRunWithMap = runs.find((r) => r.algorithm === 'kmeans' && r.details.assignmentsByRowIndex);

  return (
    <div className="space-y-6 animate-settle">
      <SectionHeader
        kicker="Fase 5 de CRISP-DM · Validación comparativa y contextual"
        title="07. Evaluación de modelos"
        subtitle={
          isGuided
            ? 'Comprende cómo rinde cada modelo frente a referentes reales, dónde falla y cuál conviene elegir según el costo de equivocarse en tu negocio.'
            : 'Auditoría técnica comparativa bajo condiciones equivalentes, análisis de línea base, costo de errores y recomendaciones de ajuste.'
        }
        actions={
          <>
            <PrimaryButton variant="secondary" onClick={() => setActiveModule('ml')}>
              <ArrowLeft className="w-4 h-4" />
              Ajustar o ejecutar otro modelo
            </PrimaryButton>
            <PrimaryButton onClick={() => setActiveModule('bi')}>
              Continuar a Inteligencia de Negocios
              <ArrowRight className="w-4 h-4" />
            </PrimaryButton>
          </>
        }
      />

      {message && <StatusNotice variant="success" title="Integración entre modelos" message={message} />}
      {runs.some((r) => r.isStale) && (
        <StatusNotice
          variant="warning"
          title="Modelos desactualizados por cambios en datos"
          message="Algunas corridas se entrenaron antes de la última transformación. Re-ejecútalas en Machine Learning para comparar sobre exactamente la misma versión."
        />
      )}

      {/* ================================================================== */}
      {/* MODEL SELECTOR + BUSINESS ERROR COST CRITERION                     */}
      {/* ================================================================== */}
      <div className="rounded-2xl border border-[#E4E4E7] dark:border-[#242733] bg-white dark:bg-[#13151C] p-5 space-y-4">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-end">
          <div className="lg:col-span-6">
            <label className="block text-xs font-semibold text-[#171717] dark:text-[#F4F4F6] mb-1.5">
              Modelo en evaluación ({runs.length} ejecutado{runs.length > 1 ? 's' : ''})
            </label>
            <select
              value={activeRun.id}
              onChange={(e) => {
                setSelectedRunId(e.target.value);
                setMetricFocus(undefined);
              }}
              className="w-full px-3 py-2 text-xs sm:text-sm rounded-lg border border-[#E4E4E7] dark:border-[#2E3240] bg-[#FAF9F7] dark:bg-[#0B0C10]"
            >
              {runs.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name} · {ALGORITHM_META[r.algorithm].shortTitle} · {r.tableName} (v{r.tableVersionAtRun})
                  {r.isStale ? ' [Desactualizado]' : ''}
                </option>
              ))}
            </select>
          </div>

          <div className="lg:col-span-6">
            <label className="block text-xs font-semibold text-[#171717] dark:text-[#F4F4F6] mb-1.5">
              Criterio empresarial para recomendar el mejor modelo
            </label>
            <select
              value={costPreference}
              onChange={(e) => setCostPreference(e.target.value as ErrorCostPreference)}
              className="w-full px-3 py-2 text-xs sm:text-sm rounded-lg border border-[#E4E4E7] dark:border-[#2E3240] bg-[#FAF9F7] dark:bg-[#0B0C10]"
            >
              {COST_PREFERENCES.map((cp) => (
                <option key={cp.id} value={cp.id}>
                  {cp.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        <p className="text-xs text-[#71717A] dark:text-[#A1A1AA]">
          <Scale className="w-3.5 h-3.5 inline mr-1.5 text-[#A6192E] dark:text-[#E14D63]" />
          {COST_PREFERENCES.find((c) => c.id === costPreference)?.hint} No existen umbrales universales mágicos: evaluamos cada métrica frente a la línea base real de tus datos y el costo operativo de equivocarse.
        </p>
      </div>

      {/* ================================================================== */}
      {/* 5-GATE EVIDENCE VALIDATION MATRIX                                  */}
      {/* ================================================================== */}
      {activeEvidence && (
        <section className="rounded-2xl border border-[#E4E4E7] dark:border-[#242733] bg-white dark:bg-[#13151C] p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 pb-3 border-b border-[#E4E4E7] dark:border-[#242733]">
            <div>
              <div className="text-xs font-medium text-[#A6192E] dark:text-[#E14D63]">
                Matriz de validación de evidencia (5 compuertas)
              </div>
              <h2 className="text-base font-semibold text-[#171717] dark:text-[#F4F4F6]">
                {activeEvidence.classificationLabel}
              </h2>
              <p className="text-xs text-[#52525B] dark:text-[#A1A1AA] mt-0.5">{activeEvidence.summary}</p>
            </div>
            <span
              className={`px-3 py-1 rounded-md text-xs font-semibold border shrink-0 ${
                activeEvidence.supportsCommercialAction
                  ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                  : 'border-red-500/40 bg-red-500/10 text-red-700 dark:text-red-300'
              }`}
            >
              {activeEvidence.supportsCommercialAction ? 'Apto para piloto / exploración' : 'No apto para acción comercial'}
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-5 gap-3 text-xs">
            {activeEvidence.gates.map((g) => (
              <div
                key={g.gate}
                className={`rounded-xl border p-3.5 space-y-1.5 ${
                  g.passed
                    ? 'border-emerald-500/30 bg-[#FAF9F7] dark:bg-[#0D0F14]'
                    : 'border-amber-500/40 bg-amber-500/5'
                }`}
              >
                <div className="flex items-center justify-between gap-1 font-semibold">
                  <span>{g.label}</span>
                  <span className={g.passed ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'}>
                    {g.passed ? 'Aprobada' : 'Observación'}
                  </span>
                </div>
                <p className="text-[11px] text-[#52525B] dark:text-[#A1A1AA] leading-relaxed">{g.detail}</p>
              </div>
            ))}
          </div>

          {(activeEvidence.controllableLevers.length > 0 || activeEvidence.nonControllableFactors.length > 0) && (
            <div className="flex flex-wrap gap-x-6 gap-y-1 text-xs text-[#52525B] dark:text-[#A1A1AA]">
              <span>
                <strong className="text-[#171717] dark:text-[#F4F4F6]">Palancas intervenibles:</strong>{' '}
                {activeEvidence.controllableLevers.length > 0 ? activeEvidence.controllableLevers.join(', ') : 'Ninguna'}
              </span>
              {activeEvidence.nonControllableFactors.length > 0 && (
                <span>
                  <strong className="text-amber-700 dark:text-amber-400">Factores no controlables:</strong>{' '}
                  {activeEvidence.nonControllableFactors.join(', ')}
                </span>
              )}
            </div>
          )}

          {activeEvidence.recommendedNextSteps.length > 0 && (
            <StatusNotice
              variant={activeEvidence.supportsCommercialAction ? 'info' : 'warning'}
              title="Siguientes pasos metodológicos sugeridos"
              message={activeEvidence.recommendedNextSteps.join(' · ')}
            />
          )}
        </section>
      )}

      {/* ================================================================== */}
      {/* 7 GUIDING QUESTIONS FOR NON-EXPERT INTERPRETATION                  */}
      {/* ================================================================== */}
      <section className="space-y-3">
        <div>
          <div className="text-xs font-medium text-[#A6192E] dark:text-[#E14D63]">
            Diagnóstico integral · {ALGORITHM_META[activeRun.algorithm].title}
          </div>
          <h2 className="text-base font-semibold text-[#171717] dark:text-[#F4F4F6]">
            Siete preguntas clave sobre &ldquo;{activeRun.name}&rdquo;
          </h2>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {[
            {
              num: '01',
              title: '¿Qué descubrimos?',
              summary: analysis.headline,
              points: analysis.executiveConclusions,
            },
            {
              num: '02',
              title: '¿Qué tan bien funciona?',
              summary: analysis.fourQuestions.howWell.summary,
              points: analysis.fourQuestions.howWell.points,
            },
            {
              num: '03',
              title: '¿En qué situaciones funciona mejor?',
              summary: analysis.fourQuestions.whenBest.summary,
              points: analysis.fourQuestions.whenBest.points,
            },
            {
              num: '04',
              title: '¿Dónde se equivoca?',
              summary: analysis.fourQuestions.limitationsAndErrors.summary,
              points: analysis.fourQuestions.limitationsAndErrors.points.slice(0, 2),
            },
            {
              num: '05',
              title: '¿Cuáles son sus limitaciones?',
              summary: ALGORITHM_META[activeRun.algorithm].limitations,
              points: analysis.metricsCatalog.slice(0, 3).map((m) => `${m.technicalName}: ${m.limitations}`),
            },
            {
              num: '06',
              title: '¿Cómo utilizar los resultados?',
              summary: analysis.fourQuestions.howToUseAndImprove.summary,
              points: analysis.fourQuestions.howToUseAndImprove.points.slice(0, 2),
            },
            {
              num: '07',
              title: '¿Cómo mejorar el modelo?',
              summary: 'Acciones concretas de datos, variables y calibración antes de desplegar.',
              points: analysis.metricsCatalog.slice(0, 3).map((m) => `${m.friendlyName}: ${m.improvementTip}`),
            },
          ].map((q) => (
            <div
              key={q.num}
              className="rounded-2xl border border-[#E4E4E7] dark:border-[#242733] bg-white dark:bg-[#13151C] p-5 space-y-3"
            >
              <div className="flex items-baseline gap-2.5">
                <span className="font-mono text-xs font-semibold text-[#A6192E] dark:text-[#E14D63]">
                  {q.num}
                </span>
                <h3 className="text-sm font-semibold text-[#171717] dark:text-[#F4F4F6]">{q.title}</h3>
              </div>
              <p className="text-xs sm:text-[13px] text-[#171717] dark:text-[#F4F4F6] leading-relaxed">
                {q.summary}
              </p>
              <ul className="space-y-1.5 text-xs text-[#52525B] dark:text-[#A1A1AA] pt-2 border-t border-[#E4E4E7] dark:border-[#242733]">
                {q.points.map((pt, idx) => (
                  <li key={idx} className="leading-relaxed">
                    • {pt}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </section>

      {/* ================================================================== */}
      {/* DIFFERENTIATED METRICS WITH BASELINES & BUSINESS INTERPRETATION    */}
      {/* ================================================================== */}
      <section className="rounded-2xl border border-[#E4E4E7] dark:border-[#242733] bg-white dark:bg-[#13151C] p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 pb-3 border-b border-[#E4E4E7] dark:border-[#242733]">
          <div>
            <div className="text-xs font-medium text-[#A6192E] dark:text-[#E14D63]">
              Métricas específicas de {ALGORITHM_META[activeRun.algorithm].shortTitle}
            </div>
            <h2 className="text-base font-semibold text-[#171717] dark:text-[#F4F4F6]">
              Qué significa cada cifra, su punto de referencia y cómo mejorarla
            </h2>
          </div>
          {!isGuided && (
            <button
              type="button"
              onClick={() => {
                const allOpen = analysis.metricsCatalog.every((m) => expandedMetrics[m.key]);
                const next: Record<string, boolean> = {};
                analysis.metricsCatalog.forEach((m) => {
                  next[m.key] = !allOpen;
                });
                setExpandedMetrics(next);
              }}
              className="text-xs font-medium text-[#A6192E] dark:text-[#E14D63] hover:underline self-start sm:self-auto"
            >
              Alternar detalle de todas las métricas
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {analysis.metricsCatalog.map((mc) => {
            const isOpen = isGuided ? expandedMetrics[mc.key] ?? true : expandedMetrics[mc.key] ?? false;
            return (
              <div
                key={mc.key}
                className="rounded-xl border border-[#E4E4E7] dark:border-[#242733] bg-[#FAF9F7] dark:bg-[#0D0F14] p-4 space-y-2.5"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-[#171717] dark:text-[#F4F4F6]">
                      {mc.friendlyName}
                    </div>
                    <div className="text-[11px] font-mono text-[#71717A] dark:text-[#A1A1AA]">
                      {mc.technicalName}
                    </div>
                  </div>
                  <div className="text-lg font-bold font-mono tabular-nums text-[#A6192E] dark:text-[#E14D63] shrink-0">
                    {mc.valueFormatted}
                  </div>
                </div>

                <p className="text-xs text-[#52525B] dark:text-[#A1A1AA] leading-relaxed">
                  {mc.plainExplanation}
                </p>

                <div className="flex items-center justify-between pt-1">
                  <button
                    type="button"
                    onClick={() =>
                      setExpandedMetrics((prev) => ({ ...prev, [mc.key]: !isOpen }))
                    }
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-[#171717] dark:text-[#F4F4F6] hover:text-[#A6192E] dark:hover:text-[#E14D63]"
                  >
                    {isOpen ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
                    {isOpen ? 'Ocultar contexto y referencia' : 'Ver interpretación, referente y mejoras'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setMetricFocus(`${mc.technicalName} (${mc.friendlyName}) = ${mc.valueFormatted}`)}
                    className="text-[11px] font-medium text-[#A6192E] dark:text-[#E14D63] hover:underline"
                  >
                    Fijar para IA
                  </button>
                </div>

                {isOpen && (
                  <div className="space-y-2 pt-2.5 border-t border-[#E4E4E7] dark:border-[#242733] text-xs">
                    <div>
                      <span className="font-semibold text-[#171717] dark:text-[#F4F4F6]">En tu negocio: </span>
                      <span className="text-[#52525B] dark:text-[#A1A1AA]">{mc.businessInterpretation}</span>
                    </div>
                    <div>
                      <span className="font-semibold text-[#171717] dark:text-[#F4F4F6]">Referencia base: </span>
                      <span className="text-[#52525B] dark:text-[#A1A1AA]">{mc.baselineComparison}</span>
                    </div>
                    <div>
                      <span className="font-semibold text-[#171717] dark:text-[#F4F4F6]">Limitación: </span>
                      <span className="text-[#52525B] dark:text-[#A1A1AA]">{mc.limitations}</span>
                    </div>
                    <div>
                      <span className="font-semibold text-[#A6192E] dark:text-[#E14D63]">Cómo mejorarla: </span>
                      <span className="text-[#52525B] dark:text-[#A1A1AA]">{mc.improvementTip}</span>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* ================================================================== */}
      {/* COMPARABLE MODEL GROUPS & FAIR COMPARISON VALIDATOR                */}
      {/* ================================================================== */}
      <section className="space-y-4">
        <div>
          <div className="text-xs font-medium text-[#A6192E] dark:text-[#E14D63]">
            Comparación bajo condiciones compatibles
          </div>
          <h2 className="text-base font-semibold text-[#171717] dark:text-[#F4F4F6]">
            Comparativa de modelos compatibles ({comparableGroups.length} grupo{comparableGroups.length > 1 ? 's' : ''})
          </h2>
        </div>

        {comparableGroups.map((group) => {
          const isSupervisedClass = group.family === 'classification';
          const isReg = group.family === 'regression';
          const isKm = group.family === 'clustering';

          return (
            <div
              key={group.groupId}
              className="rounded-2xl border border-[#E4E4E7] dark:border-[#242733] bg-white dark:bg-[#13151C] p-6 space-y-4"
            >
              <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
                <div>
                  <h3 className="text-sm font-semibold text-[#171717] dark:text-[#F4F4F6]">{group.title}</h3>
                  <div className="text-xs text-[#71717A] dark:text-[#A1A1AA] mt-0.5">
                    {group.runs.length} modelo(s) en este objetivo ·{' '}
                    {group.conditionChecks.warnings.length === 0 ? (
                      <span className="text-emerald-700 dark:text-emerald-400 font-medium inline-flex items-center gap-1">
                        <CheckCircle2 className="w-3.5 h-3.5" /> Condiciones idénticas verificadas
                      </span>
                    ) : (
                      <span className="text-amber-700 dark:text-amber-400 font-medium inline-flex items-center gap-1">
                        <AlertTriangle className="w-3.5 h-3.5" /> Revisar diferencias de condición
                      </span>
                    )}
                  </div>
                </div>
              </div>

              {group.conditionChecks.warnings.length > 0 && (
                <StatusNotice
                  variant="warning"
                  title="Condiciones de comparación no idénticas"
                  message={group.conditionChecks.warnings.join(' ')}
                />
              )}

              {/* Winner recommendation aligned to business objective & error cost */}
              <div className="rounded-xl border border-[#A6192E]/35 bg-[#FAF9F7] dark:bg-[#0D0F14] p-4 flex items-start gap-3">
                <Award className="w-4 h-4 text-[#A6192E] dark:text-[#E14D63] shrink-0 mt-0.5" />
                <div className="text-xs space-y-1">
                  <div className="font-semibold text-[#171717] dark:text-[#F4F4F6]">
                    Recomendación según objetivo y costo de errores
                  </div>
                  <p className="text-[#52525B] dark:text-[#A1A1AA] leading-relaxed">{group.recommendationReason}</p>
                </div>
              </div>

              {/* Comparable metrics table strictly tailored to the algorithm family */}
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-right font-mono tabular-nums">
                  <thead>
                    <tr className="border-b border-[#E4E4E7] dark:border-[#242733] text-[#71717A]">
                      <th className="py-2 pr-3 text-left font-sans">Modelo</th>
                      <th className="py-2 px-2 text-left font-sans">Evidencia</th>
                      <th className="py-2 px-2 text-left font-sans">Versión / Split</th>
                      {isSupervisedClass && (
                        <>
                          <th className="py-2 px-2">
                            <span className="inline-flex items-center gap-1">
                              Balanced Acc. <HelpTooltip conceptKey="accuracy" />
                            </span>
                          </th>
                          <th className="py-2 px-2">
                            <span className="inline-flex items-center gap-1">
                              Recall <HelpTooltip conceptKey="recall" />
                            </span>
                          </th>
                          <th className="py-2 px-2">
                            <span className="inline-flex items-center gap-1">
                              Precision <HelpTooltip conceptKey="precision" />
                            </span>
                          </th>
                          <th className="py-2 px-2">
                            <span className="inline-flex items-center gap-1">
                              F1 <HelpTooltip conceptKey="f1_score" />
                            </span>
                          </th>
                          <th className="py-2 pl-2">ROC-AUC</th>
                        </>
                      )}
                      {isReg && (
                        <>
                          <th className="py-2 px-2">
                            <span className="inline-flex items-center gap-1">
                              R² Prueba <HelpTooltip conceptKey="r2" />
                            </span>
                          </th>
                          <th className="py-2 px-2">R² Train</th>
                          <th className="py-2 px-2">
                            <span className="inline-flex items-center gap-1">
                              RMSE <HelpTooltip conceptKey="rmse" />
                            </span>
                          </th>
                          <th className="py-2 pl-2">
                            <span className="inline-flex items-center gap-1">
                              MAE <HelpTooltip conceptKey="mae" />
                            </span>
                          </th>
                        </>
                      )}
                      {isKm && (
                        <>
                          <th className="py-2 px-2">K</th>
                          <th className="py-2 px-2">
                            <span className="inline-flex items-center gap-1">
                              Silueta <HelpTooltip conceptKey="silhouette" />
                            </span>
                          </th>
                          <th className="py-2 px-2">Estabilidad</th>
                          <th className="py-2 px-2">Gap</th>
                          <th className="py-2 pl-2">Inercia</th>
                        </>
                      )}
                      {group.family === 'association' && (
                        <>
                          <th className="py-2 px-2">Canastas</th>
                          <th className="py-2 px-2">Reglas</th>
                          <th className="py-2 px-2">
                            <span className="inline-flex items-center gap-1">
                              Lift prom. <HelpTooltip conceptKey="lift" />
                            </span>
                          </th>
                          <th className="py-2 pl-2">Lift máx.</th>
                        </>
                      )}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E4E4E7] dark:divide-[#242733]">
                    {group.runs.map((r) => {
                      const isWinner = r.id === group.recommendedRunId;
                      const isActive = r.id === activeRun.id;
                      const runEv = r.evidenceValidation || validateModelEvidence(r, activeTable, activeProject.business);
                      return (
                        <tr
                          key={r.id}
                          onClick={() => setSelectedRunId(r.id)}
                          className={`cursor-pointer transition-colors ${
                            isActive
                              ? 'bg-[#A6192E]/[0.06] dark:bg-[#A6192E]/15'
                              : 'hover:bg-[#FAF9F7] dark:hover:bg-[#181B24]'
                          }`}
                        >
                          <td className="py-2.5 pr-3 text-left font-sans">
                            <div className="font-semibold text-[#171717] dark:text-[#F4F4F6]">
                              {r.name}
                              {isWinner && group.runs.length > 1 && runEv.supportsCommercialAction && (
                                <span className="ml-2 text-[11px] font-medium text-[#A6192E] dark:text-[#E14D63]">
                                  · Recomendado
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="py-2.5 px-2 text-left font-sans">
                            <span
                              className={`text-[11px] font-medium ${
                                runEv.supportsCommercialAction
                                  ? 'text-emerald-700 dark:text-emerald-400'
                                  : 'text-red-700 dark:text-red-400'
                              }`}
                            >
                              {runEv.supportsCommercialAction ? runEv.classificationLabel : 'No apto para BI'}
                            </span>
                          </td>
                          <td className="py-2.5 px-2 text-left text-[#71717A]">
                            v{r.tableVersionAtRun}
                            {r.splitConfig ? ` · ${r.splitConfig.method} (${Math.round(r.splitConfig.trainRatio * 100)}%)` : ''}
                          </td>
                          {isSupervisedClass && (
                            <>
                              <td className="py-2.5 px-2 font-semibold">{(Number(r.metrics.balancedAccuracy) * 100).toFixed(1)}%</td>
                              <td className="py-2.5 px-2">{(Number(r.metrics.recall) * 100).toFixed(1)}%</td>
                              <td className="py-2.5 px-2">{(Number(r.metrics.precision) * 100).toFixed(1)}%</td>
                              <td className="py-2.5 px-2">{r.metrics.f1}</td>
                              <td className="py-2.5 pl-2 font-semibold">{r.metrics.rocAuc}</td>
                            </>
                          )}
                          {isReg && (
                            <>
                              <td className="py-2.5 px-2 font-semibold">{(Number(r.metrics.r2Test) * 100).toFixed(1)}%</td>
                              <td className="py-2.5 px-2">{(Number(r.metrics.r2Train) * 100).toFixed(1)}%</td>
                              <td className="py-2.5 px-2 font-semibold">{r.metrics.rmseTest}</td>
                              <td className="py-2.5 pl-2">{r.metrics.maeTest}</td>
                            </>
                          )}
                          {isKm && (
                            <>
                              <td className="py-2.5 px-2">{r.metrics.selectedK}</td>
                              <td className="py-2.5 px-2 font-semibold">{r.metrics.silhouette}</td>
                              <td className="py-2.5 px-2">{(Number(r.metrics.stability) * 100).toFixed(1)}%</td>
                              <td className="py-2.5 px-2">{r.metrics.gapStatistic}</td>
                              <td className="py-2.5 pl-2">{r.metrics.inertia}</td>
                            </>
                          )}
                          {group.family === 'association' && (
                            <>
                              <td className="py-2.5 px-2">{r.metrics.totalBaskets}</td>
                              <td className="py-2.5 px-2 font-semibold">{r.metrics.rulesCount}</td>
                              <td className="py-2.5 px-2">{r.metrics.avgLift}x</td>
                              <td className="py-2.5 pl-2 font-semibold">{r.metrics.maxLift}x</td>
                            </>
                          )}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          );
        })}
      </section>

      {/* Cross-model Cluster Enrichment */}
      {kmeansRunWithMap && (
        <div className="rounded-2xl border border-[#E4E4E7] dark:border-[#242733] bg-white dark:bg-[#13151C] p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <div className="text-sm font-semibold text-[#171717] dark:text-[#F4F4F6]">
              Integración entre modelos (Enriquecimiento con K-Means)
            </div>
            <p className="text-xs text-[#71717A] dark:text-[#A1A1AA] mt-0.5">
              Agrega la columna <span className="font-mono">cluster_k{String(kmeansRunWithMap.metrics.selectedK)}</span> a{' '}
              &ldquo;{kmeansRunWithMap.tableName}&rdquo; para reutilizar los segmentos en modelos supervisados o Apriori.
            </p>
          </div>
          <PrimaryButton variant="secondary" onClick={() => handleEnrichFromEval(kmeansRunWithMap)}>
            <Layers className="w-4 h-4 text-[#A6192E] dark:text-[#E14D63]" />
            Guardar clusters en tabla
          </PrimaryButton>
        </div>
      )}

      {/* Contextual AI Assistant */}
      <ContextualMlAiBar
        project={activeProject}
        mode={settings.mode}
        activeModule="evaluation"
        algorithmId={activeRun.algorithm}
        selectedRun={activeRun}
        comparisonRuns={activeGroup?.runs}
        metricFocus={metricFocus}
      />

      <ModuleFlowFooter
        stepNumber={7}
        prevModule="ml"
        prevLabel="Machine Learning"
        nextModule="bi"
        nextLabel="Continuar a Inteligencia de Negocios"
        nextHint="Convierte el modelo seleccionado en segmentos y planes estratégicos."
      />
    </div>
  );
}
