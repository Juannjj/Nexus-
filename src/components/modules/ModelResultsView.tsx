import React, { useEffect, useMemo, useState } from 'react';
import { Check, ChevronDown, ChevronRight, Layers, Pencil, RotateCcw, Sparkles } from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  PolarAngleAxis,
  PolarGrid,
  Radar,
  RadarChart,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { parseNumberSafe } from '../../engine/dataEngine';
import { AssociationRule, CartNode } from '../../engine/mlEngine';
import { analyzeModelRun, getSegmentDescription, getSegmentDisplayName } from '../../engine/mlGuide';
import { BusinessContext, DataTable, ExperienceMode, ModelRun } from '../../types/nexus';
import { CHART_COLORS, ClusterArchetypeSvg, PrimaryButton, StatusNotice } from '../ui/CommonUi';
import { HelpTooltip } from '../ui/HelpTooltip';

function CartTreeViewer({ node }: { node: CartNode }) {
  const [expanded, setExpanded] = useState(node.depth < 2);
  const label = node.isLeaf
    ? `Hoja → Clase ${node.predictedClass} (P=${(node.posProbability * 100).toFixed(1)}%, n=${node.samples})`
    : `Si ${node.splitFeature} ${node.splitOperator} ${node.splitThreshold} (n=${node.samples}, imp=${node.impurity.toFixed(3)})`;

  return (
    <div className="ml-3 pl-3 border-l border-[#E4E4E7] dark:border-[#262934] my-1 text-xs">
      <div className="flex items-center gap-1.5 py-1">
        {!node.isLeaf ? (
          <button type="button" onClick={() => setExpanded((e) => !e)} className="text-[#71717A]">
            {expanded ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
          </button>
        ) : (
          <span className="w-3.5 inline-block" />
        )}
        <span className={node.isLeaf ? 'font-mono text-[#A6192E] dark:text-[#E14D63] font-semibold' : 'font-mono'}>
          {label}
        </span>
      </div>
      {!node.isLeaf && expanded && node.left && node.right && (
        <div>
          <CartTreeViewer node={node.left} />
          <CartTreeViewer node={node.right} />
        </div>
      )}
    </div>
  );
}

export function ModelResultsView({
  run,
  table,
  business,
  mode,
  aiLoading,
  onInterpretWithAi,
  onEnrichClusters,
  onSelectK,
  onCompareEvaluation,
  onRenameSegment,
}: {
  run: ModelRun;
  table?: DataTable;
  business: BusinessContext;
  mode: ExperienceMode;
  aiLoading: boolean;
  onInterpretWithAi: () => void;
  onEnrichClusters?: (run: ModelRun) => void;
  onSelectK?: (k: number) => void;
  onCompareEvaluation?: () => void;
  onRenameSegment?: (clusterIndex: number, newName: string) => void;
}) {
  const [showTechnical, setShowTechnical] = useState(mode === 'professional');
  const [apSort, setApSort] = useState<'lift' | 'confidence' | 'support' | 'count'>('lift');
  const [simSimpleX, setSimSimpleX] = useState<string>('0');
  const [simMultiValues, setSimMultiValues] = useState<Record<string, number>>({});
  const [editingCluster, setEditingCluster] = useState<number | null>(null);
  const [draftClusterName, setDraftClusterName] = useState<string>('');

  useEffect(() => {
    setShowTechnical(mode === 'professional');
  }, [mode]);

  useEffect(() => {
    if (run.algorithm === 'simple_linear') {
      const minX = Number(run.details.xMinTrain ?? 0);
      const maxX = Number(run.details.xMaxTrain ?? 0);
      setSimSimpleX(String(Number(((minX + maxX) / 2).toFixed(2))));
    } else if (run.algorithm === 'multiple_linear') {
      const defs = (run.details.featureDefaults as Array<{ name: string; mean: number }>) || [];
      const initSim: Record<string, number> = {};
      for (const d of defs) initSim[d.name] = d.mean;
      setSimMultiValues(initSim);
    }
  }, [run.id, run.algorithm, run.details]);

  const report = useMemo(() => analyzeModelRun(run, business, table), [run, business, table]);
  const ev = run.evidenceValidation || report.evidenceValidation;
  const unitLabel = String(run.config?.unitOfAnalysis || table?.understanding?.unitOfAnalysis || '');

  return (
    <div className="space-y-6">
      {/* ================================================================ */}
      {/* NIVEL 1 – RESUMEN EJECUTIVO                                      */}
      {/* ================================================================ */}
      <section className="rounded-2xl border border-[#E4E4E7] dark:border-[#242733] bg-white dark:bg-[#13151C] p-6 space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-4">
          <div className="space-y-1.5 min-w-0">
            <div className="text-xs font-medium text-[#A6192E] dark:text-[#E14D63]">
              Nivel 1 · Resumen ejecutivo · {run.tableName}
              {unitLabel ? ` · Unidad: ${unitLabel}` : ''}
              {run.trainSize
                ? ` · Entrenamiento ${run.trainSize} / Prueba ${run.testSize}`
                : ` · N = ${run.metrics.nObservations ?? run.metrics.totalBaskets}`}
              {run.isStale ? ' · Desactualizado (tabla modificada)' : ''}
            </div>
            <h2 className="text-lg sm:text-xl font-bold text-[#171717] dark:text-[#F4F4F6] tracking-tight">
              {run.name}
            </h2>
            <p className="text-sm text-[#171717] dark:text-[#F4F4F6] leading-relaxed max-w-3xl">
              {report.headline}
            </p>
          </div>

          <div className="flex items-center gap-2 flex-wrap shrink-0">
            {run.algorithm === 'kmeans' && onEnrichClusters && (
              <PrimaryButton
                variant="secondary"
                onClick={() => onEnrichClusters(run)}
                className="!py-1.5 !px-3 text-xs"
              >
                <Layers className="w-3.5 h-3.5" />
                Guardar clusters en tabla
              </PrimaryButton>
            )}
            <PrimaryButton onClick={onInterpretWithAi} loading={aiLoading} className="!py-1.5 !px-3 text-xs">
              <Sparkles className="w-3.5 h-3.5" />
              Interpretar con IA
            </PrimaryButton>
            {onCompareEvaluation && (
              <PrimaryButton variant="secondary" onClick={onCompareEvaluation} className="!py-1.5 !px-3 text-xs">
                Evaluar y comparar
              </PrimaryButton>
            )}
          </div>
        </div>

        {/* Executive KPI Grid */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 pt-4 border-t border-[#E4E4E7] dark:border-[#242733]">
          {report.executiveKpis.map((kpi) => (
            <div
              key={kpi.label}
              className="rounded-xl bg-[#FAF9F7] dark:bg-[#0D0F14] border border-[#E4E4E7] dark:border-[#242733] p-3.5"
            >
              <div className="text-[11px] font-medium text-[#71717A] dark:text-[#A1A1AA] truncate">{kpi.label}</div>
              <div className="text-xl font-bold font-mono tabular-nums mt-1 text-[#171717] dark:text-[#F4F4F6]">
                {kpi.value}
              </div>
              <div className="text-[11px] text-[#71717A] dark:text-[#A1A1AA] mt-0.5 truncate">{kpi.hint}</div>
            </div>
          ))}
        </div>

        {/* 5-Gate Evidence Validation Strip */}
        {ev && (
          <div className="rounded-xl border border-[#E4E4E7] dark:border-[#242733] bg-[#FAF9F7] dark:bg-[#0D0F14] p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 flex-wrap">
                <span
                  className={`px-2.5 py-0.5 rounded-md text-[11px] font-semibold border ${
                    ev.classification === 'favorable_pilot'
                      ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                      : ev.classification === 'exploratory'
                        ? 'border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300'
                        : 'border-red-500/40 bg-red-500/10 text-red-700 dark:text-red-300'
                  }`}
                >
                  {ev.classificationLabel}
                </span>
                <span className="text-xs text-[#52525B] dark:text-[#A1A1AA]">{ev.summary}</span>
              </div>
              <span className="text-[11px] font-mono text-[#71717A]">
                {ev.gates.filter((g) => g.passed).length}/5 compuertas aprobadas
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-5 gap-2">
              {ev.gates.map((g) => (
                <div
                  key={g.gate}
                  className={`rounded-lg border px-2.5 py-2 text-[11px] ${
                    g.passed
                      ? 'border-emerald-500/25 bg-white dark:bg-[#13151C]'
                      : 'border-amber-500/35 bg-amber-500/5'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1 font-semibold">
                    <span className="truncate">{g.label}</span>
                    <span className={g.passed ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'}>
                      {g.passed ? '✓' : '⚠'}
                    </span>
                  </div>
                  <p className="text-[10px] text-[#71717A] dark:text-[#A1A1AA] mt-0.5 line-clamp-2" title={g.detail}>
                    {g.detail}
                  </p>
                </div>
              ))}
            </div>

            {(ev.controllableLevers.length > 0 || ev.nonControllableFactors.length > 0) && (
              <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-[#52525B] dark:text-[#A1A1AA]">
                {ev.controllableLevers.length > 0 && (
                  <span>
                    <strong className="text-[#171717] dark:text-[#F4F4F6]">Palancas intervenibles:</strong>{' '}
                    {ev.controllableLevers.join(', ')}
                  </span>
                )}
                {ev.nonControllableFactors.length > 0 && (
                  <span>
                    <strong className="text-amber-700 dark:text-amber-400">Rasgos no controlables (solo perfilamiento):</strong>{' '}
                    {ev.nonControllableFactors.join(', ')}
                  </span>
                )}
              </div>
            )}

            {!ev.supportsCommercialAction && (
              <StatusNotice
                variant={ev.classification === 'methodologically_questionable' || ev.classification === 'not_pertinent' ? 'error' : 'warning'}
                title="No apto para formular acciones comerciales directas"
                message={ev.recommendedNextSteps.join(' · ')}
              />
            )}
          </div>
        )}

        {/* Plain-Language Conclusions */}
        <div className="pt-2 space-y-2">
          <div className="text-xs font-semibold text-[#171717] dark:text-[#F4F4F6]">
            Conclusiones principales para el negocio
          </div>
          <ul className="space-y-1.5 text-xs sm:text-[13px] text-[#52525B] dark:text-[#A1A1AA]">
            {report.executiveConclusions.map((c, idx) => (
              <li key={idx} className="flex items-start gap-2.5 leading-relaxed">
                <span className="font-mono text-[#A6192E] dark:text-[#E14D63] font-semibold shrink-0">
                  0{idx + 1}
                </span>
                <span>{c}</span>
              </li>
            ))}
          </ul>
        </div>

        {run.aiInterpretation && (
          <div className="rounded-xl border border-[#A6192E]/35 bg-[#FAF9F7] dark:bg-[#0D0F14] p-4 space-y-3">
            <div className="text-xs font-semibold text-[#A6192E] dark:text-[#E14D63]">
              Interpretación ejecutiva con Gemini IA
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs leading-relaxed">
              <div>
                <div className="font-semibold text-[#171717] dark:text-[#F4F4F6] mb-1">Lectura estadística</div>
                <p className="text-[#52525B] dark:text-[#A1A1AA]">{run.aiInterpretation.statisticalInterpretation}</p>
              </div>
              <div>
                <div className="font-semibold text-[#171717] dark:text-[#F4F4F6] mb-1">Lectura empresarial</div>
                <p className="text-[#52525B] dark:text-[#A1A1AA]">{run.aiInterpretation.businessInterpretation}</p>
              </div>
            </div>
            {run.aiInterpretation.limitations?.length > 0 && (
              <div className="text-[11px] text-[#71717A] dark:text-[#A1A1AA] pt-1 border-t border-[#E4E4E7] dark:border-[#242733]">
                <span className="font-semibold">Limitaciones: </span>
                {run.aiInterpretation.limitations.join(' · ')}
              </div>
            )}
          </div>
        )}
      </section>

      {/* ================================================================ */}
      {/* NIVEL 2 – COMPRENSIÓN DE RESULTADOS (Visualizaciones y ejemplos) */}
      {/* ================================================================ */}
      <section className="space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <div className="text-xs font-medium text-[#A6192E] dark:text-[#E14D63]">
              Nivel 2 · Comprensión visual y patrones
            </div>
            <h3 className="text-base font-semibold text-[#171717] dark:text-[#F4F4F6]">
              Gráficos interactivos, factores clave y simuladores prácticos
            </h3>
          </div>
        </div>

        {/* K-MEANS LEVEL 2 */}
        {run.algorithm === 'kmeans' && (() => {
          const kEvals = (run.details.kEvaluations as Array<{ k: number; inertia: number; silhouette: number; gapStatistic: number; stability: number }>) || [];
          const clusters = (run.details.clusters as Array<{ cluster: number; size: number; pct: number; withinDispersion: number; centroidOriginal: Record<string, number>; centroidScaled: Record<string, number> }>) || [];
          const features = (run.details.features as string[]) || [];
          const pcaPoints = (run.details.pcaPoints as Array<{ pc1: number; pc2: number; cluster: number }>) || [];

          const radarData = features.map((f) => {
            const obj: Record<string, unknown> = { feature: f };
            clusters.forEach((c) => {
              obj[`C${c.cluster}`] = c.centroidScaled[f];
            });
            return obj;
          });

          return (
            <div className="space-y-5">
              {/* Interactive K selector + Elbow/Silhouette */}
              <div className="rounded-2xl border border-[#E4E4E7] dark:border-[#242733] bg-white dark:bg-[#13151C] p-5 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-1.5">
                      <h4 className="text-sm font-semibold">¿Cuántos grupos convienen? (Codo, Silueta y Estabilidad)</h4>
                      <HelpTooltip conceptKey="silhouette" sector={business.sector} />
                    </div>
                    <p className="text-xs text-[#71717A] dark:text-[#A1A1AA]">
                      Silueta sugiere K={String(run.details.bestSilK)} · Gap sugiere K={String(run.details.bestGapK)}. Selecciona otro K para comparar al instante:
                    </p>
                    {Boolean(run.details.stabilityMethodology) && (
                      <p className="text-[11px] text-[#71717A] dark:text-[#A1A1AA] mt-0.5">
                        {String(run.details.stabilityMethodology)}
                      </p>
                    )}
                  </div>
                  {onSelectK && (
                    <div className="flex gap-1.5 flex-wrap">
                      {kEvals.map((ke) => (
                        <button
                          key={ke.k}
                          type="button"
                          onClick={() => onSelectK(ke.k)}
                          className={`px-2.5 py-1 text-xs font-mono rounded-md border transition-colors ${
                            ke.k === run.metrics.selectedK
                              ? 'bg-[#A6192E] text-white border-[#A6192E]'
                              : 'border-[#E4E4E7] dark:border-[#2E3240] hover:border-[#A6192E]/60'
                          }`}
                        >
                          K={ke.k}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 h-60">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={kEvals}>
                      <CartesianGrid strokeDasharray="3 3" strokeOpacity={0.15} />
                      <XAxis dataKey="k" tick={{ fontSize: 11 }} />
                      <YAxis tick={{ fontSize: 11 }} />
                      <Tooltip />
                      <Legend />
                      <Line type="monotone" dataKey="inertia" name="Inercia (Codo)" stroke="#A6192E" strokeWidth={2} />
                    </LineChart>
                  </ResponsiveContainer>
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={kEvals}>
                      <CartesianGrid strokeDasharray="3 3" strokeOpacity={0.15} />
                      <XAxis dataKey="k" tick={{ fontSize: 11 }} />
                      <YAxis tick={{ fontSize: 11 }} />
                      <Tooltip />
                      <Legend />
                      <Line type="monotone" dataKey="silhouette" name="Separación (Silueta)" stroke="#0F766E" strokeWidth={2} />
                      <Line type="monotone" dataKey="stability" name="Estabilidad" stroke="#1D4ED8" strokeWidth={2} />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                <div className="rounded-2xl border border-[#E4E4E7] dark:border-[#242733] bg-white dark:bg-[#13151C] p-5">
                  <h4 className="text-sm font-semibold mb-1">Mapa visual de los segmentos (PCA 2D)</h4>
                  <p className="text-xs text-[#71717A] mb-3">Grupos más separados en el plano indican perfiles más diferenciados.</p>
                  <div className="h-60">
                    <ResponsiveContainer width="100%" height="100%">
                      <ScatterChart>
                        <CartesianGrid strokeDasharray="3 3" strokeOpacity={0.15} />
                        <XAxis type="number" dataKey="pc1" name="PC1" tick={{ fontSize: 10 }} />
                        <YAxis type="number" dataKey="pc2" name="PC2" tick={{ fontSize: 10 }} />
                        <Tooltip />
                        <Legend />
                        {clusters.map((c) => (
                          <Scatter
                            key={c.cluster}
                            name={getSegmentDisplayName(run, c.cluster)}
                            data={pcaPoints.filter((p) => p.cluster === c.cluster)}
                            fill={CHART_COLORS[(c.cluster - 1) % CHART_COLORS.length]}
                          />
                        ))}
                      </ScatterChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                <div className="rounded-2xl border border-[#E4E4E7] dark:border-[#242733] bg-white dark:bg-[#13151C] p-5">
                  <h4 className="text-sm font-semibold mb-1">Qué distingue a cada segmento (Perfil relativo)</h4>
                  <p className="text-xs text-[#71717A] mb-3">Valores sobre 0 superan el promedio general de la base.</p>
                  <div className="h-60">
                    <ResponsiveContainer width="100%" height="100%">
                      <RadarChart data={radarData}>
                        <PolarGrid />
                        <PolarAngleAxis dataKey="feature" tick={{ fontSize: 10 }} />
                        {clusters.map((c) => (
                          <Radar
                            key={c.cluster}
                            name={getSegmentDisplayName(run, c.cluster)}
                            dataKey={`C${c.cluster}`}
                            stroke={CHART_COLORS[(c.cluster - 1) % CHART_COLORS.length]}
                            fill={CHART_COLORS[(c.cluster - 1) % CHART_COLORS.length]}
                            fillOpacity={0.18}
                          />
                        ))}
                        <Legend />
                      </RadarChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              </div>

              {/* Practical Cluster Archetype Cards */}
              <div className="space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                  <div>
                    <h4 className="text-sm font-semibold text-[#171717] dark:text-[#F4F4F6]">
                      Perfiles e identidad de cada segmento descubierto{unitLabel ? ` (${unitLabel})` : ''}
                    </h4>
                    <p className="text-xs text-[#71717A] dark:text-[#A1A1AA]">
                      Cada grupo incluye su descripción estadística automática sobre la unidad &ldquo;{unitLabel || 'Registro'}&rdquo; y un nombre editable para identificarlo en todo el proyecto.
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                  {clusters.map((c) => {
                    const persona = run.aiInterpretation?.segmentPersonas?.find((p) => p.clusterIndex === c.cluster);
                    const displayName = getSegmentDisplayName(run, c.cluster);
                    const description = getSegmentDescription(run, c.cluster);
                    const hasCustomName = Boolean(run.customSegmentNames?.[c.cluster]?.trim());
                    const isEditing = editingCluster === c.cluster;
                    const topTraits = features
                      .map((f) => ({ f, z: c.centroidScaled[f] ?? 0, val: c.centroidOriginal[f] }))
                      .sort((a, b) => Math.abs(b.z) - Math.abs(a.z))
                      .slice(0, 3);
                    return (
                      <div
                        key={c.cluster}
                        className="rounded-2xl border border-[#E4E4E7] dark:border-[#242733] bg-white dark:bg-[#13151C] p-4 space-y-2.5"
                      >
                        <ClusterArchetypeSvg clusterIndex={c.cluster} sizePct={c.pct} />

                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] font-mono uppercase tracking-wider text-[#A6192E] dark:text-[#E14D63] font-semibold">
                            Grupo #{c.cluster} · {c.pct}%
                          </span>
                          <span className="text-[11px] text-[#71717A] font-mono tabular-nums">
                            n = {c.size}
                          </span>
                        </div>

                        {isEditing ? (
                          <div className="flex items-center gap-1.5">
                            <input
                              type="text"
                              value={draftClusterName}
                              onChange={(e) => setDraftClusterName(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter' && onRenameSegment) {
                                  e.preventDefault();
                                  onRenameSegment(c.cluster, draftClusterName.trim());
                                  setEditingCluster(null);
                                } else if (e.key === 'Escape') {
                                  setEditingCluster(null);
                                }
                              }}
                              placeholder="Ej. Clientes VIP frecuentes"
                              className="flex-1 min-w-0 px-2 py-1 text-xs rounded-md border border-[#A6192E] bg-[#FAF9F7] dark:bg-[#0D0F14] focus:outline-none"
                              autoFocus
                            />
                            <button
                              type="button"
                              onClick={() => {
                                onRenameSegment?.(c.cluster, draftClusterName.trim());
                                setEditingCluster(null);
                              }}
                              className="p-1 rounded-md bg-[#A6192E] text-white"
                              title="Guardar nombre"
                            >
                              <Check className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ) : (
                          <div className="flex items-start justify-between gap-1.5">
                            <div className="font-semibold text-sm text-[#171717] dark:text-[#F4F4F6] leading-snug">
                              {displayName}
                            </div>
                            {onRenameSegment && (
                              <div className="flex items-center gap-1 shrink-0">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingCluster(c.cluster);
                                    setDraftClusterName(run.customSegmentNames?.[c.cluster] || displayName);
                                  }}
                                  className="p-1 rounded-md text-[#71717A] hover:text-[#171717] dark:hover:text-[#F4F4F6] hover:bg-[#FAF9F7] dark:hover:bg-[#1C1F2A]"
                                  title="Asignar nombre personalizado a este segmento"
                                  aria-label={`Renombrar segmento ${c.cluster}`}
                                >
                                  <Pencil className="w-3.5 h-3.5" />
                                </button>
                                {hasCustomName && (
                                  <button
                                    type="button"
                                    onClick={() => onRenameSegment(c.cluster, '')}
                                    className="p-1 rounded-md text-[#71717A] hover:text-[#A6192E]"
                                    title="Restaurar nombre automático"
                                  >
                                    <RotateCcw className="w-3 h-3" />
                                  </button>
                                )}
                              </div>
                            )}
                          </div>
                        )}

                        <p className="text-xs leading-relaxed text-[#52525B] dark:text-[#A1A1AA]">
                          {description}
                        </p>

                        <div className="space-y-1 text-xs text-[#52525B] dark:text-[#A1A1AA] border-t border-[#E4E4E7] dark:border-[#242733] pt-2">
                          {topTraits.map((t) => (
                            <div key={t.f} className="flex items-center justify-between gap-2 font-mono tabular-nums">
                              <span className="font-sans truncate">{t.f}</span>
                              <span className={t.z >= 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-amber-700 dark:text-amber-400'}>
                                {t.val.toLocaleString('es-CO', { maximumFractionDigits: 1 })}
                              </span>
                            </div>
                          ))}
                        </div>

                        {persona?.commercialOpportunities?.[0] && (
                          <p className="text-[11px] text-[#171717] dark:text-[#F4F4F6] border-t border-[#E4E4E7] dark:border-[#242733] pt-2">
                            <span className="font-semibold text-[#A6192E] dark:text-[#E14D63]">Oportunidad: </span>
                            {persona.commercialOpportunities[0]}
                          </p>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          );
        })()}

        {/* LINEAR REGRESSION LEVEL 2 */}
        {(run.algorithm === 'simple_linear' || run.algorithm === 'multiple_linear') && (() => {
          const coeffs = (run.details.coefficients as Array<{ term: string; estimate: number; pValue: number }>) || [];
          const scatter = (run.details.scatterTest as Array<{ observed: number; predicted: number; residual: number }>) || [];
          const resHist = (run.details.residualHistogram as Array<{ label: string; count: number }>) || [];
          const factorImpact = coeffs
            .filter((c) => c.term !== '(Intercepto)')
            .map((c) => ({
              term: c.term,
              estimate: c.estimate,
              absImpact: Math.abs(c.estimate),
              significant: c.pValue < 0.05,
            }))
            .sort((a, b) => b.absImpact - a.absImpact);

          let simOutput: number | null = null;
          let outOfRange = false;
          if (run.algorithm === 'simple_linear') {
            const xVal = parseNumberSafe(simSimpleX);
            if (xVal !== null) {
              simOutput = Number(run.details.intercept) + Number(run.details.slope) * xVal;
              const xmin = Number(run.details.xMinTrain);
              const xmax = Number(run.details.xMaxTrain);
              outOfRange = xVal < xmin || xVal > xmax;
            }
          } else {
            const beta = (run.details.beta as number[]) || [];
            const fNames = (run.details.featureNames as string[]) || [];
            if (beta.length > 0) {
              simOutput = beta[0] + fNames.reduce((s, fn, idx) => s + (simMultiValues[fn] ?? 0) * beta[idx + 1], 0);
            }
          }

          return (
            <div className="space-y-5">
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                <div className="rounded-2xl border border-[#E4E4E7] dark:border-[#242733] bg-white dark:bg-[#13151C] p-5">
                  <h4 className="text-sm font-semibold mb-1">Qué tan cerca quedan las predicciones (Real vs Predicho)</h4>
                  <p className="text-xs text-[#71717A] mb-3">Cuanto más alineados a una diagonal estén los puntos, menor el error.</p>
                  <div className="h-56">
                    <ResponsiveContainer width="100%" height="100%">
                      <ScatterChart>
                        <CartesianGrid strokeDasharray="3 3" strokeOpacity={0.15} />
                        <XAxis type="number" dataKey="observed" name="Valor real" tick={{ fontSize: 10 }} />
                        <YAxis type="number" dataKey="predicted" name="Predicción" tick={{ fontSize: 10 }} />
                        <Tooltip />
                        <Scatter data={scatter} fill="#A6192E" fillOpacity={0.7} />
                      </ScatterChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                <div className="rounded-2xl border border-[#E4E4E7] dark:border-[#242733] bg-white dark:bg-[#13151C] p-5">
                  <h4 className="text-sm font-semibold mb-1">Distribución de errores (Residuos en prueba)</h4>
                  <p className="text-xs text-[#71717A] mb-3">Idealmente centrados alrededor de cero sin colas extremas muy alargadas.</p>
                  <div className="h-56">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={resHist}>
                        <CartesianGrid strokeDasharray="3 3" strokeOpacity={0.15} />
                        <XAxis dataKey="label" tick={{ fontSize: 9 }} />
                        <YAxis tick={{ fontSize: 10 }} />
                        <Tooltip />
                        <Bar dataKey="count" name="Casos" fill="#1D4ED8" radius={[3, 3, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              </div>

              {/* Plain factor summary */}
              {factorImpact.length > 0 && (
                <div className="rounded-2xl border border-[#E4E4E7] dark:border-[#242733] bg-white dark:bg-[#13151C] p-5 space-y-2.5">
                  <h4 className="text-sm font-semibold">Cómo influye cada factor en &ldquo;{String(run.details.targetCol)}&rdquo;</h4>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 text-xs">
                    {factorImpact.slice(0, 6).map((f) => (
                      <div
                        key={f.term}
                        className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-[#FAF9F7] dark:bg-[#0D0F14] border border-[#E4E4E7] dark:border-[#242733]"
                      >
                        <div className="min-w-0">
                          <div className="font-medium truncate">{f.term}</div>
                          <div className="text-[11px] text-[#71717A]">
                            {f.estimate >= 0 ? 'Asociación positiva (+)' : 'Asociación negativa (-)'} ·{' '}
                            {f.significant ? 'Evidencia estadística sólida (p < 0.05)' : 'Señal débil en esta muestra'}
                          </div>
                        </div>
                        <span className="font-mono tabular-nums font-semibold shrink-0">
                          {f.estimate >= 0 ? '+' : ''}
                          {f.estimate.toFixed(3)}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Scenario Simulator */}
              <div className="rounded-2xl border border-[#E4E4E7] dark:border-[#242733] bg-white dark:bg-[#13151C] p-5 space-y-3">
                <h4 className="text-sm font-semibold">Simulador práctico de escenarios</h4>
                {Number(run.metrics.r2Test ?? 0) < 0 && (
                  <StatusNotice
                    variant="error"
                    title="Advertencia: capacidad predictiva negativa fuera de muestra"
                    message={`Este modelo tiene R² en prueba = ${(Number(run.metrics.r2Test) * 100).toFixed(1)}% (peor que predecir el promedio histórico). No utilices este simulador para asignar presupuesto ni proyectar metas operativas.`}
                  />
                )}
                <p className="text-xs text-[#71717A]">
                  Prueba valores de negocio para estimar el resultado esperado según la relación histórica observada (no implica causalidad demostrada).
                </p>
                {run.algorithm === 'simple_linear' ? (
                  <div className="flex flex-wrap items-center gap-4">
                    <div>
                      <label className="block text-xs mb-1">{String(run.details.predictorCol)}</label>
                      <input
                        type="number"
                        value={simSimpleX}
                        onChange={(e) => setSimSimpleX(e.target.value)}
                        className="px-3 py-2 text-sm rounded-lg border border-[#E4E4E7] dark:border-[#2E3240] bg-[#FAF9F7] dark:bg-[#0B0C10] font-mono"
                      />
                    </div>
                    <div>
                      <div className="text-xs text-[#71717A]">Estimación para {String(run.details.targetCol)}</div>
                      <div className="text-2xl font-bold font-mono tabular-nums text-[#A6192E] dark:text-[#E14D63]">
                        {simOutput !== null ? simOutput.toLocaleString('es-CO', { maximumFractionDigits: 2 }) : '-'}
                      </div>
                    </div>
                    {outOfRange && (
                      <StatusNotice
                        variant="warning"
                        message={`Valor fuera del rango observado [${Number(run.details.xMinTrain).toFixed(1)}, ${Number(run.details.xMaxTrain).toFixed(1)}]. Extrapolar reduce confiabilidad.`}
                      />
                    )}
                  </div>
                ) : (
                  <div className="space-y-3">
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                      {((run.details.featureDefaults as Array<{ name: string; mean: number }>) || []).map((fd) => (
                        <div key={fd.name}>
                          <label className="block text-[11px] font-mono mb-1 truncate">{fd.name}</label>
                          <input
                            type="number"
                            value={simMultiValues[fd.name] ?? fd.mean}
                            onChange={(e) =>
                              setSimMultiValues((prev) => ({
                                ...prev,
                                [fd.name]: Number(e.target.value) || 0,
                              }))
                            }
                            className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-[#E4E4E7] dark:border-[#2E3240] bg-[#FAF9F7] dark:bg-[#0B0C10] font-mono"
                          />
                        </div>
                      ))}
                    </div>
                    <div className="text-sm">
                      Estimación esperada para <span className="font-mono">{String(run.details.targetCol)}</span>:{' '}
                      <span className="text-xl font-bold font-mono tabular-nums text-[#A6192E] dark:text-[#E14D63]">
                        {simOutput !== null ? simOutput.toLocaleString('es-CO', { maximumFractionDigits: 2 }) : '-'}
                      </span>
                    </div>
                  </div>
                )}
              </div>
            </div>
          );
        })()}

        {/* LOGISTIC & DECISION TREE LEVEL 2 */}
        {(run.algorithm === 'logistic' || run.algorithm === 'decision_tree') && (() => {
          const cm = (run.details.confusionMatrix as { tp: number; tn: number; fp: number; fn: number }) || { tp: 0, tn: 0, fp: 0, fn: 0 };
          const posLabel = String(run.details.positiveLabel || 'Positivo');
          return (
            <div className="space-y-5">
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                <div className="rounded-2xl border border-[#E4E4E7] dark:border-[#242733] bg-white dark:bg-[#13151C] p-5 space-y-3">
                  <div>
                    <div className="flex items-center gap-1.5">
                      <h4 className="text-sm font-semibold">¿Dónde acertó y dónde falló el modelo?</h4>
                      <HelpTooltip conceptKey="confusion_matrix" sector={business.sector} />
                    </div>
                    <p className="text-xs text-[#71717A]">
                      Comparación de predicciones frente a la realidad en los {run.testSize} casos de prueba.
                    </p>
                  </div>
                  <div className="grid grid-cols-2 gap-2.5 text-xs">
                    <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/25">
                      <div className="font-semibold text-emerald-800 dark:text-emerald-300">Eventos detectados (TP)</div>
                      <div className="text-xl font-bold font-mono tabular-nums mt-0.5">{cm.tp}</div>
                      <div className="text-[11px] text-[#71717A]">Eran &ldquo;{posLabel}&rdquo; y los anticipó.</div>
                    </div>
                    <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/25">
                      <div className="font-semibold text-red-800 dark:text-red-300">Eventos omitidos (FN)</div>
                      <div className="text-xl font-bold font-mono tabular-nums mt-0.5">{cm.fn}</div>
                      <div className="text-[11px] text-[#71717A]">Eran &ldquo;{posLabel}&rdquo; pero no alertó.</div>
                    </div>
                    <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/25">
                      <div className="font-semibold text-amber-800 dark:text-amber-300">Falsas alarmas (FP)</div>
                      <div className="text-xl font-bold font-mono tabular-nums mt-0.5">{cm.fp}</div>
                      <div className="text-[11px] text-[#71717A]">Alertó evento pero no ocurrió.</div>
                    </div>
                    <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/25">
                      <div className="font-semibold text-emerald-800 dark:text-emerald-300">Descartes correctos (TN)</div>
                      <div className="text-xl font-bold font-mono tabular-nums mt-0.5">{cm.tn}</div>
                      <div className="text-[11px] text-[#71717A]">No eran evento y los descartó bien.</div>
                    </div>
                  </div>
                </div>

                {run.algorithm === 'logistic' ? (
                  <div className="rounded-2xl border border-[#E4E4E7] dark:border-[#242733] bg-white dark:bg-[#13151C] p-5">
                    <h4 className="text-sm font-semibold mb-1">
                      Capacidad de discriminación (Curva ROC · AUC = {String(run.metrics.rocAuc)})
                    </h4>
                    <p className="text-xs text-[#71717A] mb-3">
                      Cuanto más sube hacia la esquina superior izquierda, mejor separa ambos comportamientos frente al azar (0.5).
                    </p>
                    <div className="h-52">
                      <ResponsiveContainer width="100%" height="100%">
                        <LineChart data={(run.details.rocCurve as Array<{ fpr: number; tpr: number }>) || []}>
                          <CartesianGrid strokeDasharray="3 3" strokeOpacity={0.15} />
                          <XAxis dataKey="fpr" type="number" domain={[0, 1]} tick={{ fontSize: 10 }} />
                          <YAxis dataKey="tpr" type="number" domain={[0, 1]} tick={{ fontSize: 10 }} />
                          <Tooltip />
                          <Line type="monotone" dataKey="tpr" name="Detección real (TPR)" stroke="#A6192E" strokeWidth={2} dot={false} />
                        </LineChart>
                      </ResponsiveContainer>
                    </div>
                  </div>
                ) : (
                  <div className="rounded-2xl border border-[#E4E4E7] dark:border-[#242733] bg-white dark:bg-[#13151C] p-5">
                    <h4 className="text-sm font-semibold mb-1">Variables que más pesan en las decisiones</h4>
                    <p className="text-xs text-[#71717A] mb-3">Porcentaje de reducción de impureza aportada por cada variable.</p>
                    <div className="h-52">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart
                          data={(run.details.featureImportance as Array<{ feature: string; importance: number }>) || []}
                          layout="vertical"
                        >
                          <CartesianGrid strokeDasharray="3 3" strokeOpacity={0.15} />
                          <XAxis type="number" tick={{ fontSize: 10 }} />
                          <YAxis dataKey="feature" type="category" width={120} tick={{ fontSize: 10 }} />
                          <Tooltip />
                          <Bar dataKey="importance" name="% Importancia" fill="#A6192E" radius={[0, 4, 4, 0]} />
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  </div>
                )}
              </div>

              {run.algorithm === 'decision_tree' && (
                <div className="rounded-2xl border border-[#E4E4E7] dark:border-[#242733] bg-white dark:bg-[#13151C] p-5 space-y-3">
                  <div className="flex items-center gap-1.5">
                    <h4 className="text-sm font-semibold">Reglas claras descubiertas por el árbol</h4>
                    <HelpTooltip conceptKey="tree_pruning" sector={business.sector} />
                  </div>
                  <p className="text-xs text-[#71717A]">
                    Criterios aplicables directamente por el equipo comercial u operativo.
                  </p>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 text-xs">
                    {((run.details.extractedRules as Array<{
                      conditions: string[];
                      predictedLabel: string;
                      probability: number;
                      samples: number;
                      coveragePct: number;
                    }>) || []).slice(0, 6).map((r, i) => (
                      <div key={i} className="p-3 rounded-xl bg-[#FAF9F7] dark:bg-[#0D0F14] border border-[#E4E4E7] dark:border-[#242733]">
                        <div className="font-mono text-[11px] text-[#171717] dark:text-[#F4F4F6]">{r.conditions.join(' Y ')}</div>
                        <div className="mt-1.5 flex items-center justify-between text-[#71717A]">
                          <span className="font-semibold text-[#A6192E] dark:text-[#E14D63]">
                            → {r.predictedLabel} ({(r.probability * 100).toFixed(1)}%)
                          </span>
                          <span className="font-mono tabular-nums">n={r.samples} ({r.coveragePct}%)</span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          );
        })()}

        {/* APRIORI LEVEL 2 */}
        {run.algorithm === 'apriori' && (() => {
          const itemFreqs = (run.details.itemFrequencies as Array<{ item: string; count: number; support: number }>) || [];
          const rules = ([...((run.details.rules as AssociationRule[]) || [])]).sort(
            (a, b) => Number(b[apSort]) - Number(a[apSort])
          );
          const actionable = rules.filter((r) => !r.isRedundant).slice(0, 6);
          return (
            <div className="space-y-5">
              {actionable.length > 0 && (
                <div className="rounded-2xl border border-[#E4E4E7] dark:border-[#242733] bg-white dark:bg-[#13151C] p-5 space-y-3">
                  <h4 className="text-sm font-semibold">Oportunidades prácticas de venta cruzada (Reglas no redundantes)</h4>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                    {actionable.map((r) => (
                      <div key={r.id} className="p-3.5 rounded-xl bg-[#FAF9F7] dark:bg-[#0D0F14] border border-[#E4E4E7] dark:border-[#242733] space-y-1">
                        <div className="font-medium text-[#171717] dark:text-[#F4F4F6]">
                          Si el cliente lleva <span className="font-semibold">{r.antecedent.join(' + ')}</span> → ofrecer{' '}
                          <span className="font-semibold text-[#A6192E] dark:text-[#E14D63]">{r.consequent.join(' + ')}</span>
                        </div>
                        <div className="text-[11px] text-[#71717A] font-mono tabular-nums">
                          Confianza: {(r.confidence * 100).toFixed(1)}% · Lift: {r.lift}x · Soporte: {(r.support * 100).toFixed(1)}% ({r.count} canastas)
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                <div className="rounded-2xl border border-[#E4E4E7] dark:border-[#242733] bg-white dark:bg-[#13151C] p-5">
                  <h4 className="text-sm font-semibold mb-3">Ítems más frecuentes en canastas</h4>
                  <div className="h-56">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={itemFreqs.slice(0, 10)}>
                        <CartesianGrid strokeDasharray="3 3" strokeOpacity={0.15} />
                        <XAxis dataKey="item" tick={{ fontSize: 10 }} />
                        <YAxis tick={{ fontSize: 10 }} />
                        <Tooltip />
                        <Bar dataKey="count" name="Canastas" fill="#A6192E" radius={[4, 4, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>
                <div className="rounded-2xl border border-[#E4E4E7] dark:border-[#242733] bg-white dark:bg-[#13151C] p-5">
                  <h4 className="text-sm font-semibold mb-3">Mapa de reglas (Soporte vs Confianza)</h4>
                  <div className="h-56">
                    <ResponsiveContainer width="100%" height="100%">
                      <ScatterChart>
                        <CartesianGrid strokeDasharray="3 3" strokeOpacity={0.15} />
                        <XAxis type="number" dataKey="support" name="Soporte" tick={{ fontSize: 10 }} />
                        <YAxis type="number" dataKey="confidence" name="Confianza" tick={{ fontSize: 10 }} />
                        <Tooltip />
                        <Scatter data={rules} fill="#0F766E">
                          {rules.map((r, idx) => (
                            <Cell key={r.id} fill={r.lift > 1.3 ? '#A6192E' : CHART_COLORS[idx % CHART_COLORS.length]} />
                          ))}
                        </Scatter>
                      </ScatterChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              </div>
            </div>
          );
        })()}
      </section>

      {/* ================================================================ */}
      {/* NIVEL 3 – DETALLES TÉCNICOS (Colapsable en Guiado)               */}
      {/* ================================================================ */}
      <section className="rounded-2xl border border-[#E4E4E7] dark:border-[#242733] bg-white dark:bg-[#13151C] overflow-hidden">
        <button
          type="button"
          onClick={() => setShowTechnical((s) => !s)}
          className="w-full px-6 py-4 flex items-center justify-between gap-3 text-left hover:bg-[#FAF9F7] dark:hover:bg-[#181B24] transition-colors"
        >
          <div>
            <div className="text-xs font-medium text-[#71717A] dark:text-[#A1A1AA]">
              Nivel 3 · Detalles técnicos y rigor estadístico
            </div>
            <div className="text-sm font-semibold text-[#171717] dark:text-[#F4F4F6] mt-0.5">
              {run.algorithm === 'kmeans'
                ? 'Tabla completa de centroides, distancias entre grupos y evaluación de K'
                : run.algorithm === 'apriori'
                  ? 'Canastas transaccionales de ejemplo y tabla completa de reglas (Soporte, Confianza, Lift, Convicción)'
                  : run.algorithm === 'decision_tree'
                    ? 'Comparación de poda en validación, árbol CART interactivo y todas las métricas'
                    : 'Ecuación exacta, coeficientes, errores estándar, p-valores, IC 95% y diagnósticos'}
            </div>
          </div>
          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#A6192E] dark:text-[#E14D63] shrink-0">
            {showTechnical ? 'Ocultar detalles técnicos' : 'Ver detalles técnicos'}
            {showTechnical ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
          </span>
        </button>

        {showTechnical && (
          <div className="p-6 pt-2 border-t border-[#E4E4E7] dark:border-[#242733] space-y-6">
            {/* Raw Metrics Strip */}
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-2.5">
              {Object.entries(run.metrics).map(([k, v]) => (
                <div
                  key={k}
                  className="p-3 rounded-xl bg-[#FAF9F7] dark:bg-[#0D0F14] border border-[#E4E4E7] dark:border-[#242733]"
                >
                  <div className="text-[11px] text-[#71717A] truncate font-mono">{k}</div>
                  <div className="text-sm font-bold font-mono tabular-nums mt-0.5">{String(v)}</div>
                </div>
              ))}
            </div>

            {run.algorithm === 'kmeans' && (() => {
              const clusters = (run.details.clusters as Array<{ cluster: number; size: number; pct: number; withinDispersion: number; centroidOriginal: Record<string, number> }>) || [];
              const features = (run.details.features as string[]) || [];
              const kEvals = (run.details.kEvaluations as Array<{ k: number; inertia: number; silhouette: number; gapStatistic: number; stability: number }>) || [];
              return (
                <div className="space-y-5">
                  <div className="overflow-x-auto">
                    <div className="flex items-center gap-1.5 text-xs font-semibold mb-2">
                      <span>Centroides en unidades originales</span>
                      <HelpTooltip conceptKey="centroids" sector={business.sector} />
                    </div>
                    <table className="w-full text-xs text-right font-mono tabular-nums">
                      <thead>
                        <tr className="border-b border-[#E4E4E7] dark:border-[#242733] text-[#71717A]">
                          <th className="py-2 pr-3 text-left font-sans">Segmento</th>
                          <th className="py-2 px-2">Tamaño</th>
                          <th className="py-2 px-2">%</th>
                          <th className="py-2 px-2">Dispersión</th>
                          {features.map((f) => (
                            <th key={f} className="py-2 px-2">{f}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#E4E4E7] dark:divide-[#242733]">
                        {clusters.map((c) => (
                          <tr key={c.cluster}>
                            <td className="py-2 pr-3 text-left font-sans">
                              <div className="font-semibold text-[#171717] dark:text-[#F4F4F6]">
                                {getSegmentDisplayName(run, c.cluster)}
                              </div>
                              <div className="text-[10px] text-[#71717A] font-normal">
                                Grupo #{c.cluster}
                              </div>
                            </td>
                            <td className="py-2 px-2">{c.size}</td>
                            <td className="py-2 px-2">{c.pct}%</td>
                            <td className="py-2 px-2">{c.withinDispersion}</td>
                            {features.map((f) => (
                              <td key={f} className="py-2 px-2">{c.centroidOriginal[f].toLocaleString('es-CO')}</td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  <div className="overflow-x-auto">
                    <div className="text-xs font-semibold mb-2">Comparativa completa de K candidatos</div>
                    <table className="w-full text-xs text-right font-mono tabular-nums">
                      <thead>
                        <tr className="border-b border-[#E4E4E7] dark:border-[#242733] text-[#71717A]">
                          <th className="py-2 pr-3 text-left font-sans">K</th>
                          <th className="py-2 px-2">Inercia</th>
                          <th className="py-2 px-2">Silueta</th>
                          <th className="py-2 px-2">Gap Statistic</th>
                          <th className="py-2 pl-2">Estabilidad</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#E4E4E7] dark:divide-[#242733]">
                        {kEvals.map((ke) => (
                          <tr key={ke.k} className={ke.k === run.metrics.selectedK ? 'bg-[#A6192E]/[0.06]' : ''}>
                            <td className="py-2 pr-3 text-left font-semibold">K={ke.k}</td>
                            <td className="py-2 px-2">{ke.inertia}</td>
                            <td className="py-2 px-2">{ke.silhouette}</td>
                            <td className="py-2 px-2">{ke.gapStatistic}</td>
                            <td className="py-2 pl-2">{ke.stability}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              );
            })()}

            {(run.algorithm === 'simple_linear' || run.algorithm === 'multiple_linear') && (() => {
              const coeffs = (run.details.coefficients as Array<{ term: string; estimate: number; stdError: number; tStat: number; pValue: number; ciLow: number; ciHigh: number }>) || [];
              const vif = (run.details.vif as Array<{ feature: string; vif: number }>) || [];
              return (
                <div className="space-y-4">
                  <div>
                    <div className="text-xs text-[#71717A] mb-1">Ecuación estimada</div>
                    <div className="font-mono text-xs sm:text-sm p-3 rounded-xl bg-[#FAF9F7] dark:bg-[#0D0F14] border border-[#E4E4E7] dark:border-[#242733] overflow-x-auto">
                      {String(run.details.equation)}
                    </div>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs text-right font-mono tabular-nums">
                      <thead>
                        <tr className="border-b border-[#E4E4E7] dark:border-[#242733] text-[#71717A]">
                          <th className="py-2 pr-3 text-left font-sans">Término</th>
                          <th className="py-2 px-2">Coeficiente</th>
                          <th className="py-2 px-2">Error Est.</th>
                          <th className="py-2 px-2">t-stat</th>
                          <th className="py-2 px-2">p-valor</th>
                          <th className="py-2 pl-2">IC 95%</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#E4E4E7] dark:divide-[#242733]">
                        {coeffs.map((c) => (
                          <tr key={c.term}>
                            <td className="py-2 pr-3 text-left font-sans font-semibold">{c.term}</td>
                            <td className="py-2 px-2">{c.estimate}</td>
                            <td className="py-2 px-2">{c.stdError}</td>
                            <td className="py-2 px-2">{c.tStat}</td>
                            <td className={`py-2 px-2 ${c.pValue < 0.05 ? 'text-emerald-700 dark:text-emerald-400 font-semibold' : ''}`}>
                              {c.pValue}
                            </td>
                            <td className="py-2 pl-2">[{c.ciLow}, {c.ciHigh}]</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  {vif.length > 0 && (
                    <div>
                      <div className="text-xs font-semibold mb-1.5">Diagnóstico de multicolinealidad (VIF)</div>
                      <div className="flex flex-wrap gap-2 text-xs font-mono">
                        {vif.map((v) => (
                          <span
                            key={v.feature}
                            className={`px-2.5 py-1 rounded-md border ${
                              v.vif > 10 ? 'border-red-400 text-red-700 dark:text-red-400' : 'border-[#E4E4E7] dark:border-[#242733]'
                            }`}
                          >
                            {v.feature}: VIF={v.vif}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              );
            })()}

            {run.algorithm === 'logistic' && (
              <div className="overflow-x-auto">
                <div className="text-xs font-semibold mb-2">Coeficientes log-odds y Odds Ratios</div>
                <table className="w-full text-xs text-right font-mono tabular-nums">
                  <thead>
                    <tr className="border-b border-[#E4E4E7] dark:border-[#242733] text-[#71717A]">
                      <th className="py-2 pr-3 text-left font-sans">Variable</th>
                      <th className="py-2 px-2">Beta (β)</th>
                      <th className="py-2 px-2">Odds Ratio exp(β)</th>
                      <th className="py-2 px-2">z-stat</th>
                      <th className="py-2 pl-2">p-valor</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E4E4E7] dark:divide-[#242733]">
                    {((run.details.coefficients as Array<{ term: string; coef: number; oddsRatio: number | null; zStat: number; pValue: number }>) || []).map((c) => (
                      <tr key={c.term}>
                        <td className="py-2 pr-3 text-left font-sans font-semibold">{c.term}</td>
                        <td className="py-2 px-2">{c.coef}</td>
                        <td className="py-2 px-2 font-semibold">{c.oddsRatio ?? '-'}</td>
                        <td className="py-2 px-2">{c.zStat}</td>
                        <td className="py-2 pl-2">{c.pValue}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {run.algorithm === 'decision_tree' && (
              <div className="space-y-5">
                <div className="overflow-x-auto">
                  <div className="text-xs font-semibold mb-2">Comparación de poda y validación (sin tocar prueba)</div>
                  <table className="w-full text-xs text-right font-mono tabular-nums">
                    <thead>
                      <tr className="border-b border-[#E4E4E7] dark:border-[#242733] text-[#71717A]">
                        <th className="py-2 pr-3 text-left font-sans">Etapa</th>
                        <th className="py-2 px-2">Nodos</th>
                        <th className="py-2 px-2">Hojas</th>
                        <th className="py-2 px-2">Profundidad</th>
                        <th className="py-2 pl-2">Accuracy Validación</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E4E4E7] dark:divide-[#242733]">
                      {((run.details.comparison as Array<{ stage: string; nodes: number; leaves: number; depth: number; valAccuracy: number }>) || []).map((row) => (
                        <tr key={row.stage}>
                          <td className="py-2 pr-3 text-left font-sans font-semibold">{row.stage}</td>
                          <td className="py-2 px-2">{row.nodes}</td>
                          <td className="py-2 px-2">{row.leaves}</td>
                          <td className="py-2 px-2">{row.depth}</td>
                          <td className="py-2 pl-2">{(row.valAccuracy * 100).toFixed(2)}%</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div className="rounded-xl border border-[#E4E4E7] dark:border-[#242733] bg-[#FAF9F7] dark:bg-[#0D0F14] p-4 max-h-80 overflow-y-auto">
                  <div className="text-xs font-semibold mb-2">Explorador interactivo del árbol CART</div>
                  {Boolean(run.details.tree) && <CartTreeViewer node={run.details.tree as CartNode} />}
                </div>
              </div>
            )}

            {run.algorithm === 'apriori' && (() => {
              const baskets = (run.details.basketPreview as Array<{ key: string; items: string[] }>) || [];
              const rules = ([...((run.details.rules as AssociationRule[]) || [])]).sort(
                (a, b) => Number(b[apSort]) - Number(a[apSort])
              );
              return (
                <div className="space-y-5">
                  <div>
                    <div className="text-xs font-semibold mb-2">Primeras 5 canastas transaccionales construidas</div>
                    <div className="grid grid-cols-1 md:grid-cols-5 gap-2 text-xs">
                      {baskets.map((b, i) => (
                        <div key={i} className="p-2.5 rounded-xl bg-[#FAF9F7] dark:bg-[#0D0F14] border border-[#E4E4E7] dark:border-[#242733]">
                          <div className="font-mono text-[11px] text-[#71717A] truncate">{b.key}</div>
                          <div className="mt-1 font-medium">{b.items.join(', ')}</div>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <div className="text-xs font-semibold">Tabla completa de reglas ({rules.length})</div>
                      <select
                        value={apSort}
                        onChange={(e) => setApSort(e.target.value as typeof apSort)}
                        className="px-2.5 py-1 text-xs rounded-lg border border-[#E4E4E7] dark:border-[#2E3240] bg-[#FAF9F7] dark:bg-[#0B0C10]"
                      >
                        <option value="lift">Ordenar por mayor Lift</option>
                        <option value="confidence">Ordenar por mayor Confianza</option>
                        <option value="support">Ordenar por mayor Soporte</option>
                        <option value="count">Ordenar por Frecuencia</option>
                      </select>
                    </div>
                    <div className="overflow-x-auto">
                      <table className="w-full text-xs text-left">
                        <thead>
                          <tr className="border-b border-[#E4E4E7] dark:border-[#242733] text-[#71717A]">
                            <th className="py-2 pr-2">#</th>
                            <th className="py-2 px-2">Antecedente</th>
                            <th className="py-2 px-2">Consecuente</th>
                            <th className="py-2 px-2 text-right">
                              <span className="inline-flex items-center gap-1">
                                Soporte <HelpTooltip conceptKey="support" sector={business.sector} />
                              </span>
                            </th>
                            <th className="py-2 px-2 text-right">
                              <span className="inline-flex items-center gap-1">
                                Confianza <HelpTooltip conceptKey="confidence" sector={business.sector} />
                              </span>
                            </th>
                            <th className="py-2 px-2 text-right">
                              <span className="inline-flex items-center gap-1">
                                Lift <HelpTooltip conceptKey="lift" sector={business.sector} />
                              </span>
                            </th>
                            <th className="py-2 px-2 text-right">Convicción</th>
                            <th className="py-2 pl-2 text-right">Frec.</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#E4E4E7] dark:divide-[#242733] font-mono tabular-nums">
                          {rules.slice(0, 30).map((r, i) => (
                            <tr key={r.id}>
                              <td className="py-2 pr-2">{i + 1}</td>
                              <td className="py-2 px-2 font-sans">{r.antecedent.join(' + ')}</td>
                              <td className="py-2 px-2 font-sans font-semibold text-[#A6192E] dark:text-[#E14D63]">
                                → {r.consequent.join(' + ')}
                              </td>
                              <td className="py-2 px-2 text-right">{(r.support * 100).toFixed(1)}%</td>
                              <td className="py-2 px-2 text-right">{(r.confidence * 100).toFixed(1)}%</td>
                              <td className="py-2 px-2 text-right font-semibold">{r.lift}</td>
                              <td className="py-2 px-2 text-right">{r.conviction}</td>
                              <td className="py-2 pl-2 text-right">{r.count}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>
              );
            })()}
          </div>
        )}
      </section>
    </div>
  );
}
