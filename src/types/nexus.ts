export type ModuleId =
  | 'home'
  | 'business'
  | 'data'
  | 'eda'
  | 'preparation'
  | 'ml'
  | 'evaluation'
  | 'bi'
  | 'assistant'
  | 'reports';

export type ExperienceMode = 'guided' | 'professional';
export type ThemeMode = 'light' | 'dark';

export type SectorId =
  | 'Financiero'
  | 'Bancario'
  | 'Fintech'
  | 'Gastronomía'
  | 'Restaurantes'
  | 'Retail'
  | 'Comercio electrónico'
  | 'Telecomunicaciones'
  | 'Salud'
  | 'Educación'
  | 'Manufactura'
  | 'Logística'
  | 'Marketing'
  | 'Publicidad'
  | 'Servicios profesionales'
  | 'Otro';

export type VariableType =
  | 'numeric_continuous'
  | 'numeric_discrete'
  | 'categorical_nominal'
  | 'categorical_ordinal'
  | 'binary'
  | 'temporal'
  | 'identifier'
  | 'text';

export type CrispDmPhaseId =
  | 'business_understanding'
  | 'data_understanding'
  | 'data_preparation'
  | 'modeling'
  | 'evaluation'
  | 'deployment';

export type FeatureStatus =
  | 'available'
  | 'processing'
  | 'completed'
  | 'error'
  | 'requires_config';

export type VariableBusinessRole =
  | 'descriptive'
  | 'potential_target'
  | 'potential_predictor'
  | 'kpi_indicator'
  | 'segmentation'
  | 'identifier'
  | 'derived'
  | 'sensitive'
  | 'leakage_risk'
  | 'temporal_reference';

export type IntervenabilityLevel = 'direct' | 'indirect' | 'non_controllable' | 'unknown';

export type InterpretationConfidence = 'high' | 'medium' | 'low';

export interface ColumnMeta {
  name: string;
  friendlyName?: string;
  detectedType: VariableType;
  type: VariableType;
  isFactor: boolean;
  isSensitive?: boolean;
  isAnonymized?: boolean;
  missingCount: number;
  missingPct: number;
  uniqueCount: number;
  sampleValues: string[];
  min?: number;
  max?: number;
  numericIdWarning?: boolean;
  excelSerialDateDetected?: boolean;
  unitOfMeasure?: string;
  businessRole?: VariableBusinessRole;
  intervenability?: IntervenabilityLevel;
  compatibleModels?: string[];
  restrictions?: string[];
  interpretationConfidence?: InterpretationConfidence;
  derivedFormulaHint?: string;
  description?: string;
  analyticalUtility?: string;
}

export interface DataUnderstandingInterpretation {
  summary: string;
  rowRepresents: string;
  unitOfAnalysis: string;
  characteristics: string[];
  answerableQuestions: string[];
  opportunities: string[];
  uncertainAspects: string[];
  userCorrection?: string;
  confirmed: boolean;
  generatedAt: string;
}

export interface SamplingInfo {
  isSampled: boolean;
  populationSize: number;
  sampleSize: number;
  method: string;
  seed: number;
  percentage: number;
  limitationNote: string;
}

export interface DataQualityFinding {
  severity: 'confirmed_error' | 'possible_inconsistency' | 'review_needed';
  dimension:
    | 'completeness'
    | 'uniqueness'
    | 'consistency'
    | 'validity'
    | 'semantic_coherence'
    | 'integrity'
    | 'analytical_relevance';
  column?: string;
  count?: number;
  message: string;
  recommendation: string;
}

export interface DataQualityBreakdown {
  overallScore: number;
  label: 'Alta' | 'Moderada-Alta' | 'Moderada' | 'Requiere revisión';
  methodologyNote: string;
  dimensions: {
    completeness: number;
    uniqueness: number;
    consistency: number;
    validity: number;
    semanticCoherence: number;
    integrity: number;
    analyticalRelevance: number;
  };
  findings: DataQualityFinding[];
}

export interface DataTraceabilityStage {
  stage: string;
  rows: number;
  columns: number;
  note: string;
  timestamp: string;
}

export interface DataTraceability {
  originalFileRows: number;
  importedRows: number;
  sampledApplied: boolean;
  samplingMethod?: string;
  samplingSeed?: number;
  samplingPercentage?: number;
  removedByTransformations: number;
  currentRows: number;
  originalColumns: number;
  currentColumns: number;
  stages: DataTraceabilityStage[];
}

export interface DataTable {
  id: string;
  name: string;
  sourceType: 'csv' | 'xlsx' | 'xls' | 'txt' | 'synthetic' | 'analytical';
  isSynthetic: boolean;
  syntheticNote?: string;
  fileSizeBytes?: number;
  sheetName?: string;
  delimiter?: string;
  decimalSeparator?: '.' | ',';
  rowCount: number;
  duplicateCount: number;
  qualityScore: number;
  qualityBreakdown?: DataQualityBreakdown;
  traceability?: DataTraceability;
  unitOfAnalysis?: string;
  unitOfAnalysisConfidence?: InterpretationConfidence;
  columns: ColumnMeta[];
  rows: Record<string, unknown>[];
  sampling?: SamplingInfo;
  understanding?: DataUnderstandingInterpretation;
  version: number;
  createdAt: string;
  updatedAt: string;
  /** Metadata about analytical derivation if transformed */
  provenance?: {
    unitOfAnalysis: string;
    sourceTableIds: string[];
    joinType?: 'INNER' | 'LEFT' | 'RIGHT' | 'FULL';
    temporalCutoff?: string;
    operations: string[];
  };
}

export type RelationshipStatus = 'valid' | 'potential' | 'inconsistent' | 'no_relation';
export type Cardinality = '1:1' | '1:N' | 'N:1' | 'N:M';

export interface TableRelationship {
  id: string;
  leftTableId: string;
  rightTableId: string;
  leftKeys: string[];
  rightKeys: string[];
  cardinality: Cardinality;
  status: RelationshipStatus;
  confirmedByUser: boolean;
  validation: {
    contextualValid: boolean;
    contextualReason: string;
    structuralValid: boolean;
    structuralReason: string;
    semanticMatch: boolean;
    semanticReason: string;
    leftMatchRate: number;
    rightMatchRate: number;
    unmatchedLeftCount: number;
    unmatchedRightCount: number;
    nullKeyCount: number;
    potentialRowMultiplication: boolean;
  };
}

export type QuestionViability =
  | 'viable'
  | 'partially_viable'
  | 'requires_transform'
  | 'requires_extra_data'
  | 'not_viable'
  | 'pending';

export interface QuestionModelViability {
  model: string;
  status: QuestionViability;
  reason: string;
}

export interface BusinessQuestion {
  id: string;
  question: string;
  suggestedModel?: string;
  suggestedModels?: string[];
  viability: QuestionViability;
  viabilityReason?: string;
  modelViability?: QuestionModelViability[];
  targetVariable?: string;
}

export interface BusinessRule {
  id: string;
  name: string;
  ruleCategory: 'business' | 'statistical';
  tableId?: string;
  column?: string;
  operator: 'gt' | 'gte' | 'lt' | 'lte' | 'between' | 'in_set' | 'not_null' | 'custom';
  minValue?: number;
  maxValue?: number;
  allowedValues?: string[];
  description: string;
  confirmed: boolean;
  source: 'user' | 'ai_suggested' | 'data_profiled';
}

export interface BusinessAiProposal {
  generatedAt: string;
  disclaimerAccepted?: boolean;
  productsServices?: string;
  targetAudience?: string;
  successCriteria?: string;
  constraints?: string;
  potentialProblems: string[];
  analyticalObjectives: Array<{ id: string; text: string }>;
  businessQuestions: Array<{
    id: string;
    question: string;
    suggestedModels: string[];
    rationale: string;
  }>;
  suggestedRules: Array<{
    id: string;
    name: string;
    ruleType: 'business' | 'statistical';
    description: string;
    column?: string;
    operator?: BusinessRule['operator'];
    minValue?: number;
    maxValue?: number;
  }>;
}

export interface BusinessContext {
  companyName: string;
  sector: SectorId;
  customSector?: string;
  description: string;
  productsServices: string;
  contextDetail: string;
  problemStatement: string;
  generalObjective?: string;
  objectives: string[];
  suggestedObjectives?: string[];
  objectivesStatus?: 'confirmed' | 'preliminary_suggested' | 'data_inferred' | 'missing';
  analyticalHypotheses?: string[];
  candidateTargetVariables?: string[];
  targetAudience: string;
  constraints: string;
  successCriteria: string;
  questions: BusinessQuestion[];
  rules: BusinessRule[];
  aiProposal?: BusinessAiProposal;
}

export interface TransformationRecord {
  id: string;
  tableId: string;
  timestamp: string;
  type:
    | 'missing_values'
    | 'duplicates'
    | 'type_cast'
    | 'outliers'
    | 'scaling_minmax'
    | 'scaling_zscore'
    | 'log_transform'
    | 'onehot_encode'
    | 'ordinal_encode'
    | 'group_categories'
    | 'derived_feature'
    | 'date_extract'
    | 'drop_column'
    | 'anonymize'
    | 'cluster_enrichment';
  column: string;
  method: string;
  parameters: Record<string, unknown>;
  affectedRows: number;
  justification: string;
  resultSummary: string;
}

export interface KpiDefinition {
  id: string;
  name: string;
  tableId: string;
  column: string;
  aggregation: 'sum' | 'mean' | 'median' | 'count' | 'nunique' | 'ratio';
  denominatorColumn?: string;
  filterColumn?: string;
  filterValue?: string;
  unit: string;
  value: number | null;
  status: 'calculated' | 'missing_data';
  description: string;
}

export interface EdaInterpretation {
  generatedAt: string;
  findings: string[];
  patterns: string[];
  anomalies: string[];
  hypotheses: string[];
  opportunities: string[];
  risks: string[];
  additionalQuestions: string[];
  preliminaryRecommendations: string[];
}

export type MlAlgorithmId =
  | 'kmeans'
  | 'simple_linear'
  | 'multiple_linear'
  | 'logistic'
  | 'decision_tree'
  | 'apriori';

export interface SplitConfig {
  trainRatio: number;
  method: 'random' | 'stratified' | 'chronological' | 'grouped';
  seed: number;
  dateColumn?: string;
  groupColumn?: string;
}

export type EvidenceClassification =
  | 'favorable_pilot'
  | 'exploratory'
  | 'insufficient_evidence'
  | 'methodologically_questionable'
  | 'not_pertinent';

export interface EvidenceGateResult {
  gate: 'statistical' | 'methodological' | 'contextual' | 'intervention' | 'risk';
  label: string;
  passed: boolean;
  level: 'strong' | 'moderate' | 'weak' | 'failed';
  detail: string;
}

export interface EvidenceValidationReport {
  runId: string;
  classification: EvidenceClassification;
  classificationLabel: string;
  supportsCommercialAction: boolean;
  summary: string;
  gates: EvidenceGateResult[];
  warnings: string[];
  recommendedNextSteps: string[];
  controllableLevers: string[];
  nonControllableFactors: string[];
}

export interface ModelRun {
  id: string;
  algorithm: MlAlgorithmId;
  name: string;
  tableId: string;
  tableName: string;
  tableVersionAtRun: number;
  isStale: boolean;
  createdAt: string;
  config: Record<string, unknown>;
  splitConfig?: SplitConfig;
  trainSize?: number;
  testSize?: number;
  metrics: Record<string, number | string>;
  /** User-defined custom labels per cluster/segment index */
  customSegmentNames?: Record<number, string>;
  /** Algorithm-specific rich results */
  details: Record<string, unknown>;
  evidenceValidation?: EvidenceValidationReport;
  aiInterpretation?: {
    statisticalInterpretation: string;
    businessInterpretation: string;
    limitations: string[];
    segmentPersonas?: Array<{
      clusterIndex: number;
      commercialName: string;
      description: string;
      keyCharacteristics: string[];
      potentialNeeds: string[];
      commercialOpportunities: string[];
      recommendedChannels: string[];
      communicationMessage: string;
    }>;
    strategicActions?: Array<{
      title: string;
      targetAudience: string;
      action: string;
      channel: string;
      kpi: string;
      priority: string;
    }>;
  };
}

export interface StrategyItem {
  id: string;
  name: string;
  statisticalFinding: string;
  observedResult?: string;
  analyticalHypothesis?: string;
  sourceModel: string;
  evidenceClassification?: EvidenceClassification;
  evidenceLabel?: string;
  objective: string;
  targetSegment: string;
  proposedAction: string;
  channel: string;
  commercialMessage: string;
  trackingKpi: string;
  responsibleRole?: string;
  validationMethod?: string;
  priority: 'Alta' | 'Media' | 'Baja';
  effort: 'Bajo' | 'Medio' | 'Alto';
  horizon: string;
  assumptions: string;
  limitations: string;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: string;
}

export interface CrispPhaseState {
  status: 'pending' | 'active' | 'completed' | 'warning';
  decisions: string[];
  alerts: string[];
}

export interface DataWorkflowConfig {
  currentStep?: 1 | 2 | 3 | 4;
  integrationChoice?: 'recommended' | 'manual' | 'separate';
  activeUnits?: string[];
}

export interface NexusProject {
  id: string;
  name: string;
  description: string;
  createdAt: string;
  updatedAt: string;
  business: BusinessContext;
  tables: DataTable[];
  /** Snapshots before transformations for undo */
  tableSnapshots: Record<string, Record<string, unknown>[]>;
  relationships: TableRelationship[];
  dataConfig?: DataWorkflowConfig;
  transformations: TransformationRecord[];
  kpis: KpiDefinition[];
  edaInterpretation?: EdaInterpretation;
  modelRuns: ModelRun[];
  strategies: StrategyItem[];
  methodologicalNextSteps?: string[];
  biEvidenceSummary?: string;
  biHasSufficientEvidence?: boolean;
  executiveSummary?: string;
  chatHistory: ChatMessage[];
  crispDm: Record<CrispDmPhaseId, CrispPhaseState>;
}

export interface AppSettings {
  mode: ExperienceMode;
  theme: ThemeMode;
  maxPreviewRows: number;
  largeFileSampleSize: number;
  defaultSeed: number;
}
