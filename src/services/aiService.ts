import {
  BusinessContext,
  ChatMessage,
  DataTable,
  DataUnderstandingInterpretation,
  EdaInterpretation,
  ExperienceMode,
  KpiDefinition,
  ModelRun,
  ModuleId,
  NexusProject,
  StrategyItem,
  VariableType,
} from '../types/nexus';
import {
  buildRowTraceability,
  detectUnitOfAnalysis,
  validateModelEvidence,
  validateProjectEvidence,
} from '../engine/analyticalIntelligence';

async function postJson<T>(url: string, body: unknown): Promise<T> {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data?.error || `Error del servidor (${res.status})`);
  }
  return data as T;
}

export async function checkAiHealth(): Promise<{ status: string; aiConfigured: boolean; model: string }> {
  const res = await fetch('/api/health');
  return res.json();
}

export type BusinessSuggestionFocus =
  | 'all'
  | 'productsServices'
  | 'targetAudience'
  | 'successCriteria'
  | 'constraints'
  | 'objective'
  | 'question'
  | 'rule';

export interface BusinessSuggestionsResponse {
  generalObjective?: string;
  suggestedProductsServices?: string;
  suggestedTargetAudience?: string;
  suggestedSuccessCriteria?: string;
  suggestedConstraints?: string;
  potentialProblems: string[];
  analyticalObjectives: string[];
  analyticalHypotheses?: string[];
  businessQuestions: Array<{
    question: string;
    suggestedModel: string;
    suggestedModels?: string[];
    rationale: string;
  }>;
  recommendedKpis: Array<{ name: string; formulaDescription: string; businessValue: string }>;
  relevantVariables: string[];
  suggestedRules: Array<{
    name: string;
    ruleType: string;
    description: string;
    column?: string;
    operator?: string;
  }>;
  businessApplications: string[];
}

export function buildDataProfileSummary(tables: DataTable[]) {
  return tables.map((t) => ({
    tableName: t.name,
    rowCount: t.rowCount,
    unitOfAnalysis: t.unitOfAnalysis || detectUnitOfAnalysis(t).unitOfAnalysis,
    qualityScore: t.qualityScore,
    columns: t.columns.slice(0, 28).map((c) => ({
      name: c.name,
      friendlyName: c.friendlyName,
      type: c.type,
      businessRole: c.businessRole,
      intervenability: c.intervenability,
      missingPct: Number(c.missingPct.toFixed(1)),
      uniqueCount: c.uniqueCount,
      ...(c.derivedFormulaHint ? { derivedFormulaHint: c.derivedFormulaHint } : {}),
      ...(c.min !== undefined ? { min: c.min } : {}),
      ...(c.max !== undefined ? { max: c.max } : {}),
    })),
  }));
}

export async function fetchBusinessSuggestions(
  business: BusinessContext,
  mode: ExperienceMode,
  options?: {
    focusSection?: BusinessSuggestionFocus;
    excludeItems?: string[];
    tables?: DataTable[];
  }
): Promise<BusinessSuggestionsResponse> {
  return postJson<BusinessSuggestionsResponse>('/api/gemini/business-suggestions', {
    companyName: business.companyName,
    sector: business.sector === 'Otro' ? business.customSector || 'Otro' : business.sector,
    description: business.description,
    productsServices: business.productsServices,
    problemStatement: business.problemStatement,
    mode,
    focusSection: options?.focusSection ?? 'all',
    excludeItems: options?.excludeItems ?? [],
    dataProfileSummary:
      options?.tables && options.tables.length > 0 ? buildDataProfileSummary(options.tables) : [],
  });
}

export interface DatasetUnderstandingResponse {
  understanding: DataUnderstandingInterpretation;
  columnDictionary: Array<{
    columnName: string;
    inferredMeaning: string;
    analyticalUtility: string;
    suggestedType?: VariableType;
  }>;
}

const VALID_VARIABLE_TYPES: VariableType[] = [
  'numeric_continuous',
  'numeric_discrete',
  'categorical_nominal',
  'categorical_ordinal',
  'binary',
  'temporal',
  'identifier',
  'text',
];

export async function understandDatasetWithAi(
  table: DataTable,
  business: BusinessContext,
  mode: ExperienceMode
): Promise<DatasetUnderstandingResponse> {
  const unitInfo = detectUnitOfAnalysis(table, business);
  const tableSummary = {
    name: table.name,
    isSynthetic: table.isSynthetic,
    rowCount: table.rowCount,
    duplicateCount: table.duplicateCount,
    qualityScore: table.qualityScore,
    detectedUnitOfAnalysis: table.unitOfAnalysis || unitInfo.unitOfAnalysis,
    unitOfAnalysisConfidence: table.unitOfAnalysisConfidence || unitInfo.confidence,
    qualityBreakdown: table.qualityBreakdown
      ? {
          label: table.qualityBreakdown.label,
          dimensions: table.qualityBreakdown.dimensions,
          findings: table.qualityBreakdown.findings.slice(0, 8),
        }
      : undefined,
    columns: table.columns.slice(0, 45).map((c) => ({
      name: c.name,
      friendlyName: c.friendlyName,
      type: c.type,
      businessRole: c.businessRole,
      intervenability: c.intervenability,
      unitOfMeasure: c.unitOfMeasure,
      missingCount: c.missingCount,
      missingPct: Number(c.missingPct.toFixed(1)),
      uniqueCount: c.uniqueCount,
      sampleValues: c.sampleValues.slice(0, 4),
      ...(c.derivedFormulaHint ? { derivedFormulaHint: c.derivedFormulaHint } : {}),
      ...(c.min !== undefined ? { min: c.min } : {}),
      ...(c.max !== undefined ? { max: c.max } : {}),
      ...(c.numericIdWarning ? { numericIdWarning: true } : {}),
      ...(c.excelSerialDateDetected ? { excelSerialDateDetected: true } : {}),
    })),
  };

  const raw = await postJson<{
    summary?: string;
    rowRepresents?: string;
    unitOfAnalysis?: string;
    characteristics?: string[];
    answerableQuestions?: string[];
    opportunities?: string[];
    uncertainAspects?: string[];
    columnDictionary?: Array<{
      columnName: string;
      inferredMeaning: string;
      analyticalUtility: string;
      suggestedType?: string;
    }>;
  }>('/api/gemini/understand-dataset', {
    tableSummary,
    businessContext: {
      companyName: business.companyName,
      sector: business.sector === 'Otro' ? business.customSector || 'Otro' : business.sector,
      description: business.description,
      problemStatement: business.problemStatement,
    },
    mode,
  });

  return {
    understanding: {
      summary: raw.summary || 'Análisis estructural preliminar completado sobre la base activa.',
      rowRepresents: raw.rowRepresents || 'Cada fila representa un registro individual de la base cargada.',
      unitOfAnalysis: raw.unitOfAnalysis || 'Registro individual',
      characteristics: Array.isArray(raw.characteristics) ? raw.characteristics : [],
      answerableQuestions: Array.isArray(raw.answerableQuestions) ? raw.answerableQuestions : [],
      opportunities: Array.isArray(raw.opportunities) ? raw.opportunities : [],
      uncertainAspects: Array.isArray(raw.uncertainAspects) ? raw.uncertainAspects : [],
      confirmed: false,
      generatedAt: new Date().toISOString(),
    },
    columnDictionary: Array.isArray(raw.columnDictionary)
      ? raw.columnDictionary.map((item) => ({
          columnName: item.columnName,
          inferredMeaning: item.inferredMeaning,
          analyticalUtility: item.analyticalUtility,
          suggestedType: VALID_VARIABLE_TYPES.includes(item.suggestedType as VariableType)
            ? (item.suggestedType as VariableType)
            : undefined,
        }))
      : [],
  };
}

export interface SyntheticBlueprintResponse {
  tableName?: string;
  entityLabel?: string;
  regions?: string[];
  segments?: string[];
  channels?: string[];
  products?: string[];
  primaryMetricLabel?: string;
  secondaryMetricLabel?: string;
  binaryOutcomeLabel?: string;
  suggestedDescription?: string;
  suggestedProblem?: string;
}

export async function fetchSyntheticBlueprint(params: {
  sector: string;
  companyName?: string;
  description?: string;
  problemStatement?: string;
}): Promise<SyntheticBlueprintResponse> {
  return postJson<SyntheticBlueprintResponse>('/api/gemini/synthetic-blueprint', params);
}

export async function interpretEdaWithAi(
  business: BusinessContext,
  statsSummary: unknown[],
  correlations: unknown[],
  ruleViolations: unknown[],
  mode: ExperienceMode,
  unitOfAnalysis?: string
): Promise<Omit<EdaInterpretation, 'generatedAt'>> {
  return postJson('/api/gemini/interpret-eda', {
    businessContext: {
      companyName: business.companyName,
      sector: business.sector,
      problemStatement: business.problemStatement,
    },
    statsSummary,
    correlations,
    ruleViolations,
    mode,
    unitOfAnalysis,
  });
}

export async function interpretModelWithAi(
  modelRun: ModelRun,
  business: BusinessContext,
  mode: ExperienceMode,
  table?: DataTable
): Promise<NonNullable<ModelRun['aiInterpretation']>> {
  const unitInfo = table ? detectUnitOfAnalysis(table, business) : undefined;
  const ev = modelRun.evidenceValidation || validateModelEvidence(modelRun, table, business);
  return postJson('/api/gemini/interpret-model', {
    modelType: modelRun.algorithm,
    unitOfAnalysis: table?.unitOfAnalysis || unitInfo?.unitOfAnalysis,
    evidenceValidation: {
      classification: ev.classification,
      classificationLabel: ev.classificationLabel,
      supportsCommercialAction: ev.supportsCommercialAction,
      summary: ev.summary,
      warnings: ev.warnings,
      controllableLevers: ev.controllableLevers,
      nonControllableFactors: ev.nonControllableFactors,
    },
    businessContext: {
      companyName: business.companyName,
      sector: business.sector,
      problemStatement: business.problemStatement,
      objectives: business.objectives,
    },
    modelResults: {
      name: modelRun.name,
      tableName: modelRun.tableName,
      config: modelRun.config,
      metrics: modelRun.metrics,
      details: summarizeDetailsForAi(modelRun),
    },
    mode,
  });
}

function summarizeDetailsForAi(run: ModelRun): Record<string, unknown> {
  const d = run.details;
  if (run.algorithm === 'kmeans') {
    return {
      selectedK: d.selectedK,
      clusters: d.clusters,
      inertia: d.inertia,
      silhouette: d.silhouette,
      gapStatistic: d.gapStatistic,
      stability: d.stability,
    };
  }
  if (run.algorithm === 'apriori') {
    const rules = Array.isArray(d.rules) ? d.rules.slice(0, 15) : [];
    return {
      totalBaskets: d.totalBaskets,
      topItems: Array.isArray(d.itemFrequencies) ? d.itemFrequencies.slice(0, 10) : [],
      topRules: rules,
    };
  }
  if (run.algorithm === 'decision_tree') {
    return {
      featureImportance: d.featureImportance,
      topRules: Array.isArray(d.extractedRules) ? d.extractedRules.slice(0, 12) : [],
      comparison: d.comparison,
      confusionMatrix: d.confusionMatrix,
    };
  }
  return {
    equation: d.equation,
    coefficients: d.coefficients,
    vif: d.vif,
    confusionMatrix: d.confusionMatrix,
    classBalance: d.classBalance,
  };
}

export async function generateStrategiesWithAi(
  business: BusinessContext,
  kpis: KpiDefinition[],
  modelRuns: ModelRun[],
  edaInterpretation?: EdaInterpretation,
  project?: NexusProject
): Promise<{
  executiveSummary: string;
  keyRisks: string[];
  keyOpportunities: string[];
  strategies: Array<Omit<StrategyItem, 'id'>>;
}> {
  const activeTable = project?.tables[0];
  const unitInfo = activeTable ? detectUnitOfAnalysis(activeTable, business) : undefined;
  const evidenceSummary = project ? validateProjectEvidence(project) : undefined;
  const trace = project ? buildRowTraceability(project, activeTable) : undefined;
  const repByRun = new Map((evidenceSummary?.reports || []).map((r) => [r.runId, r]));

  return postJson('/api/gemini/strategies', {
    businessContext: {
      companyName: business.companyName,
      sector: business.sector,
      problemStatement: business.problemStatement,
      objectives: business.objectives,
    },
    unitOfAnalysis: activeTable?.unitOfAnalysis || unitInfo?.unitOfAnalysis,
    traceabilitySummary: trace?.reconciliationSummary,
    evidenceOverview: evidenceSummary
      ? {
          hasSufficientEvidence: evidenceSummary.hasSufficientEvidence,
          overallVerdict: evidenceSummary.overallVerdict,
          actionableCount: evidenceSummary.actionableRuns.length,
          rejectedCount: evidenceSummary.rejectedRuns.length,
          methodologicalNextSteps: evidenceSummary.methodologicalNextSteps,
        }
      : undefined,
    kpis: kpis.filter((k) => k.status === 'calculated').map((k) => ({ name: k.name, value: k.value, unit: k.unit })),
    edaFindings: edaInterpretation?.findings ?? [],
    modelsSummary: modelRuns.map((m) => {
      const ev = m.evidenceValidation || repByRun.get(m.id) || validateModelEvidence(m, activeTable, business);
      return {
        algorithm: m.algorithm,
        name: m.name,
        metrics: m.metrics,
        isStale: m.isStale,
        evidenceClassification: ev.classification,
        supportsCommercialAction: ev.supportsCommercialAction,
        controllableLevers: ev.controllableLevers,
        nonControllableFactors: ev.nonControllableFactors,
        interpretation: m.aiInterpretation?.businessInterpretation,
      };
    }),
  });
}

export async function sendAssistantChat(
  messages: ChatMessage[],
  project: NexusProject | null,
  mode: ExperienceMode,
  activeModule: ModuleId
): Promise<string> {
  const activeTable = project?.tables[0];
  const evidenceOverview = project ? validateProjectEvidence(project) : null;
  const trace = project ? buildRowTraceability(project, activeTable) : null;

  const projectContext = project
    ? {
        name: project.name,
        business: {
          companyName: project.business.companyName,
          sector: project.business.sector,
          problemStatement: project.business.problemStatement,
          generalObjective: project.business.generalObjective,
          objectives: project.business.objectives,
          objectivesStatus: project.business.objectivesStatus,
          questions: project.business.questions,
          rules: project.business.rules,
        },
        activeTable: activeTable
          ? {
              name: activeTable.name,
              isSynthetic: activeTable.isSynthetic,
              rowCount: activeTable.rowCount,
              qualityScore: activeTable.qualityScore,
              qualityBreakdown: activeTable.qualityBreakdown?.dimensions,
              traceability: trace?.reconciliationSummary,
              understandingSummary: activeTable.understanding?.summary,
              unitOfAnalysis: activeTable.unitOfAnalysis || activeTable.understanding?.unitOfAnalysis,
              columns: activeTable.columns.map(
                (c) =>
                  `${c.name} (${c.type}, rol:${c.businessRole || 'N/D'}, interv:${c.intervenability || 'N/D'}, miss:${c.missingPct.toFixed(1)}%${c.description ? `, significado: ${c.description}` : ''})`
              ),
            }
          : null,
        evidenceSummary: evidenceOverview
          ? {
              hasSufficientEvidence: evidenceOverview.hasSufficientEvidence,
              overallVerdict: evidenceOverview.overallVerdict,
              actionableModels: evidenceOverview.actionableRuns.map((r) => r.name),
              rejectedModels: evidenceOverview.rejectedRuns.map((r) => r.name),
            }
          : null,
        transformationsCount: project.transformations.length,
        recentTransformations: project.transformations.slice(-6).map((tr) => `${tr.type} en ${tr.column}: ${tr.method}`),
        kpis: project.kpis.map((k) => `${k.name}: ${k.value ?? 'N/A'} ${k.unit}`),
        models: project.modelRuns.map((m) => ({
          name: m.name,
          algorithm: m.algorithm,
          isStale: m.isStale,
          evidenceClassification: m.evidenceValidation?.classification,
          supportsCommercialAction: m.evidenceValidation?.supportsCommercialAction,
          metrics: m.metrics,
          detailsSummary: summarizeDetailsForAi(m),
        })),
      }
    : { status: 'Sin proyecto activo seleccionado' };

  const res = await postJson<{ reply: string }>('/api/gemini/chat', {
    messages: messages.map((m) => ({ role: m.role, content: m.content })),
    projectContext,
    mode,
    activeModule,
  });
  return res.reply;
}

export async function askContextualMlAssistant(params: {
  question: string;
  project: NexusProject;
  mode: ExperienceMode;
  activeModule: ModuleId;
  algorithmId?: string;
  selectedRun?: ModelRun | null;
  comparisonRuns?: ModelRun[];
  recommendationSummary?: {
    target?: string;
    predictors?: string[];
    reasons?: string[];
  };
  metricFocus?: string;
}): Promise<string> {
  const { question, project, mode, activeModule, algorithmId, selectedRun, comparisonRuns, recommendationSummary, metricFocus } =
    params;

  const focusedContext = {
    algorithm: algorithmId || selectedRun?.algorithm || 'general',
    activeModelRun: selectedRun
      ? {
          id: selectedRun.id,
          name: selectedRun.name,
          algorithm: selectedRun.algorithm,
          tableName: selectedRun.tableName,
          trainSize: selectedRun.trainSize,
          testSize: selectedRun.testSize,
          config: selectedRun.config,
          splitConfig: selectedRun.splitConfig,
          metrics: selectedRun.metrics,
          detailsSummary: summarizeDetailsForAi(selectedRun),
        }
      : null,
    comparisonRuns: (comparisonRuns || []).slice(0, 6).map((r) => ({
      name: r.name,
      algorithm: r.algorithm,
      tableName: r.tableName,
      metrics: r.metrics,
      splitConfig: r.splitConfig,
    })),
    variableRecommendation: recommendationSummary || null,
    metricFocus: metricFocus || null,
  };

  const prompt = `Consulta contextual en pantalla (${activeModule}): "${question}"

Contexto específico de la selección/modelo actual en pantalla (usa ÚNICAMENTE estas métricas y variables reales; no inventes datos ni causalidad):
${JSON.stringify(focusedContext).slice(0, 4500)}

Responde en español claro, directo y accionable para el negocio (${project.business.companyName || project.name}, sector ${project.business.sector}). Si el usuario está en Modo Guiado, explica primero en lenguaje sencillo y luego conecta con los números exactos observados.`;

  return sendAssistantChat(
    [
      {
        id: 'ctx_query',
        role: 'user',
        content: prompt,
        timestamp: new Date().toISOString(),
      },
    ],
    project,
    mode,
    activeModule
  );
}

