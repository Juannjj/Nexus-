import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Bot,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Database,
  FileSpreadsheet,
  HelpCircle,
  Loader2,
  RefreshCw,
  Replace,
  Search,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
import { useNexus } from '../../context/NexusContext';
import {
  buildRowTraceability,
  detectUnitOfAnalysis,
  enrichTableDictionary,
} from '../../engine/analyticalIntelligence';
import {
  describeTableContent,
  inspectExcelSheets,
  parseCsvFileProgressive,
  parseExcelSheet,
} from '../../engine/dataEngine';
import { updateColumnMetaFields } from '../../engine/prepEngine';
import { generateSyntheticDataset } from '../../engine/syntheticGenerator';
import {
  fetchSyntheticBlueprint,
  understandDatasetWithAi,
} from '../../services/aiService';
import { DataTable, SectorId, VariableType } from '../../types/nexus';
import {
  EmptyState,
  GuidedBanner,
  ModuleFlowFooter,
  PrimaryButton,
  SectionHeader,
  StatusNotice,
} from '../ui/CommonUi';
import { HelpTooltip } from '../ui/HelpTooltip';

type DataStep = 1 | 2;

const SECTORS: SectorId[] = [
  'Financiero',
  'Bancario',
  'Fintech',
  'Gastronomía',
  'Restaurantes',
  'Retail',
  'Comercio electrónico',
  'Telecomunicaciones',
  'Salud',
  'Educación',
  'Manufactura',
  'Logística',
  'Marketing',
  'Publicidad',
  'Servicios profesionales',
  'Otro',
];

const VARIABLE_TYPE_OPTIONS: Array<{ value: VariableType; label: string }> = [
  { value: 'numeric_continuous', label: 'Numérica continua' },
  { value: 'numeric_discrete', label: 'Numérica discreta' },
  { value: 'categorical_nominal', label: 'Categórica nominal' },
  { value: 'categorical_ordinal', label: 'Categórica ordinal' },
  { value: 'binary', label: 'Binaria (0/1 o Sí/No)' },
  { value: 'temporal', label: 'Temporal / Fecha' },
  { value: 'identifier', label: 'Identificador único (ID / Código)' },
  { value: 'text', label: 'Texto libre' },
];

const SELECT_CLS =
  'w-full px-2.5 py-1.5 text-xs rounded-lg border border-[#E4E4E7] dark:border-[#2C303F] bg-[#FAF9F7] dark:bg-[#0B0C10] text-[#171717] dark:text-[#F4F4F6] focus:outline-none focus:ring-2 focus:ring-[#A6192E]/35 focus:border-[#A6192E]';

function getQualityBadge(score: number): { label: string; cls: string; summary: string } {
  if (score >= 90) {
    return {
      label: `Excelente (${score}%)`,
      cls: 'text-emerald-700 dark:text-emerald-400',
      summary: 'Alta completitud y consistencia estructural; lista para explorar y modelar.',
    };
  }
  if (score >= 75) {
    return {
      label: `Buena (${score}%)`,
      cls: 'text-amber-700 dark:text-amber-400',
      summary: 'Apta para continuar. Existen detalles menores de nulos o duplicados tratables en Preparación.',
    };
  }
  return {
    label: `Requiere atención (${score}%)`,
    cls: 'text-amber-700 dark:text-amber-400',
    summary: 'Presenta valores faltantes o duplicados notables; explora en EDA y limpia en Preparación.',
  };
}

function defaultUtilityForType(type: VariableType): string {
  switch (type) {
    case 'identifier':
      return 'Identificador único (excluir de modelos para evitar fuga)';
    case 'numeric_continuous':
      return 'Cuantitativa continua (regresiones, K-Means, boxplots)';
    case 'numeric_discrete':
      return 'Cuantitativa discreta (conteos, regresiones, K-Means)';
    case 'categorical_nominal':
      return 'Categórica nominal (agrupación, barras, One-Hot)';
    case 'categorical_ordinal':
      return 'Categórica ordinal (comparación ordenada por nivel)';
    case 'binary':
      return 'Binaria (objetivo clasificación, logística, árbol o Apriori)';
    case 'temporal':
      return 'Fecha (series temporales, tendencias y estacionalidad)';
    case 'text':
      return 'Texto libre (referencia cualitativa)';
  }
}

export function DataModule() {
  const {
    activeProject,
    replaceTableInProject,
    updateActiveProject,
    setActiveModule,
    settings,
    setProcessingState,
  } = useNexus();

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const [dragActive, setDragActive] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<{ pct: number; rows: number; fileName: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [techDetailsOpen, setTechDetailsOpen] = useState(false);

  // Single Excel sheet selector
  const [excelPending, setExcelPending] = useState<{
    file: File;
    buffer: ArrayBuffer;
    sheets: string[];
    selectedSheet: string;
  } | null>(null);

  // Replacement confirmation modal when a base is already active
  const [pendingReplacementTable, setPendingReplacementTable] = useState<DataTable | null>(null);
  const [pendingReplacementBusinessPatch, setPendingReplacementBusinessPatch] = useState<
    Partial<NonNullable<typeof activeProject>['business']> | null
  >(null);

  // Synthetic dataset generator controls
  const [synthSector, setSynthSector] = useState<string>(activeProject?.business.sector || 'Financiero');
  const [synthRows, setSynthRows] = useState(350);
  const [synthMissing, setSynthMissing] = useState(0.03);
  const [synthNoise, setSynthNoise] = useState(0.15);
  const [synthSeed, setSynthSeed] = useState(settings.defaultSeed || 42);
  const [synthAdvancedOpen, setSynthAdvancedOpen] = useState(false);
  const [synthUseAiContext, setSynthUseAiContext] = useState(true);
  const [synthGenerating, setSynthGenerating] = useState(false);

  // AI Dataset understanding & dictionary state
  const [aiUnderstandingLoading, setAiUnderstandingLoading] = useState(false);
  const [aiUnderstandingError, setAiUnderstandingError] = useState<string | null>(null);
  const [dictSearch, setDictSearch] = useState('');
  const [userCorrectionDraft, setUserCorrectionDraft] = useState('');

  const activeTable = activeProject?.tables[0] ?? null;

  useEffect(() => {
    if (activeProject?.business.sector) {
      setSynthSector(
        activeProject.business.sector === 'Otro'
          ? activeProject.business.customSector || 'Otro'
          : activeProject.business.sector
      );
    }
  }, [activeProject?.id, activeProject?.business.sector, activeProject?.business.customSector]);

  useEffect(() => {
    setUserCorrectionDraft(activeTable?.understanding?.userCorrection || '');
  }, [activeTable?.id, activeTable?.understanding?.userCorrection]);

  if (!activeProject) {
    return (
      <EmptyState
        icon={Database}
        title="Sin proyecto activo"
        description="Crea o selecciona un proyecto en Inicio para cargar una base de datos o generar una base de ejemplo."
        actionLabel="Ir a Inicio"
        onAction={() => setActiveModule('home')}
      />
    );
  }

  const isGuided = settings.mode === 'guided';
  const hasActiveTable = Boolean(activeTable);
  const currentStep: DataStep =
    activeProject.dataConfig?.currentStep === 1 ? 1 : hasActiveTable ? 2 : 1;

  const hasDownstreamWork = Boolean(
    activeTable &&
      (activeProject.transformations.length > 0 ||
        activeProject.kpis.length > 0 ||
        activeProject.edaInterpretation ||
        activeProject.modelRuns.length > 0 ||
        activeProject.strategies.length > 0)
  );

  const setStep = (step: DataStep) => {
    setError(null);
    setNotice(null);
    updateActiveProject((prev) => ({
      ...prev,
      dataConfig: { ...prev.dataConfig, currentStep: step },
    }));
  };

  const runAiUnderstanding = async (tableToAnalyze: DataTable) => {
    setAiUnderstandingLoading(true);
    setAiUnderstandingError(null);
    try {
      const result = await understandDatasetWithAi(tableToAnalyze, activeProject.business, settings.mode);
      const dictMap = new Map(
        result.columnDictionary.map((item) => [item.columnName.toLowerCase(), item])
      );

      updateActiveProject((prev) => {
        const curr = prev.tables[0];
        if (!curr || curr.id !== tableToAnalyze.id) return prev;
        const enrichedCols = curr.columns.map((col) => {
          const hit = dictMap.get(col.name.toLowerCase());
          const nextType =
            hit?.suggestedType && col.type === col.detectedType ? hit.suggestedType : col.type;
          const isFactor =
            nextType === 'categorical_nominal' ||
            nextType === 'categorical_ordinal' ||
            nextType === 'binary';
          return {
            ...col,
            type: nextType,
            isFactor,
            description: col.description?.trim() ? col.description : hit?.inferredMeaning || col.description,
            analyticalUtility: col.analyticalUtility?.trim()
              ? col.analyticalUtility
              : hit?.analyticalUtility || defaultUtilityForType(nextType),
          };
        });
        const updatedTable = enrichTableDictionary(
          {
            ...curr,
            unitOfAnalysis: curr.unitOfAnalysis || result.understanding.unitOfAnalysis,
            columns: enrichedCols,
            understanding: result.understanding,
          },
          prev.business
        );
        return {
          ...prev,
          tables: [updatedTable],
        };
      });
    } catch (err) {
      setAiUnderstandingError(
        err instanceof Error ? err.message : 'No se pudo obtener la interpretación automática de IA.'
      );
    } finally {
      setAiUnderstandingLoading(false);
    }
  };

  const commitNewTable = (
    newTable: DataTable,
    businessPatch?: Partial<typeof activeProject.business> | null,
    autoUnderstand = true
  ) => {
    replaceTableInProject(newTable);
    updateActiveProject((prev) => ({
      ...prev,
      business: businessPatch ? { ...prev.business, ...businessPatch } : prev.business,
      dataConfig: { ...prev.dataConfig, currentStep: 2 },
    }));
    setNotice(`Base "${newTable.name}" cargada con ${newTable.rowCount.toLocaleString('es-CO')} registros y ${newTable.columns.length} variables.`);
    if (autoUnderstand) {
      void runAiUnderstanding(newTable);
    }
  };

  const requestTableLoad = (
    newTable: DataTable,
    businessPatch?: Partial<typeof activeProject.business> | null
  ) => {
    if (hasActiveTable) {
      setPendingReplacementTable(newTable);
      setPendingReplacementBusinessPatch(businessPatch ?? null);
    } else {
      commitNewTable(newTable, businessPatch, true);
    }
  };

  const handleFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setError(null);
    setNotice(null);

    if (files.length > 1) {
      setNotice('NEXUS trabaja con una única base de datos por proyecto. Se procesará el primer archivo seleccionado.');
    }

    const file = files[0];
    const lower = file.name.toLowerCase();

    try {
      if (lower.endsWith('.csv') || lower.endsWith('.txt')) {
        const ac = new AbortController();
        abortRef.current = ac;
        setProcessingState(`Leyendo ${file.name}...`);
        const table = await parseCsvFileProgressive(file, {
          sampleLimit: settings.largeFileSampleSize,
          seed: settings.defaultSeed,
          signal: ac.signal,
          onProgress: (pct, rows) => setUploadProgress({ pct, rows, fileName: file.name }),
        });
        setUploadProgress(null);
        setProcessingState(null);
        requestTableLoad(table);
      } else if (lower.endsWith('.xlsx') || lower.endsWith('.xls')) {
        setProcessingState(`Inspeccionando hojas de ${file.name}...`);
        const { sheetNames, buffer } = await inspectExcelSheets(file);
        setProcessingState(null);
        if (sheetNames.length === 1) {
          const table = parseExcelSheet(
            file,
            buffer,
            sheetNames[0],
            settings.largeFileSampleSize,
            settings.defaultSeed
          );
          requestTableLoad(table);
        } else {
          setExcelPending({ file, buffer, sheets: sheetNames, selectedSheet: sheetNames[0] });
        }
      } else {
        setError('Formato no soportado. Carga un archivo CSV, XLSX, XLS o TXT.');
      }
    } catch (err) {
      setUploadProgress(null);
      setProcessingState(null);
      setError(err instanceof Error ? err.message : 'Error al procesar el archivo.');
    }
  };

  const confirmExcelSheet = () => {
    if (!excelPending) return;
    try {
      const table = parseExcelSheet(
        excelPending.file,
        excelPending.buffer,
        excelPending.selectedSheet,
        settings.largeFileSampleSize,
        settings.defaultSeed
      );
      setExcelPending(null);
      requestTableLoad(table);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al leer la hoja de Excel.');
    }
  };

  const handleGenerateSynthetic = async () => {
    setError(null);
    setNotice(null);
    setSynthGenerating(true);

    try {
      let blueprint = undefined;
      const sectorLow = synthSector.toLowerCase();
      const isSpecialPreset =
        sectorLow.includes('financ') ||
        sectorLow.includes('bancar') ||
        sectorLow.includes('fintech') ||
        sectorLow.includes('gastron') ||
        sectorLow.includes('restaur');

      if (synthUseAiContext && !isSpecialPreset) {
        try {
          blueprint = await fetchSyntheticBlueprint({
            sector: synthSector,
            companyName: activeProject.business.companyName,
            description: activeProject.business.description,
            problemStatement: activeProject.business.problemStatement,
          });
        } catch {
          // Graceful deterministic fallback if AI key is unavailable
          blueprint = undefined;
        }
      }

      const gen = generateSyntheticDataset({
        sector: synthSector,
        rowCount: synthRows,
        numTables: 1,
        missingRate: synthMissing,
        noiseLevel: synthNoise,
        seed: synthSeed,
        startDate: '2023-01-01',
        endDate: '2023-12-31',
        companyName: activeProject.business.companyName,
        description: activeProject.business.description,
        problemStatement: activeProject.business.problemStatement,
        blueprint,
      });

      const table = gen.tables[0];
      const businessPatch = gen.suggestedBusiness
        ? {
            description: activeProject.business.description || gen.suggestedBusiness.description || '',
            problemStatement:
              activeProject.business.problemStatement || gen.suggestedBusiness.problemStatement || '',
            productsServices:
              activeProject.business.productsServices || gen.suggestedBusiness.productsServices || '',
            objectives:
              activeProject.business.objectives.length > 0
                ? activeProject.business.objectives
                : gen.suggestedBusiness.objectives || [],
          }
        : null;

      requestTableLoad(table, businessPatch);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo generar la base sintética.');
    } finally {
      setSynthGenerating(false);
    }
  };

  const handleUpdateColumnField = (
    colName: string,
    patch: { type?: VariableType; description?: string; analyticalUtility?: string }
  ) => {
    if (!activeTable) return;
    const updated = updateColumnMetaFields(activeTable, colName, patch);
    updateActiveProject((prev) => ({
      ...prev,
      tables: [updated],
    }));
  };

  const handleSaveUnderstandingFeedback = (confirmState: boolean) => {
    if (!activeTable) return;
    const baseUnderstanding = activeTable.understanding || {
      summary: describeTableContent(activeTable),
      rowRepresents: 'Cada fila representa un registro individual de la base activa.',
      unitOfAnalysis: 'Registro individual',
      characteristics: [],
      answerableQuestions: [],
      opportunities: [],
      uncertainAspects: [],
      confirmed: false,
      generatedAt: new Date().toISOString(),
    };
    updateActiveProject((prev) => ({
      ...prev,
      tables: [
        {
          ...activeTable,
          understanding: {
            ...baseUnderstanding,
            userCorrection: userCorrectionDraft.trim() || undefined,
            confirmed: confirmState,
          },
        },
      ],
    }));
    setNotice(confirmState ? 'Comprensión de la base confirmada correctamente.' : 'Nota de corrección guardada.');
  };

  const renderStep1Upload = () => (
    <div className="space-y-6">
      {hasActiveTable && (
        <StatusNotice
          variant="info"
          title={`Base activa actual: ${activeTable?.name}`}
          message="Cada proyecto trabaja con una única base de datos. Cargar o generar una nueva base reemplazará la actual (con confirmación previa)."
          action={
            <PrimaryButton variant="secondary" onClick={() => setStep(2)} className="!py-1.5 !px-3 text-xs">
              Volver a comprensión de datos
            </PrimaryButton>
          }
        />
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-stretch">
        {/* Opción A: Utilizar mis propios datos */}
        <div className="rounded-2xl border border-[#E4E4E7] dark:border-[#242733] bg-white dark:bg-[#13151C] p-6 flex flex-col justify-between space-y-5">
          <div>
            <div className="flex items-center justify-between gap-2 mb-2">
              <span className="text-xs font-semibold text-[#A6192E] dark:text-[#E14D63]">
                Opción A · Archivo propio
              </span>
              <span className="text-[11px] font-mono text-[#71717A]">CSV · XLSX · XLS · TXT</span>
            </div>
            <h2 className="text-lg font-semibold text-[#171717] dark:text-[#F4F4F6]">
              Utilizar mis propios datos
            </h2>
            <p className="text-xs text-[#71717A] dark:text-[#A1A1AA] mt-1 leading-relaxed">
              Sube la base de datos de tu empresa o caso de estudio. NEXUS detectará automáticamente tipos de variables, calidad, valores faltantes e interpretará qué contiene.
            </p>
          </div>

          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragActive(true);
            }}
            onDragLeave={() => setDragActive(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragActive(false);
              handleFiles(e.dataTransfer.files);
            }}
            className={`rounded-xl border-2 border-dashed p-8 text-center transition-colors ${
              dragActive
                ? 'border-[#A6192E] bg-[#A6192E]/[0.04]'
                : 'border-[#D4D4D8] dark:border-[#2E3240] bg-[#FAF9F7] dark:bg-[#0D0F14]'
            }`}
          >
            <input
              ref={fileInputRef}
              type="file"
              accept=".csv,.xlsx,.xls,.txt"
              onChange={(e) => {
                handleFiles(e.target.files);
                e.target.value = '';
              }}
              className="hidden"
            />
            <div className="mx-auto w-11 h-11 rounded-xl bg-white dark:bg-[#161922] border border-[#E4E4E7] dark:border-[#2A2E3D] flex items-center justify-center mb-3">
              <Upload className="w-5 h-5 text-[#A6192E] dark:text-[#E14D63]" />
            </div>
            <div className="text-sm font-medium text-[#171717] dark:text-[#F4F4F6]">
              Arrastra tu archivo aquí o explora tu equipo
            </div>
            <p className="text-xs text-[#71717A] dark:text-[#A1A1AA] mt-1">
              Una sola base por proyecto · Detección automática de delimitador, codificación y decimales
            </p>
            <div className="mt-4">
              <PrimaryButton onClick={() => fileInputRef.current?.click()}>
                <FileSpreadsheet className="w-4 h-4" />
                Seleccionar archivo
              </PrimaryButton>
            </div>
          </div>

          {uploadProgress && (
            <div className="rounded-xl border border-[#E4E4E7] dark:border-[#242733] bg-[#FAF9F7] dark:bg-[#0D0F14] p-3.5 space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium truncate">{uploadProgress.fileName}</span>
                <span className="font-mono tabular-nums">
                  {uploadProgress.pct}% · {uploadProgress.rows.toLocaleString('es-CO')} filas
                </span>
              </div>
              <div className="h-1.5 rounded-full bg-[#E4E4E7] dark:bg-[#242733] overflow-hidden">
                <div className="h-full bg-[#A6192E]" style={{ width: `${uploadProgress.pct}%` }} />
              </div>
              <button
                type="button"
                onClick={() => abortRef.current?.abort()}
                className="text-[11px] text-red-600 hover:underline"
              >
                Cancelar carga
              </button>
            </div>
          )}
        </div>

        {/* Opción B: Generar una base de ejemplo */}
        <div className="rounded-2xl border border-[#E4E4E7] dark:border-[#242733] bg-white dark:bg-[#13151C] p-6 flex flex-col justify-between space-y-5">
          <div>
            <div className="flex items-center justify-between gap-2 mb-2">
              <span className="text-xs font-semibold text-[#A6192E] dark:text-[#E14D63]">
                Opción B · Simulación inteligente
              </span>
              <span className="text-[11px] font-mono text-[#71717A]">100% sintética etiquetada</span>
            </div>
            <h2 className="text-lg font-semibold text-[#171717] dark:text-[#F4F4F6]">
              Generar una base de ejemplo
            </h2>
            <p className="text-xs text-[#71717A] dark:text-[#A1A1AA] mt-1 leading-relaxed">
              ¿No tienes un archivo a mano? Crea automáticamente una base única coherente con tu sector y contexto empresarial, lista para probar estadística, gráficos, segmentación y los 6 modelos ML.
            </p>
          </div>

          <div className="space-y-3.5 rounded-xl border border-[#E4E4E7] dark:border-[#242733] bg-[#FAF9F7] dark:bg-[#0D0F14] p-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-medium text-[#52525B] dark:text-[#A1A1AA] mb-1">
                  Sector económico
                </label>
                <select
                  value={SECTORS.includes(synthSector as SectorId) ? synthSector : 'Otro'}
                  onChange={(e) => setSynthSector(e.target.value)}
                  className={SELECT_CLS}
                >
                  {SECTORS.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-medium text-[#52525B] dark:text-[#A1A1AA] mb-1">
                  Tamaño de la base
                </label>
                <select
                  value={synthRows}
                  onChange={(e) => setSynthRows(Number(e.target.value))}
                  className={SELECT_CLS}
                >
                  <option value={180}>180 registros (rápida)</option>
                  <option value={350}>350 registros (recomendada)</option>
                  <option value={650}>650 registros (amplia)</option>
                  <option value={1200}>1.200 registros (robusta)</option>
                </select>
              </div>
            </div>

            {activeProject.business.problemStatement.trim() && (
              <div className="text-[11px] text-[#52525B] dark:text-[#A1A1AA] px-2.5 py-2 rounded-lg bg-white dark:bg-[#13151C] border border-[#E4E4E7] dark:border-[#242733]">
                <span className="font-semibold text-[#171717] dark:text-[#F4F4F6]">Contexto detectado: </span>
                {activeProject.business.problemStatement.slice(0, 140)}
                {activeProject.business.problemStatement.length > 140 ? '...' : ''}
              </div>
            )}

            <button
              type="button"
              onClick={() => setSynthAdvancedOpen((o) => !o)}
              className="inline-flex items-center gap-1 text-[11px] font-medium text-[#71717A] hover:text-[#171717] dark:hover:text-[#F4F4F6]"
            >
              {synthAdvancedOpen ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
              Configuración estadística opcional (nulos, ruido y semilla)
            </button>

            {synthAdvancedOpen && (
              <div className="grid grid-cols-3 gap-2.5 pt-1 text-xs">
                <div>
                  <label className="block text-[11px] text-[#71717A] mb-1">% Nulos</label>
                  <input
                    type="number"
                    min={0}
                    max={0.2}
                    step={0.01}
                    value={synthMissing}
                    onChange={(e) => setSynthMissing(Number(e.target.value) || 0)}
                    className={`${SELECT_CLS} font-mono tabular-nums`}
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-[#71717A] mb-1">Ruido</label>
                  <input
                    type="number"
                    min={0.05}
                    max={0.45}
                    step={0.05}
                    value={synthNoise}
                    onChange={(e) => setSynthNoise(Number(e.target.value) || 0.15)}
                    className={`${SELECT_CLS} font-mono tabular-nums`}
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-[#71717A] mb-1">Semilla</label>
                  <input
                    type="number"
                    value={synthSeed}
                    onChange={(e) => setSynthSeed(Number(e.target.value) || 42)}
                    className={`${SELECT_CLS} font-mono tabular-nums`}
                  />
                </div>
                <label className="col-span-3 flex items-center gap-2 text-[11px] text-[#52525B] dark:text-[#A1A1AA] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={synthUseAiContext}
                    onChange={(e) => setSynthUseAiContext(e.target.checked)}
                    className="accent-[#A6192E]"
                  />
                  Adaptar nombres de variables al contexto con IA cuando aplique
                </label>
              </div>
            )}
          </div>

          <div className="flex items-center justify-between gap-3">
            <span className="text-[11px] text-[#71717A]">
              Genera 1 única tabla cohesionada y etiquetada como sintética.
            </span>
            <PrimaryButton onClick={handleGenerateSynthetic} loading={synthGenerating}>
              <Sparkles className="w-4 h-4" />
              Generar base de ejemplo
            </PrimaryButton>
          </div>
        </div>
      </div>
    </div>
  );

  const renderStep2Understanding = () => {
    if (!activeTable) return null;

    const quality = getQualityBadge(activeTable.qualityScore);
    const unitInfo = detectUnitOfAnalysis(activeTable, activeProject.business);
    const activeUnit = activeTable.unitOfAnalysis || unitInfo.unitOfAnalysis;
    const activeUnitConf = activeTable.unitOfAnalysisConfidence || unitInfo.confidence;
    const traceability = buildRowTraceability(activeProject, activeTable);
    const qBreakdown = activeTable.qualityBreakdown;

    const handleUnitChange = (nextUnit: string) => {
      if (!nextUnit.trim()) return;
      const reEnriched = enrichTableDictionary(
        {
          ...activeTable,
          unitOfAnalysis: nextUnit.trim(),
          unitOfAnalysisConfidence: 'high',
          understanding: activeTable.understanding
            ? { ...activeTable.understanding, unitOfAnalysis: nextUnit.trim() }
            : undefined,
        },
        activeProject.business
      );
      updateActiveProject((prev) => ({
        ...prev,
        tables: [reEnriched],
      }));
      setNotice(`Unidad de análisis actualizada a "${nextUnit.trim()}".`);
    };

    const numCount = activeTable.columns.filter(
      (c) => c.type === 'numeric_continuous' || c.type === 'numeric_discrete'
    ).length;
    const catCount = activeTable.columns.filter(
      (c) => c.type === 'categorical_nominal' || c.type === 'categorical_ordinal' || c.type === 'binary'
    ).length;
    const dateCount = activeTable.columns.filter((c) => c.type === 'temporal').length;
    const idCols = activeTable.columns.filter((c) => c.type === 'identifier' || c.numericIdWarning);
    const totalMissingCells = activeTable.columns.reduce((acc, c) => acc + c.missingCount, 0);
    const totalCells = Math.max(1, activeTable.rowCount * activeTable.columns.length);
    const overallMissingPct = (totalMissingCells / totalCells) * 100;

    const understanding = activeTable.understanding;
    const previewRows = activeTable.rows.slice(0, 5);
    const filteredColumns = activeTable.columns.filter((c) => {
      if (!dictSearch.trim()) return true;
      const q = dictSearch.toLowerCase();
      return (
        c.name.toLowerCase().includes(q) ||
        (c.friendlyName || '').toLowerCase().includes(q) ||
        (c.description || '').toLowerCase().includes(q) ||
        (c.analyticalUtility || '').toLowerCase().includes(q)
      );
    });

    return (
      <div className="space-y-6">
        {/* Top Action & Active Database Identity Bar */}
        <div className="rounded-2xl border border-[#E4E4E7] dark:border-[#242733] bg-white dark:bg-[#13151C] p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1 min-w-0">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="font-semibold text-[#A6192E] dark:text-[#E14D63]">
                Base de datos activa (v{activeTable.version})
              </span>
              <span aria-hidden="true">·</span>
              <span className={activeTable.isSynthetic ? 'text-amber-700 dark:text-amber-400 font-medium' : 'text-emerald-700 dark:text-emerald-400 font-medium'}>
                {activeTable.isSynthetic ? 'Base sintética de ejemplo' : `Archivo ${activeTable.sourceType.toUpperCase()}`}
              </span>
              {activeTable.understanding?.confirmed && (
                <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 font-medium">
                  · <CheckCircle2 className="w-3.5 h-3.5" /> Comprensión confirmada
                </span>
              )}
            </div>
            <h2 className="text-lg font-bold text-[#171717] dark:text-[#F4F4F6] truncate">{activeTable.name}</h2>
            {activeTable.syntheticNote && (
              <p className="text-xs text-[#71717A] dark:text-[#A1A1AA]">{activeTable.syntheticNote}</p>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <PrimaryButton
              variant="secondary"
              onClick={() => runAiUnderstanding(activeTable)}
              loading={aiUnderstandingLoading}
              className="text-xs"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              {understanding ? 'Regenerar comprensión IA' : 'Interpretar con IA'}
            </PrimaryButton>
            <PrimaryButton variant="secondary" onClick={() => setStep(1)} className="text-xs">
              <Replace className="w-3.5 h-3.5" />
              Reemplazar base
            </PrimaryButton>
            <PrimaryButton onClick={() => setActiveModule('eda')} className="text-xs">
              Continuar a EDA
              <ArrowRight className="w-3.5 h-3.5" />
            </PrimaryButton>
          </div>
        </div>

        {/* 1. Automatic Initial Diagnostic Summary */}
        <div className="rounded-2xl border border-[#E4E4E7] dark:border-[#242733] bg-white dark:bg-[#13151C] p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-[#171717] dark:text-[#F4F4F6]">
                Diagnóstico automático inicial
              </h3>
              <p className="text-xs text-[#71717A] dark:text-[#A1A1AA]">{quality.summary}</p>
            </div>
            <button
              type="button"
              onClick={() => setTechDetailsOpen((o) => !o)}
              className="inline-flex items-center gap-1 text-xs font-medium text-[#A6192E] dark:text-[#E14D63] hover:underline self-start sm:self-auto"
            >
              {techDetailsOpen ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
              Ver detalles técnicos
            </button>
          </div>

          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
            <div className="p-3 rounded-xl border border-[#E4E4E7] dark:border-[#242733] bg-[#FAF9F7] dark:bg-[#0D0F14]">
              <div className="text-[11px] text-[#71717A]">Registros</div>
              <div className="text-lg font-bold font-mono tabular-nums mt-0.5">
                {activeTable.rowCount.toLocaleString('es-CO')}
              </div>
            </div>
            <div className="p-3 rounded-xl border border-[#E4E4E7] dark:border-[#242733] bg-[#FAF9F7] dark:bg-[#0D0F14]">
              <div className="text-[11px] text-[#71717A]">Variables</div>
              <div className="text-lg font-bold font-mono tabular-nums mt-0.5">{activeTable.columns.length}</div>
            </div>
            <div className="p-3 rounded-xl border border-[#E4E4E7] dark:border-[#242733] bg-[#FAF9F7] dark:bg-[#0D0F14]">
              <div className="text-[11px] text-[#71717A]">Tipos detectados</div>
              <div className="text-xs font-mono tabular-nums mt-1 text-[#171717] dark:text-[#F4F4F6]">
                {numCount} num · {catCount} cat · {dateCount} fecha
              </div>
            </div>
            <div className="p-3 rounded-xl border border-[#E4E4E7] dark:border-[#242733] bg-[#FAF9F7] dark:bg-[#0D0F14]">
              <div className="text-[11px] text-[#71717A]">Valores faltantes</div>
              <div className="text-lg font-bold font-mono tabular-nums mt-0.5">
                {overallMissingPct.toFixed(1)}%
              </div>
            </div>
            <div className="p-3 rounded-xl border border-[#E4E4E7] dark:border-[#242733] bg-[#FAF9F7] dark:bg-[#0D0F14]">
              <div className="text-[11px] text-[#71717A]">Duplicados exactos</div>
              <div className="text-lg font-bold font-mono tabular-nums mt-0.5">{activeTable.duplicateCount}</div>
            </div>
            <div className="p-3 rounded-xl border border-[#E4E4E7] dark:border-[#242733] bg-[#FAF9F7] dark:bg-[#0D0F14]">
              <div className="text-[11px] text-[#71717A]">Calidad global</div>
              <div className={`text-sm font-bold mt-1 ${quality.cls}`}>{quality.label}</div>
            </div>
          </div>

          {idCols.length > 0 && (
            <div className="text-xs text-[#52525B] dark:text-[#A1A1AA] bg-[#FAF9F7] dark:bg-[#0D0F14] border border-[#E4E4E7] dark:border-[#242733] rounded-lg px-3.5 py-2">
              <span className="font-semibold text-[#171717] dark:text-[#F4F4F6]">Identificadores posibles: </span>
              {idCols.map((c) => c.name).join(', ')}. Se mantienen para trazabilidad y se excluyen por defecto de correlaciones y modelos predictivos.
            </div>
          )}

          {/* Unit of Analysis + Row Traceability Strip */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 text-xs">
            <div className="lg:col-span-5 rounded-xl border border-[#E4E4E7] dark:border-[#242733] bg-[#FAF9F7] dark:bg-[#0D0F14] p-3.5 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-[#171717] dark:text-[#F4F4F6]">Unidad de análisis detectada</span>
                <span
                  className={`px-2 py-0.5 rounded text-[10px] font-semibold ${
                    activeUnitConf === 'high'
                      ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400'
                      : activeUnitConf === 'medium'
                        ? 'bg-amber-500/10 text-amber-700 dark:text-amber-400'
                        : 'bg-red-500/10 text-red-700 dark:text-red-400'
                  }`}
                >
                  Confianza {activeUnitConf === 'high' ? 'Alta' : activeUnitConf === 'medium' ? 'Media' : 'Baja'}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <select
                  value={
                    [
                      'Campaña publicitaria',
                      'Cliente',
                      'Cliente / Cuenta financiera',
                      'Transacción / Pedido',
                      'Producto / SKU',
                      'Paciente',
                      'Estudiante',
                      'Comensal / Pedido',
                      'Registro operativo',
                    ].includes(activeUnit)
                      ? activeUnit
                      : '__custom__'
                  }
                  onChange={(e) => {
                    if (e.target.value !== '__custom__') handleUnitChange(e.target.value);
                  }}
                  className={SELECT_CLS}
                >
                  <option value="Campaña publicitaria">Campaña publicitaria</option>
                  <option value="Cliente">Cliente</option>
                  <option value="Cliente / Cuenta financiera">Cliente / Cuenta financiera</option>
                  <option value="Transacción / Pedido">Transacción / Pedido</option>
                  <option value="Producto / SKU">Producto / SKU</option>
                  <option value="Paciente">Paciente</option>
                  <option value="Estudiante">Estudiante</option>
                  <option value="Comensal / Pedido">Comensal / Pedido</option>
                  <option value="Registro operativo">Registro operativo</option>
                  {![
                    'Campaña publicitaria',
                    'Cliente',
                    'Cliente / Cuenta financiera',
                    'Transacción / Pedido',
                    'Producto / SKU',
                    'Paciente',
                    'Estudiante',
                    'Comensal / Pedido',
                    'Registro operativo',
                  ].includes(activeUnit) && <option value="__custom__">{activeUnit}</option>}
                </select>
              </div>
              <p className="text-[11px] text-[#71717A] dark:text-[#A1A1AA] leading-snug">{unitInfo.reason}</p>
            </div>

            <div className="lg:col-span-7 rounded-xl border border-[#E4E4E7] dark:border-[#242733] bg-[#FAF9F7] dark:bg-[#0D0F14] p-3.5 space-y-1.5">
              <div className="font-semibold text-[#171717] dark:text-[#F4F4F6]">
                Trazabilidad de registros y muestra
              </div>
              <p className="text-[11px] text-[#52525B] dark:text-[#D4D4D8] font-mono leading-relaxed">
                {traceability.reconciliationSummary}
              </p>
              {traceability.samplingLimitation && (
                <p className="text-[11px] text-amber-700 dark:text-amber-400">{traceability.samplingLimitation}</p>
              )}
            </div>
          </div>

          {/* 7-Dimension Quality Breakdown & Verified Findings */}
          {qBreakdown && (
            <div className="rounded-xl border border-[#E4E4E7] dark:border-[#242733] bg-[#FAF9F7] dark:bg-[#0D0F14] p-4 space-y-3 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-[#171717] dark:text-[#F4F4F6]">
                  Evaluación multidimensional de calidad ({qBreakdown.label}: {qBreakdown.overallScore}%)
                </span>
                <span className="text-[11px] text-[#71717A]">7 dimensiones ponderadas</span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2 font-mono tabular-nums">
                {[
                  { label: 'Completitud', val: qBreakdown.dimensions.completeness },
                  { label: 'Unicidad', val: qBreakdown.dimensions.uniqueness },
                  { label: 'Consistencia', val: qBreakdown.dimensions.consistency },
                  { label: 'Validez', val: qBreakdown.dimensions.validity },
                  { label: 'Semántica', val: qBreakdown.dimensions.semanticCoherence },
                  { label: 'Integridad', val: qBreakdown.dimensions.integrity },
                  { label: 'Relevancia', val: qBreakdown.dimensions.analyticalRelevance },
                ].map((dim) => (
                  <div
                    key={dim.label}
                    className="rounded-lg bg-white dark:bg-[#13151C] border border-[#E4E4E7] dark:border-[#242733] px-2.5 py-2"
                  >
                    <div className="font-sans text-[10px] text-[#71717A] truncate">{dim.label}</div>
                    <div
                      className={`text-sm font-bold mt-0.5 ${
                        dim.val >= 85
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : dim.val >= 65
                            ? 'text-amber-700 dark:text-amber-400'
                            : 'text-red-700 dark:text-red-400'
                      }`}
                    >
                      {dim.val}%
                    </div>
                  </div>
                ))}
              </div>
              {qBreakdown.findings.length > 0 && (
                <div className="space-y-1.5 pt-1 border-t border-[#E4E4E7] dark:border-[#242733]">
                  <div className="text-[11px] font-semibold text-[#171717] dark:text-[#F4F4F6]">
                    Hallazgos de calidad verificados ({qBreakdown.findings.length}):
                  </div>
                  <ul className="space-y-1 text-[11px]">
                    {qBreakdown.findings.slice(0, 6).map((f, idx) => (
                      <li key={idx} className="flex items-start gap-2">
                        <span
                          className={`px-1.5 py-0.5 rounded text-[10px] font-semibold shrink-0 ${
                            f.severity === 'confirmed_error'
                              ? 'bg-red-500/15 text-red-700 dark:text-red-400'
                              : f.severity === 'possible_inconsistency'
                                ? 'bg-amber-500/15 text-amber-700 dark:text-amber-400'
                                : 'bg-blue-500/15 text-blue-700 dark:text-blue-400'
                          }`}
                        >
                          {f.severity === 'confirmed_error'
                            ? 'Error'
                            : f.severity === 'possible_inconsistency'
                              ? 'Inconsistencia'
                              : 'Revisar'}
                        </span>
                        <span className="text-[#52525B] dark:text-[#D4D4D8]">
                          {f.message} <span className="text-[#71717A]">({f.recommendation})</span>
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              <p className="text-[10px] text-[#71717A] leading-snug">{qBreakdown.methodologyNote}</p>
            </div>
          )}

          {techDetailsOpen && (
            <div className="rounded-xl border border-[#E4E4E7] dark:border-[#242733] bg-[#FAF9F7] dark:bg-[#0D0F14] p-4 grid grid-cols-2 md:grid-cols-4 gap-3 text-xs">
              <div>
                <span className="text-[#71717A] block">Origen</span>
                <span className="font-mono">{activeTable.sourceType.toUpperCase()}</span>
              </div>
              <div>
                <span className="text-[#71717A] block">Delimitador / Hoja</span>
                <span className="font-mono">
                  {activeTable.delimiter || activeTable.sheetName || 'Estándar'}
                </span>
              </div>
              <div>
                <span className="text-[#71717A] block">Separador decimal</span>
                <span className="font-mono">{activeTable.decimalSeparator || '.'}</span>
              </div>
              <div>
                <span className="text-[#71717A] block">Muestreo en memoria</span>
                <span className="font-mono">
                  {activeTable.sampling?.isSampled
                    ? `Sí (${activeTable.sampling.sampleSize}/${activeTable.sampling.populationSize})`
                    : 'Base completa'}
                </span>
              </div>
            </div>
          )}
        </div>

        {/* 2. Automatic AI Interpretation: ¿Qué entendimos de tus datos? */}
        <div className="rounded-2xl border border-[#A6192E]/35 bg-white dark:bg-[#13151C] p-6 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#E4E4E7] dark:border-[#242733] pb-3.5">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-[#A6192E]/10 dark:bg-[#A6192E]/20 flex items-center justify-center shrink-0">
                <Bot className="w-4 h-4 text-[#A6192E] dark:text-[#E14D63]" />
              </div>
              <div>
                <h3 className="text-base font-semibold text-[#171717] dark:text-[#F4F4F6]">
                  ¿Qué entendimos de tus datos?
                </h3>
                <p className="text-xs text-[#71717A] dark:text-[#A1A1AA]">
                  Interpretación preliminar basada en los encabezados, tipos y muestras reales de tu base. Confirma o corrige si algo no coincide.
                </p>
              </div>
            </div>

            {aiUnderstandingLoading && (
              <span className="inline-flex items-center gap-2 text-xs text-[#A6192E] dark:text-[#E14D63] font-medium">
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                Analizando estructura con Gemini IA...
              </span>
            )}
          </div>

          {aiUnderstandingError && (
            <StatusNotice
              variant="warning"
              title="Interpretación IA no disponible temporalmente"
              message={`${aiUnderstandingError} Se muestra el resumen estructural determinístico abajo y puedes editar manualmente el diccionario de variables.`}
            />
          )}

          {understanding ? (
            <div className="space-y-4">
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
                <div className="lg:col-span-8 p-4 rounded-xl border border-[#E4E4E7] dark:border-[#242733] bg-[#FAF9F7] dark:bg-[#0D0F14] space-y-2">
                  <div className="text-xs font-semibold text-[#A6192E] dark:text-[#E14D63]">
                    De qué trata esta base de datos
                  </div>
                  <p className="text-sm text-[#171717] dark:text-[#F4F4F6] leading-relaxed">
                    {understanding.summary}
                  </p>
                </div>
                <div className="lg:col-span-4 p-4 rounded-xl border border-[#E4E4E7] dark:border-[#242733] bg-[#FAF9F7] dark:bg-[#0D0F14] space-y-2">
                  <div className="text-xs font-semibold text-[#171717] dark:text-[#F4F4F6]">
                    Qué representa cada fila ({understanding.unitOfAnalysis})
                  </div>
                  <p className="text-xs text-[#52525B] dark:text-[#A1A1AA] leading-relaxed">
                    {understanding.rowRepresents}
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
                <div className="p-4 rounded-xl border border-[#E4E4E7] dark:border-[#242733] bg-[#FAF9F7] dark:bg-[#0D0F14] space-y-2">
                  <div className="font-semibold text-[#171717] dark:text-[#F4F4F6]">
                    Características principales
                  </div>
                  <ul className="space-y-1.5 text-[#52525B] dark:text-[#A1A1AA]">
                    {(understanding.characteristics.length > 0
                      ? understanding.characteristics
                      : [describeTableContent(activeTable)]
                    ).map((item, i) => (
                      <li key={i} className="flex items-start gap-1.5">
                        <span className="text-[#A6192E] font-mono">•</span>
                        <span>{item}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="p-4 rounded-xl border border-[#E4E4E7] dark:border-[#242733] bg-[#FAF9F7] dark:bg-[#0D0F14] space-y-2">
                  <div className="font-semibold text-[#171717] dark:text-[#F4F4F6]">
                    Preguntas que podría responder
                  </div>
                  <ul className="space-y-1.5 text-[#52525B] dark:text-[#A1A1AA]">
                    {understanding.answerableQuestions.length > 0 ? (
                      understanding.answerableQuestions.map((q, i) => (
                        <li key={i} className="flex items-start gap-1.5">
                          <span className="text-[#0F766E] font-mono">?</span>
                          <span>{q}</span>
                        </li>
                      ))
                    ) : (
                      <li>Explora distribuciones, correlaciones y segmentación según tus columnas disponibles.</li>
                    )}
                  </ul>
                </div>

                <div className="p-4 rounded-xl border border-[#E4E4E7] dark:border-[#242733] bg-[#FAF9F7] dark:bg-[#0D0F14] space-y-2">
                  <div className="font-semibold text-[#171717] dark:text-[#F4F4F6]">
                    Oportunidades analíticas
                  </div>
                  <ul className="space-y-1.5 text-[#52525B] dark:text-[#A1A1AA]">
                    {understanding.opportunities.length > 0 ? (
                      understanding.opportunities.map((op, i) => (
                        <li key={i} className="flex items-start gap-1.5">
                          <span className="text-[#1D4ED8] font-mono">→</span>
                          <span>{op}</span>
                        </li>
                      ))
                    ) : (
                      <li>Análisis descriptivo, correlación multivariable y modelado ML supervisado o de clusters.</li>
                    )}
                  </ul>
                </div>
              </div>

              {understanding.uncertainAspects.length > 0 && (
                <div className="rounded-xl border border-amber-300/80 dark:border-amber-700/60 bg-amber-50/70 dark:bg-amber-950/25 p-3.5 text-xs space-y-1">
                  <div className="font-semibold text-amber-950 dark:text-amber-200 flex items-center gap-1.5">
                    <HelpCircle className="w-3.5 h-3.5" />
                    Aspectos por confirmar (la IA no asume certezas donde hay ambigüedad)
                  </div>
                  <ul className="space-y-1 text-amber-900 dark:text-amber-200/90 pl-5 list-disc">
                    {understanding.uncertainAspects.map((u, idx) => (
                      <li key={idx}>{u}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          ) : (
            <div className="p-4 rounded-xl border border-[#E4E4E7] dark:border-[#242733] bg-[#FAF9F7] dark:bg-[#0D0F14] text-xs space-y-2">
              <div className="font-semibold text-[#171717] dark:text-[#F4F4F6]">
                Resumen estructural automático (sin interpretación IA aún)
              </div>
              <p className="text-[#52525B] dark:text-[#A1A1AA]">{describeTableContent(activeTable)}</p>
            </div>
          )}

          {/* User Confirmation & Correction Control */}
          <div className="pt-3 border-t border-[#E4E4E7] dark:border-[#242733] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <input
              type="text"
              value={userCorrectionDraft}
              onChange={(e) => setUserCorrectionDraft(e.target.value)}
              placeholder="Aclaración o corrección opcional (ej. 'El monto está expresado en pesos colombianos y cada fila es un pedido único')..."
              className="flex-1 px-3 py-2 text-xs rounded-lg border border-[#E4E4E7] dark:border-[#2C303F] bg-[#FAF9F7] dark:bg-[#0B0C10]"
            />
            <div className="flex items-center gap-2 shrink-0">
              {userCorrectionDraft.trim() && (
                <PrimaryButton
                  variant="secondary"
                  onClick={() => handleSaveUnderstandingFeedback(Boolean(understanding?.confirmed))}
                  className="!py-1.5 !px-3 text-xs"
                >
                  Guardar aclaración
                </PrimaryButton>
              )}
              <PrimaryButton
                variant={understanding?.confirmed ? 'secondary' : 'primary'}
                onClick={() => handleSaveUnderstandingFeedback(!understanding?.confirmed)}
                className="!py-1.5 !px-3 text-xs"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                {understanding?.confirmed ? 'Comprensión confirmada' : 'Confirmar comprensión'}
              </PrimaryButton>
            </div>
          </div>
        </div>

        {/* 3. Intelligent Variable Dictionary */}
        <div className="rounded-2xl border border-[#E4E4E7] dark:border-[#242733] bg-white dark:bg-[#13151C] p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-1.5">
                <h3 className="text-base font-semibold text-[#171717] dark:text-[#F4F4F6]">
                  Diccionario inteligente de variables ({activeTable.columns.length})
                </h3>
                <HelpTooltip conceptKey="variable_types" sector={activeProject.business.sector} />
              </div>
              <p className="text-xs text-[#71717A] dark:text-[#A1A1AA] mt-0.5">
                Edita el significado o corrige el tipo estadístico de cualquier columna. Los cambios se reflejan automáticamente en EDA, Preparación, ML y Reportes.
              </p>
            </div>
            <div className="relative w-full sm:w-64">
              <Search className="w-3.5 h-3.5 text-[#71717A] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={dictSearch}
                onChange={(e) => setDictSearch(e.target.value)}
                placeholder="Filtrar variable..."
                className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg border border-[#E4E4E7] dark:border-[#2C303F] bg-[#FAF9F7] dark:bg-[#0B0C10]"
              />
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead>
                <tr className="border-b border-[#E4E4E7] dark:border-[#242733] text-[#71717A] dark:text-[#A1A1AA]">
                  <th className="py-2.5 pr-3 font-medium">Variable</th>
                  <th className="py-2.5 px-3 font-medium min-w-[210px]">Significado en el negocio</th>
                  <th className="py-2.5 px-3 font-medium min-w-[180px]">Tipo estadístico</th>
                  <th className="py-2.5 px-3 font-medium">Ejemplos</th>
                  <th className="py-2.5 px-3 font-medium text-right">Faltantes</th>
                  <th className="py-2.5 px-3 font-medium text-right">Únicos</th>
                  <th className="py-2.5 pl-3 font-medium min-w-[190px]">Utilidad analítica</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E4E4E7] dark:divide-[#242733]">
                {filteredColumns.map((col) => (
                  <tr key={col.name} className="hover:bg-[#FAF9F7] dark:hover:bg-[#181B24]/60 align-top">
                    <td className="py-2.5 pr-3">
                      <div className="font-mono font-semibold text-[#171717] dark:text-[#F4F4F6]">{col.name}</div>
                      {col.friendlyName && col.friendlyName.toLowerCase() !== col.name.toLowerCase() && (
                        <div className="text-[11px] text-[#52525B] dark:text-[#A1A1AA]">{col.friendlyName}</div>
                      )}
                      <div className="flex flex-wrap gap-1 mt-1">
                        {col.businessRole && (
                          <span className="px-1.5 py-0.5 rounded bg-[#FAF9F7] dark:bg-[#0B0C10] border border-[#E4E4E7] dark:border-[#2C303F] text-[10px] text-[#52525B] dark:text-[#A1A1AA]">
                            {col.businessRole === 'potential_target'
                              ? 'Objetivo potencial'
                              : col.businessRole === 'kpi_indicator'
                                ? 'Indicador KPI'
                                : col.businessRole === 'derived'
                                  ? 'Derivada (fórmula)'
                                  : col.businessRole === 'identifier'
                                    ? 'ID'
                                    : col.businessRole === 'temporal_reference'
                                      ? 'Temporal'
                                      : 'Predictor'}
                          </span>
                        )}
                        {col.intervenability === 'non_controllable' && (
                          <span className="px-1.5 py-0.5 rounded bg-amber-500/10 text-[10px] text-amber-700 dark:text-amber-400">
                            No controlable
                          </span>
                        )}
                        {col.intervenability === 'direct' && (
                          <span className="px-1.5 py-0.5 rounded bg-emerald-500/10 text-[10px] text-emerald-700 dark:text-emerald-400">
                            Palanca directa
                          </span>
                        )}
                        {col.unitOfMeasure && (
                          <span className="px-1.5 py-0.5 rounded bg-blue-500/10 text-[10px] text-blue-700 dark:text-blue-400">
                            {col.unitOfMeasure}
                          </span>
                        )}
                        {col.numericIdWarning && (
                          <span className="px-1.5 py-0.5 rounded bg-amber-500/10 text-[10px] text-amber-700 dark:text-amber-400">
                            Código numérico / ID
                          </span>
                        )}
                        {col.isSensitive && (
                          <span className="px-1.5 py-0.5 rounded bg-[#A6192E]/10 text-[10px] text-[#A6192E] dark:text-[#E14D63]">
                            Dato sensible
                          </span>
                        )}
                      </div>
                      {col.derivedFormulaHint && (
                        <div className="text-[10px] text-[#71717A] mt-1">{col.derivedFormulaHint}</div>
                      )}
                    </td>
                    <td className="py-2.5 px-3">
                      <input
                        type="text"
                        value={col.description || ''}
                        onChange={(e) => handleUpdateColumnField(col.name, { description: e.target.value })}
                        placeholder="Describe qué representa..."
                        className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-[#E4E4E7] dark:border-[#2C303F] bg-[#FAF9F7] dark:bg-[#0B0C10]"
                      />
                    </td>
                    <td className="py-2.5 px-3">
                      <select
                        value={col.type}
                        onChange={(e) =>
                          handleUpdateColumnField(col.name, {
                            type: e.target.value as VariableType,
                            analyticalUtility: defaultUtilityForType(e.target.value as VariableType),
                          })
                        }
                        className={SELECT_CLS}
                      >
                        {VARIABLE_TYPE_OPTIONS.map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="py-2.5 px-3 text-[11px] font-mono text-[#52525B] dark:text-[#A1A1AA] max-w-[160px] truncate">
                      {col.sampleValues.slice(0, 3).join(', ') || '—'}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                      {col.missingCount}{' '}
                      <span className="text-[#71717A]">({col.missingPct.toFixed(1)}%)</span>
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                      {col.uniqueCount.toLocaleString('es-CO')}
                    </td>
                    <td className="py-2.5 pl-3">
                      <input
                        type="text"
                        value={col.analyticalUtility || defaultUtilityForType(col.type)}
                        onChange={(e) =>
                          handleUpdateColumnField(col.name, { analyticalUtility: e.target.value })
                        }
                        className="w-full px-2.5 py-1.5 text-[11px] rounded-lg border border-[#E4E4E7] dark:border-[#2C303F] bg-[#FAF9F7] dark:bg-[#0B0C10] text-[#52525B] dark:text-[#D4D4D8]"
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* 4. 5-Row Sample Preview */}
        <div className="rounded-2xl border border-[#E4E4E7] dark:border-[#242733] bg-white dark:bg-[#13151C] p-6 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-[#171717] dark:text-[#F4F4F6]">
                Vista previa de los primeros 5 registros
              </h3>
              <p className="text-xs text-[#71717A] dark:text-[#A1A1AA]">
                Inspección rápida de formato, unidades y consistencia real de la base cargada.
              </p>
            </div>
            <span className="text-xs font-mono tabular-nums text-[#71717A]">
              5 de {activeTable.rowCount.toLocaleString('es-CO')} filas
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead>
                <tr className="border-b border-[#E4E4E7] dark:border-[#242733] text-[#71717A] dark:text-[#A1A1AA]">
                  {activeTable.columns.map((c) => (
                    <th key={c.name} className="py-2 px-2.5 font-mono font-medium whitespace-nowrap">
                      {c.name}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E4E4E7] dark:divide-[#242733]">
                {previewRows.map((row, rIdx) => (
                  <tr key={rIdx} className="hover:bg-[#FAF9F7] dark:hover:bg-[#181B24]/60">
                    {activeTable.columns.map((c) => {
                      const val = row[c.name];
                      return (
                        <td key={c.name} className="py-2 px-2.5 font-mono whitespace-nowrap max-w-[200px] truncate">
                          {val === null || val === undefined || String(val) === '' ? (
                            <span className="text-[#A1A1AA] italic">nulo</span>
                          ) : (
                            String(val)
                          )}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-6">
      <SectionHeader
        kicker="Módulo 03 · CRISP-DM: Data Understanding"
        title="Carga y comprensión de datos"
        subtitle={
          isGuided
            ? 'Trabaja con una sola base de datos por proyecto: cárgala o genera un ejemplo adaptado, deja que NEXUS interprete su estructura y confirma el diccionario de variables.'
            : 'Ingesta de base única (CSV/XLSX/TXT o sintética), perfilado automático, interpretación asistida por IA y diccionario tipado de variables.'
        }
      />

      {isGuided && (
        <GuidedBanner
          title="Un solo archivo, comprensión automática y cero fricción técnica"
          description="NEXUS trabaja con una única base de datos por proyecto para simplificar el análisis. Al cargarla, generamos un diagnóstico de calidad, explicamos en lenguaje claro qué contiene la tabla y construimos un diccionario editable de variables."
          items={[
            'Opción A: sube tu archivo CSV, Excel o TXT; Opción B: genera una base de ejemplo.',
            'Revisa la sección "¿Qué entendimos de tus datos?" y confirma o corrige si hace falta.',
            'Verifica el tipo de cada variable (por ejemplo, que un código numérico no figure como métrica continua).',
            'Avanza al módulo 04 (Análisis Exploratorio) para ver estadísticas, boxplots y correlaciones.',
          ]}
        />
      )}

      {/* 2-Step Visual Progress Stepper */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {[
          {
            step: 1 as DataStep,
            title: 'Paso 1 · Carga de base de datos',
            desc: 'Archivo propio (CSV/XLSX/TXT) o base de ejemplo',
            enabled: true,
          },
          {
            step: 2 as DataStep,
            title: 'Paso 2 · Comprensión y diccionario',
            desc: 'Diagnóstico, interpretación IA y tipos de variables',
            enabled: hasActiveTable,
          },
        ].map((item) => {
          const active = currentStep === item.step;
          return (
            <button
              key={item.step}
              type="button"
              disabled={!item.enabled}
              onClick={() => item.enabled && setStep(item.step)}
              className={`text-left px-4 py-3 rounded-xl border transition-colors ${
                active
                  ? 'border-[#A6192E] bg-white dark:bg-[#13151C]'
                  : 'border-[#E4E4E7] dark:border-[#242733] bg-[#FAF9F7] dark:bg-[#0D0F14] hover:border-[#A6192E]/40'
              } disabled:opacity-45 disabled:cursor-not-allowed`}
            >
              <div className="flex items-center justify-between gap-2">
                <span
                  className={`text-xs font-semibold ${
                    active ? 'text-[#A6192E] dark:text-[#E14D63]' : 'text-[#171717] dark:text-[#F4F4F6]'
                  }`}
                >
                  {item.title}
                </span>
                {item.step === 1 && hasActiveTable && (
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                )}
              </div>
              <div className="text-[11px] text-[#71717A] dark:text-[#A1A1AA] mt-0.5">{item.desc}</div>
            </button>
          );
        })}
      </div>

      {error && <StatusNotice variant="error" message={error} />}
      {notice && <StatusNotice variant="success" message={notice} />}

      {currentStep === 1 ? renderStep1Upload() : renderStep2Understanding()}

      {/* Multi-Sheet Excel Single-Sheet Picker Modal */}
      {excelPending && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/45 backdrop-blur-[1px]">
          <div className="w-full max-w-md rounded-2xl border border-[#E4E4E7] dark:border-[#262934] bg-white dark:bg-[#14161D] p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold">Selecciona la hoja a importar</h3>
              <button
                type="button"
                onClick={() => setExcelPending(null)}
                className="p-1 text-[#71717A] hover:text-[#171717] dark:hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-[#71717A] dark:text-[#A1A1AA]">
              El archivo <strong>{excelPending.file.name}</strong> contiene {excelPending.sheets.length} hojas. Como cada proyecto analiza una única base de datos, elige la hoja principal a cargar:
            </p>
            <div className="space-y-2 max-h-60 overflow-y-auto">
              {excelPending.sheets.map((sh) => (
                <label
                  key={sh}
                  className={`flex items-center gap-2.5 p-2.5 rounded-lg border cursor-pointer text-xs ${
                    excelPending.selectedSheet === sh
                      ? 'border-[#A6192E] bg-[#A6192E]/5 font-semibold'
                      : 'border-[#E4E4E7] dark:border-[#242733]'
                  }`}
                >
                  <input
                    type="radio"
                    name="excel_sheet"
                    checked={excelPending.selectedSheet === sh}
                    onChange={() => setExcelPending({ ...excelPending, selectedSheet: sh })}
                    className="accent-[#A6192E]"
                  />
                  <span>{sh}</span>
                </label>
              ))}
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <PrimaryButton variant="secondary" onClick={() => setExcelPending(null)}>
                Cancelar
              </PrimaryButton>
              <PrimaryButton onClick={confirmExcelSheet}>Cargar hoja seleccionada</PrimaryButton>
            </div>
          </div>
        </div>
      )}

      {/* Explicit Confirmation Modal Before Replacing Active Database */}
      {pendingReplacementTable && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-[1px]">
          <div className="w-full max-w-lg rounded-2xl border border-[#E4E4E7] dark:border-[#262934] bg-white dark:bg-[#14161D] p-6 space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-lg bg-amber-100 dark:bg-amber-950/60 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5 text-amber-700 dark:text-amber-400" />
              </div>
              <div>
                <h3 className="text-base font-semibold text-[#171717] dark:text-[#F4F4F6]">
                  ¿Reemplazar la base de datos activa?
                </h3>
                <p className="text-xs text-[#71717A] dark:text-[#A1A1AA] mt-1 leading-relaxed">
                  Vas a sustituir <strong>{activeTable?.name}</strong> por{' '}
                  <strong>{pendingReplacementTable.name}</strong> ({pendingReplacementTable.rowCount.toLocaleString('es-CO')} registros).
                </p>
              </div>
            </div>

            {hasDownstreamWork && (
              <div className="rounded-xl border border-amber-300/80 dark:border-amber-700/60 bg-amber-50/70 dark:bg-amber-950/30 p-3.5 text-xs space-y-1.5 text-amber-950 dark:text-amber-200">
                <div className="font-semibold">Resultados que deberán recalcularse tras el reemplazo:</div>
                <ul className="list-disc pl-5 space-y-0.5">
                  {activeProject.transformations.length > 0 && (
                    <li>Historial de preparación ({activeProject.transformations.length} transformación(es)) se reiniciará sobre la nueva base.</li>
                  )}
                  {(activeProject.kpis.length > 0 || activeProject.edaInterpretation) && (
                    <li>KPIs calculados e interpretación EDA previa se limpiarán para recalcularse sobre los nuevos datos.</li>
                  )}
                  {activeProject.modelRuns.length > 0 && (
                    <li>{activeProject.modelRuns.length} modelo(s) de Machine Learning quedarán marcados como desactualizados para evitar comparar métricas de otra base.</li>
                  )}
                  {activeProject.strategies.length > 0 && (
                    <li>Estrategias BI y resumen ejecutivo deberán regenerarse con los nuevos resultados.</li>
                  )}
                </ul>
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <PrimaryButton
                variant="secondary"
                onClick={() => {
                  setPendingReplacementTable(null);
                  setPendingReplacementBusinessPatch(null);
                }}
              >
                Conservar base actual
              </PrimaryButton>
              <PrimaryButton
                variant="danger"
                onClick={() => {
                  const tbl = pendingReplacementTable;
                  const patch = pendingReplacementBusinessPatch;
                  setPendingReplacementTable(null);
                  setPendingReplacementBusinessPatch(null);
                  commitNewTable(tbl, patch, true);
                }}
              >
                Reemplazar base de datos
              </PrimaryButton>
            </div>
          </div>
        </div>
      )}

      <ModuleFlowFooter
        stepNumber={3}
        prevModule="business"
        prevLabel="Comprensión del negocio"
        nextModule="eda"
        nextLabel="Continuar a Análisis exploratorio (EDA)"
        nextHint="Explora distribuciones, boxplots, correlaciones y KPIs sobre tu base activa."
        nextDisabledReason={
          !activeTable
            ? 'Carga un archivo CSV/XLSX/TXT o genera una base de ejemplo para continuar al análisis exploratorio.'
            : undefined
        }
      />
    </div>
  );
}
