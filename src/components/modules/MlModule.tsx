import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  BarChart3,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Compass,
  Cpu,
  Layers,
  Play,
  RotateCcw,
  Sliders,
  Sparkles,
} from 'lucide-react';
import { useNexus } from '../../context/NexusContext';
import { computeTableMetrics } from '../../engine/dataEngine';
import {
  runApriori,
  runDecisionTreeCart,
  runKMeans,
  runLogisticRegression,
  runMultipleLinearRegression,
  runSimpleLinearRegression,
} from '../../engine/mlEngine';
import {
  ALGORITHM_META,
  BUSINESS_GOALS,
  BusinessGoalId,
  checkAlgorithmCompatibility,
  getGuidedStepInfo,
  getSectorExample,
  getSegmentDisplayName,
  mapQuestionsToGoals,
  recommendModelConfig,
} from '../../engine/mlGuide';
import { buildRowTraceability, detectUnitOfAnalysis } from '../../engine/analyticalIntelligence';
import { detectDataLeakage } from '../../engine/prepEngine';
import { interpretModelWithAi } from '../../services/aiService';
import { MlAlgorithmId, ModelRun, SplitConfig } from '../../types/nexus';
import { ContextualMlAiBar } from '../assistant/ContextualMlAiBar';
import { EmptyState, ModuleFlowFooter, PrimaryButton, SectionHeader, StatusNotice } from '../ui/CommonUi';
import { HelpTooltip } from '../ui/HelpTooltip';
import { ModelResultsView } from './ModelResultsView';

const ALL_ALGOS: MlAlgorithmId[] = [
  'kmeans',
  'simple_linear',
  'multiple_linear',
  'logistic',
  'decision_tree',
  'apriori',
];

type GuidedStep = 1 | 2 | 3 | 4 | 5;

export function MlModule() {
  const { activeProject, addModelRun, updateActiveProject, updateTableInProject, setActiveModule, settings } =
    useNexus();

  const isGuided = settings.mode === 'guided';

  // Core shared workbench state (preserved across mode switches)
  const [selectedAlgo, setSelectedAlgo] = useState<MlAlgorithmId>('kmeans');
  const [error, setError] = useState<string | null>(null);
  const [activeRunId, setActiveRunId] = useState<string | null>(null);
  const [aiLoading, setAiLoading] = useState(false);
  const [enrichSuccess, setEnrichSuccess] = useState<string | null>(null);

  // Guided mode progressive workflow state
  const [guidedStage, setGuidedStage] = useState<'goal_select' | 'wizard'>('goal_select');
  const [selectedGoalId, setSelectedGoalId] = useState<BusinessGoalId | null>(null);
  const [modelQueue, setModelQueue] = useState<MlAlgorithmId[]>(['kmeans']);
  const [queueIndex, setQueueIndex] = useState(0);
  const [guidedStep, setGuidedStep] = useState<GuidedStep>(1);
  const [advancedOpen, setAdvancedOpen] = useState(false);

  // Split configuration (shared for supervised)
  const [trainRatio, setTrainRatio] = useState(0.7);
  const [splitMethod, setSplitMethod] = useState<SplitConfig['method']>('random');
  const [splitSeed, setSplitSeed] = useState(42);
  const [splitDateCol, setSplitDateCol] = useState('');
  const [splitGroupCol, setSplitGroupCol] = useState('');

  // K-Means config
  const [kmFeatures, setKmFeatures] = useState<string[]>([]);
  const [kmScaling, setKmScaling] = useState<'zscore' | 'minmax'>('zscore');
  const [kmMin, setKmMin] = useState(2);
  const [kmMax, setKmMax] = useState(6);
  const [kmSelectedK, setKmSelectedK] = useState<number | undefined>(undefined);

  // Regression & Classification targets/predictors
  const [targetCol, setTargetCol] = useState('');
  const [positiveLabel, setPositiveLabel] = useState('');
  const [singlePred, setSinglePred] = useState('');
  const [multiPreds, setMultiPreds] = useState<string[]>([]);
  const [logThreshold, setLogThreshold] = useState(0.5);
  const [logAutoTune, setLogAutoTune] = useState(false);

  // CART hyperparameters
  const [cartCriterion, setCartCriterion] = useState<'gini' | 'entropy'>('gini');
  const [cartDepth, setCartDepth] = useState(4);
  const [cartMinSplit, setCartMinSplit] = useState(10);
  const [cartMinLeaf, setCartMinLeaf] = useState(5);
  const [cartPruning, setCartPruning] = useState(true);

  // Apriori config
  const [apFormat, setApFormat] = useState<'long' | 'binary'>('long');
  const [apGroupCols, setApGroupCols] = useState<string[]>([]);
  const [apItemCol, setApItemCol] = useState('');
  const [apBinaryCols, setApBinaryCols] = useState<string[]>([]);
  const [apSupport, setApSupport] = useState(0.05);
  const [apConfidence, setApConfidence] = useState(0.3);
  const [apLift, setApLift] = useState(1.05);

  const table = useMemo(() => {
    if (!activeProject || activeProject.tables.length === 0) return null;
    return activeProject.tables[0];
  }, [activeProject]);

  const numericCols = useMemo(
    () =>
      table ? table.columns.filter((c) => c.type === 'numeric_continuous' || c.type === 'numeric_discrete') : [],
    [table]
  );
  const binaryCols = useMemo(
    () => (table ? table.columns.filter((c) => c.type === 'binary' || c.uniqueCount === 2) : []),
    [table]
  );
  const catCols = useMemo(
    () =>
      table ? table.columns.filter((c) => c.type === 'categorical_nominal' || c.type === 'categorical_ordinal') : [],
    [table]
  );
  const temporalCols = useMemo(() => (table ? table.columns.filter((c) => c.type === 'temporal') : []), [table]);

  const compatibilityByAlgo = useMemo(() => {
    if (!table) return {} as Record<MlAlgorithmId, ReturnType<typeof checkAlgorithmCompatibility>>;
    const map = {} as Record<MlAlgorithmId, ReturnType<typeof checkAlgorithmCompatibility>>;
    for (const alg of ALL_ALGOS) {
      map[alg] = checkAlgorithmCompatibility(alg, table);
    }
    return map;
  }, [table]);

  const recommendation = useMemo(() => {
    if (!table || !activeProject) return null;
    return recommendModelConfig(selectedAlgo, table, activeProject.business);
  }, [selectedAlgo, table, activeProject]);

  // Auto-apply smart recommended variables when table or algorithm changes
  useEffect(() => {
    if (!recommendation) return;
    setKmFeatures(recommendation.kmFeatures);
    setTargetCol(recommendation.targetCol);
    setPositiveLabel(recommendation.positiveLabel);
    setSinglePred(recommendation.singlePred);
    setMultiPreds(recommendation.multiPreds);
    setSplitMethod(recommendation.splitMethod);
    setSplitDateCol(recommendation.splitDateCol);
    setApFormat(recommendation.apFormat);
    setApGroupCols(recommendation.apGroupCol ? [recommendation.apGroupCol] : []);
    setApItemCol(recommendation.apItemCol);
    setApBinaryCols(recommendation.apBinaryCols);
  }, [selectedAlgo, table?.id, recommendation]);

  const activeRun: ModelRun | null = useMemo(() => {
    if (!activeProject) return null;
    if (activeRunId) {
      const f = activeProject.modelRuns.find((m) => m.id === activeRunId && m.algorithm === selectedAlgo);
      if (f) return f;
    }
    return activeProject.modelRuns.find((m) => m.algorithm === selectedAlgo) || null;
  }, [activeProject, activeRunId, selectedAlgo]);

  const algoRunsHistory = useMemo(
    () => (activeProject ? activeProject.modelRuns.filter((m) => m.algorithm === selectedAlgo) : []),
    [activeProject, selectedAlgo]
  );

  const leakageCheck = useMemo(() => {
    if (!table) return [];
    const preds = selectedAlgo === 'simple_linear' ? (singlePred ? [singlePred] : []) : multiPreds;
    return detectDataLeakage(table, targetCol || undefined, preds);
  }, [table, selectedAlgo, singlePred, multiPreds, targetCol]);

  const module2Context = useMemo(() => {
    if (!activeProject) return null;
    return mapQuestionsToGoals(activeProject.business);
  }, [activeProject]);

  const unitInfo = useMemo(
    () => (table && activeProject ? detectUnitOfAnalysis(table, activeProject.business) : null),
    [table, activeProject]
  );

  const traceability = useMemo(
    () => (activeProject && table ? buildRowTraceability(activeProject, table, activeRun || undefined) : null),
    [activeProject, table, activeRun]
  );

  if (!activeProject || !table) {
    return (
      <EmptyState
        icon={Cpu}
        title="Sin base de datos activa"
        description="Carga una base de datos o genera datos sintéticos en Carga y comprensión de datos antes de configurar modelos."
        actionLabel="Ir a Carga y comprensión de datos"
        onAction={() => setActiveModule('data')}
      />
    );
  }

  const catalogMeta = ALGORITHM_META[selectedAlgo];
  const stepInfo = getGuidedStepInfo(guidedStep, selectedAlgo, activeProject.business.sector);
  const currentCompatibility = compatibilityByAlgo[selectedAlgo];

  const uniqueTargetValues = targetCol
    ? Array.from(
        new Set(
          table.rows
            .map((r) => r[targetCol])
            .filter((v) => v !== null && v !== undefined && String(v).trim() !== '')
            .map((v) => String(v).trim())
        )
      )
    : [];

  const splitCfg: SplitConfig = {
    trainRatio,
    method: splitMethod,
    seed: splitSeed,
    dateColumn: splitDateCol || undefined,
    groupColumn: splitGroupCol || undefined,
  };

  const applyRecommendedVariables = () => {
    if (!recommendation) return;
    setKmFeatures(recommendation.kmFeatures);
    setTargetCol(recommendation.targetCol);
    setPositiveLabel(recommendation.positiveLabel);
    setSinglePred(recommendation.singlePred);
    setMultiPreds(recommendation.multiPreds);
    setSplitMethod(recommendation.splitMethod);
    setSplitDateCol(recommendation.splitDateCol);
    setApFormat(recommendation.apFormat);
    setApGroupCols(recommendation.apGroupCol ? [recommendation.apGroupCol] : []);
    setApItemCol(recommendation.apItemCol);
    setApBinaryCols(recommendation.apBinaryCols);
    setError(null);
  };

  const executeAlgorithm = (algoToRun: MlAlgorithmId, overrideK?: number, useRecommended = false): ModelRun => {
    const rec = useRecommended ? recommendModelConfig(algoToRun, table, activeProject.business) : null;
    if (algoToRun === 'kmeans') {
      const feats =
        rec && rec.kmFeatures.length >= 2
          ? rec.kmFeatures
          : kmFeatures.length >= 2
            ? kmFeatures
            : numericCols.slice(0, 4).map((c) => c.name);
      return runKMeans(table, {
        features: feats,
        scaling: kmScaling,
        kMin: kmMin,
        kMax: kmMax,
        selectedK: overrideK ?? kmSelectedK,
        nInit: 5,
        seed: splitSeed,
      });
    }
    if (algoToRun === 'simple_linear') {
      const tCol = rec?.targetCol || targetCol || numericCols[0]?.name;
      const pCol = rec?.singlePred || singlePred || numericCols.find((c) => c.name !== tCol)?.name;
      if (!tCol || !pCol) throw new Error('Selecciona variable dependiente e independiente numéricas.');
      return runSimpleLinearRegression(table, tCol, pCol, splitCfg);
    }
    if (algoToRun === 'multiple_linear') {
      const tCol = rec?.targetCol || targetCol || numericCols[0]?.name;
      const preds =
        rec && rec.multiPreds.length >= 2
          ? rec.multiPreds
          : multiPreds.length >= 2
            ? multiPreds
            : numericCols.filter((c) => c.name !== tCol).slice(0, 4).map((c) => c.name);
      if (!tCol) throw new Error('Selecciona la variable dependiente numérica.');
      return runMultipleLinearRegression(table, tCol, preds, splitCfg);
    }
    if (algoToRun === 'logistic') {
      const tCol = rec?.targetCol || targetCol || binaryCols[0]?.name;
      if (!tCol) throw new Error('Selecciona una variable objetivo binaria.');
      const pos = rec?.positiveLabel || positiveLabel || uniqueTargetValues[0] || '1';
      const preds =
        rec && rec.multiPreds.length >= 1
          ? rec.multiPreds
          : multiPreds.length >= 1
            ? multiPreds
            : numericCols.slice(0, 4).map((c) => c.name);
      return runLogisticRegression(table, tCol, pos, preds, splitCfg, logThreshold, logAutoTune);
    }
    if (algoToRun === 'decision_tree') {
      const tCol = rec?.targetCol || targetCol || binaryCols[0]?.name;
      if (!tCol) throw new Error('Selecciona una variable objetivo binaria.');
      const pos = rec?.positiveLabel || positiveLabel || uniqueTargetValues[0] || '1';
      const preds =
        rec && rec.multiPreds.length >= 1
          ? rec.multiPreds
          : multiPreds.length >= 1
            ? multiPreds
            : numericCols.slice(0, 4).map((c) => c.name);
      return runDecisionTreeCart(
        table,
        {
          targetCol: tCol,
          positiveLabel: pos,
          predictorCols: preds,
          criterion: cartCriterion,
          maxDepth: cartDepth,
          minSamplesSplit: cartMinSplit,
          minSamplesLeaf: cartMinLeaf,
          enablePruning: cartPruning,
        },
        splitCfg
      );
    }
    const grp = rec?.apGroupCol ? [rec.apGroupCol] : apGroupCols.length > 0 ? apGroupCols : [table.columns[0]?.name].filter(Boolean);
    const itm = rec?.apItemCol || apItemCol || catCols[0]?.name || '';
    const bins = rec?.apBinaryCols && rec.apBinaryCols.length >= 2 ? rec.apBinaryCols : apBinaryCols.length >= 2 ? apBinaryCols : binaryCols.map((c) => c.name);
    const fmt = rec?.apFormat || apFormat;
    return runApriori(table, {
      inputFormat: fmt,
      groupingColumns: grp,
      itemColumn: itm,
      binaryColumns: bins,
      minSupport: apSupport,
      minConfidence: apConfidence,
      minLift: apLift,
      minRuleLength: 2,
      maxRuleLength: 3,
    });
  };

  const handleRun = (overrideK?: number) => {
    setError(null);
    setEnrichSuccess(null);
    try {
      const run = executeAlgorithm(selectedAlgo, overrideK, false);
      addModelRun(run);
      setActiveRunId(run.id);
      if (isGuided) {
        setGuidedStep(5);
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error ejecutando el algoritmo.');
    }
  };

  const handleRunAllCompatible = () => {
    setError(null);
    setEnrichSuccess(null);
    const compatAlgos = ALL_ALGOS.filter((a) => compatibilityByAlgo[a]?.compatible);
    if (compatAlgos.length === 0) {
      setError('No hay algoritmos compatibles con la estructura actual de esta tabla.');
      return;
    }
    let lastRun: ModelRun | null = null;
    const errors: string[] = [];
    for (const alg of compatAlgos) {
      try {
        const run = executeAlgorithm(alg, undefined, true);
        addModelRun(run);
        lastRun = run;
      } catch (err) {
        errors.push(`${ALGORITHM_META[alg].shortTitle}: ${err instanceof Error ? err.message : 'Error'}`);
      }
    }
    if (lastRun) {
      setModelQueue(compatAlgos);
      setQueueIndex(0);
      setSelectedAlgo(compatAlgos[0]);
      setActiveRunId(lastRun.id);
      setGuidedStage('wizard');
      setGuidedStep(5);
      window.scrollTo({ top: 0, behavior: 'smooth' });
      setEnrichSuccess(
        `Se ejecutaron ${compatAlgos.length - errors.length} de ${compatAlgos.length} modelos compatibles con configuración automática recomendada.${errors.length > 0 ? ` Observaciones: ${errors.join(' · ')}` : ''}`
      );
    } else if (errors.length > 0) {
      setError(errors.join(' · '));
    }
  };

  const handleStartWizard = (algos: MlAlgorithmId[], goalId?: BusinessGoalId) => {
    const valid = algos.filter((a) => compatibilityByAlgo[a]?.compatible);
    const queue = valid.length > 0 ? valid : [algos[0]];
    setError(null);
    setSelectedGoalId(goalId ?? null);
    setModelQueue(queue);
    setQueueIndex(0);
    setSelectedAlgo(queue[0]);
    setGuidedStage('wizard');
    setGuidedStep(1);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleMoveStep = (next: GuidedStep) => {
    setError(null);
    setGuidedStep(next);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleInterpretModel = async () => {
    if (!activeRun) return;
    setAiLoading(true);
    setError(null);
    try {
      const interp = await interpretModelWithAi(activeRun, activeProject.business, settings.mode, table);
      updateActiveProject((prev) => ({
        ...prev,
        modelRuns: prev.modelRuns.map((m) => (m.id === activeRun.id ? { ...m, aiInterpretation: interp } : m)),
      }));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error interpretando resultados con Gemini.');
    } finally {
      setAiLoading(false);
    }
  };

  const handleRenameSegment = (runId: string, clusterIndex: number, newName: string) => {
    updateActiveProject((prev) => ({
      ...prev,
      modelRuns: prev.modelRuns.map((r) => {
        if (r.id !== runId) return r;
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

  const handleEnrichWithClusters = (run: ModelRun) => {
    const map = run.details.assignmentsByRowIndex as Record<number, number> | undefined;
    if (!map) return;
    const targetTbl = activeProject.tables.find((t) => t.id === run.tableId);
    if (!targetTbl) return;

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
    const snapshot = targetTbl.rows.map((r) => ({ ...r }));
    const newRows = targetTbl.rows.map((r, idx) => ({
      ...r,
      [colName]: map[idx] !== undefined ? labelByCluster[map[idx]] || `Segmento ${map[idx]}` : null,
    }));
    const existingCol = targetTbl.columns.some((c) => c.name === colName);
    const sampleLabels = Object.values(labelByCluster).slice(0, 4);
    const cols = existingCol
      ? targetTbl.columns.map((c) =>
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
          ...targetTbl.columns,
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
        ...targetTbl,
        rows: newRows,
        columns: cols,
        duplicateCount,
        qualityScore,
        version: targetTbl.version + 1,
        updatedAt: new Date().toISOString(),
      },
      snapshot
    );
    setEnrichSuccess(
      `Columna "${colName}" agregada a "${targetTbl.name}" con los nombres de cada segmento (${Object.values(labelByCluster).join(', ')}).`
    );
  };

  const toggleGoalModelInQueue = (alg: MlAlgorithmId) => {
    setModelQueue((prev) => (prev.includes(alg) ? (prev.length > 1 ? prev.filter((x) => x !== alg) : prev) : [...prev, alg]));
  };

  const recommendationSummaryForAi = recommendation
    ? {
        target: selectedAlgo === 'kmeans' ? kmFeatures.join(', ') : targetCol || recommendation.targetCol,
        predictors:
          selectedAlgo === 'kmeans'
            ? kmFeatures
            : selectedAlgo === 'simple_linear'
              ? [singlePred]
              : multiPreds,
        reasons: recommendation.reasons.map((r) => `${r.field} (${r.value}): ${r.reason}`),
      }
    : undefined;

  // ============================================================================
  // SHARED VARIABLE SELECTION UI (used in Guided Step 2 & Professional Rail)
  // ============================================================================
  const renderVariableSelectionControls = (compactLayout: boolean) => (
    <div className="space-y-4 text-xs">
      {['simple_linear', 'multiple_linear', 'logistic', 'decision_tree'].includes(selectedAlgo) &&
        leakageCheck.length > 0 && (
          <StatusNotice
            variant="warning"
            title="Posible fuga de datos detectada (Data Leakage)"
            message={leakageCheck.map((l) => `${l.column}: ${l.reason}`).join(' | ')}
          />
        )}

      {recommendation && recommendation.leakageNotes.length > 0 && (
        <div className="rounded-xl border border-amber-500/30 bg-amber-500/5 px-3.5 py-2.5 text-[11px] space-y-1">
          <div className="font-semibold text-amber-800 dark:text-amber-300">
            Cribado automático de variables ({recommendation.leakageNotes.length} exclusión/alerta)
          </div>
          <ul className="space-y-0.5 text-[#52525B] dark:text-[#A1A1AA]">
            {recommendation.leakageNotes.slice(0, compactLayout ? 3 : 6).map((note, idx) => (
              <li key={idx}>• {note}</li>
            ))}
          </ul>
        </div>
      )}

      {selectedAlgo === 'kmeans' && (
        <div>
          <div className="flex items-center justify-between mb-1.5">
            <label className="font-medium text-[#171717] dark:text-[#F4F4F6]">
              Variables numéricas para agrupar (mínimo 2)
            </label>
            {!compactLayout && (
              <span className="text-[11px] text-[#71717A] font-mono tabular-nums">{kmFeatures.length} seleccionadas</span>
            )}
          </div>
          <div className="flex flex-wrap gap-1.5 max-h-40 overflow-y-auto p-0.5">
            {numericCols.map((c) => {
              const checked = kmFeatures.includes(c.name);
              return (
                <button
                  key={c.name}
                  type="button"
                  onClick={() =>
                    setKmFeatures((prev) => (checked ? prev.filter((x) => x !== c.name) : [...prev, c.name]))
                  }
                  className={`px-2.5 py-1 rounded-md border font-mono text-[11px] transition-colors ${
                    checked
                      ? 'border-[#A6192E] bg-[#A6192E] text-white'
                      : 'border-[#E4E4E7] dark:border-[#2E3240] bg-[#FAF9F7] dark:bg-[#0B0C10] hover:border-[#A6192E]/50'
                  }`}
                >
                  {c.name}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {['simple_linear', 'multiple_linear', 'logistic', 'decision_tree'].includes(selectedAlgo) && (
        <div className="space-y-3.5">
          <div>
            <label className="flex items-center gap-1.5 font-medium mb-1">
              <span>
                {selectedAlgo.includes('linear')
                  ? 'Qué quieres predecir o explicar (Variable objetivo numérica) *'
                  : 'Qué evento quieres anticipar (Variable objetivo binaria) *'}
              </span>
              <HelpTooltip conceptKey="dependent_var" sector={activeProject.business.sector} />
            </label>
            <select
              value={targetCol}
              onChange={(e) => {
                setTargetCol(e.target.value);
                setPositiveLabel('');
              }}
              className="w-full px-2.5 py-2 rounded-lg border border-[#E4E4E7] dark:border-[#2E3240] bg-[#FAF9F7] dark:bg-[#0B0C10]"
            >
              <option value="">Selecciona variable objetivo...</option>
              {(selectedAlgo.includes('linear') ? numericCols : binaryCols).map((c) => (
                <option key={c.name} value={c.name}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>

          {!selectedAlgo.includes('linear') && (
            <div>
              <label className="block font-medium mb-1">Cuál valor representa el evento de interés</label>
              <select
                value={positiveLabel}
                onChange={(e) => setPositiveLabel(e.target.value)}
                className="w-full px-2.5 py-2 rounded-lg border border-[#E4E4E7] dark:border-[#2E3240] bg-[#FAF9F7] dark:bg-[#0B0C10]"
              >
                <option value="">Selecciona clase...</option>
                {uniqueTargetValues.map((v) => (
                  <option key={v} value={v}>
                    {v}
                  </option>
                ))}
              </select>
            </div>
          )}

          {selectedAlgo === 'simple_linear' ? (
            <div>
              <label className="flex items-center gap-1.5 font-medium mb-1">
                <span>Variable explicativa única (X) *</span>
                <HelpTooltip conceptKey="independent_var" sector={activeProject.business.sector} />
              </label>
              <select
                value={singlePred}
                onChange={(e) => setSinglePred(e.target.value)}
                className="w-full px-2.5 py-2 rounded-lg border border-[#E4E4E7] dark:border-[#2E3240] bg-[#FAF9F7] dark:bg-[#0B0C10]"
              >
                <option value="">Selecciona predictor...</option>
                {numericCols
                  .filter((c) => c.name !== targetCol)
                  .map((c) => (
                    <option key={c.name} value={c.name}>
                      {c.name}
                    </option>
                  ))}
              </select>
            </div>
          ) : (
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="flex items-center gap-1.5 font-medium">
                  <span>Variables explicativas (excluye IDs y textos libres)</span>
                  <HelpTooltip conceptKey="independent_var" sector={activeProject.business.sector} />
                </label>
                {!compactLayout && (
                  <span className="text-[11px] text-[#71717A] font-mono tabular-nums">{multiPreds.length} seleccionadas</span>
                )}
              </div>
              <div className="flex flex-wrap gap-1.5 max-h-36 overflow-y-auto p-0.5">
                {table.columns
                  .filter((c) => c.name !== targetCol && c.type !== 'identifier' && c.type !== 'text' && c.type !== 'temporal')
                  .map((c) => {
                    const checked = multiPreds.includes(c.name);
                    return (
                      <button
                        key={c.name}
                        type="button"
                        onClick={() =>
                          setMultiPreds((prev) =>
                            checked ? prev.filter((x) => x !== c.name) : [...prev, c.name]
                          )
                        }
                        className={`px-2.5 py-1 text-[11px] rounded-md border font-mono ${
                          checked
                            ? 'border-[#A6192E] bg-[#A6192E] text-white'
                            : 'border-[#E4E4E7] dark:border-[#2E3240] bg-[#FAF9F7] dark:bg-[#0B0C10]'
                        }`}
                      >
                        {c.name}
                      </button>
                    );
                  })}
              </div>
            </div>
          )}
        </div>
      )}

      {selectedAlgo === 'apriori' && (
        <div className="space-y-3">
          <div>
            <label className="block font-medium mb-1">Cómo están estructuradas tus transacciones</label>
            <select
              value={apFormat}
              onChange={(e) => setApFormat(e.target.value as 'long' | 'binary')}
              className="w-full px-2.5 py-2 rounded-lg border border-[#E4E4E7] dark:border-[#2E3240] bg-[#FAF9F7] dark:bg-[#0B0C10]"
            >
              <option value="long">Largo (1 fila por ítem con ID de pedido o cliente)</option>
              <option value="binary">Matriz binaria (cada producto en su columna 0/1)</option>
            </select>
          </div>
          {apFormat === 'long' ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block font-medium mb-1">Identificador de canasta / pedido</label>
                <select
                  value={apGroupCols[0] || ''}
                  onChange={(e) => setApGroupCols(e.target.value ? [e.target.value] : [])}
                  className="w-full px-2.5 py-2 rounded-lg border border-[#E4E4E7] dark:border-[#2E3240] bg-[#FAF9F7] dark:bg-[#0B0C10]"
                >
                  <option value="">Selecciona ID canasta...</option>
                  {table.columns.map((c) => (
                    <option key={c.name} value={c.name}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-medium mb-1">Columna de producto o servicio</label>
                <select
                  value={apItemCol}
                  onChange={(e) => setApItemCol(e.target.value)}
                  className="w-full px-2.5 py-2 rounded-lg border border-[#E4E4E7] dark:border-[#2E3240] bg-[#FAF9F7] dark:bg-[#0B0C10]"
                >
                  <option value="">Selecciona ítem...</option>
                  {catCols.map((c) => (
                    <option key={c.name} value={c.name}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          ) : (
            <div>
              <label className="block font-medium mb-1">Columnas binarias de productos (0/1)</label>
              <div className="flex flex-wrap gap-1.5 max-h-32 overflow-y-auto">
                {binaryCols.map((c) => {
                  const checked = apBinaryCols.includes(c.name);
                  return (
                    <button
                      key={c.name}
                      type="button"
                      onClick={() =>
                        setApBinaryCols((prev) =>
                          checked ? prev.filter((x) => x !== c.name) : [...prev, c.name]
                        )
                      }
                      className={`px-2 py-1 rounded border font-mono text-[11px] ${
                        checked ? 'bg-[#A6192E] text-white border-[#A6192E]' : 'border-[#E4E4E7] dark:border-[#2E3240]'
                      }`}
                    >
                      {c.name}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );

  // ============================================================================
  // SHARED ADVANCED HYPERPARAMETERS UI (Collapsible in Guided, Open in Pro)
  // ============================================================================
  const renderAdvancedHyperparameters = () => (
    <div className="space-y-3.5 text-xs">
      {selectedAlgo === 'kmeans' && (
        <>
          <div>
            <label className="flex items-center gap-1.5 font-medium mb-1">
              <span>Escalamiento de magnitudes</span>
              <HelpTooltip conceptKey="scaling" sector={activeProject.business.sector} />
            </label>
            <select
              value={kmScaling}
              onChange={(e) => setKmScaling(e.target.value as 'zscore' | 'minmax')}
              className="w-full px-2.5 py-2 rounded-lg border border-[#E4E4E7] dark:border-[#2E3240] bg-[#FAF9F7] dark:bg-[#0B0C10]"
            >
              <option value="zscore">Estandarización Z-score (recomendado)</option>
              <option value="minmax">Normalización Min-Max [0, 1]</option>
            </select>
          </div>
          <div className="grid grid-cols-3 gap-2">
            <div>
              <label className="block font-medium mb-1">K mín</label>
              <input
                type="number"
                min={2}
                max={6}
                value={kmMin}
                onChange={(e) => setKmMin(Number(e.target.value) || 2)}
                className="w-full px-2.5 py-2 rounded-lg border border-[#E4E4E7] dark:border-[#2E3240] bg-[#FAF9F7] dark:bg-[#0B0C10] font-mono"
              />
            </div>
            <div>
              <label className="block font-medium mb-1">K máx</label>
              <input
                type="number"
                min={3}
                max={10}
                value={kmMax}
                onChange={(e) => setKmMax(Number(e.target.value) || 6)}
                className="w-full px-2.5 py-2 rounded-lg border border-[#E4E4E7] dark:border-[#2E3240] bg-[#FAF9F7] dark:bg-[#0B0C10] font-mono"
              />
            </div>
            <div>
              <label className="block font-medium mb-1">K fijo</label>
              <input
                type="number"
                min={2}
                max={10}
                value={kmSelectedK ?? ''}
                placeholder="Auto"
                onChange={(e) => setKmSelectedK(e.target.value ? Number(e.target.value) : undefined)}
                className="w-full px-2.5 py-2 rounded-lg border border-[#E4E4E7] dark:border-[#2E3240] bg-[#FAF9F7] dark:bg-[#0B0C10] font-mono"
              />
            </div>
          </div>
        </>
      )}

      {['simple_linear', 'multiple_linear', 'logistic', 'decision_tree'].includes(selectedAlgo) && (
        <>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="flex items-center gap-1.5 font-medium mb-1">
                <span>Partición Train/Test</span>
                <HelpTooltip conceptKey="train_test" sector={activeProject.business.sector} />
              </label>
              <select
                value={splitMethod}
                onChange={(e) => setSplitMethod(e.target.value as SplitConfig['method'])}
                className="w-full px-2.5 py-2 rounded-lg border border-[#E4E4E7] dark:border-[#2E3240] bg-[#FAF9F7] dark:bg-[#0B0C10]"
              >
                <option value="random">Aleatoria</option>
                {!selectedAlgo.includes('linear') && <option value="stratified">Estratificada</option>}
                {temporalCols.length > 0 && <option value="chronological">Cronológica</option>}
                <option value="grouped">Agrupada</option>
              </select>
            </div>
            <div>
              <label className="block font-medium mb-1">% Entrenamiento</label>
              <input
                type="number"
                step={0.05}
                min={0.5}
                max={0.9}
                value={trainRatio}
                onChange={(e) => setTrainRatio(Number(e.target.value) || 0.7)}
                className="w-full px-2.5 py-2 rounded-lg border border-[#E4E4E7] dark:border-[#2E3240] bg-[#FAF9F7] dark:bg-[#0B0C10] font-mono"
              />
            </div>
          </div>

          {splitMethod === 'chronological' && temporalCols.length > 0 && (
            <div>
              <label className="block font-medium mb-1">Columna de fecha</label>
              <select
                value={splitDateCol}
                onChange={(e) => setSplitDateCol(e.target.value)}
                className="w-full px-2.5 py-2 rounded-lg border border-[#E4E4E7] dark:border-[#2E3240] bg-[#FAF9F7] dark:bg-[#0B0C10]"
              >
                <option value="">Selecciona fecha...</option>
                {temporalCols.map((c) => (
                  <option key={c.name} value={c.name}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
          )}

          {splitMethod === 'grouped' && (
            <div>
              <label className="block font-medium mb-1">Columna de entidad</label>
              <select
                value={splitGroupCol}
                onChange={(e) => setSplitGroupCol(e.target.value)}
                className="w-full px-2.5 py-2 rounded-lg border border-[#E4E4E7] dark:border-[#2E3240] bg-[#FAF9F7] dark:bg-[#0B0C10]"
              >
                <option value="">Selecciona llave...</option>
                {table.columns.map((c) => (
                  <option key={c.name} value={c.name}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block font-medium mb-1">Semilla reproducible</label>
              <input
                type="number"
                value={splitSeed}
                onChange={(e) => setSplitSeed(Number(e.target.value) || 42)}
                className="w-full px-2.5 py-1.5 rounded-lg border border-[#E4E4E7] dark:border-[#2E3240] bg-[#FAF9F7] dark:bg-[#0B0C10] font-mono"
              />
            </div>
            {selectedAlgo === 'logistic' && (
              <div>
                <label className="block font-medium mb-1">Umbral clasificación</label>
                <input
                  type="number"
                  step={0.05}
                  min={0.1}
                  max={0.9}
                  value={logThreshold}
                  onChange={(e) => setLogThreshold(Number(e.target.value) || 0.5)}
                  className="w-full px-2.5 py-1.5 rounded-lg border border-[#E4E4E7] dark:border-[#2E3240] bg-[#FAF9F7] dark:bg-[#0B0C10] font-mono"
                />
              </div>
            )}
          </div>

          {selectedAlgo === 'logistic' && (
            <label className="flex items-center gap-2 pt-1">
              <input
                type="checkbox"
                checked={logAutoTune}
                onChange={(e) => setLogAutoTune(e.target.checked)}
                className="accent-[#A6192E]"
              />
              Calibrar umbral óptimo F1 en entrenamiento
            </label>
          )}

          {selectedAlgo === 'decision_tree' && (
            <div className="space-y-2.5 pt-2 border-t border-[#E4E4E7] dark:border-[#242733]">
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block font-medium mb-1">Criterio de impureza</label>
                  <select
                    value={cartCriterion}
                    onChange={(e) => setCartCriterion(e.target.value as 'gini' | 'entropy')}
                    className="w-full px-2 py-1.5 rounded-lg border border-[#E4E4E7] dark:border-[#2E3240] bg-[#FAF9F7] dark:bg-[#0B0C10]"
                  >
                    <option value="gini">Gini (CART)</option>
                    <option value="entropy">Entropía</option>
                  </select>
                </div>
                <div>
                  <label className="flex items-center gap-1.5 font-medium mb-1">
                    <span>Profundidad máx.</span>
                    <HelpTooltip conceptKey="tree_pruning" sector={activeProject.business.sector} />
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={8}
                    value={cartDepth}
                    onChange={(e) => setCartDepth(Number(e.target.value) || 4)}
                    className="w-full px-2.5 py-1.5 rounded-lg border border-[#E4E4E7] dark:border-[#2E3240] bg-[#FAF9F7] dark:bg-[#0B0C10] font-mono"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block font-medium mb-1">Mín. por hoja</label>
                  <input
                    type="number"
                    min={1}
                    value={cartMinLeaf}
                    onChange={(e) => setCartMinLeaf(Number(e.target.value) || 5)}
                    className="w-full px-2.5 py-1.5 rounded-lg border border-[#E4E4E7] dark:border-[#2E3240] bg-[#FAF9F7] dark:bg-[#0B0C10] font-mono"
                  />
                </div>
                <div>
                  <label className="block font-medium mb-1">Mín. para dividir</label>
                  <input
                    type="number"
                    min={2}
                    value={cartMinSplit}
                    onChange={(e) => setCartMinSplit(Number(e.target.value) || 10)}
                    className="w-full px-2.5 py-1.5 rounded-lg border border-[#E4E4E7] dark:border-[#2E3240] bg-[#FAF9F7] dark:bg-[#0B0C10] font-mono"
                  />
                </div>
              </div>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={cartPruning}
                  onChange={(e) => setCartPruning(e.target.checked)}
                  className="accent-[#A6192E]"
                />
                Aplicar post-poda costo-complejidad en validación
              </label>
            </div>
          )}
        </>
      )}

      {selectedAlgo === 'apriori' && (
        <div className="grid grid-cols-3 gap-2">
          <div>
            <label className="flex items-center gap-1 font-medium mb-1">
              <span>Soporte</span>
              <HelpTooltip conceptKey="support" sector={activeProject.business.sector} />
            </label>
            <input
              type="number"
              step={0.01}
              min={0.01}
              max={0.9}
              value={apSupport}
              onChange={(e) => setApSupport(Number(e.target.value) || 0.05)}
              className="w-full px-2 py-1.5 rounded-lg border border-[#E4E4E7] dark:border-[#2E3240] bg-[#FAF9F7] dark:bg-[#0B0C10] font-mono"
            />
          </div>
          <div>
            <label className="flex items-center gap-1 font-medium mb-1">
              <span>Confianza</span>
              <HelpTooltip conceptKey="confidence" sector={activeProject.business.sector} />
            </label>
            <input
              type="number"
              step={0.05}
              min={0.05}
              max={1}
              value={apConfidence}
              onChange={(e) => setApConfidence(Number(e.target.value) || 0.3)}
              className="w-full px-2 py-1.5 rounded-lg border border-[#E4E4E7] dark:border-[#2E3240] bg-[#FAF9F7] dark:bg-[#0B0C10] font-mono"
            />
          </div>
          <div>
            <label className="flex items-center gap-1 font-medium mb-1">
              <span>Lift mín.</span>
              <HelpTooltip conceptKey="lift" sector={activeProject.business.sector} />
            </label>
            <input
              type="number"
              step={0.05}
              min={0.5}
              value={apLift}
              onChange={(e) => setApLift(Number(e.target.value) || 1.05)}
              className="w-full px-2 py-1.5 rounded-lg border border-[#E4E4E7] dark:border-[#2E3240] bg-[#FAF9F7] dark:bg-[#0B0C10] font-mono"
            />
          </div>
        </div>
      )}
    </div>
  );

  // ============================================================================
  // GUIDED MODE VIEW
  // ============================================================================
  if (isGuided) {
    const compatibleCount = ALL_ALGOS.filter((a) => compatibilityByAlgo[a]?.compatible).length;
    const matchedQuestions = activeProject.business.questions || [];
    const objectives = activeProject.business.objectives || [];

    return (
      <div className="space-y-6 animate-settle">
        <SectionHeader
          kicker="Fase 4 de CRISP-DM · Modelamiento guiado"
          title="06. Machine Learning"
          subtitle="Elige qué quieres descubrir en tu negocio y sigue el flujo asistido paso a paso, con recomendaciones automáticas adaptadas a tus datos."
          actions={
            <>
              <div className="px-3 py-1.5 text-xs font-mono rounded-lg border border-[#E4E4E7] dark:border-[#2C303F] bg-white dark:bg-[#13151C] text-[#52525B] dark:text-[#A1A1AA]">
                {table.name} · {unitInfo?.unitOfAnalysis || 'Registro'} · {table.rowCount.toLocaleString('es-CO')} filas · v{table.version}
              </div>
              {guidedStage === 'wizard' && (
                <PrimaryButton
                  variant="secondary"
                  onClick={() => {
                    setGuidedStage('goal_select');
                    setError(null);
                  }}
                >
                  <Compass className="w-4 h-4" />
                  Cambiar objetivo
                </PrimaryButton>
              )}
            </>
          }
        />

        {traceability && (
          <div className="rounded-xl border border-[#E4E4E7] dark:border-[#242733] bg-[#FAF9F7] dark:bg-[#13151C] px-4 py-2 text-[11px] text-[#52525B] dark:text-[#A1A1AA] flex flex-wrap items-center justify-between gap-2">
            <span>
              <strong className="text-[#171717] dark:text-[#F4F4F6]">Trazabilidad muestral:</strong> {traceability.reconciliationSummary}
            </span>
            {unitInfo && (
              <span className="font-mono text-[#A6192E] dark:text-[#E14D63]">
                Unidad: {unitInfo.unitOfAnalysis}
              </span>
            )}
          </div>
        )}

        {error && <StatusNotice variant="error" message={error} />}
        {enrichSuccess && <StatusNotice variant="success" title="Actualización del estudio" message={enrichSuccess} />}

        {/* STAGE A: BUSINESS-ORIENTED MODEL SELECTION */}
        {guidedStage === 'goal_select' && (
          <div className="space-y-6">
            {/* Reused Context from Module 02 (Never re-ask!) */}
            {(objectives.length > 0 || matchedQuestions.length > 0) && (
              <div className="rounded-2xl border border-[#E4E4E7] dark:border-[#242733] bg-[#FAF9F7] dark:bg-[#13151C] p-5 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                  <div>
                    <div className="text-xs font-medium text-[#A6192E] dark:text-[#E14D63]">
                      Contexto recuperado de Comprensión del negocio
                    </div>
                    <h2 className="text-sm font-semibold text-[#171717] dark:text-[#F4F4F6]">
                      Tus objetivos y preguntas ya registradas guían qué modelos te convienen
                    </h2>
                  </div>
                  {module2Context && module2Context.suggestedAlgorithmsFromModule2.length > 0 && (
                    <PrimaryButton
                      onClick={() => handleStartWizard(module2Context.suggestedAlgorithmsFromModule2)}
                      className="text-xs"
                    >
                      <Play className="w-3.5 h-3.5" />
                      Seguir modelos sugeridos ({module2Context.suggestedAlgorithmsFromModule2.length})
                    </PrimaryButton>
                  )}
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                  {objectives.length > 0 && (
                    <div className="rounded-xl border border-[#E4E4E7] dark:border-[#242733] bg-white dark:bg-[#0D0F14] p-3.5 space-y-1.5">
                      <div className="font-semibold text-[#171717] dark:text-[#F4F4F6]">Objetivos del proyecto</div>
                      <ul className="space-y-1 text-[#52525B] dark:text-[#A1A1AA]">
                        {objectives.slice(0, 3).map((obj, idx) => (
                          <li key={idx}>• {obj}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                  {matchedQuestions.length > 0 && (
                    <div className="rounded-xl border border-[#E4E4E7] dark:border-[#242733] bg-white dark:bg-[#0D0F14] p-3.5 space-y-1.5">
                      <div className="font-semibold text-[#171717] dark:text-[#F4F4F6]">Preguntas de negocio</div>
                      <ul className="space-y-1 text-[#52525B] dark:text-[#A1A1AA]">
                        {matchedQuestions.slice(0, 3).map((q) => (
                          <li key={q.id}>
                            • {q.question}
                            {q.suggestedModels && q.suggestedModels.length > 0 && (
                              <span className="text-[#A6192E] dark:text-[#E14D63] font-medium">
                                {' '}
                                ({q.suggestedModels.join(', ')})
                              </span>
                            )}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* Main Business Question */}
            <div className="space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-3">
                <div>
                  <h2 className="text-lg font-bold text-[#171717] dark:text-[#F4F4F6]">
                    ¿Qué deseas descubrir, resolver o predecir hoy?
                  </h2>
                  <p className="text-xs sm:text-sm text-[#71717A] dark:text-[#A1A1AA] mt-0.5">
                    Selecciona una meta empresarial para ver los modelos recomendados y verificar si tus datos actuales son compatibles.
                  </p>
                </div>
                <PrimaryButton variant="secondary" onClick={handleRunAllCompatible} disabled={compatibleCount === 0}>
                  <Sparkles className="w-4 h-4 text-[#A6192E] dark:text-[#E14D63]" />
                  Ejecutar todos los compatibles ({compatibleCount})
                </PrimaryButton>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {BUSINESS_GOALS.map((goal) => {
                  const isGoalSelected = selectedGoalId === goal.id;
                  const compatAlgos = goal.algorithms.filter((a) => compatibilityByAlgo[a]?.compatible);
                  const linkedQs =
                    module2Context?.matchedGoals.find((mg) => mg.goalId === goal.id)?.questions || [];
                  const hasCompat = compatAlgos.length > 0;

                  return (
                    <div
                      key={goal.id}
                      onClick={() => {
                        setSelectedGoalId(goal.id);
                        setModelQueue(compatAlgos.length > 0 ? compatAlgos : [goal.algorithms[0]]);
                      }}
                      className={`rounded-2xl border p-5 cursor-pointer transition-all flex flex-col justify-between space-y-4 ${
                        isGoalSelected
                          ? 'border-[#A6192E] bg-[#FAF9F7] dark:bg-[#171A24]'
                          : 'border-[#E4E4E7] dark:border-[#242733] bg-white dark:bg-[#13151C] hover:border-[#A6192E]/50'
                      }`}
                    >
                      <div className="space-y-2.5">
                        <div className="flex items-start justify-between gap-2">
                          <span className="text-[11px] font-medium text-[#A6192E] dark:text-[#E14D63]">
                            {compatAlgos.length > 0
                              ? `${compatAlgos.length} de ${goal.algorithms.length} modelo(s) compatibles`
                              : 'Requiere ajustes en datos'}
                          </span>
                          {linkedQs.length > 0 && (
                            <span className="text-[11px] font-medium text-emerald-700 dark:text-emerald-400">
                              Alineado a Módulo 02
                            </span>
                          )}
                        </div>
                        <h3 className="text-base font-semibold text-[#171717] dark:text-[#F4F4F6] leading-snug">
                          {goal.title}
                        </h3>
                        <p className="text-xs text-[#71717A] dark:text-[#A1A1AA] leading-relaxed">
                          {goal.subtitle}
                        </p>
                      </div>

                      <div className="space-y-2 pt-3 border-t border-[#E4E4E7] dark:border-[#242733]">
                        <div className="text-[11px] font-semibold text-[#171717] dark:text-[#F4F4F6]">
                          Modelos recomendados:
                        </div>
                        {goal.algorithms.map((alg) => {
                          const meta = ALGORITHM_META[alg];
                          const compat = compatibilityByAlgo[alg];
                          return (
                            <div key={alg} className="text-[11px] leading-relaxed">
                              <span className="font-semibold text-[#171717] dark:text-[#F4F4F6]">{meta.title}</span>
                              <span className="text-[#71717A] dark:text-[#A1A1AA]">
                                {' '}
                                — {goal.whyModelsFit[alg]}{' '}
                                <span
                                  className={
                                    compat?.compatible
                                      ? 'text-emerald-700 dark:text-emerald-400 font-medium'
                                      : 'text-amber-700 dark:text-amber-400 font-medium'
                                  }
                                >
                                  ({compat?.compatible ? 'Compatible' : 'No compatible aún'})
                                </span>
                              </span>
                            </div>
                          );
                        })}

                        <div className="pt-2" onClick={(e) => e.stopPropagation()}>
                          <PrimaryButton
                            variant={isGoalSelected ? 'primary' : 'secondary'}
                            disabled={!hasCompat}
                            onClick={() => handleStartWizard(compatAlgos.length > 0 ? compatAlgos : goal.algorithms, goal.id)}
                            className="w-full text-xs"
                          >
                            {hasCompat ? 'Configurar paso a paso' : 'Revisar requisitos de datos'}
                            <ArrowRight className="w-3.5 h-3.5" />
                          </PrimaryButton>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Selected Goal Detail & Multi-Model Selector */}
            {selectedGoalId && (() => {
              const goal = BUSINESS_GOALS.find((g) => g.id === selectedGoalId)!;
              return (
                <div className="rounded-2xl border border-[#E4E4E7] dark:border-[#242733] bg-white dark:bg-[#13151C] p-6 space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                    <div>
                      <div className="text-xs font-medium text-[#A6192E] dark:text-[#E14D63]">
                        Objetivo elegido · {goal.title}
                      </div>
                      <p className="text-xs text-[#71717A] dark:text-[#A1A1AA] mt-0.5">
                        Elige si quieres trabajar 1 modelo específico o varios compatibles en secuencia:
                      </p>
                    </div>
                    <PrimaryButton
                      onClick={() => handleStartWizard(modelQueue, goal.id)}
                      disabled={modelQueue.every((a) => !compatibilityByAlgo[a]?.compatible)}
                    >
                      Iniciar con {modelQueue.length} modelo(s)
                      <ArrowRight className="w-4 h-4" />
                    </PrimaryButton>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                    {goal.algorithms.map((alg) => {
                      const meta = ALGORITHM_META[alg];
                      const compat = compatibilityByAlgo[alg];
                      const selected = modelQueue.includes(alg);
                      return (
                        <button
                          key={alg}
                          type="button"
                          disabled={!compat?.compatible}
                          onClick={() => toggleGoalModelInQueue(alg)}
                          className={`text-left rounded-xl border p-4 transition-colors ${
                            selected
                              ? 'border-[#A6192E] bg-[#FAF9F7] dark:bg-[#181B24]'
                              : 'border-[#E4E4E7] dark:border-[#242733]'
                          } disabled:opacity-50 disabled:cursor-not-allowed`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-semibold text-[#171717] dark:text-[#F4F4F6]">
                              {meta.title}
                            </span>
                            {selected && <CheckCircle2 className="w-4 h-4 text-[#A6192E] dark:text-[#E14D63] shrink-0" />}
                          </div>
                          <p className="text-[11px] text-[#71717A] dark:text-[#A1A1AA] mt-1.5 leading-relaxed">
                            {compat?.reason}
                          </p>
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })()}

            {/* Quick resume if user already has runs */}
            {activeProject.modelRuns.length > 0 && (
              <div className="rounded-2xl border border-[#E4E4E7] dark:border-[#242733] bg-white dark:bg-[#13151C] p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <div>
                  <div className="text-xs font-semibold text-[#171717] dark:text-[#F4F4F6]">
                    Ya tienes {activeProject.modelRuns.length} modelo(s) ejecutado(s) en este proyecto
                  </div>
                  <p className="text-xs text-[#71717A] dark:text-[#A1A1AA] mt-0.5">
                    Puedes revisar sus resultados o pasar directamente a Evaluación de modelos.
                  </p>
                </div>
                <div className="flex items-center gap-2 flex-wrap shrink-0">
                  <PrimaryButton
                    variant="secondary"
                    onClick={() => {
                      const latest = activeProject.modelRuns[0];
                      setSelectedAlgo(latest.algorithm);
                      setActiveRunId(latest.id);
                      setGuidedStage('wizard');
                      setGuidedStep(5);
                    }}
                  >
                    Ver último resultado ({activeProject.modelRuns[0].name})
                  </PrimaryButton>
                  <PrimaryButton onClick={() => setActiveModule('evaluation')}>
                    <BarChart3 className="w-4 h-4" />
                    Ir a Evaluación
                  </PrimaryButton>
                </div>
              </div>
            )}
          </div>
        )}

        {/* STAGE B: 5-STEP ASSISTED WORKFLOW */}
        {guidedStage === 'wizard' && (
          <div className="space-y-6">
            {/* Multi-model queue bar if more than 1 model selected */}
            {modelQueue.length > 1 && (
              <div className="rounded-xl border border-[#E4E4E7] dark:border-[#242733] bg-white dark:bg-[#13151C] px-4 py-3 flex flex-wrap items-center justify-between gap-3">
                <div className="text-xs text-[#71717A] dark:text-[#A1A1AA]">
                  Modelos seleccionados en secuencia ({queueIndex + 1} de {modelQueue.length}):
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {modelQueue.map((alg, idx) => {
                    const isCurrent = alg === selectedAlgo;
                    const hasRun = activeProject.modelRuns.some((r) => r.algorithm === alg && r.tableId === table.id);
                    return (
                      <button
                        key={alg}
                        type="button"
                        onClick={() => {
                          setQueueIndex(idx);
                          setSelectedAlgo(alg);
                          setGuidedStep(hasRun ? 5 : 1);
                          setError(null);
                        }}
                        className={`px-3 py-1 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 transition-colors ${
                          isCurrent
                            ? 'border-[#A6192E] bg-[#A6192E] text-white'
                            : 'border-[#E4E4E7] dark:border-[#242733] bg-[#FAF9F7] dark:bg-[#0D0F14]'
                        }`}
                      >
                        {hasRun && <Check className="w-3 h-3" />}
                        {ALGORITHM_META[alg].shortTitle}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* 5-Step Progress Indicator */}
            <nav
              aria-label="Pasos del flujo de modelamiento"
              className="rounded-2xl border border-[#E4E4E7] dark:border-[#242733] bg-white dark:bg-[#13151C] p-3 sm:p-4"
            >
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                {([1, 2, 3, 4, 5] as GuidedStep[]).map((s) => {
                  const info = getGuidedStepInfo(s, selectedAlgo, activeProject.business.sector);
                  const active = guidedStep === s;
                  const completed = guidedStep > s || (s === 5 && Boolean(activeRun));
                  const disabled = s === 5 && !activeRun;
                  return (
                    <button
                      key={s}
                      type="button"
                      disabled={disabled}
                      onClick={() => handleMoveStep(s)}
                      className={`text-left rounded-xl border px-3 py-2.5 transition-colors ${
                        active
                          ? 'border-[#A6192E] bg-[#A6192E] text-white'
                          : completed
                            ? 'border-[#E4E4E7] dark:border-[#242733] bg-[#FAF9F7] dark:bg-[#181B24] text-[#171717] dark:text-[#F4F4F6]'
                            : 'border-[#E4E4E7] dark:border-[#242733] text-[#71717A] dark:text-[#A1A1AA]'
                      } disabled:opacity-45 disabled:cursor-not-allowed`}
                    >
                      <div className={`text-[10px] font-mono ${active ? 'text-white/80' : 'text-[#A6192E] dark:text-[#E14D63]'}`}>
                        Paso 0{s}
                      </div>
                      <div className="text-xs font-semibold truncate mt-0.5">{info.label}</div>
                    </button>
                  );
                })}
              </div>
            </nav>

            {/* 4 Required Orientation Micro-Explanations for Active Step */}
            <div className="rounded-2xl border border-[#E4E4E7] dark:border-[#242733] bg-[#FAF9F7] dark:bg-[#13151C] p-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 text-xs">
              <div>
                <div className="font-semibold text-[#A6192E] dark:text-[#E14D63] mb-1">Qué estamos haciendo</div>
                <p className="text-[#52525B] dark:text-[#A1A1AA] leading-relaxed">{stepInfo.whatWeAreDoing}</p>
              </div>
              <div>
                <div className="font-semibold text-[#171717] dark:text-[#F4F4F6] mb-1">Por qué es necesario</div>
                <p className="text-[#52525B] dark:text-[#A1A1AA] leading-relaxed">{stepInfo.whyNeeded}</p>
              </div>
              <div>
                <div className="font-semibold text-[#171717] dark:text-[#F4F4F6] mb-1">Qué decisión debes tomar</div>
                <p className="text-[#52525B] dark:text-[#A1A1AA] leading-relaxed">{stepInfo.userDecision}</p>
              </div>
              <div>
                <div className="font-semibold text-[#171717] dark:text-[#F4F4F6] mb-1">Cuál es el siguiente paso</div>
                <p className="text-[#52525B] dark:text-[#A1A1AA] leading-relaxed">{stepInfo.nextStep}</p>
              </div>
            </div>

            {/* Compatibility Blocker Alert if current table is incompatible */}
            {currentCompatibility && !currentCompatibility.compatible && (
              <StatusNotice
                variant="warning"
                title="Este modelo requiere ajustes en tus datos actuales"
                message={`${currentCompatibility.reason} Puedes ir a Preparación de datos para transformar variables o seleccionar otro modelo compatible.`}
                action={
                  <PrimaryButton variant="secondary" onClick={() => setActiveModule('preparation')} className="text-xs">
                    Ir a Preparación
                  </PrimaryButton>
                }
              />
            )}

            {/* STEP 1: COMPRENDER EL MODELO */}
            {guidedStep === 1 && (
              <div className="rounded-2xl border border-[#E4E4E7] dark:border-[#242733] bg-white dark:bg-[#13151C] p-6 space-y-5">
                <div className="flex flex-col md:flex-row md:items-start md:justify-between gap-4">
                  <div className="space-y-2 max-w-3xl">
                    <div className="text-xs font-medium text-[#A6192E] dark:text-[#E14D63]">
                      {catalogMeta.category} · {catalogMeta.title}
                    </div>
                    <h2 className="text-xl font-bold text-[#171717] dark:text-[#F4F4F6]">
                      {catalogMeta.plainSummary}
                    </h2>
                    <p className="text-sm text-[#52525B] dark:text-[#A1A1AA] leading-relaxed">
                      {getSectorExample(selectedAlgo, activeProject.business.sector)}
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-3 border-t border-[#E4E4E7] dark:border-[#242733] text-xs">
                  <div className="rounded-xl bg-[#FAF9F7] dark:bg-[#0D0F14] border border-[#E4E4E7] dark:border-[#242733] p-4 space-y-1">
                    <div className="font-semibold text-[#171717] dark:text-[#F4F4F6]">Datos que utiliza</div>
                    <p className="text-[#52525B] dark:text-[#A1A1AA] leading-relaxed">{catalogMeta.variables}</p>
                  </div>
                  <div className="rounded-xl bg-[#FAF9F7] dark:bg-[#0D0F14] border border-[#E4E4E7] dark:border-[#242733] p-4 space-y-1">
                    <div className="font-semibold text-[#171717] dark:text-[#F4F4F6]">Qué debes tener en cuenta</div>
                    <p className="text-[#52525B] dark:text-[#A1A1AA] leading-relaxed">{catalogMeta.limitations}</p>
                  </div>
                  <div className="rounded-xl bg-[#FAF9F7] dark:bg-[#0D0F14] border border-[#E4E4E7] dark:border-[#242733] p-4 space-y-1">
                    <div className="font-semibold text-[#171717] dark:text-[#F4F4F6]">Compatibilidad en &ldquo;{table.name}&rdquo;</div>
                    <p className="text-[#52525B] dark:text-[#A1A1AA] leading-relaxed">
                      {currentCompatibility?.reason}
                    </p>
                  </div>
                </div>

                <div className="flex items-center justify-between pt-2">
                  <PrimaryButton variant="secondary" onClick={() => setGuidedStage('goal_select')}>
                    <ArrowLeft className="w-4 h-4" />
                    Volver a objetivos
                  </PrimaryButton>
                  <PrimaryButton
                    onClick={() => handleMoveStep(2)}
                    disabled={!currentCompatibility?.compatible}
                  >
                    Continuar a variables
                    <ArrowRight className="w-4 h-4" />
                  </PrimaryButton>
                </div>
              </div>
            )}

            {/* STEP 2: SELECCIONAR VARIABLES */}
            {guidedStep === 2 && (
              <div className="space-y-5">
                <div className="rounded-2xl border border-[#E4E4E7] dark:border-[#242733] bg-white dark:bg-[#13151C] p-6 space-y-5">
                  <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pb-4 border-b border-[#E4E4E7] dark:border-[#242733]">
                    <div>
                      <h2 className="text-base font-semibold text-[#171717] dark:text-[#F4F4F6]">
                        Variables recomendadas automáticamente para {catalogMeta.shortTitle}
                      </h2>
                      <p className="text-xs text-[#71717A] dark:text-[#A1A1AA] mt-0.5">
                        Ya pre-seleccionamos la combinación más limpia para tu negocio. Puedes aceptarla o ajustarla abajo.
                      </p>
                    </div>
                    <PrimaryButton variant="secondary" onClick={applyRecommendedVariables} className="text-xs">
                      <RotateCcw className="w-3.5 h-3.5" />
                      Restaurar recomendación
                    </PrimaryButton>
                  </div>

                  {recommendation && recommendation.reasons.length > 0 && (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                      {recommendation.reasons.map((r, i) => (
                        <div
                          key={i}
                          className="rounded-xl bg-[#FAF9F7] dark:bg-[#0D0F14] border border-[#E4E4E7] dark:border-[#242733] p-3.5 space-y-1"
                        >
                          <div className="font-semibold text-[#171717] dark:text-[#F4F4F6]">
                            {r.field}: <span className="font-mono text-[#A6192E] dark:text-[#E14D63]">{r.value}</span>
                          </div>
                          <p className="text-[#52525B] dark:text-[#A1A1AA] leading-relaxed">{r.reason}</p>
                        </div>
                      ))}
                    </div>
                  )}

                  {renderVariableSelectionControls(false)}

                  <div className="flex items-center justify-between pt-3 border-t border-[#E4E4E7] dark:border-[#242733]">
                    <PrimaryButton variant="secondary" onClick={() => handleMoveStep(1)}>
                      <ArrowLeft className="w-4 h-4" />
                      Atrás
                    </PrimaryButton>
                    <PrimaryButton onClick={() => handleMoveStep(3)}>
                      Aceptar variables y continuar
                      <ArrowRight className="w-4 h-4" />
                    </PrimaryButton>
                  </div>
                </div>

                <ContextualMlAiBar
                  project={activeProject}
                  mode={settings.mode}
                  activeModule="ml"
                  algorithmId={selectedAlgo}
                  selectedRun={activeRun}
                  recommendationSummary={recommendationSummaryForAi}
                />
              </div>
            )}

            {/* STEP 3: CONFIGURAR EL ANÁLISIS */}
            {guidedStep === 3 && (
              <div className="rounded-2xl border border-[#E4E4E7] dark:border-[#242733] bg-white dark:bg-[#13151C] p-6 space-y-5">
                <div>
                  <h2 className="text-base font-semibold text-[#171717] dark:text-[#F4F4F6]">
                    Validación y criterios estadísticos listos por defecto
                  </h2>
                  <p className="text-xs text-[#71717A] dark:text-[#A1A1AA] mt-1 leading-relaxed">
                    No necesitas ajustar hiperparámetros manualmente: aplicamos estándares metodológicos sólidos según tus datos. Si deseas personalizar detalles técnicos, abre la sección avanzada.
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                  <div className="rounded-xl bg-[#FAF9F7] dark:bg-[#0D0F14] border border-[#E4E4E7] dark:border-[#242733] p-4">
                    <div className="text-[#71717A]">Base activa</div>
                    <div className="font-semibold text-[#171717] dark:text-[#F4F4F6] mt-0.5">
                      {table.name} (v{table.version})
                    </div>
                    <div className="text-[11px] text-[#71717A] font-mono tabular-nums mt-0.5">{table.rowCount} filas</div>
                  </div>
                  <div className="rounded-xl bg-[#FAF9F7] dark:bg-[#0D0F14] border border-[#E4E4E7] dark:border-[#242733] p-4">
                    <div className="text-[#71717A]">Validación aplicada</div>
                    <div className="font-semibold text-[#171717] dark:text-[#F4F4F6] mt-0.5">
                      {selectedAlgo === 'kmeans'
                        ? `Evaluación K=${kmMin}..${kmMax} (${kmScaling})`
                        : selectedAlgo === 'apriori'
                          ? `Soporte ${(apSupport * 100).toFixed(0)}% · Confianza ${(apConfidence * 100).toFixed(0)}%`
                          : `${Math.round(trainRatio * 100)}% Entrenamiento / ${Math.round((1 - trainRatio) * 100)}% Prueba (${splitMethod})`}
                    </div>
                  </div>
                  <div className="rounded-xl bg-[#FAF9F7] dark:bg-[#0D0F14] border border-[#E4E4E7] dark:border-[#242733] p-4">
                    <div className="text-[#71717A]">Ejemplo práctico ({activeProject.business.sector})</div>
                    <div className="text-[11px] text-[#52525B] dark:text-[#A1A1AA] mt-0.5 leading-relaxed">
                      {selectedAlgo === 'logistic' || selectedAlgo === 'decision_tree'
                        ? 'Medimos tanto aciertos como falsas alarmas sobre casos reales que el modelo nunca vio al entrenar.'
                        : selectedAlgo === 'kmeans'
                          ? 'Comparamos varios números de segmentos para hallar la división más clara y estable.'
                          : 'Contrastamos las estimaciones frente a un referente base sin modelo.'}
                    </div>
                  </div>
                </div>

                {/* Collapsible Advanced Configuration */}
                <div className="rounded-xl border border-[#E4E4E7] dark:border-[#242733] overflow-hidden">
                  <button
                    type="button"
                    onClick={() => setAdvancedOpen((o) => !o)}
                    className="w-full px-4 py-3 flex items-center justify-between text-left bg-[#FAF9F7] dark:bg-[#0D0F14] hover:bg-[#F1F0EC] dark:hover:bg-[#181B24] transition-colors"
                  >
                    <span className="inline-flex items-center gap-2 text-xs font-semibold text-[#171717] dark:text-[#F4F4F6]">
                      <Sliders className="w-3.5 h-3.5 text-[#A6192E] dark:text-[#E14D63]" />
                      Configuración avanzada (opcional)
                    </span>
                    {advancedOpen ? <ChevronDown className="w-4 h-4 text-[#71717A]" /> : <ChevronRight className="w-4 h-4 text-[#71717A]" />}
                  </button>
                  {advancedOpen && (
                    <div className="p-4 border-t border-[#E4E4E7] dark:border-[#242733] bg-white dark:bg-[#13151C]">
                      {renderAdvancedHyperparameters()}
                    </div>
                  )}
                </div>

                <div className="flex items-center justify-between pt-2">
                  <PrimaryButton variant="secondary" onClick={() => handleMoveStep(2)}>
                    <ArrowLeft className="w-4 h-4" />
                    Atrás
                  </PrimaryButton>
                  <PrimaryButton onClick={() => handleMoveStep(4)}>
                    Revisar y ejecutar
                    <ArrowRight className="w-4 h-4" />
                  </PrimaryButton>
                </div>
              </div>
            )}

            {/* STEP 4: EJECUTAR EL MODELO */}
            {guidedStep === 4 && (
              <div className="rounded-2xl border border-[#E4E4E7] dark:border-[#242733] bg-white dark:bg-[#13151C] p-6 space-y-5">
                <div className="space-y-1">
                  <h2 className="text-lg font-bold text-[#171717] dark:text-[#F4F4F6]">
                    Listo para ejecutar {catalogMeta.title}
                  </h2>
                  <p className="text-xs sm:text-sm text-[#71717A] dark:text-[#A1A1AA]">
                    Verifica el resumen final. Al ejecutar, calcularemos métricas reales sobre tus datos sin aproximaciones ficticias.
                  </p>
                </div>

                <div className="rounded-xl bg-[#FAF9F7] dark:bg-[#0D0F14] border border-[#E4E4E7] dark:border-[#242733] p-4 grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                  <div>
                    <span className="text-[#71717A] block">Modelo y tabla</span>
                    <span className="font-semibold text-[#171717] dark:text-[#F4F4F6]">
                      {catalogMeta.title} · {table.name} (v{table.version})
                    </span>
                  </div>
                  <div>
                    <span className="text-[#71717A] block">Variables configuradas</span>
                    <span className="font-mono text-[#171717] dark:text-[#F4F4F6]">
                      {selectedAlgo === 'kmeans'
                        ? kmFeatures.join(', ')
                        : selectedAlgo === 'apriori'
                          ? apFormat === 'long'
                            ? `${apGroupCols[0]} → ${apItemCol}`
                            : `${apBinaryCols.length} columnas binarias`
                          : `${targetCol} ~ ${selectedAlgo === 'simple_linear' ? singlePred : multiPreds.join(', ')}`}
                    </span>
                  </div>
                </div>

                <div className="flex items-center justify-between pt-2">
                  <PrimaryButton variant="secondary" onClick={() => handleMoveStep(3)}>
                    <ArrowLeft className="w-4 h-4" />
                    Atrás
                  </PrimaryButton>
                  <PrimaryButton onClick={() => handleRun()} disabled={!currentCompatibility?.compatible}>
                    <Play className="w-4 h-4" />
                    Ejecutar {catalogMeta.shortTitle}
                  </PrimaryButton>
                </div>
              </div>
            )}

            {/* STEP 5: INTERPRETAR LOS RESULTADOS */}
            {guidedStep === 5 && !activeRun && (
              <div className="rounded-2xl border border-dashed border-[#D4D4D8] dark:border-[#2A2E3D] bg-white dark:bg-[#13151C] p-8 text-center space-y-4">
                <p className="text-sm text-[#71717A] dark:text-[#A1A1AA]">
                  Aún no hay resultados calculados para {catalogMeta.title}. Ejecuta el modelo primero.
                </p>
                <div className="flex justify-center">
                  <PrimaryButton onClick={() => handleMoveStep(4)}>
                    Ir al Paso 4 · Ejecutar modelo
                    <ArrowRight className="w-4 h-4" />
                  </PrimaryButton>
                </div>
              </div>
            )}

            {guidedStep === 5 && activeRun && (
              <div className="space-y-6">
                <ModelResultsView
                  run={activeRun}
                  table={table}
                  business={activeProject.business}
                  mode={settings.mode}
                  aiLoading={aiLoading}
                  onInterpretWithAi={handleInterpretModel}
                  onEnrichClusters={handleEnrichWithClusters}
                  onSelectK={(k) => handleRun(k)}
                  onCompareEvaluation={() => setActiveModule('evaluation')}
                  onRenameSegment={(cIdx, newName) => handleRenameSegment(activeRun.id, cIdx, newName)}
                />

                <ContextualMlAiBar
                  project={activeProject}
                  mode={settings.mode}
                  activeModule="ml"
                  algorithmId={selectedAlgo}
                  selectedRun={activeRun}
                  recommendationSummary={recommendationSummaryForAi}
                />

                {/* Post-run continuity bar */}
                <div className="rounded-2xl border border-[#E4E4E7] dark:border-[#242733] bg-white dark:bg-[#13151C] p-5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
                  <div>
                    <div className="text-xs font-semibold text-[#171717] dark:text-[#F4F4F6]">
                      ¿Qué deseas hacer a continuación?
                    </div>
                    <p className="text-xs text-[#71717A] dark:text-[#A1A1AA] mt-0.5">
                      No necesitas ejecutar todos los modelos para continuar. Puedes comparar, ajustar variables o avanzar a Inteligencia de Negocios.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                    <PrimaryButton variant="secondary" onClick={() => handleMoveStep(2)} className="text-xs">
                      Mejorar configuración actual
                    </PrimaryButton>
                    {modelQueue.length > 1 && queueIndex < modelQueue.length - 1 ? (
                      <PrimaryButton
                        variant="secondary"
                        onClick={() => {
                          const nextIdx = queueIndex + 1;
                          setQueueIndex(nextIdx);
                          setSelectedAlgo(modelQueue[nextIdx]);
                          handleMoveStep(1);
                        }}
                        className="text-xs"
                      >
                        Siguiente modelo ({ALGORITHM_META[modelQueue[queueIndex + 1]].shortTitle})
                        <ArrowRight className="w-3.5 h-3.5" />
                      </PrimaryButton>
                    ) : (
                      <PrimaryButton
                        variant="secondary"
                        onClick={() => setGuidedStage('goal_select')}
                        className="text-xs"
                      >
                        Ejecutar otro modelo
                      </PrimaryButton>
                    )}
                    <PrimaryButton variant="secondary" onClick={() => setActiveModule('evaluation')} className="text-xs">
                      <BarChart3 className="w-3.5 h-3.5" />
                      Comparar modelos
                    </PrimaryButton>
                    <PrimaryButton onClick={() => setActiveModule('bi')} className="text-xs">
                      Continuar a Inteligencia de Negocios
                      <ArrowRight className="w-3.5 h-3.5" />
                    </PrimaryButton>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}
        <ModuleFlowFooter
          stepNumber={6}
          prevModule="preparation"
          prevLabel="Preparación de datos"
          nextModule="evaluation"
          nextLabel="Continuar a Evaluación de modelos"
          nextDisabledReason={
            activeProject.modelRuns.length === 0
              ? 'Ejecuta al menos un modelo para continuar a Evaluación y comparación.'
              : undefined
          }
          nextHint="Audita métricas, compara modelos y responde las 7 preguntas clave."
        />
      </div>
    );
  }

  // ============================================================================
  // PROFESSIONAL MODE VIEW (Direct, compact, technical control upfront)
  // ============================================================================
  return (
    <div className="space-y-5">
      <SectionHeader
        kicker="Fase 4 de CRISP-DM · Estudio profesional de modelamiento"
        title="06. Machine Learning"
        subtitle="Configuración directa de algoritmos, hiperparámetros, diagnósticos estadísticos y simuladores sobre la base de datos activa."
        actions={
          <>
            <div className="px-3 py-1.5 text-xs font-mono rounded-lg border border-[#E4E4E7] dark:border-[#2E3240] bg-white dark:bg-[#13151C] text-[#52525B] dark:text-[#A1A1AA]">
              {table.name} · {unitInfo?.unitOfAnalysis || 'Registro'} · {table.rowCount.toLocaleString('es-CO')} filas · v{table.version}
            </div>
            <PrimaryButton variant="secondary" onClick={() => setActiveModule('evaluation')} className="text-xs">
              Ir a Evaluación
            </PrimaryButton>
            <PrimaryButton onClick={() => setActiveModule('bi')} className="text-xs">
              Continuar a BI
              <ArrowRight className="w-3.5 h-3.5" />
            </PrimaryButton>
          </>
        }
      />

      {traceability && (
        <div className="rounded-xl border border-[#E4E4E7] dark:border-[#242733] bg-[#FAF9F7] dark:bg-[#13151C] px-4 py-2 text-[11px] text-[#52525B] dark:text-[#A1A1AA] flex flex-wrap items-center justify-between gap-2">
          <span>
            <strong className="text-[#171717] dark:text-[#F4F4F6]">Trazabilidad:</strong> {traceability.reconciliationSummary}
          </span>
        </div>
      )}

      {/* Algorithm Studio Selector Bar */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
        {ALL_ALGOS.map((alg) => {
          const item = ALGORITHM_META[alg];
          const active = selectedAlgo === alg;
          const compat = compatibilityByAlgo[alg];
          return (
            <button
              key={alg}
              type="button"
              onClick={() => {
                setSelectedAlgo(alg);
                setError(null);
              }}
              className={`text-left rounded-xl border px-3.5 py-2.5 transition-all duration-150 ${
                active
                  ? 'border-[#A6192E] bg-[#A6192E] text-white'
                  : 'border-[#E4E4E7] dark:border-[#242733] bg-white dark:bg-[#13151C] hover:border-[#A6192E]/45'
              }`}
            >
              <div className={`text-[10px] font-medium ${active ? 'text-white/80' : 'text-[#71717A] dark:text-[#A1A1AA]'}`}>
                {item.category} · {compat?.compatible ? 'Apto' : 'Revisar'}
              </div>
              <div className="text-xs font-semibold mt-0.5 truncate">{item.shortTitle}</div>
            </button>
          );
        })}
      </div>

      {error && <StatusNotice variant="error" message={error} />}
      {enrichSuccess && <StatusNotice variant="success" title="Integración entre modelos" message={enrichSuccess} />}

      {/* Main Split Studio Workbench (Left 8: Results | Right 4: Parameters & Runs Rail) */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        <div className="xl:col-span-8 space-y-5 min-w-0 order-2 xl:order-1">
          {!activeRun ? (
            <div className="rounded-2xl border border-dashed border-[#D4D4D8] dark:border-[#2A2E3D] bg-white dark:bg-[#13151C] p-10 text-center space-y-4">
              <div className="mx-auto w-12 h-12 rounded-xl bg-[#FAF9F7] dark:bg-[#1A1D27] border border-[#E4E4E7] dark:border-[#2A2E3D] flex items-center justify-center">
                <Cpu className="w-5 h-5 text-[#A6192E] dark:text-[#E14D63]" />
              </div>
              <div>
                <div className="text-xs font-medium text-[#A6192E] dark:text-[#E14D63]">{catalogMeta.category}</div>
                <h2 className="text-lg font-semibold mt-0.5">{catalogMeta.title}</h2>
                <p className="text-sm text-[#71717A] dark:text-[#A1A1AA] max-w-md mx-auto mt-1.5 leading-relaxed">
                  {catalogMeta.objective}
                </p>
              </div>
              <div className="flex justify-center">
                <PrimaryButton onClick={() => handleRun()}>
                  <Play className="w-4 h-4" />
                  Ejecutar {catalogMeta.shortTitle}
                </PrimaryButton>
              </div>
            </div>
          ) : (
            <ModelResultsView
              run={activeRun}
              table={table}
              business={activeProject.business}
              mode={settings.mode}
              aiLoading={aiLoading}
              onInterpretWithAi={handleInterpretModel}
              onEnrichClusters={handleEnrichWithClusters}
              onSelectK={(k) => handleRun(k)}
              onCompareEvaluation={() => setActiveModule('evaluation')}
              onRenameSegment={(cIdx, newName) => handleRenameSegment(activeRun.id, cIdx, newName)}
            />
          )}

          <ContextualMlAiBar
            project={activeProject}
            mode={settings.mode}
            activeModule="ml"
            algorithmId={selectedAlgo}
            selectedRun={activeRun}
            recommendationSummary={recommendationSummaryForAi}
          />
        </div>

        {/* RIGHT STICKY PARAMETERS RAIL */}
        <aside className="xl:col-span-4 space-y-5 xl:sticky xl:top-6 order-1 xl:order-2">
          <div className="rounded-2xl border border-[#E4E4E7] dark:border-[#242733] bg-white dark:bg-[#13151C] p-5 space-y-4">
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-[#E4E4E7] dark:border-[#242733]">
              <div className="flex items-center gap-2">
                <Sliders className="w-4 h-4 text-[#A6192E] dark:text-[#E14D63]" />
                <h2 className="text-sm font-semibold">Parámetros · {catalogMeta.shortTitle}</h2>
              </div>
              <button
                type="button"
                onClick={applyRecommendedVariables}
                className="text-[11px] font-medium text-[#A6192E] dark:text-[#E14D63] hover:underline"
              >
                Auto-sugerir
              </button>
            </div>

            {currentCompatibility && !currentCompatibility.compatible && (
              <StatusNotice variant="warning" message={currentCompatibility.reason} />
            )}

            {renderVariableSelectionControls(true)}

            <div className="pt-3 border-t border-[#E4E4E7] dark:border-[#242733]">
              {renderAdvancedHyperparameters()}
            </div>

            <div className="pt-2 border-t border-[#E4E4E7] dark:border-[#242733]">
              <PrimaryButton onClick={() => handleRun()} className="w-full">
                <Play className="w-4 h-4" />
                Ejecutar {catalogMeta.shortTitle}
              </PrimaryButton>
            </div>
          </div>

          {algoRunsHistory.length > 0 && (
            <div className="rounded-2xl border border-[#E4E4E7] dark:border-[#242733] bg-white dark:bg-[#13151C] p-4 space-y-2.5">
              <div className="text-xs font-semibold text-[#171717] dark:text-[#F4F4F6]">
                Ejecuciones guardadas ({algoRunsHistory.length})
              </div>
              <div className="space-y-1.5 max-h-48 overflow-y-auto">
                {algoRunsHistory.map((run) => {
                  const selected = activeRun?.id === run.id;
                  return (
                    <button
                      key={run.id}
                      type="button"
                      onClick={() => setActiveRunId(run.id)}
                      className={`w-full text-left px-3 py-2 rounded-lg border text-xs transition-colors ${
                        selected
                          ? 'border-[#A6192E] bg-[#FAF9F7] dark:bg-[#181B24]'
                          : 'border-[#E4E4E7] dark:border-[#242733] hover:border-[#A6192E]/40'
                      }`}
                    >
                      <div className="font-medium truncate">{run.name}</div>
                      <div className="text-[11px] text-[#71717A] font-mono tabular-nums truncate mt-0.5">
                        {run.tableName} (v{run.tableVersionAtRun})
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </aside>
      </div>

      <ModuleFlowFooter
        stepNumber={6}
        prevModule="preparation"
        prevLabel="Preparación de datos"
        nextModule="evaluation"
        nextLabel="Continuar a Evaluación de modelos"
        nextDisabledReason={
          activeProject.modelRuns.length === 0
            ? 'Ejecuta al menos un modelo para continuar a Evaluación y comparación.'
            : undefined
        }
        nextHint="Compara métricas, valida supuestos y revisa recomendaciones."
      />
    </div>
  );
}
