import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, LineChart, Pencil, Plus, RefreshCw, RotateCcw, ShieldAlert, Sparkles, Trash2 } from 'lucide-react';
import { useNexus } from '../../context/NexusContext';
import { validateProjectEvidence } from '../../engine/analyticalIntelligence';
import { uid } from '../../engine/dataEngine';
import { getSegmentDescription, getSegmentDisplayName } from '../../engine/mlGuide';
import { generateDataDrivenStrategies } from '../../engine/strategyEngine';
import { generateStrategiesWithAi } from '../../services/aiService';
import { StrategyItem } from '../../types/nexus';
import {
  ClusterArchetypeSvg,
  EmptyState,
  GuidedBanner,
  ModuleFlowFooter,
  PrimaryButton,
  SectionHeader,
  StatusNotice,
} from '../ui/CommonUi';

const INPUT_CLS =
  'w-full px-3 py-2 text-xs rounded-lg border border-[#E4E4E7] dark:border-[#2C303F] bg-[#FAF9F7] dark:bg-[#0B0C10] text-[#171717] dark:text-[#F4F4F6] focus:outline-none focus:ring-2 focus:ring-[#A6192E]/35';

export function BiModule() {
  const { activeProject, updateActiveProject, setActiveModule, settings } = useNexus();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [risks, setRisks] = useState<string[]>([]);
  const [opportunities, setOpportunities] = useState<string[]>([]);

  const [sName, setSName] = useState('');
  const [sAction, setSAction] = useState('');
  const [sSegment, setSSegment] = useState('');
  const [editingCluster, setEditingCluster] = useState<number | null>(null);
  const [draftClusterName, setDraftClusterName] = useState('');

  const autoSeededRef = useRef<Record<string, boolean>>({});

  const latestKmeans = useMemo(() => {
    if (!activeProject) return null;
    return activeProject.modelRuns.find((m) => m.algorithm === 'kmeans') || null;
  }, [activeProject]);

  const dataSynthesis = useMemo(() => {
    if (!activeProject) return null;
    return generateDataDrivenStrategies(activeProject);
  }, [activeProject]);

  useEffect(() => {
    if (!activeProject || !dataSynthesis) return;
    if (
      activeProject.strategies.length === 0 &&
      (activeProject.modelRuns.length > 0 || activeProject.tables.length > 0) &&
      !autoSeededRef.current[activeProject.id]
    ) {
      autoSeededRef.current[activeProject.id] = true;
      setRisks(dataSynthesis.keyRisks);
      setOpportunities(dataSynthesis.keyOpportunities);
      updateActiveProject((prev) => ({
        ...prev,
        executiveSummary: prev.executiveSummary || dataSynthesis.executiveSummary,
        strategies: dataSynthesis.hasSufficientEvidence ? dataSynthesis.strategies : [],
        biHasSufficientEvidence: dataSynthesis.hasSufficientEvidence,
        biEvidenceSummary: dataSynthesis.evidenceSummary,
        methodologicalNextSteps: dataSynthesis.methodologicalNextSteps,
      }));
    }
  }, [activeProject, dataSynthesis, updateActiveProject]);

  if (!activeProject) {
    return (
      <EmptyState
        icon={LineChart}
        title="Sin proyecto activo"
        description="Selecciona un proyecto para acceder al tablero ejecutivo de Inteligencia de Negocios."
        actionLabel="Ir a Inicio"
        onAction={() => setActiveModule('home')}
      />
    );
  }

  const compact = settings.mode === 'professional';

  const handleGenerateFromResults = () => {
    const synth = generateDataDrivenStrategies(activeProject);
    setError(null);
    setRisks(synth.keyRisks);
    setOpportunities(synth.keyOpportunities);
    updateActiveProject((prev) => ({
      ...prev,
      executiveSummary: synth.executiveSummary,
      strategies: synth.hasSufficientEvidence ? synth.strategies : [],
      biHasSufficientEvidence: synth.hasSufficientEvidence,
      biEvidenceSummary: synth.evidenceSummary,
      methodologicalNextSteps: synth.methodologicalNextSteps,
    }));
  };

  const handleGenerateStrategies = async () => {
    setLoading(true);
    setError(null);
    try {
      const projectEv = validateProjectEvidence(activeProject);
      const res = await generateStrategiesWithAi(
        activeProject.business,
        activeProject.kpis,
        activeProject.modelRuns,
        activeProject.edaInterpretation,
        activeProject
      );
      setRisks(res.keyRisks || []);
      setOpportunities(res.keyOpportunities || []);
      const newStrategies: StrategyItem[] = projectEv.hasSufficientEvidence
        ? (res.strategies || []).map((s) => ({
            id: uid('str'),
            ...s,
            priority: (['Alta', 'Media', 'Baja'].includes(s.priority) ? s.priority : 'Media') as StrategyItem['priority'],
            effort: (['Bajo', 'Medio', 'Alto'].includes(s.effort) ? s.effort : 'Medio') as StrategyItem['effort'],
          }))
        : [];
      updateActiveProject((prev) => ({
        ...prev,
        executiveSummary: res.executiveSummary,
        strategies: newStrategies,
        biHasSufficientEvidence: projectEv.hasSufficientEvidence,
        biEvidenceSummary: projectEv.overallVerdict,
        methodologicalNextSteps: projectEv.hasSufficientEvidence ? [] : projectEv.methodologicalNextSteps,
      }));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error generando estrategias con Gemini.');
    } finally {
      setLoading(false);
    }
  };

  const handleAddManualStrategy = (e: React.FormEvent) => {
    e.preventDefault();
    if (!sName.trim() || !sAction.trim()) return;
    const item: StrategyItem = {
      id: uid('str'),
      name: sName.trim(),
      statisticalFinding: 'Definida manualmente a partir del análisis del proyecto',
      sourceModel: activeProject.modelRuns[0]?.name || 'Análisis descriptivo',
      objective: activeProject.business.objectives[0] || 'Crecimiento y retención',
      targetSegment: sSegment.trim() || 'Base general',
      proposedAction: sAction.trim(),
      channel: 'Omnicanal',
      commercialMessage: 'Propuesta de valor personalizada según segmento',
      trackingKpi: 'Tasa de retención / Ticket promedio',
      priority: 'Alta',
      effort: 'Medio',
      horizon: 'Corto plazo (0-3m)',
      assumptions: 'Disponibilidad operativa del canal comercial.',
      limitations: 'Impacto esperado cualitativo sujeto a prueba piloto A/B.',
      evidenceClassification: 'exploratory',
      evidenceLabel: 'Definida manualmente (requiere validación piloto)',
      observedResult: 'Definida manualmente por el usuario',
      analyticalHypothesis: sAction.trim(),
      responsibleRole: 'Equipo comercial / operativo',
      validationMethod: 'Prueba piloto A/B controlada con medición previa y posterior',
    };
    updateActiveProject((prev) => ({ ...prev, strategies: [item, ...prev.strategies] }));
    setSName('');
    setSAction('');
    setSSegment('');
  };

  const handleRenameSegment = (clusterIndex: number, newName: string) => {
    if (!latestKmeans) return;
    updateActiveProject((prev) => ({
      ...prev,
      modelRuns: prev.modelRuns.map((r) => {
        if (r.id !== latestKmeans.id) return r;
        const nextCustom = { ...(r.customSegmentNames || {}) };
        if (!newName.trim()) {
          delete nextCustom[clusterIndex];
        } else {
          nextCustom[clusterIndex] = newName.trim();
        }
        return { ...r, customSegmentNames: nextCustom };
      }),
    }));
  };

  const oppList =
    opportunities.length > 0
      ? opportunities
      : activeProject.edaInterpretation?.opportunities.length
        ? activeProject.edaInterpretation.opportunities
        : dataSynthesis?.keyOpportunities || [];
  const riskList =
    risks.length > 0
      ? risks
      : activeProject.edaInterpretation?.risks.length
        ? activeProject.edaInterpretation.risks
        : dataSynthesis?.keyRisks || [];

  const kmeansClusters =
    (latestKmeans?.details.clusters as Array<{
      cluster: number;
      size: number;
      pct: number;
      centroidOriginal: Record<string, number>;
      centroidScaled: Record<string, number>;
    }>) || [];
  const kmeansFeatures = (latestKmeans?.details.features as string[]) || [];

  return (
    <div className={`${compact ? 'space-y-4' : 'space-y-6'} animate-settle`}>
      <SectionHeader
        kicker="Fase 6 · CRISP-DM (Despliegue)"
        title="08. Inteligencia de negocios y estrategia"
        subtitle="Estrategias accionables generadas directamente desde tus segmentos, reglas de asociación, modelos predictivos e indicadores reales."
        actions={
          <div className="flex flex-wrap gap-2">
            <PrimaryButton onClick={handleGenerateFromResults}>
              <RefreshCw className="w-4 h-4" />
              Generar desde resultados
            </PrimaryButton>
            <PrimaryButton variant="secondary" onClick={handleGenerateStrategies} loading={loading}>
              <Sparkles className="w-4 h-4 text-[#A6192E] dark:text-[#E14D63]" />
              Enriquecer con IA
            </PrimaryButton>
          </div>
        }
      />

      <GuidedBanner
        title="De la evidencia estadística a las decisiones de negocio"
        description="Cada estrategia está vinculada a su hallazgo estadístico real y modelo de origen. Las tarjetas de arquetipos K-Means muestran promedios reales por segmento; ningún impacto financiero se inventa sin cálculo previo."
      />

      {error && <StatusNotice variant="error" message={error} />}

      {/* ================================================================ */}
      {/* BLOQUE 1 · RESULTADO ESTADÍSTICO (Calculado sobre los datos)     */}
      {/* ================================================================ */}
      <section className="rounded-2xl border border-[#E4E4E7] dark:border-[#242733] bg-white dark:bg-[#13151C] p-6 space-y-5">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div>
            <span className="text-[11px] font-mono uppercase tracking-wider text-[#0F766E] dark:text-emerald-400 font-semibold">
              1 · Resultado estadístico (calculado sobre los datos)
            </span>
            <h2 className="text-base font-semibold text-[#171717] dark:text-[#F4F4F6] mt-0.5">
              Indicadores observados y modelos vigentes
            </h2>
          </div>
          <span className="text-xs font-mono text-[#71717A]">
            {activeProject.kpis.length} KPIs · {activeProject.modelRuns.length} modelo(s)
          </span>
        </div>

        {activeProject.kpis.length > 0 ? (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {activeProject.kpis.slice(0, 4).map((k) => (
              <div
                key={k.id}
                className="rounded-xl bg-[#FAF9F7] dark:bg-[#0D0F14] border border-[#E4E4E7] dark:border-[#242733] px-4 py-3"
              >
                <div className="text-[11px] font-medium text-[#71717A] dark:text-[#A1A1AA] truncate">{k.name}</div>
                <div className="text-xl font-bold font-mono tabular-nums mt-1 text-[#171717] dark:text-[#F4F4F6]">
                  {k.value !== null ? k.value.toLocaleString('es-CO') : 'N/A'}
                  {k.value !== null && k.unit && (
                    <span className="text-xs font-normal text-[#71717A] ml-1">{k.unit}</span>
                  )}
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="text-xs text-[#71717A] dark:text-[#A1A1AA]">
            Aún no hay KPIs calculados. Puedes generarlos en Análisis exploratorio (EDA) o sintetizar directamente desde los modelos.
          </div>
        )}

        {/* K-Means Customer Archetypes / Segment Cards */}
        {latestKmeans && kmeansClusters.length > 0 && (
          <div className="pt-4 border-t border-[#E4E4E7] dark:border-[#242733] space-y-3">
            <div className="flex items-center justify-between flex-wrap gap-2">
              <div className="text-sm font-semibold text-[#171717] dark:text-[#F4F4F6]">
                Arquetipos de segmentos descubiertos ({latestKmeans.name})
              </div>
              <span className="text-xs font-mono text-[#71717A]">
                Silueta {String(latestKmeans.metrics.silhouette)} · K={String(latestKmeans.metrics.selectedK)}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {kmeansClusters.map((c) => {
                const persona = latestKmeans.aiInterpretation?.segmentPersonas?.find(
                  (p) => p.clusterIndex === c.cluster
                );
                const displayName = getSegmentDisplayName(latestKmeans, c.cluster);
                const description = getSegmentDescription(latestKmeans, c.cluster);
                const hasCustomName = Boolean(latestKmeans.customSegmentNames?.[c.cluster]?.trim());
                const isEditing = editingCluster === c.cluster;
                const traits = kmeansFeatures
                  .map((f) => ({
                    f,
                    z: c.centroidScaled[f] ?? 0,
                    val: c.centroidOriginal[f],
                  }))
                  .sort((a, b) => Math.abs(b.z) - Math.abs(a.z));

                return (
                  <div
                    key={c.cluster}
                    className="rounded-xl border border-[#E4E4E7] dark:border-[#242733] bg-[#FAF9F7] dark:bg-[#0D0F14] p-4 space-y-3 flex flex-col justify-between"
                  >
                    <div className="space-y-3">
                      <ClusterArchetypeSvg clusterIndex={c.cluster} sizePct={c.pct} />
                      <div>
                        <div className="flex items-center justify-between gap-2 mb-1">
                          <span className="text-[11px] font-mono uppercase tracking-wider text-[#A6192E] dark:text-[#E14D63] font-semibold">
                            Grupo #{c.cluster} · {c.pct}%
                          </span>
                          <span className="text-[11px] font-mono tabular-nums text-[#71717A]">
                            n = {c.size.toLocaleString('es-CO')}
                          </span>
                        </div>

                        {isEditing ? (
                          <div className="flex items-center gap-1.5">
                            <input
                              type="text"
                              value={draftClusterName}
                              onChange={(e) => setDraftClusterName(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  handleRenameSegment(c.cluster, draftClusterName.trim());
                                  setEditingCluster(null);
                                } else if (e.key === 'Escape') {
                                  setEditingCluster(null);
                                }
                              }}
                              placeholder="Ej. Clientes frecuentes"
                              className="flex-1 min-w-0 px-2 py-1 text-xs rounded-md border border-[#A6192E] bg-white dark:bg-[#13151C] focus:outline-none"
                              autoFocus
                            />
                            <button
                              type="button"
                              onClick={() => {
                                handleRenameSegment(c.cluster, draftClusterName.trim());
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
                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingCluster(c.cluster);
                                  setDraftClusterName(latestKmeans.customSegmentNames?.[c.cluster] || displayName);
                                }}
                                className="p-1 rounded-md text-[#71717A] hover:text-[#171717] dark:hover:text-[#F4F4F6]"
                                title="Renombrar segmento"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                              {hasCustomName && (
                                <button
                                  type="button"
                                  onClick={() => handleRenameSegment(c.cluster, '')}
                                  className="p-1 rounded-md text-[#71717A] hover:text-[#A6192E]"
                                  title="Restaurar nombre automático"
                                >
                                  <RotateCcw className="w-3 h-3" />
                                </button>
                              )}
                            </div>
                          </div>
                        )}
                      </div>

                      <p className="text-[11px] leading-relaxed text-[#52525B] dark:text-[#A1A1AA]">
                        {description}
                      </p>

                      <div className="space-y-1 text-[11px] border-t border-[#E4E4E7] dark:border-[#242733] pt-2">
                        {traits.slice(0, 3).map((t) => (
                          <div key={t.f} className="flex items-center justify-between gap-2 font-mono tabular-nums">
                            <span className="font-sans text-[#52525B] dark:text-[#A1A1AA] truncate">{t.f}</span>
                            <span
                              className={
                                t.z >= 0.25
                                  ? 'text-emerald-700 dark:text-emerald-400 font-semibold'
                                  : t.z <= -0.25
                                    ? 'text-amber-700 dark:text-amber-400 font-semibold'
                                    : 'text-[#171717] dark:text-[#F4F4F6]'
                              }
                            >
                              {t.val.toLocaleString('es-CO', { maximumFractionDigits: 1 })}
                            </span>
                          </div>
                        ))}
                      </div>

                      {persona?.recommendedChannels?.[0] && (
                        <div className="text-[11px] text-[#A6192E] dark:text-[#E14D63] font-medium border-t border-[#E4E4E7] dark:border-[#242733] pt-2">
                          Canal sugerido: {persona.recommendedChannels[0]}
                        </div>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        setSSegment(displayName);
                        document.getElementById('manual-strategy-form')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                      }}
                      className="w-full text-[11px] font-medium text-[#A6192E] dark:text-[#E14D63] border border-[#E4E4E7] dark:border-[#242733] hover:border-[#A6192E] rounded-lg py-1.5 transition-colors"
                    >
                      Crear estrategia para este segmento
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </section>

      {/* ================================================================ */}
      {/* BLOQUE 2 · INTERPRETACIÓN IA (Síntesis ejecutiva y riesgos)       */}
      {/* ================================================================ */}
      <section className="rounded-2xl border border-[#E4E4E7] dark:border-[#242733] bg-white dark:bg-[#13151C] p-6 space-y-4">
        <div>
          <span className="text-[11px] font-mono uppercase tracking-wider text-[#A6192E] dark:text-[#E14D63] font-semibold">
            2 · Interpretación asistida por IA (requiere criterio gerencial)
          </span>
          <h2 className="text-base font-semibold text-[#171717] dark:text-[#F4F4F6] mt-0.5">
            Resumen ejecutivo · {activeProject.business.companyName || activeProject.name} ({activeProject.business.sector})
          </h2>
        </div>

        <p className="text-sm leading-relaxed text-[#171717] dark:text-[#F4F4F6] max-w-4xl whitespace-pre-line">
          {activeProject.executiveSummary || dataSynthesis?.executiveSummary}
        </p>

        {(oppList.length > 0 || riskList.length > 0) && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
            <div className="rounded-xl border border-[#E4E4E7] dark:border-[#242733] bg-[#FAF9F7] dark:bg-[#0D0F14] p-4">
              <h3 className="text-xs font-semibold text-[#171717] dark:text-[#F4F4F6] mb-2.5">
                Oportunidades identificadas
              </h3>
              <ul className="space-y-2 text-xs text-[#52525B] dark:text-[#A1A1AA]">
                {oppList.map((o, i) => (
                  <li key={i} className="flex items-start gap-2 leading-relaxed">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-600 mt-1.5 shrink-0" />
                    <span>{o}</span>
                  </li>
                ))}
              </ul>
            </div>
            <div className="rounded-xl border border-[#E4E4E7] dark:border-[#242733] bg-[#FAF9F7] dark:bg-[#0D0F14] p-4">
              <h3 className="text-xs font-semibold text-[#A6192E] dark:text-[#E14D63] mb-2.5">Riesgos y alertas</h3>
              <ul className="space-y-2 text-xs text-[#52525B] dark:text-[#A1A1AA]">
                {riskList.map((r, i) => (
                  <li key={i} className="flex items-start gap-2 leading-relaxed">
                    <span className="w-1.5 h-1.5 rounded-full bg-[#A6192E] mt-1.5 shrink-0" />
                    <span>{r}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        )}
      </section>

      {/* ================================================================ */}
      {/* BLOQUE 3 · ESTRATEGIA DE NEGOCIO (Priorización y planes)          */}
      {/* ================================================================ */}
      <section className="space-y-4">
        <div className="px-1">
          <span className="text-[11px] font-mono uppercase tracking-wider text-[#1D4ED8] dark:text-blue-400 font-semibold">
            3 · Estrategia de negocio y plan de acción
          </span>
          <h2 className="text-base font-semibold text-[#171717] dark:text-[#F4F4F6] mt-0.5">
            Priorización e iniciativas comerciales trazables
          </h2>
        </div>

        {/* Insufficient Evidence Verdict Card (strict rigor guard) */}
        {dataSynthesis && !dataSynthesis.hasSufficientEvidence && activeProject.strategies.length === 0 && (
          <div className="rounded-2xl border border-amber-500/40 bg-amber-500/5 p-6 space-y-4">
            <div className="flex items-start gap-3">
              <ShieldAlert className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <h3 className="text-sm font-semibold text-[#171717] dark:text-[#F4F4F6]">
                  Veredicto de Evidencia Analítica: No se formulan estrategias comerciales forzadas
                </h3>
                <p className="text-xs text-[#52525B] dark:text-[#A1A1AA] leading-relaxed">
                  {dataSynthesis.evidenceSummary}
                </p>
              </div>
            </div>

            {dataSynthesis.modelReports.filter((r) => !r.supportsCommercialAction).length > 0 && (
              <div className="space-y-1.5 text-xs">
                <div className="font-semibold text-[#171717] dark:text-[#F4F4F6]">Modelos auditados sin respaldo suficiente:</div>
                {dataSynthesis.modelReports
                  .filter((r) => !r.supportsCommercialAction)
                  .map((mr) => (
                    <div
                      key={mr.runId}
                      className="rounded-lg border border-[#E4E4E7] dark:border-[#242733] bg-white dark:bg-[#13151C] px-3 py-2"
                    >
                      <span className="font-semibold text-red-700 dark:text-red-400">{mr.classificationLabel}:</span>{' '}
                      <span className="text-[#52525B] dark:text-[#A1A1AA]">{mr.summary}</span>
                    </div>
                  ))}
              </div>
            )}

            {dataSynthesis.methodologicalNextSteps.length > 0 && (
              <div className="space-y-1.5 text-xs">
                <div className="font-semibold text-[#171717] dark:text-[#F4F4F6]">Próximos pasos metodológicos recomendados:</div>
                <ul className="space-y-1 text-[#52525B] dark:text-[#A1A1AA]">
                  {dataSynthesis.methodologicalNextSteps.map((step, i) => (
                    <li key={i}>• {step}</li>
                  ))}
                </ul>
              </div>
            )}

            <div className="flex flex-wrap gap-2 pt-1">
              <PrimaryButton variant="secondary" onClick={() => setActiveModule('preparation')} className="text-xs">
                Ir a 05. Preparación de datos
              </PrimaryButton>
              <PrimaryButton onClick={() => setActiveModule('ml')} className="text-xs">
                Ir a 06. Machine Learning
              </PrimaryButton>
            </div>
          </div>
        )}

        {/* Prioritization Matrix */}
        {activeProject.strategies.length > 0 && (
          <div className="rounded-2xl border border-[#E4E4E7] dark:border-[#242733] bg-white dark:bg-[#13151C] p-6 space-y-4">
            <h3 className="text-sm font-semibold text-[#171717] dark:text-[#F4F4F6]">
              Matriz de priorización (Prioridad vs Esfuerzo)
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
              {(['Alta', 'Media', 'Baja'] as const).map((prio) => (
                <div
                  key={prio}
                  className="p-4 rounded-xl bg-[#FAF9F7] dark:bg-[#0D0F14] border border-[#E4E4E7] dark:border-[#242733] space-y-2.5"
                >
                  <div className="font-semibold text-[#171717] dark:text-[#F4F4F6]">Prioridad {prio}</div>
                  {activeProject.strategies
                    .filter((s) => s.priority === prio)
                    .map((s) => (
                      <div
                        key={s.id}
                        className="p-3 rounded-lg bg-white dark:bg-[#13151C] border border-[#E4E4E7] dark:border-[#242733]"
                      >
                        <div className="font-medium text-[#171717] dark:text-[#F4F4F6]">{s.name}</div>
                        <div className="text-[11px] text-[#71717A] mt-1">
                          Esfuerzo: {s.effort} · {s.horizon}
                        </div>
                      </div>
                    ))}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Strategy Action Cards */}
        {activeProject.strategies.map((s) => (
          <div
            key={s.id}
            className="rounded-2xl border border-[#E4E4E7] dark:border-[#242733] bg-white dark:bg-[#13151C] p-6 space-y-4"
          >
            <div className="flex items-start justify-between gap-3 border-b border-[#E4E4E7] dark:border-[#242733] pb-3.5">
              <div>
                <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-[#71717A] dark:text-[#A1A1AA]">
                  <span className={s.priority === 'Alta' ? 'text-[#A6192E] dark:text-[#E14D63] font-semibold' : ''}>
                    Prioridad {s.priority}
                  </span>
                  <span>· Esfuerzo {s.effort} · {s.horizon} · Origen: {s.sourceModel}</span>
                  {s.evidenceLabel && (
                    <span className="px-2 py-0.5 rounded border border-emerald-500/35 bg-emerald-500/10 text-[10px] font-semibold text-emerald-700 dark:text-emerald-300">
                      {s.evidenceLabel}
                    </span>
                  )}
                </div>
                <h3 className="text-base font-semibold text-[#171717] dark:text-[#F4F4F6] mt-1">{s.name}</h3>
              </div>
              <button
                type="button"
                onClick={() =>
                  updateActiveProject((prev) => ({
                    ...prev,
                    strategies: prev.strategies.filter((x) => x.id !== s.id),
                  }))
                }
                aria-label={`Eliminar estrategia ${s.name}`}
                className="text-[#71717A] hover:text-red-600 p-1 shrink-0"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 text-xs">
              <div>
                <span className="font-semibold block text-[#71717A] dark:text-[#A1A1AA] mb-1">
                  Resultado observado en los datos
                </span>
                <span className="text-[#171717] dark:text-[#F4F4F6] leading-relaxed">
                  {s.observedResult || s.statisticalFinding}
                </span>
              </div>
              <div>
                <span className="font-semibold block text-[#71717A] dark:text-[#A1A1AA] mb-1">
                  Hipótesis analítica
                </span>
                <span className="text-[#171717] dark:text-[#F4F4F6] leading-relaxed">
                  {s.analyticalHypothesis || s.statisticalFinding}
                </span>
              </div>
              <div>
                <span className="font-semibold block text-[#71717A] dark:text-[#A1A1AA] mb-1">
                  Público / Segmento objetivo
                </span>
                <span className="text-[#171717] dark:text-[#F4F4F6] leading-relaxed">{s.targetSegment}</span>
              </div>
              <div>
                <span className="font-semibold block text-[#71717A] dark:text-[#A1A1AA] mb-1">
                  Acción propuesta, canal y responsable
                </span>
                <span className="text-[#171717] dark:text-[#F4F4F6] leading-relaxed">
                  {s.proposedAction} ({s.channel})
                  {s.responsibleRole ? ` · Responsable: ${s.responsibleRole}` : ''}
                </span>
              </div>
              <div>
                <span className="font-semibold block text-[#71717A] dark:text-[#A1A1AA] mb-1">
                  Indicador de seguimiento (KPI) y validación
                </span>
                <span className="text-[#171717] dark:text-[#F4F4F6] leading-relaxed">
                  {s.trackingKpi}
                  {s.validationMethod ? ` · Validación: ${s.validationMethod}` : ''}
                </span>
              </div>
              <div>
                <span className="font-semibold block text-[#71717A] dark:text-[#A1A1AA] mb-1">
                  Mensaje comercial, supuestos y límites
                </span>
                <span className="text-[#171717] dark:text-[#F4F4F6] leading-relaxed">
                  {s.commercialMessage} · {s.assumptions} · {s.limitations}
                </span>
              </div>
            </div>
          </div>
        ))}

        {/* Add Manual Strategy */}
        <form
          id="manual-strategy-form"
          onSubmit={handleAddManualStrategy}
          className="rounded-2xl border border-[#E4E4E7] dark:border-[#242733] bg-white dark:bg-[#13151C] p-6 space-y-4"
        >
          {latestKmeans && kmeansClusters.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              <span className="text-[#71717A] dark:text-[#A1A1AA] mr-1">Elegir segmento descubierto:</span>
              {kmeansClusters.map((c) => {
                const segName = getSegmentDisplayName(latestKmeans, c.cluster);
                const active = sSegment === segName;
                return (
                  <button
                    key={c.cluster}
                    type="button"
                    onClick={() => setSSegment(segName)}
                    className={`px-2.5 py-1 rounded-md border text-[11px] transition-colors ${
                      active
                        ? 'bg-[#A6192E] text-white border-[#A6192E]'
                        : 'border-[#E4E4E7] dark:border-[#2C303F] bg-[#FAF9F7] dark:bg-[#0D0F14] hover:border-[#A6192E]/60'
                    }`}
                  >
                    {segName}
                  </button>
                );
              })}
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-5 gap-3 items-end">
            <div>
              <label className="block text-xs font-medium text-[#52525B] dark:text-[#A1A1AA] mb-1">
                Nombre de estrategia
              </label>
              <input
                type="text"
                required
                value={sName}
                onChange={(e) => setSName(e.target.value)}
                placeholder="Ej. Campaña reactivación digital"
                className={INPUT_CLS}
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#52525B] dark:text-[#A1A1AA] mb-1">
                Segmento objetivo
              </label>
              <input
                type="text"
                value={sSegment}
                onChange={(e) => setSSegment(e.target.value)}
                placeholder={
                  latestKmeans && kmeansClusters[0]
                    ? `Ej. ${getSegmentDisplayName(latestKmeans, kmeansClusters[0].cluster)}`
                    : 'Ej. Clientes frecuentes / Riesgo alto'
                }
                className={INPUT_CLS}
              />
            </div>
            <div className="md:col-span-2">
              <label className="block text-xs font-medium text-[#52525B] dark:text-[#A1A1AA] mb-1">Acción propuesta</label>
              <input
                type="text"
                required
                value={sAction}
                onChange={(e) => setSAction(e.target.value)}
                placeholder="Describe la acción comercial, retención o cross-selling..."
                className={INPUT_CLS}
              />
            </div>
            <PrimaryButton type="submit" variant="secondary" className="text-xs">
              <Plus className="w-4 h-4" /> Agregar estrategia
            </PrimaryButton>
          </div>
        </form>
      </section>

      <ModuleFlowFooter
        stepNumber={8}
        prevModule="evaluation"
        prevLabel="Evaluación de modelos"
        nextModule="assistant"
        nextLabel="Continuar a Asistente IA"
        nextHint="Profundiza en dudas metodológicas o redacta conclusiones asistidas."
      />
    </div>
  );
}
