import React, { useMemo, useState } from 'react';
import {
  BarChart3,
  Download,
  Maximize2,
  MousePointerClick,
  Plus,
  SlidersHorizontal,
  Sparkles,
  X,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useNexus } from '../../context/NexusContext';
import { buildRowTraceability, detectUnitOfAnalysis } from '../../engine/analyticalIntelligence';
import { parseNumberSafe, uid } from '../../engine/dataEngine';
import { exportSvgContainerAsPng } from '../../engine/exportEngine';
import { updateColumnType } from '../../engine/prepEngine';
import {
  BoxplotGroupStats,
  computeBoxplotStats,
  computeCategoricalStats,
  computeCorrelationMatrix,
  computeCrossTab,
  computeHistogram,
  computeKpiValue,
  computeNumericStats,
  computeTemporalSeries,
  computeTemporalSummary,
  extractNumericValues,
  formatCompact,
  interpretCategoricalStatsPlain,
  interpretCorrelationMatrixPlain,
  interpretNumericStatsPlain,
  interpretTemporalSummaryPlain,
  pearsonCorrelation,
  suggestSectorKpis,
} from '../../engine/statsEngine';
import { interpretEdaWithAi } from '../../services/aiService';
import { KpiDefinition, VariableType } from '../../types/nexus';
import {
  CHART_COLORS,
  EmptyState,
  GuidedBanner,
  ModuleFlowFooter,
  PrimaryButton,
  SectionHeader,
  StatusNotice,
} from '../ui/CommonUi';
import { HelpConceptKey, HelpTooltip } from '../ui/HelpTooltip';

const VARIABLE_TYPES: Array<{ value: VariableType; label: string }> = [
  { value: 'numeric_continuous', label: 'Numérica continua' },
  { value: 'numeric_discrete', label: 'Numérica discreta' },
  { value: 'categorical_nominal', label: 'Categórica nominal' },
  { value: 'categorical_ordinal', label: 'Categórica ordinal' },
  { value: 'binary', label: 'Binaria' },
  { value: 'temporal', label: 'Temporal' },
  { value: 'identifier', label: 'Identificador' },
  { value: 'text', label: 'Texto libre' },
];

const SELECT_CLS =
  'px-2.5 py-1.5 text-xs rounded-lg border border-[#E4E4E7] dark:border-[#2C303F] bg-[#FAF9F7] dark:bg-[#0B0C10] text-[#171717] dark:text-[#F4F4F6] focus:outline-none focus:ring-2 focus:ring-[#A6192E]/35';

function BoxplotSvgChart({
  groups,
  variableName,
  tall = false,
}: {
  groups: BoxplotGroupStats[];
  variableName: string;
  tall?: boolean;
}) {
  const [hoveredGroup, setHoveredGroup] = useState<BoxplotGroupStats | null>(null);

  if (groups.length === 0) {
    return (
      <div className="h-full flex items-center justify-center text-xs text-[#71717A]">
        Sin datos numéricos suficientes para construir el gráfico de caja.
      </div>
    );
  }

  const allMin = Math.min(...groups.map((g) => g.min));
  const allMax = Math.max(...groups.map((g) => g.max));
  const span = allMax - allMin || 1;
  const padMin = allMin - span * 0.08;
  const padMax = allMax + span * 0.08;

  const width = 680;
  const height = tall ? 380 : 250;
  const mLeft = 58;
  const mRight = 24;
  const mTop = 20;
  const mBottom = 42;
  const plotW = width - mLeft - mRight;
  const plotH = height - mTop - mBottom;

  const yScale = (val: number) => mTop + plotH - ((val - padMin) / (padMax - padMin || 1)) * plotH;
  const stepX = plotW / groups.length;
  const boxW = Math.min(54, Math.max(22, stepX * 0.44));
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((t) => padMin + t * (padMax - padMin));

  return (
    <div className="relative w-full h-full flex flex-col">
      <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-full select-none">
        {ticks.map((tk, i) => {
          const y = yScale(tk);
          return (
            <g key={i}>
              <line
                x1={mLeft}
                x2={width - mRight}
                y1={y}
                y2={y}
                stroke="currentColor"
                strokeOpacity={0.1}
                strokeDasharray="3 3"
              />
              <text
                x={mLeft - 8}
                y={y + 3.5}
                textAnchor="end"
                fontSize="10"
                fill="currentColor"
                fillOpacity={0.62}
                fontFamily="JetBrains Mono, monospace"
              >
                {formatCompact(tk)}
              </text>
            </g>
          );
        })}

        {groups.map((g, idx) => {
          const cx = mLeft + stepX * (idx + 0.5);
          const color = CHART_COLORS[idx % CHART_COLORS.length];
          const yLowW = yScale(g.lowerWhisker);
          const yHighW = yScale(g.upperWhisker);
          const yQ1 = yScale(g.q1);
          const yQ2 = yScale(g.q2);
          const yQ3 = yScale(g.q3);
          const yMean = yScale(g.mean);
          const boxTop = Math.min(yQ3, yQ1);
          const boxHeight = Math.max(2, Math.abs(yQ1 - yQ3));

          return (
            <g
              key={g.group}
              className="cursor-pointer"
              onMouseEnter={() => setHoveredGroup(g)}
              onMouseLeave={() => setHoveredGroup(null)}
              onClick={() => setHoveredGroup(g)}
            >
              {/* Whisker stems */}
              <line x1={cx} x2={cx} y1={yHighW} y2={yQ3} stroke={color} strokeWidth="1.6" />
              <line x1={cx} x2={cx} y1={yQ1} y2={yLowW} stroke={color} strokeWidth="1.6" />
              {/* Whisker caps */}
              <line x1={cx - boxW * 0.28} x2={cx + boxW * 0.28} y1={yHighW} y2={yHighW} stroke={color} strokeWidth="1.8" />
              <line x1={cx - boxW * 0.28} x2={cx + boxW * 0.28} y1={yLowW} y2={yLowW} stroke={color} strokeWidth="1.8" />

              {/* IQR box */}
              <rect
                x={cx - boxW / 2}
                y={boxTop}
                width={boxW}
                height={boxHeight}
                rx={4}
                fill={color}
                fillOpacity={0.22}
                stroke={color}
                strokeWidth="2"
              />

              {/* Median Q2 */}
              <line
                x1={cx - boxW / 2}
                x2={cx + boxW / 2}
                y1={yQ2}
                y2={yQ2}
                stroke={color}
                strokeWidth="2.8"
              />

              {/* Mean diamond */}
              <polygon
                points={`${cx},${yMean - 4} ${cx + 4},${yMean} ${cx},${yMean + 4} ${cx - 4},${yMean}`}
                fill="#171717"
                stroke="#FFFFFF"
                strokeWidth="1"
              />

              {/* Outliers */}
              {g.outliers.slice(0, 60).map((ov, oi) => {
                const jitter = ((oi % 5) - 2) * 2.4;
                return (
                  <circle
                    key={oi}
                    cx={cx + jitter}
                    cy={yScale(ov)}
                    r={3.2}
                    fill={color}
                    fillOpacity={0.75}
                    stroke="#FFFFFF"
                    strokeWidth="0.9"
                  >
                    <title>{`${g.group}: valor atípico ${ov.toLocaleString('es-CO')}`}</title>
                  </circle>
                );
              })}

              <text
                x={cx}
                y={height - 18}
                textAnchor="middle"
                fontSize="10.5"
                fill="currentColor"
                fillOpacity={0.78}
              >
                {g.group.length > 14 ? `${g.group.slice(0, 12)}…` : g.group}
              </text>
              <text
                x={cx}
                y={height - 5}
                textAnchor="middle"
                fontSize="9"
                fill="currentColor"
                fillOpacity={0.5}
                fontFamily="JetBrains Mono, monospace"
              >
                n={g.count} · atíp:{g.outliers.length}
              </text>
            </g>
          );
        })}
      </svg>

      {hoveredGroup && (
        <div className="mt-1 px-3 py-1.5 rounded-lg bg-white dark:bg-[#161922] border border-[#E4E4E7] dark:border-[#2C303F] text-[11px] font-mono tabular-nums flex flex-wrap items-center gap-x-3 gap-y-1 text-[#171717] dark:text-[#F4F4F6]">
          <span className="font-sans font-semibold text-[#A6192E] dark:text-[#E14D63]">
            {hoveredGroup.group === variableName ? variableName : hoveredGroup.group}
          </span>
          <span>Q1: {formatCompact(hoveredGroup.q1)}</span>
          <span>Mediana: {formatCompact(hoveredGroup.q2)}</span>
          <span>Q3: {formatCompact(hoveredGroup.q3)}</span>
          <span>Media: {formatCompact(hoveredGroup.mean)}</span>
          <span>IQR: {formatCompact(hoveredGroup.iqr)}</span>
          <span>Atípicos: {hoveredGroup.outliers.length}</span>
        </div>
      )}
    </div>
  );
}

export function EdaModule() {
  const { activeProject, updateActiveProject, updateTableInProject, setActiveModule, settings } = useNexus();
  const [activeTab, setActiveTab] = useState<'variables' | 'descriptive' | 'visuals' | 'kpis' | 'ai'>('descriptive');

  const [iqrMultiplier, setIqrMultiplier] = useState<number>(1.5);
  const [showDetailedStats, setShowDetailedStats] = useState<boolean>(false);
  const [explorerCol, setExplorerCol] = useState<string>('');

  const [histCol, setHistCol] = useState('');
  const [histBins, setHistBins] = useState<number>(12);
  const [boxCol, setBoxCol] = useState('');
  const [boxGroupCol, setBoxGroupCol] = useState('');
  const [catCol, setCatCol] = useState('');
  const [scatterX, setScatterX] = useState('');
  const [scatterY, setScatterY] = useState('');
  const [corrMethod, setCorrMethod] = useState<'pearson' | 'spearman'>('pearson');
  const [corrCustomCols, setCorrCustomCols] = useState<string[] | null>(null);
  const [crossA, setCrossA] = useState('');
  const [crossB, setCrossB] = useState('');
  const [tempCol, setTempCol] = useState('');
  const [tempValCol, setTempValCol] = useState('');
  const [expandedChart, setExpandedChart] = useState<{
    id: string;
    title: string;
    subtitle: string;
    caption: string;
  } | null>(null);

  const [kpiName, setKpiName] = useState('');
  const [kpiCol, setKpiCol] = useState('');
  const [kpiAgg, setKpiAgg] = useState<KpiDefinition['aggregation']>('mean');
  const [kpiUnit, setKpiUnit] = useState('$');

  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);

  const table = useMemo(() => {
    if (!activeProject || activeProject.tables.length === 0) return null;
    return activeProject.tables[0];
  }, [activeProject]);

  const numericCols = useMemo(
    () =>
      table
        ? table.columns.filter(
            (c) => c.type === 'numeric_continuous' || c.type === 'numeric_discrete' || c.type === 'binary'
          )
        : [],
    [table]
  );

  const corrCandidateCols = useMemo(
    () =>
      table
        ? table.columns.filter(
            (c) =>
              (c.type === 'numeric_continuous' || c.type === 'numeric_discrete' || c.type === 'binary') &&
              !c.numericIdWarning
          )
        : [],
    [table]
  );

  const catCols = useMemo(
    () =>
      table
        ? table.columns.filter(
            (c) => c.type === 'categorical_nominal' || c.type === 'categorical_ordinal' || c.type === 'binary'
          )
        : [],
    [table]
  );

  const temporalCols = useMemo(
    () => (table ? table.columns.filter((c) => c.type === 'temporal') : []),
    [table]
  );

  const numericStatsList = useMemo(() => {
    if (!table || !activeProject) return [];
    return numericCols
      .map((c) => computeNumericStats(table, c, activeProject.business.rules, iqrMultiplier))
      .filter((s): s is NonNullable<typeof s> => s !== null);
  }, [table, numericCols, activeProject, iqrMultiplier]);

  const activeExplorerCol =
    explorerCol && table?.columns.some((c) => c.name === explorerCol)
      ? explorerCol
      : numericCols[0]?.name || catCols[0]?.name || temporalCols[0]?.name || table?.columns[0]?.name || '';

  const explorerMeta = useMemo(
    () => table?.columns.find((c) => c.name === activeExplorerCol) || null,
    [table, activeExplorerCol]
  );

  const explorerNumericStat = useMemo(() => {
    if (!explorerMeta) return null;
    return numericStatsList.find((s) => s.column === explorerMeta.name) || null;
  }, [explorerMeta, numericStatsList]);

  const explorerCatStat = useMemo(() => {
    if (!table || !explorerMeta) return null;
    if (
      explorerMeta.type === 'categorical_nominal' ||
      explorerMeta.type === 'categorical_ordinal' ||
      explorerMeta.type === 'binary'
    ) {
      return computeCategoricalStats(table, explorerMeta);
    }
    return null;
  }, [table, explorerMeta]);

  const explorerTemporalSummary = useMemo(() => {
    if (!table || !explorerMeta || explorerMeta.type !== 'temporal') return null;
    return computeTemporalSummary(table, explorerMeta.name);
  }, [table, explorerMeta]);

  const activeHistCol = histCol && numericCols.some((c) => c.name === histCol) ? histCol : numericCols[0]?.name || '';
  const activeBoxCol = boxCol && numericCols.some((c) => c.name === boxCol) ? boxCol : numericCols[0]?.name || '';
  const activeBoxGroupCol = boxGroupCol && catCols.some((c) => c.name === boxGroupCol) ? boxGroupCol : '';
  const activeCatCol = catCol && catCols.some((c) => c.name === catCol) ? catCol : catCols[0]?.name || '';
  const activeScatterX =
    scatterX && numericCols.some((c) => c.name === scatterX) ? scatterX : corrCandidateCols[0]?.name || numericCols[0]?.name || '';
  const activeScatterY =
    scatterY && numericCols.some((c) => c.name === scatterY)
      ? scatterY
      : corrCandidateCols[1]?.name || numericCols[1]?.name || numericCols[0]?.name || '';

  const histogramData = useMemo(() => {
    if (!table || !activeHistCol) return [];
    return computeHistogram(extractNumericValues(table, activeHistCol), histBins);
  }, [table, activeHistCol, histBins]);

  const histStatSummary = useMemo(
    () => numericStatsList.find((s) => s.column === activeHistCol) || null,
    [numericStatsList, activeHistCol]
  );

  const boxplotGroups = useMemo(() => {
    if (!table || !activeBoxCol) return [];
    return computeBoxplotStats(table, activeBoxCol, activeBoxGroupCol || undefined, iqrMultiplier, 8);
  }, [table, activeBoxCol, activeBoxGroupCol, iqrMultiplier]);

  const catStats = useMemo(() => {
    if (!table || !activeCatCol) return null;
    const meta = table.columns.find((c) => c.name === activeCatCol);
    return meta ? computeCategoricalStats(table, meta) : null;
  }, [table, activeCatCol]);

  const scatterData = useMemo(() => {
    if (!table || !activeScatterX || !activeScatterY) return [];
    const dec = table.decimalSeparator || '.';
    const pts: Array<{ x: number; y: number }> = [];
    const step = Math.max(1, Math.floor(table.rows.length / 400));
    for (let i = 0; i < table.rows.length; i += step) {
      const vx = parseNumberSafe(table.rows[i][activeScatterX], dec);
      const vy = parseNumberSafe(table.rows[i][activeScatterY], dec);
      if (vx !== null && vy !== null) pts.push({ x: vx, y: vy });
    }
    return pts;
  }, [table, activeScatterX, activeScatterY]);

  const scatterPearson = useMemo(() => {
    if (!table || !activeScatterX || !activeScatterY) return null;
    const dec = table.decimalSeparator || '.';
    const xs: number[] = [];
    const ys: number[] = [];
    for (const r of table.rows) {
      const vx = parseNumberSafe(r[activeScatterX], dec);
      const vy = parseNumberSafe(r[activeScatterY], dec);
      if (vx !== null && vy !== null) {
        xs.push(vx);
        ys.push(vy);
      }
    }
    if (xs.length < 3) return null;
    return pearsonCorrelation(xs, ys);
  }, [table, activeScatterX, activeScatterY]);

  const activeCorrColNames = useMemo(() => {
    const validNames = corrCandidateCols.map((c) => c.name);
    if (corrCustomCols && corrCustomCols.length >= 2) {
      const filtered = corrCustomCols.filter((n) => validNames.includes(n));
      if (filtered.length >= 2) return filtered;
    }
    return validNames.slice(0, 8);
  }, [corrCandidateCols, corrCustomCols]);

  const corrData = useMemo(() => {
    if (!table || activeCorrColNames.length < 2) return null;
    return computeCorrelationMatrix(table, activeCorrColNames, corrMethod);
  }, [table, activeCorrColNames, corrMethod]);

  const corrInterpretation = useMemo(() => {
    if (!corrData) return null;
    return interpretCorrelationMatrixPlain(corrData.columns, corrData.matrix);
  }, [corrData]);

  const crossTabData = useMemo(() => {
    if (!table || catCols.length < 2) return null;
    const a = crossA && catCols.some((c) => c.name === crossA) ? crossA : catCols[0].name;
    const b = crossB && catCols.some((c) => c.name === crossB) ? crossB : catCols[1].name;
    return { a, b, ...computeCrossTab(table, a, b) };
  }, [table, catCols, crossA, crossB]);

  const temporalSeriesData = useMemo(() => {
    if (!table || temporalCols.length === 0) return [];
    const dc = tempCol && temporalCols.some((c) => c.name === tempCol) ? tempCol : temporalCols[0].name;
    const vc = tempValCol || undefined;
    return computeTemporalSeries(table, dc, vc, vc ? 'sum' : 'count');
  }, [table, temporalCols, tempCol, tempValCol]);

  if (!activeProject || !table) {
    return (
      <EmptyState
        icon={BarChart3}
        title="Sin base de datos activa"
        description="Carga una base de datos o genera datos sintéticos para ejecutar el Análisis Exploratorio (EDA)."
        actionLabel="Ir a Carga y comprensión de datos"
        onAction={() => setActiveModule('data')}
      />
    );
  }

  const compact = settings.mode === 'professional';
  const sectorName = activeProject.business.sector;

  const handleSelectCorrelationPair = (xCol: string, yCol: string) => {
    setScatterX(xCol);
    setScatterY(yCol);
    const el = document.getElementById('chart-eda-scatter');
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
  };

  const handleSuggestKpis = () => {
    const suggested = suggestSectorKpis(activeProject.business.sector, [table]);
    updateActiveProject((prev) => ({
      ...prev,
      kpis: suggested,
    }));
  };

  const handleAddCustomKpi = (e: React.FormEvent) => {
    e.preventDefault();
    if (!kpiName.trim() || !kpiCol) return;
    const spec = {
      name: kpiName.trim(),
      tableId: table.id,
      column: kpiCol,
      aggregation: kpiAgg,
      unit: kpiUnit,
      description: `${kpiAgg} de ${kpiCol} en ${table.name}`,
    };
    const res = computeKpiValue(table, spec);
    const kpi: KpiDefinition = { id: uid('kpi'), ...spec, ...res };
    updateActiveProject((prev) => ({ ...prev, kpis: [...prev.kpis, kpi] }));
    setKpiName('');
  };

  const handleInterpretEda = async () => {
    setAiLoading(true);
    setAiError(null);
    try {
      const topCorrs: Array<{ a: string; b: string; r: number }> = [];
      if (corrData) {
        for (let i = 0; i < corrData.columns.length; i++) {
          for (let j = i + 1; j < corrData.columns.length; j++) {
            const val = corrData.matrix[i][j];
            if (Math.abs(val) >= 0.25) {
              topCorrs.push({ a: corrData.columns[i], b: corrData.columns[j], r: val });
            }
          }
        }
      }
      const ruleAlerts = numericStatsList
        .filter((s) => s.ruleViolations > 0)
        .map((s) => ({ column: s.column, violations: s.ruleViolations, min: s.min, max: s.max }));

      const unitInfo = detectUnitOfAnalysis(table, activeProject.business);
      const res = await interpretEdaWithAi(
        activeProject.business,
        numericStatsList.map((s) => ({
          column: s.column,
          n: s.n,
          mean: Number(s.mean.toFixed(2)),
          median: Number(s.median.toFixed(2)),
          stdDev: Number(s.stdDev.toFixed(2)),
          min: s.min,
          max: s.max,
          skewness: s.skewness !== null ? Number(s.skewness.toFixed(2)) : null,
          outliersIQR: s.outliersIqrCount,
        })),
        topCorrs,
        ruleAlerts,
        settings.mode,
        table.unitOfAnalysis || unitInfo.unitOfAnalysis
      );

      updateActiveProject((prev) => ({
        ...prev,
        edaInterpretation: {
          ...res,
          generatedAt: new Date().toISOString(),
        },
      }));
      setActiveTab('ai');
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'Error al interpretar EDA con Gemini.');
    } finally {
      setAiLoading(false);
    }
  };

  const renderChartToolbar = (
    chartId: string,
    title: string,
    subtitle: string,
    helpKey: HelpConceptKey,
    caption: string,
    filename: string,
    extraControls?: React.ReactNode
  ) => (
    <div className="flex flex-col gap-3 mb-4">
      <div className="flex items-start justify-between gap-2 flex-wrap">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <h3 className="text-sm font-semibold text-[#171717] dark:text-[#F4F4F6]">{title}</h3>
            <HelpTooltip conceptKey={helpKey} sector={sectorName} />
          </div>
          <p className="text-[11px] text-[#71717A] dark:text-[#A1A1AA] mt-0.5">{subtitle}</p>
        </div>
        <div className="flex items-center gap-1.5 flex-wrap">
          {extraControls}
          <button
            type="button"
            onClick={() => exportSvgContainerAsPng(chartId, filename)}
            title="Descargar gráfico como imagen PNG"
            aria-label={`Descargar ${title} en PNG`}
            className="p-1.5 rounded-lg border border-[#E4E4E7] dark:border-[#2C303F] bg-[#FAF9F7] dark:bg-[#0B0C10] text-[#52525B] dark:text-[#A1A1AA] hover:text-[#171717] dark:hover:text-white transition-colors"
          >
            <Download className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setExpandedChart({ id: chartId, title, subtitle, caption })}
            title="Ampliar visualización"
            aria-label={`Ampliar ${title}`}
            className="p-1.5 rounded-lg border border-[#E4E4E7] dark:border-[#2C303F] bg-[#FAF9F7] dark:bg-[#0B0C10] text-[#52525B] dark:text-[#A1A1AA] hover:text-[#171717] dark:hover:text-white transition-colors"
          >
            <Maximize2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className={`${compact ? 'space-y-4' : 'space-y-6'} animate-settle`}>
      <SectionHeader
        kicker="Fase 2 · CRISP-DM"
        title="04. Análisis exploratorio de datos (EDA)"
        subtitle="Estadística descriptiva completa, diagnóstico por variable, diagramas de caja, matriz de correlación interactiva, KPIs e interpretación asistida."
        actions={
          <>
            <div className="px-3 py-1.5 text-xs font-mono rounded-lg border border-[#E4E4E7] dark:border-[#2C303F] bg-white dark:bg-[#13151C] text-[#52525B] dark:text-[#A1A1AA]">
              {table.name} · {table.rowCount.toLocaleString('es-CO')} filas · {table.columns.length} cols
            </div>
            <PrimaryButton onClick={handleInterpretEda} loading={aiLoading}>
              <Sparkles className="w-4 h-4" />
              Interpretar EDA con IA
            </PrimaryButton>
          </>
        }
      />

      <GuidedBanner
        title={`Lectura estadística rigurosa · Unidad: ${table.unitOfAnalysis || detectUnitOfAnalysis(table, activeProject.business).unitOfAnalysis}`}
        description={`${buildRowTraceability(activeProject, table).reconciliationSummary}. Inspecciona el rol de cada variable, compara media vs mediana para detectar sesgos, revisa atípicos sin borrarlos automáticamente y distingue correlaciones sustantivas de tautologías matemáticas.`}
      />

      {aiError && <StatusNotice variant="error" message={aiError} />}

      {/* Sub-navigation Tabs */}
      <div className="flex items-center gap-1 p-1 rounded-xl border border-[#E4E4E7] dark:border-[#242733] bg-[#FAF9F7] dark:bg-[#0D0F14] w-fit max-w-full overflow-x-auto">
        {[
          { id: 'descriptive' as const, label: 'Estadística descriptiva' },
          { id: 'variables' as const, label: 'Diccionario y tipos' },
          { id: 'visuals' as const, label: 'Visualizaciones y correlaciones' },
          { id: 'kpis' as const, label: 'Indicadores KPI' },
          { id: 'ai' as const, label: 'Hallazgos IA' },
        ].map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setActiveTab(tab.id)}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-lg transition-all whitespace-nowrap shrink-0 ${
              activeTab === tab.id
                ? 'bg-white dark:bg-[#1A1D27] text-[#171717] dark:text-[#F4F4F6] border border-[#E4E4E7] dark:border-[#2E3240]'
                : 'text-[#71717A] dark:text-[#A1A1AA] hover:text-[#171717] dark:hover:text-[#F4F4F6] border border-transparent'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* TAB 1: Variable Types & Dictionary */}
      {activeTab === 'variables' && (
        <div className="rounded-2xl border border-[#E4E4E7] dark:border-[#242733] bg-white dark:bg-[#13151C] p-6 space-y-4">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <div className="flex items-center gap-2">
              <h2 className="text-base font-semibold text-[#171717] dark:text-[#F4F4F6]">
                Diccionario y clasificación de variables
              </h2>
              <HelpTooltip conceptKey="variable_types" sector={sectorName} />
            </div>
            <span className="text-xs text-[#71717A] dark:text-[#A1A1AA]">
              Cualquier ajuste aquí se sincroniza con Preparación y Machine Learning.
            </span>
          </div>
          <div className="overflow-x-auto rounded-xl border border-[#E4E4E7] dark:border-[#242733]">
            <table className="w-full text-sm text-left">
              <thead className="bg-[#FAF9F7] dark:bg-[#0D0F14]">
                <tr className="border-b border-[#E4E4E7] dark:border-[#242733] text-[11px] font-medium text-[#71717A] dark:text-[#A1A1AA]">
                  <th className="py-2.5 px-3">Variable y significado</th>
                  <th className="py-2.5 px-3">Clasificación</th>
                  <th className="py-2.5 px-3">Utilidad analítica</th>
                  <th className="py-2.5 px-3 text-right">Únicos</th>
                  <th className="py-2.5 px-3 text-right">Faltantes</th>
                  <th className="py-2.5 px-3">Muestra / Alerta</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E4E4E7] dark:divide-[#242733]">
                {table.columns.map((c) => (
                  <tr key={c.name} className="hover:bg-[#FAF9F7] dark:hover:bg-[#181B24]/60 align-top">
                    <td className="py-2.5 px-3">
                      <div className="font-mono text-xs font-semibold text-[#171717] dark:text-[#F4F4F6]">{c.name}</div>
                      {c.description && (
                        <div className="text-[11px] text-[#71717A] dark:text-[#A1A1AA] mt-0.5 max-w-xs">{c.description}</div>
                      )}
                    </td>
                    <td className="py-2.5 px-3">
                      <select
                        value={c.type}
                        onChange={(e) => {
                          const updated = updateColumnType(table, c.name, e.target.value as VariableType);
                          updateTableInProject(updated);
                        }}
                        className={SELECT_CLS}
                      >
                        {VARIABLE_TYPES.map((vt) => (
                          <option key={vt.value} value={vt.value}>
                            {vt.label}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="py-2.5 px-3 text-xs text-[#52525B] dark:text-[#A1A1AA] max-w-[220px]">
                      {c.analyticalUtility || 'Definida por tipo estadístico'}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-xs">{c.uniqueCount}</td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-xs">
                      {c.missingCount} ({c.missingPct.toFixed(1)}%)
                    </td>
                    <td className="py-2.5 px-3 text-xs text-[#71717A] dark:text-[#A1A1AA]">
                      {c.numericIdWarning && (
                        <span className="text-amber-700 dark:text-amber-400 font-medium block">
                          Posible código/identificador numérico: excluido de correlaciones automáticas.
                        </span>
                      )}
                      <span className="font-mono">{c.sampleValues.slice(0, 3).join(', ')}</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 2: Expanded Descriptive Statistics */}
      {activeTab === 'descriptive' && (
        <div className="space-y-6">
          {/* Individual Variable Explorer + Plain Interpretation */}
          <div className="rounded-2xl border border-[#E4E4E7] dark:border-[#242733] bg-white dark:bg-[#13151C] p-6 space-y-4">
            <div className="flex items-center justify-between flex-wrap gap-3">
              <div>
                <h2 className="text-base font-semibold text-[#171717] dark:text-[#F4F4F6]">
                  Explorador individual de variable
                </h2>
                <p className="text-xs text-[#71717A] dark:text-[#A1A1AA]">
                  Selecciona cualquier variable para obtener sus métricas clave y una lectura directa en lenguaje cotidiano.
                </p>
              </div>
              <select
                value={activeExplorerCol}
                onChange={(e) => setExplorerCol(e.target.value)}
                className={`${SELECT_CLS} min-w-[210px] font-medium`}
              >
                {table.columns.map((c) => (
                  <option key={c.name} value={c.name}>
                    {c.name} ({c.type})
                  </option>
                ))}
              </select>
            </div>

            {explorerMeta && (
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                <div className="lg:col-span-2 rounded-xl border border-[#E4E4E7] dark:border-[#242733] bg-[#FAF9F7] dark:bg-[#0D0F14] p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div>
                      <span className="font-mono text-xs font-semibold text-[#171717] dark:text-[#F4F4F6]">
                        {explorerMeta.name}
                      </span>
                      {explorerMeta.description && (
                        <span className="ml-2 text-xs text-[#71717A] dark:text-[#A1A1AA]">
                          — {explorerMeta.description}
                        </span>
                      )}
                    </div>
                    <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-white dark:bg-[#181B24] border border-[#E4E4E7] dark:border-[#262934] text-[#52525B] dark:text-[#A1A1AA]">
                      Faltantes: {explorerMeta.missingCount} ({explorerMeta.missingPct.toFixed(1)}%)
                    </span>
                  </div>

                  {explorerNumericStat ? (
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs font-mono tabular-nums">
                      {[
                        { k: 'Válidos (N)', v: explorerNumericStat.n.toLocaleString('es-CO') },
                        { k: 'Media', v: formatCompact(explorerNumericStat.mean) },
                        { k: 'Mediana (Q2)', v: formatCompact(explorerNumericStat.median) },
                        { k: 'Moda', v: explorerNumericStat.mode !== null ? formatCompact(explorerNumericStat.mode) : 'N/A' },
                        { k: 'Mín / Máx', v: `${formatCompact(explorerNumericStat.min)} / ${formatCompact(explorerNumericStat.max)}` },
                        { k: 'Desv. Est.', v: formatCompact(explorerNumericStat.stdDev) },
                        { k: 'Q1 / Q3 (IQR)', v: `${formatCompact(explorerNumericStat.q1)}–${formatCompact(explorerNumericStat.q3)}` },
                        {
                          k: `Atípicos (${iqrMultiplier}×IQR)`,
                          v: `${explorerNumericStat.outliersIqrCount} (${explorerNumericStat.outliersIqrPct.toFixed(1)}%)`,
                        },
                      ].map((item) => (
                        <div
                          key={item.k}
                          className="rounded-lg bg-white dark:bg-[#141720] border border-[#E4E4E7] dark:border-[#242733] px-3 py-2"
                        >
                          <div className="font-sans text-[10px] text-[#71717A] dark:text-[#A1A1AA]">{item.k}</div>
                          <div className="font-semibold text-[#171717] dark:text-[#F4F4F6] mt-0.5">{item.v}</div>
                        </div>
                      ))}
                    </div>
                  ) : explorerCatStat ? (
                    <div className="space-y-3">
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs font-mono tabular-nums">
                        <div className="rounded-lg bg-white dark:bg-[#141720] border border-[#E4E4E7] dark:border-[#242733] px-3 py-2">
                          <div className="font-sans text-[10px] text-[#71717A]">Válidos (N)</div>
                          <div className="font-semibold mt-0.5">{explorerCatStat.n.toLocaleString('es-CO')}</div>
                        </div>
                        <div className="rounded-lg bg-white dark:bg-[#141720] border border-[#E4E4E7] dark:border-[#242733] px-3 py-2">
                          <div className="font-sans text-[10px] text-[#71717A]">Categorías únicas</div>
                          <div className="font-semibold mt-0.5">{explorerCatStat.uniqueCount}</div>
                        </div>
                        <div className="rounded-lg bg-white dark:bg-[#141720] border border-[#E4E4E7] dark:border-[#242733] px-3 py-2 col-span-2">
                          <div className="font-sans text-[10px] text-[#71717A]">Más frecuente (Moda)</div>
                          <div className="font-sans font-semibold mt-0.5 truncate">
                            {explorerCatStat.mode || 'N/A'} (
                            {explorerCatStat.frequencies[0] ? `${explorerCatStat.frequencies[0].pct.toFixed(1)}%` : '0%'})
                          </div>
                        </div>
                      </div>
                      {explorerCatStat.leastFrequent.length > 0 && explorerCatStat.uniqueCount > 1 && (
                        <div className="text-[11px] text-[#52525B] dark:text-[#A1A1AA]">
                          <span className="font-semibold text-[#171717] dark:text-[#F4F4F6]">Menos frecuentes: </span>
                          {explorerCatStat.leastFrequent
                            .slice(0, 3)
                            .map((f) => `${f.value} (${f.count}, ${f.pct.toFixed(1)}%)`)
                            .join(' · ')}
                        </div>
                      )}
                    </div>
                  ) : explorerTemporalSummary ? (
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs font-mono tabular-nums">
                      <div className="rounded-lg bg-white dark:bg-[#141720] border border-[#E4E4E7] dark:border-[#242733] px-3 py-2">
                        <div className="font-sans text-[10px] text-[#71717A]">Fecha inicial</div>
                        <div className="font-semibold mt-0.5">{explorerTemporalSummary.startDate}</div>
                      </div>
                      <div className="rounded-lg bg-white dark:bg-[#141720] border border-[#E4E4E7] dark:border-[#242733] px-3 py-2">
                        <div className="font-sans text-[10px] text-[#71717A]">Fecha final</div>
                        <div className="font-semibold mt-0.5">{explorerTemporalSummary.endDate}</div>
                      </div>
                      <div className="rounded-lg bg-white dark:bg-[#141720] border border-[#E4E4E7] dark:border-[#242733] px-3 py-2">
                        <div className="font-sans text-[10px] text-[#71717A]">Amplitud</div>
                        <div className="font-sans font-semibold mt-0.5">{explorerTemporalSummary.spanLabel}</div>
                      </div>
                      <div className="rounded-lg bg-white dark:bg-[#141720] border border-[#E4E4E7] dark:border-[#242733] px-3 py-2">
                        <div className="font-sans text-[10px] text-[#71717A]">Tendencia</div>
                        <div className="font-sans font-semibold capitalize mt-0.5">
                          {explorerTemporalSummary.trendDirection}
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="text-xs text-[#71717A] dark:text-[#A1A1AA]">
                      Variable de tipo <span className="font-mono">{explorerMeta.type}</span> con{' '}
                      {explorerMeta.uniqueCount} valores únicos. Ejemplos:{' '}
                      <span className="font-mono">{explorerMeta.sampleValues.slice(0, 4).join(', ')}</span>.
                    </div>
                  )}
                </div>

                <div className="rounded-xl border border-[#E4E4E7] dark:border-[#242733] bg-[#FAF9F7] dark:bg-[#0D0F14] p-4 space-y-2">
                  <div className="text-xs font-semibold text-[#A6192E] dark:text-[#E14D63]">
                    ¿Qué significan estos números?
                  </div>
                  <ul className="space-y-2 text-xs text-[#52525B] dark:text-[#D4D4D8] leading-relaxed">
                    {(explorerNumericStat
                      ? interpretNumericStatsPlain(explorerNumericStat)
                      : explorerCatStat
                        ? interpretCategoricalStatsPlain(explorerCatStat)
                        : explorerTemporalSummary
                          ? interpretTemporalSummaryPlain(explorerTemporalSummary)
                          : [
                              `Columna clasificada como ${explorerMeta.type}. Si aporta valor cuantitativo o categórico, puedes ajustar su tipo en "Diccionario y tipos".`,
                            ]
                    ).map((line, i) => (
                      <li key={i} className="flex items-start gap-2">
                        <span className="w-1.5 h-1.5 rounded-full bg-[#A6192E] dark:bg-[#E14D63] mt-1.5 shrink-0" />
                        <span>{line}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            )}
          </div>

          {/* Numeric Summary & Detailed Table */}
          <div className="rounded-2xl border border-[#E4E4E7] dark:border-[#242733] bg-white dark:bg-[#13151C] p-6 space-y-4">
            <div className="flex items-center justify-between flex-wrap gap-3">
              <div>
                <h2 className="text-base font-semibold text-[#171717] dark:text-[#F4F4F6]">
                  Estadística descriptiva — Variables numéricas
                </h2>
                <p className="text-xs text-[#71717A] dark:text-[#A1A1AA]">
                  Pasa el cursor o toca los iconos <span className="font-mono">?</span> para entender cada indicador.
                </p>
              </div>
              <div className="flex items-center gap-2 flex-wrap">
                <label className="inline-flex items-center gap-1.5 text-xs text-[#52525B] dark:text-[#A1A1AA]">
                  <span>Criterio atípicos:</span>
                  <HelpTooltip conceptKey="outliers" sector={sectorName} />
                  <select
                    value={iqrMultiplier}
                    onChange={(e) => setIqrMultiplier(Number(e.target.value))}
                    className={SELECT_CLS}
                  >
                    <option value={1.5}>1.5×IQR (Estándar Tukey)</option>
                    <option value={2.0}>2.0×IQR (Moderado)</option>
                    <option value={3.0}>3.0×IQR (Extremo)</option>
                  </select>
                </label>
                <PrimaryButton
                  variant="secondary"
                  onClick={() => setShowDetailedStats((v) => !v)}
                  className="text-xs py-1.5 px-3"
                >
                  <SlidersHorizontal className="w-3.5 h-3.5" />
                  {showDetailedStats ? 'Vista resumida' : 'Ver estadísticas detalladas'}
                </PrimaryButton>
              </div>
            </div>

            {numericStatsList.length === 0 ? (
              <p className="text-sm text-[#71717A]">No hay variables numéricas clasificadas en esta base.</p>
            ) : (
              <div className="overflow-x-auto rounded-xl border border-[#E4E4E7] dark:border-[#242733]">
                <table className="w-full text-xs text-right whitespace-nowrap">
                  <thead className="bg-[#FAF9F7] dark:bg-[#0D0F14]">
                    <tr className="border-b border-[#E4E4E7] dark:border-[#242733] text-[11px] font-medium text-[#71717A] dark:text-[#A1A1AA]">
                      <th className="py-2.5 px-3 text-left sticky left-0 bg-[#FAF9F7] dark:bg-[#0D0F14]">Variable</th>
                      <th className="py-2.5 px-2">N (Falt.)</th>
                      <th className="py-2.5 px-2">
                        <span className="inline-flex items-center gap-1">
                          Media <HelpTooltip conceptKey="mean_median" sector={sectorName} />
                        </span>
                      </th>
                      <th className="py-2.5 px-2">Mediana (Q2)</th>
                      {showDetailedStats && <th className="py-2.5 px-2">Moda</th>}
                      <th className="py-2.5 px-2">
                        <span className="inline-flex items-center gap-1">
                          Desv. Est. <HelpTooltip conceptKey="std_dev" sector={sectorName} />
                        </span>
                      </th>
                      {showDetailedStats && (
                        <th className="py-2.5 px-2">
                          <span className="inline-flex items-center gap-1">
                            Varianza <HelpTooltip conceptKey="variance" sector={sectorName} />
                          </span>
                        </th>
                      )}
                      <th className="py-2.5 px-2">
                        <span className="inline-flex items-center gap-1">
                          CV% <HelpTooltip conceptKey="cv" sector={sectorName} />
                        </span>
                      </th>
                      <th className="py-2.5 px-2">Mín</th>
                      {showDetailedStats && <th className="py-2.5 px-2">P5</th>}
                      {showDetailedStats && <th className="py-2.5 px-2">P10</th>}
                      <th className="py-2.5 px-2">
                        <span className="inline-flex items-center gap-1">
                          Q1 <HelpTooltip conceptKey="quartiles_iqr" sector={sectorName} />
                        </span>
                      </th>
                      <th className="py-2.5 px-2">Q3</th>
                      {showDetailedStats && <th className="py-2.5 px-2">P90</th>}
                      {showDetailedStats && <th className="py-2.5 px-2">P95</th>}
                      <th className="py-2.5 px-2">Máx</th>
                      {showDetailedStats && <th className="py-2.5 px-2">Rango</th>}
                      <th className="py-2.5 px-2">IQR</th>
                      {showDetailedStats && (
                        <th className="py-2.5 px-2">
                          <span className="inline-flex items-center gap-1">
                            Asim. / Curt. <HelpTooltip conceptKey="skewness_kurtosis" sector={sectorName} />
                          </span>
                        </th>
                      )}
                      <th className="py-2.5 px-3">Atíp. ({iqrMultiplier}×IQR)</th>
                      {showDetailedStats && <th className="py-2.5 px-3">Atíp. Z&gt;3</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E4E4E7] dark:divide-[#242733] font-mono tabular-nums">
                    {numericStatsList.map((s) => (
                      <tr key={s.column} className="hover:bg-[#FAF9F7] dark:hover:bg-[#181B24]/60">
                        <td className="py-2.5 px-3 text-left font-semibold text-[#171717] dark:text-[#F4F4F6] sticky left-0 bg-white dark:bg-[#13151C]">
                          <button
                            type="button"
                            onClick={() => setExplorerCol(s.column)}
                            className="hover:text-[#A6192E] dark:hover:text-[#E14D63] text-left"
                            title="Explorar esta variable arriba"
                          >
                            {s.column}
                          </button>
                          {s.ruleViolations > 0 && (
                            <span className="block font-sans text-[10px] text-red-600 dark:text-red-400">
                              {s.ruleViolations} violaciones de regla
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 px-2">
                          {s.n}{' '}
                          <span className="text-[10px] text-[#71717A]">
                            ({s.missing > 0 ? `${s.missingPct.toFixed(1)}%` : '0%'})
                          </span>
                        </td>
                        <td className="py-2.5 px-2">{s.mean.toFixed(2)}</td>
                        <td className="py-2.5 px-2">{s.median.toFixed(2)}</td>
                        {showDetailedStats && (
                          <td className="py-2.5 px-2">{s.mode !== null ? s.mode.toFixed(2) : '-'}</td>
                        )}
                        <td className="py-2.5 px-2">{s.stdDev.toFixed(2)}</td>
                        {showDetailedStats && <td className="py-2.5 px-2">{formatCompact(s.variance)}</td>}
                        <td
                          className="py-2.5 px-2"
                          title={
                            s.cvMeaningful
                              ? 'Coeficiente de variación'
                              : 'CV no aplica para variables binarias o con valores negativos/media cero'
                          }
                        >
                          {s.cv !== null ? `${s.cv.toFixed(1)}%` : 'N/A'}
                        </td>
                        <td className="py-2.5 px-2">{s.min.toFixed(2)}</td>
                        {showDetailedStats && <td className="py-2.5 px-2">{s.p5.toFixed(2)}</td>}
                        {showDetailedStats && <td className="py-2.5 px-2">{s.p10.toFixed(2)}</td>}
                        <td className="py-2.5 px-2">{s.q1.toFixed(2)}</td>
                        <td className="py-2.5 px-2">{s.q3.toFixed(2)}</td>
                        {showDetailedStats && <td className="py-2.5 px-2">{s.p90.toFixed(2)}</td>}
                        {showDetailedStats && <td className="py-2.5 px-2">{s.p95.toFixed(2)}</td>}
                        <td className="py-2.5 px-2">{s.max.toFixed(2)}</td>
                        {showDetailedStats && <td className="py-2.5 px-2">{s.range.toFixed(2)}</td>}
                        <td className="py-2.5 px-2">{s.iqr.toFixed(2)}</td>
                        {showDetailedStats && (
                          <td className="py-2.5 px-2">
                            {s.skewness !== null ? s.skewness.toFixed(2) : '-'} /{' '}
                            {s.kurtosis !== null ? s.kurtosis.toFixed(2) : '-'}
                          </td>
                        )}
                        <td className="py-2.5 px-3 font-semibold text-[#A6192E] dark:text-[#E14D63]">
                          {s.outliersIqrCount}{' '}
                          <span className="text-[10px] font-normal text-[#71717A]">
                            ({s.outliersIqrPct.toFixed(1)}%)
                          </span>
                        </td>
                        {showDetailedStats && <td className="py-2.5 px-3">{s.outliersZCount}</td>}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Categorical Frequencies */}
          {catCols.length > 0 && (
            <div className="rounded-2xl border border-[#E4E4E7] dark:border-[#242733] bg-white dark:bg-[#13151C] p-6 space-y-4">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div>
                  <h2 className="text-base font-semibold text-[#171717] dark:text-[#F4F4F6]">Frecuencias categóricas</h2>
                  {catStats && (
                    <p className="text-xs text-[#71717A] dark:text-[#A1A1AA]">
                      {catStats.uniqueCount} categorías únicas · Moda: <span className="font-semibold">{catStats.mode || 'N/A'}</span>
                      {catStats.leastFrequent[0] && catStats.uniqueCount > 1 && (
                        <> · Menor frecuencia: {catStats.leastFrequent[0].value} ({catStats.leastFrequent[0].pct.toFixed(1)}%)</>
                      )}
                    </p>
                  )}
                </div>
                <select value={activeCatCol} onChange={(e) => setCatCol(e.target.value)} className={SELECT_CLS}>
                  {catCols.map((c) => (
                    <option key={c.name} value={c.name}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
              {catStats && (
                <div className="overflow-x-auto rounded-xl border border-[#E4E4E7] dark:border-[#242733]">
                  <table className="w-full text-xs text-left">
                    <thead className="bg-[#FAF9F7] dark:bg-[#0D0F14]">
                      <tr className="border-b border-[#E4E4E7] dark:border-[#242733] text-[11px] font-medium text-[#71717A] dark:text-[#A1A1AA]">
                        <th className="py-2.5 px-3">Categoría</th>
                        <th className="py-2.5 px-3 text-right">Frecuencia absoluta</th>
                        <th className="py-2.5 px-3 text-right">Frecuencia relativa</th>
                        <th className="py-2.5 px-3 text-right">Porcentaje</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E4E4E7] dark:divide-[#242733] font-mono tabular-nums">
                      {catStats.frequencies.slice(0, 12).map((f) => (
                        <tr key={f.value} className="hover:bg-[#FAF9F7] dark:hover:bg-[#181B24]/60">
                          <td className="py-2 px-3 font-sans font-medium text-[#171717] dark:text-[#F4F4F6]">{f.value}</td>
                          <td className="py-2 px-3 text-right">{f.count}</td>
                          <td className="py-2 px-3 text-right">{f.relative.toFixed(4)}</td>
                          <td className="py-2 px-3 text-right">{f.pct.toFixed(2)}%</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* TAB 3: Visualizations & Correlations */}
      {activeTab === 'visuals' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Histogram */}
            <div id="chart-eda-hist" className="rounded-2xl border border-[#E4E4E7] dark:border-[#242733] bg-white dark:bg-[#13151C] p-6 flex flex-col">
              {renderChartToolbar(
                'chart-eda-hist',
                `Distribución de ${activeHistCol || 'variable'}`,
                'Histograma de frecuencias con número de intervalos configurable.',
                'histogram',
                histStatSummary
                  ? `Media ${formatCompact(histStatSummary.mean)} vs mediana ${formatCompact(histStatSummary.median)} (${histBins} intervalos).`
                  : 'Distribución observada por rangos.',
                `histograma_${activeHistCol || 'variable'}`,
                <>
                  <select value={activeHistCol} onChange={(e) => setHistCol(e.target.value)} className={SELECT_CLS}>
                    {numericCols.map((c) => (
                      <option key={c.name} value={c.name}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                  <select
                    value={histBins}
                    onChange={(e) => setHistBins(Number(e.target.value))}
                    className={SELECT_CLS}
                    aria-label="Número de intervalos del histograma"
                  >
                    {[6, 8, 10, 12, 16, 20].map((b) => (
                      <option key={b} value={b}>
                        {b} bins
                      </option>
                    ))}
                  </select>
                </>
              )}
              <div className="h-64 rounded-xl bg-[#FAF9F7] dark:bg-[#0D0F14] border border-[#E4E4E7] dark:border-[#242733] p-3">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={histogramData}>
                    <CartesianGrid strokeDasharray="3 3" strokeOpacity={0.15} />
                    <XAxis dataKey="label" tick={{ fontSize: 10 }} interval={Math.max(0, Math.floor(histogramData.length / 6) - 1)} />
                    <YAxis tick={{ fontSize: 11 }} />
                    <Tooltip />
                    <Bar dataKey="count" name="Frecuencia" fill="#A6192E" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
              {histStatSummary && (
                <p className="mt-3 text-[11px] text-[#71717A] dark:text-[#A1A1AA]">
                  Centro: media {formatCompact(histStatSummary.mean)} / mediana {formatCompact(histStatSummary.median)} ·{' '}
                  {histStatSummary.skewness !== null && Math.abs(histStatSummary.skewness) > 1
                    ? `Asimetría ${histStatSummary.skewness > 0 ? 'positiva (cola derecha)' : 'negativa (cola izquierda)'}.`
                    : 'Concentración central relativamente equilibrada.'}
                </p>
              )}
            </div>

            {/* Interactive Boxplot */}
            <div id="chart-eda-boxplot" className="rounded-2xl border border-[#E4E4E7] dark:border-[#242733] bg-white dark:bg-[#13151C] p-6 flex flex-col">
              {renderChartToolbar(
                'chart-eda-boxplot',
                `Dispersión y atípicos: ${activeBoxCol || 'variable'}`,
                'Diagrama de caja y bigotes (Q1, Mediana, Q3, Media y puntos atípicos).',
                'boxplot',
                `Regla ${iqrMultiplier}×IQR. Los atípicos se muestran para diagnóstico y nunca se eliminan automáticamente.`,
                `boxplot_${activeBoxCol || 'variable'}`,
                <>
                  <select value={activeBoxCol} onChange={(e) => setBoxCol(e.target.value)} className={SELECT_CLS}>
                    {numericCols.map((c) => (
                      <option key={c.name} value={c.name}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                  {catCols.length > 0 && (
                    <select value={activeBoxGroupCol} onChange={(e) => setBoxGroupCol(e.target.value)} className={SELECT_CLS}>
                      <option value="">Global (sin agrupar)</option>
                      {catCols.map((c) => (
                        <option key={c.name} value={c.name}>
                          Por: {c.name}
                        </option>
                      ))}
                    </select>
                  )}
                  <select
                    value={iqrMultiplier}
                    onChange={(e) => setIqrMultiplier(Number(e.target.value))}
                    className={SELECT_CLS}
                  >
                    <option value={1.5}>1.5×IQR</option>
                    <option value={2.0}>2.0×IQR</option>
                    <option value={3.0}>3.0×IQR</option>
                  </select>
                </>
              )}
              <div className="min-h-[256px] rounded-xl bg-[#FAF9F7] dark:bg-[#0D0F14] border border-[#E4E4E7] dark:border-[#242733] p-3 text-[#171717] dark:text-[#F4F4F6]">
                <BoxplotSvgChart groups={boxplotGroups} variableName={activeBoxCol} />
              </div>
              <p className="mt-3 text-[11px] text-[#71717A] dark:text-[#A1A1AA]">
                La caja cubre el 50% central (Q1–Q3), la línea gruesa marca la mediana y el rombo la media. Los puntos atípicos nunca se eliminan automáticamente.
              </p>
            </div>

            {/* Categorical Bar Chart */}
            <div id="chart-eda-cat" className="rounded-2xl border border-[#E4E4E7] dark:border-[#242733] bg-white dark:bg-[#13151C] p-6 flex flex-col">
              {renderChartToolbar(
                'chart-eda-cat',
                `Participación por ${activeCatCol || 'categoría'}`,
                'Distribución de frecuencias absolutas en categorías principales.',
                'variable_types',
                catStats?.frequencies[0]
                  ? `Predomina "${catStats.frequencies[0].value}" (${catStats.frequencies[0].pct.toFixed(1)}%).`
                  : 'Sin categorías disponibles.',
                `frecuencias_${activeCatCol || 'categoria'}`,
                <select value={activeCatCol} onChange={(e) => setCatCol(e.target.value)} className={SELECT_CLS}>
                  {catCols.map((c) => (
                    <option key={c.name} value={c.name}>
                      {c.name}
                    </option>
                  ))}
                </select>
              )}
              <div className="h-64 rounded-xl bg-[#FAF9F7] dark:bg-[#0D0F14] border border-[#E4E4E7] dark:border-[#242733] p-3">
                {catStats ? (
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={catStats.frequencies.slice(0, 10)}>
                      <CartesianGrid strokeDasharray="3 3" strokeOpacity={0.15} />
                      <XAxis dataKey="value" tick={{ fontSize: 10 }} />
                      <YAxis tick={{ fontSize: 11 }} />
                      <Tooltip />
                      <Bar dataKey="count" name="Conteo" fill="#0F766E" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                ) : (
                  <div className="h-full flex items-center justify-center text-xs text-[#71717A]">
                    Sin variables categóricas disponibles.
                  </div>
                )}
              </div>
              {catStats?.frequencies[0] && (
                <p className="mt-3 text-[11px] text-[#71717A] dark:text-[#A1A1AA]">
                  Mayor concentración en "{catStats.frequencies[0].value}" ({catStats.frequencies[0].pct.toFixed(1)}%)
                  {catStats.leastFrequent[0] && catStats.uniqueCount > 1
                    ? ` · menor presencia en "${catStats.leastFrequent[0].value}" (${catStats.leastFrequent[0].pct.toFixed(1)}%).`
                    : '.'}
                </p>
              )}
            </div>

            {/* Scatter Plot */}
            <div id="chart-eda-scatter" className="rounded-2xl border border-[#E4E4E7] dark:border-[#242733] bg-white dark:bg-[#13151C] p-6 flex flex-col">
              {renderChartToolbar(
                'chart-eda-scatter',
                `Relación entre ${activeScatterX || 'X'} y ${activeScatterY || 'Y'}`,
                'Haz clic en cualquier celda de la matriz de correlación inferior para actualizar este gráfico.',
                'correlation',
                scatterPearson !== null
                  ? `Pearson r = ${scatterPearson.toFixed(3)} sobre pares válidos.`
                  : 'Selecciona dos variables numéricas para inspeccionar su nube de puntos.',
                `dispersion_${activeScatterX}_${activeScatterY}`,
                <div className="flex items-center gap-1.5">
                  <select value={activeScatterX} onChange={(e) => setScatterX(e.target.value)} className={SELECT_CLS}>
                    {numericCols.map((c) => (
                      <option key={c.name} value={c.name}>
                        X: {c.name}
                      </option>
                    ))}
                  </select>
                  <select value={activeScatterY} onChange={(e) => setScatterY(e.target.value)} className={SELECT_CLS}>
                    {numericCols.map((c) => (
                      <option key={c.name} value={c.name}>
                        Y: {c.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}
              <div className="h-64 rounded-xl bg-[#FAF9F7] dark:bg-[#0D0F14] border border-[#E4E4E7] dark:border-[#242733] p-3">
                <ResponsiveContainer width="100%" height="100%">
                  <ScatterChart>
                    <CartesianGrid strokeDasharray="3 3" strokeOpacity={0.15} />
                    <XAxis type="number" dataKey="x" name={activeScatterX} tick={{ fontSize: 10 }} />
                    <YAxis type="number" dataKey="y" name={activeScatterY} tick={{ fontSize: 10 }} />
                    <Tooltip cursor={{ strokeDasharray: '3 3' }} />
                    <Scatter data={scatterData} fill="#1D4ED8" fillOpacity={0.65} />
                  </ScatterChart>
                </ResponsiveContainer>
              </div>
              <p className="mt-3 text-[11px] text-[#71717A] dark:text-[#A1A1AA]">
                {scatterPearson !== null
                  ? `Correlación lineal observada r = ${scatterPearson.toFixed(3)} (${Math.abs(scatterPearson) >= 0.6 ? 'fuerte' : Math.abs(scatterPearson) >= 0.3 ? 'moderada' : 'débil'}). Recuerda que asociación no implica causalidad.`
                  : 'Muestra hasta 400 puntos muestreados uniformemente para fluidez visual.'}
              </p>
            </div>
          </div>

          {/* Interactive Correlation Matrix Heatmap */}
          {corrData && (
            <div className="rounded-2xl border border-[#E4E4E7] dark:border-[#242733] bg-white dark:bg-[#13151C] p-6 space-y-4">
              <div className="flex items-center justify-between flex-wrap gap-3">
                <div>
                  <div className="flex items-center gap-1.5">
                    <h3 className="text-sm font-semibold text-[#171717] dark:text-[#F4F4F6]">
                      Matriz de correlación ({corrMethod === 'pearson' ? 'Pearson r' : 'Spearman ρ'})
                    </h3>
                    <HelpTooltip conceptKey="correlation" sector={sectorName} />
                  </div>
                  <p className="text-xs text-[#71717A] dark:text-[#A1A1AA] mt-0.5 flex items-center gap-1.5">
                    <MousePointerClick className="w-3.5 h-3.5 text-[#A6192E] dark:text-[#E14D63]" />
                    Haz clic en cualquier celda fuera de la diagonal para abrir su gráfico de dispersión (excluye IDs automáticamente).
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <div className="hidden sm:flex items-center gap-1.5 text-[10px] font-mono text-[#71717A] mr-2">
                    <span className="inline-block w-3 h-3 rounded bg-[#1D4ED8]/60" /> -1
                    <span className="inline-block w-3 h-3 rounded bg-[#E4E4E7] dark:bg-[#2C303F]" /> 0
                    <span className="inline-block w-3 h-3 rounded bg-[#A6192E]/60" /> +1
                  </div>
                  <div className="flex gap-1 p-0.5 rounded-lg border border-[#E4E4E7] dark:border-[#242733] bg-[#FAF9F7] dark:bg-[#0D0F14]">
                    {(['pearson', 'spearman'] as const).map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => setCorrMethod(m)}
                        className={`px-3 py-1 text-xs rounded-md capitalize transition-colors ${
                          corrMethod === m
                            ? 'bg-white dark:bg-[#1A1D27] font-medium text-[#171717] dark:text-[#F4F4F6]'
                            : 'text-[#71717A]'
                        }`}
                      >
                        {m}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {corrCandidateCols.length > 8 && (
                <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                  <span className="text-[#71717A] mr-1">Variables en matriz (máx 10):</span>
                  {corrCandidateCols.map((c) => {
                    const selected = activeCorrColNames.includes(c.name);
                    return (
                      <button
                        key={c.name}
                        type="button"
                        onClick={() => {
                          const curr = new Set(activeCorrColNames);
                          if (selected && curr.size > 2) curr.delete(c.name);
                          else if (!selected && curr.size < 10) curr.add(c.name);
                          setCorrCustomCols(Array.from(curr));
                        }}
                        className={`px-2 py-0.5 rounded-md font-mono border transition-colors ${
                          selected
                            ? 'border-[#A6192E] bg-[#A6192E]/10 text-[#A6192E] dark:text-[#E14D63]'
                            : 'border-[#E4E4E7] dark:border-[#242733] text-[#71717A]'
                        }`}
                      >
                        {c.name}
                      </button>
                    );
                  })}
                </div>
              )}

              <div className="overflow-x-auto rounded-xl border border-[#E4E4E7] dark:border-[#242733]">
                <table className="w-full text-xs text-center font-mono tabular-nums">
                  <thead className="bg-[#FAF9F7] dark:bg-[#0D0F14]">
                    <tr>
                      <th className="p-2.5 text-left"></th>
                      {corrData.columns.map((c) => (
                        <th key={c} className="p-2.5 font-medium truncate max-w-[110px] text-[#52525B] dark:text-[#A1A1AA]">
                          {c}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {corrData.columns.map((rowCol, i) => (
                      <tr key={rowCol}>
                        <td className="p-2.5 text-left font-semibold truncate max-w-[130px] bg-[#FAF9F7] dark:bg-[#0D0F14]">
                          {rowCol}
                        </td>
                        {corrData.matrix[i].map((val, j) => {
                          const abs = Math.abs(val);
                          const isSelectedPair =
                            i !== j &&
                            ((rowCol === activeScatterX && corrData.columns[j] === activeScatterY) ||
                              (rowCol === activeScatterY && corrData.columns[j] === activeScatterX));
                          const bg =
                            i === j
                              ? 'bg-[#E4E4E7]/50 dark:bg-[#242733]'
                              : val > 0
                                ? `rgba(166, 25, 46, ${(0.06 + abs * 0.52).toFixed(2)})`
                                : `rgba(29, 78, 216, ${(0.06 + abs * 0.52).toFixed(2)})`;
                          return (
                            <td
                              key={j}
                              onClick={() => i !== j && handleSelectCorrelationPair(rowCol, corrData.columns[j])}
                              title={
                                i !== j
                                  ? `Clic para graficar dispersión: ${rowCol} vs ${corrData.columns[j]} (${val.toFixed(3)})`
                                  : undefined
                              }
                              className={`p-2.5 border border-[#E4E4E7]/50 dark:border-[#242733] transition-all ${
                                i !== j ? 'cursor-pointer hover:ring-2 hover:ring-[#A6192E]/70' : ''
                              } ${isSelectedPair ? 'ring-2 ring-[#171717] dark:ring-white font-bold' : ''}`}
                              style={i !== j ? { backgroundColor: bg } : undefined}
                            >
                              {val.toFixed(2)}
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {corrInterpretation && (
                <div className="rounded-xl border border-[#E4E4E7] dark:border-[#242733] bg-[#FAF9F7] dark:bg-[#0D0F14] p-4 space-y-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[11px] font-semibold text-[#171717] dark:text-[#F4F4F6]">
                      Asociaciones sustantivas:
                    </span>
                    {corrInterpretation.topPositive.slice(0, 3).map((p) => (
                      <button
                        key={`pos-${p.a}-${p.b}`}
                        type="button"
                        onClick={() => handleSelectCorrelationPair(p.a, p.b)}
                        className="px-2.5 py-1 rounded-lg text-[11px] font-mono border border-[#A6192E]/30 bg-[#A6192E]/10 text-[#A6192E] dark:text-[#E14D63] hover:bg-[#A6192E]/20"
                      >
                        + {p.a} ↔ {p.b}: {p.r.toFixed(2)}
                      </button>
                    ))}
                    {corrInterpretation.topNegative.slice(0, 3).map((p) => (
                      <button
                        key={`neg-${p.a}-${p.b}`}
                        type="button"
                        onClick={() => handleSelectCorrelationPair(p.a, p.b)}
                        className="px-2.5 py-1 rounded-lg text-[11px] font-mono border border-blue-500/30 bg-blue-500/10 text-blue-700 dark:text-blue-300 hover:bg-blue-500/20"
                      >
                        − {p.a} ↔ {p.b}: {p.r.toFixed(2)}
                      </button>
                    ))}
                    {corrInterpretation.topPositive.length === 0 && corrInterpretation.topNegative.length === 0 && (
                      <span className="text-[11px] text-[#71717A]">
                        Sin correlaciones sustantivas fuertes entre variables independientes.
                      </span>
                    )}
                  </div>

                  {corrInterpretation.tautologyPairs.length > 0 && (
                    <div className="rounded-lg border border-amber-300/70 dark:border-amber-700/50 bg-amber-50/70 dark:bg-amber-950/20 p-2.5 space-y-1 text-[11px]">
                      <div className="font-semibold text-amber-900 dark:text-amber-300">
                        Tautologías matemáticas / escalas derivadas detectadas ({corrInterpretation.tautologyPairs.length}) — no son hallazgos independientes:
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {corrInterpretation.tautologyPairs.slice(0, 4).map((tp) => (
                          <span
                            key={`taut-${tp.a}-${tp.b}`}
                            title={tp.businessNote}
                            className="px-2 py-0.5 rounded font-mono bg-white/80 dark:bg-[#13151C] border border-amber-300/60 dark:border-amber-700/50 text-amber-900 dark:text-amber-200"
                          >
                            {tp.a} ↔ {tp.b} ({tp.r.toFixed(2)})
                          </span>
                        ))}
                      </div>
                    </div>
                  )}

                  <div className="text-[11px] text-[#52525B] dark:text-[#A1A1AA] space-y-1">
                    {corrInterpretation.summaryNotes.map((n, idx) => (
                      <div key={idx}>• {n}</div>
                    ))}
                    <div>• Pares evaluados omitiendo filas con valores faltantes por par (pairwise).</div>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Temporal & Cross-tab Row */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div id="chart-eda-temporal" className="rounded-2xl border border-[#E4E4E7] dark:border-[#242733] bg-white dark:bg-[#13151C] p-6">
              {renderChartToolbar(
                'chart-eda-temporal',
                'Evolución temporal mensual',
                'Conteo de eventos o suma acumulada por periodo.',
                'variable_types',
                temporalSeriesData.length > 0
                  ? `${temporalSeriesData.length} periodos mensuales detectados.`
                  : 'No se detectaron columnas temporales válidas.',
                `serie_temporal_${table.name}`,
                temporalCols.length > 0 ? (
                  <div className="flex items-center gap-1.5">
                    <select
                      value={tempCol || temporalCols[0].name}
                      onChange={(e) => setTempCol(e.target.value)}
                      className={SELECT_CLS}
                    >
                      {temporalCols.map((c) => (
                        <option key={c.name} value={c.name}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                    <select value={tempValCol} onChange={(e) => setTempValCol(e.target.value)} className={SELECT_CLS}>
                      <option value="">Conteo de registros</option>
                      {numericCols.map((c) => (
                        <option key={c.name} value={c.name}>
                          Suma: {c.name}
                        </option>
                      ))}
                    </select>
                  </div>
                ) : undefined
              )}
              <div className="h-64 rounded-xl bg-[#FAF9F7] dark:bg-[#0D0F14] border border-[#E4E4E7] dark:border-[#242733] p-3">
                {temporalSeriesData.length > 0 ? (
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={temporalSeriesData}>
                      <CartesianGrid strokeDasharray="3 3" strokeOpacity={0.15} />
                      <XAxis dataKey="period" tick={{ fontSize: 10 }} />
                      <YAxis tick={{ fontSize: 10 }} />
                      <Tooltip />
                      <Line type="monotone" dataKey="value" stroke={CHART_COLORS[0]} strokeWidth={2} dot={{ r: 3 }} />
                    </LineChart>
                  </ResponsiveContainer>
                ) : (
                  <div className="h-full flex items-center justify-center text-xs text-[#71717A]">
                    Esta base no contiene columnas de fecha para serie temporal.
                  </div>
                )}
              </div>
            </div>

            {crossTabData ? (
              <div className="rounded-2xl border border-[#E4E4E7] dark:border-[#242733] bg-white dark:bg-[#13151C] p-6 space-y-4">
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <div>
                    <h3 className="text-sm font-semibold text-[#171717] dark:text-[#F4F4F6]">Tabla cruzada de contingencia</h3>
                    <p className="text-[11px] text-[#71717A] dark:text-[#A1A1AA]">
                      Cruce conjunto entre dos variables categóricas ({crossTabData.total.toLocaleString('es-CO')} casos).
                    </p>
                  </div>
                  <div className="flex gap-2">
                    <select value={crossTabData.a} onChange={(e) => setCrossA(e.target.value)} className={SELECT_CLS}>
                      {catCols.map((c) => (
                        <option key={c.name} value={c.name}>
                          Filas: {c.name}
                        </option>
                      ))}
                    </select>
                    <select value={crossTabData.b} onChange={(e) => setCrossB(e.target.value)} className={SELECT_CLS}>
                      {catCols.map((c) => (
                        <option key={c.name} value={c.name}>
                          Cols: {c.name}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
                <div className="overflow-x-auto rounded-xl border border-[#E4E4E7] dark:border-[#242733] max-h-64">
                  <table className="w-full text-xs font-mono tabular-nums">
                    <thead className="bg-[#FAF9F7] dark:bg-[#0D0F14]">
                      <tr className="border-b border-[#E4E4E7] dark:border-[#242733]">
                        <th className="py-2.5 px-3 text-left font-sans">
                          {crossTabData.a} \ {crossTabData.b}
                        </th>
                        {crossTabData.colValues.map((cv) => (
                          <th key={cv} className="py-2.5 px-3 text-right font-sans">
                            {cv}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E4E4E7] dark:divide-[#242733]">
                      {crossTabData.rowValues.map((rv, ri) => (
                        <tr key={rv} className="hover:bg-[#FAF9F7] dark:hover:bg-[#181B24]/60">
                          <td className="py-2 px-3 font-sans font-medium">{rv}</td>
                          {crossTabData.counts[ri].map((cnt, ci) => (
                            <td key={ci} className="py-2 px-3 text-right">
                              {cnt}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ) : (
              <div className="rounded-2xl border border-[#E4E4E7] dark:border-[#242733] bg-white dark:bg-[#13151C] p-6 flex items-center justify-center text-xs text-[#71717A]">
                Se requieren al menos 2 variables categóricas para generar tabla cruzada.
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 4: Sector KPIs */}
      {activeTab === 'kpis' && (
        <div className="space-y-5">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <div>
              <h2 className="text-base font-semibold text-[#171717] dark:text-[#F4F4F6]">
                Indicadores clave de desempeño (KPI)
              </h2>
              <p className="text-xs text-[#71717A] dark:text-[#A1A1AA]">
                Calculados únicamente cuando existen las variables requeridas en la base de datos activa.
              </p>
            </div>
            <PrimaryButton variant="secondary" onClick={handleSuggestKpis}>
              <Sparkles className="w-4 h-4 text-[#A6192E] dark:text-[#E14D63]" />
              Calcular KPIs del sector ({activeProject.business.sector})
            </PrimaryButton>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {activeProject.kpis.map((k) => (
              <div
                key={k.id}
                className="rounded-2xl border border-[#E4E4E7] dark:border-[#242733] bg-white dark:bg-[#13151C] p-5"
              >
                <div className="text-xs font-medium text-[#71717A] dark:text-[#A1A1AA] truncate">{k.name}</div>
                <div className="text-2xl font-bold font-mono tabular-nums mt-2 text-[#171717] dark:text-[#F4F4F6]">
                  {k.value !== null ? k.value.toLocaleString('es-CO') : 'Datos insuficientes'}
                  {k.value !== null && <span className="text-xs font-normal text-[#71717A] ml-1">{k.unit}</span>}
                </div>
                <div className="text-[11px] text-[#71717A] dark:text-[#A1A1AA] mt-2 leading-relaxed">{k.description}</div>
              </div>
            ))}
          </div>

          <form
            onSubmit={handleAddCustomKpi}
            className="rounded-2xl border border-[#E4E4E7] dark:border-[#242733] bg-white dark:bg-[#13151C] p-5 grid grid-cols-1 md:grid-cols-5 gap-3 items-end"
          >
            <div>
              <label className="block text-xs font-medium text-[#52525B] dark:text-[#A1A1AA] mb-1">Nombre del KPI</label>
              <input
                type="text"
                required
                value={kpiName}
                onChange={(e) => setKpiName(e.target.value)}
                placeholder="Ej. Saldo promedio"
                className={`w-full ${SELECT_CLS}`}
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#52525B] dark:text-[#A1A1AA] mb-1">Variable</label>
              <select required value={kpiCol} onChange={(e) => setKpiCol(e.target.value)} className={`w-full ${SELECT_CLS}`}>
                <option value="">Selecciona...</option>
                {table.columns.map((c) => (
                  <option key={c.name} value={c.name}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#52525B] dark:text-[#A1A1AA] mb-1">Agregación</label>
              <select
                value={kpiAgg}
                onChange={(e) => setKpiAgg(e.target.value as KpiDefinition['aggregation'])}
                className={`w-full ${SELECT_CLS}`}
              >
                <option value="mean">Promedio</option>
                <option value="sum">Suma</option>
                <option value="median">Mediana</option>
                <option value="count">Conteo</option>
                <option value="nunique">Únicos</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#52525B] dark:text-[#A1A1AA] mb-1">Unidad</label>
              <input
                type="text"
                value={kpiUnit}
                onChange={(e) => setKpiUnit(e.target.value)}
                className={`w-full ${SELECT_CLS}`}
              />
            </div>
            <PrimaryButton type="submit" variant="secondary" className="text-xs">
              <Plus className="w-4 h-4" /> Crear KPI
            </PrimaryButton>
          </form>
        </div>
      )}

      {/* TAB 5: AI Interpretation */}
      {activeTab === 'ai' && (
        <div className="rounded-2xl border border-[#E4E4E7] dark:border-[#242733] bg-white dark:bg-[#13151C] p-6 space-y-5">
          {!activeProject.edaInterpretation ? (
            <div className="text-center py-10 space-y-3">
              <p className="text-sm text-[#71717A] dark:text-[#A1A1AA]">
                Aún no se ha generado la interpretación mediante IA sobre las estadísticas reales de esta base.
              </p>
              <PrimaryButton onClick={handleInterpretEda} loading={aiLoading}>
                <Sparkles className="w-4 h-4" /> Generar interpretación EDA
              </PrimaryButton>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6 text-sm">
              <div className="rounded-xl border border-[#E4E4E7] dark:border-[#242733] bg-[#FAF9F7] dark:bg-[#0D0F14] p-5 space-y-4">
                <div>
                  <h3 className="font-semibold text-[#171717] dark:text-[#F4F4F6] mb-2.5">
                    Hallazgos observados (respaldados por datos)
                  </h3>
                  <ul className="space-y-2 text-xs text-[#52525B] dark:text-[#A1A1AA]">
                    {activeProject.edaInterpretation.findings.map((f, i) => (
                      <li key={i} className="flex items-start gap-2">
                        <span className="font-mono text-[#71717A] shrink-0">0{i + 1}</span>
                        <span>{f}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="border-t border-[#E4E4E7] dark:border-[#242733] pt-4">
                  <h3 className="font-semibold text-[#171717] dark:text-[#F4F4F6] mb-2.5">Anomalías y patrones</h3>
                  <ul className="space-y-2 text-xs text-[#52525B] dark:text-[#A1A1AA]">
                    {activeProject.edaInterpretation.anomalies.map((a, i) => (
                      <li key={i} className="flex items-start gap-2">
                        <span className="w-1.5 h-1.5 rounded-full bg-amber-600 mt-1.5 shrink-0" />
                        <span>{a}</span>
                      </li>
                    ))}
                    {activeProject.edaInterpretation.patterns.map((p, i) => (
                      <li key={`p-${i}`} className="flex items-start gap-2">
                        <span className="w-1.5 h-1.5 rounded-full bg-[#71717A] mt-1.5 shrink-0" />
                        <span>{p}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>

              <div className="rounded-xl border border-[#E4E4E7] dark:border-[#242733] bg-[#FAF9F7] dark:bg-[#0D0F14] p-5 space-y-4">
                <div>
                  <h3 className="font-semibold text-[#A6192E] dark:text-[#E14D63] mb-2.5">
                    Hipótesis empresariales (requieren validación)
                  </h3>
                  <ul className="space-y-2 text-xs text-[#52525B] dark:text-[#A1A1AA]">
                    {activeProject.edaInterpretation.hypotheses.map((h, i) => (
                      <li key={i} className="flex items-start gap-2">
                        <span className="font-mono text-[#A6192E] dark:text-[#E14D63] shrink-0">H{i + 1}</span>
                        <span>{h}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="border-t border-[#E4E4E7] dark:border-[#242733] pt-4">
                  <h3 className="font-semibold text-[#171717] dark:text-[#F4F4F6] mb-2.5">
                    Oportunidades, riesgos y recomendaciones
                  </h3>
                  <ul className="space-y-2 text-xs text-[#52525B] dark:text-[#A1A1AA]">
                    {activeProject.edaInterpretation.opportunities.map((o, i) => (
                      <li key={i}>Oportunidad: {o}</li>
                    ))}
                    {activeProject.edaInterpretation.risks.map((r, i) => (
                      <li key={`r-${i}`}>Riesgo: {r}</li>
                    ))}
                    {activeProject.edaInterpretation.preliminaryRecommendations.map((rec, i) => (
                      <li key={`rec-${i}`}>Acción: {rec}</li>
                    ))}
                  </ul>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Expanded Chart Modal */}
      {expandedChart && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setExpandedChart(null)}
        >
          <div
            className="w-full max-w-4xl rounded-2xl border border-[#E4E4E7] dark:border-[#2C303F] bg-white dark:bg-[#13151C] p-6 space-y-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-semibold text-[#171717] dark:text-[#F4F4F6]">{expandedChart.title}</h3>
                <p className="text-xs text-[#71717A] dark:text-[#A1A1AA]">{expandedChart.subtitle}</p>
              </div>
              <div className="flex items-center gap-2">
                <PrimaryButton
                  variant="secondary"
                  className="text-xs py-1.5 px-3"
                  onClick={() => exportSvgContainerAsPng(expandedChart.id, expandedChart.title.replace(/\s+/g, '_'))}
                >
                  <Download className="w-3.5 h-3.5" /> PNG
                </PrimaryButton>
                <button
                  type="button"
                  onClick={() => setExpandedChart(null)}
                  aria-label="Cerrar ampliación"
                  className="p-1.5 rounded-lg text-[#71717A] hover:text-[#171717] dark:hover:text-white"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="h-[400px] rounded-xl bg-[#FAF9F7] dark:bg-[#0D0F14] border border-[#E4E4E7] dark:border-[#242733] p-4 text-[#171717] dark:text-[#F4F4F6]">
              {expandedChart.id === 'chart-eda-hist' && (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={histogramData}>
                    <CartesianGrid strokeDasharray="3 3" strokeOpacity={0.15} />
                    <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                    <YAxis tick={{ fontSize: 11 }} />
                    <Tooltip />
                    <Bar dataKey="count" name="Frecuencia" fill="#A6192E" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              )}
              {expandedChart.id === 'chart-eda-boxplot' && (
                <BoxplotSvgChart groups={boxplotGroups} variableName={activeBoxCol} tall />
              )}
              {expandedChart.id === 'chart-eda-cat' && catStats && (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={catStats.frequencies.slice(0, 12)}>
                    <CartesianGrid strokeDasharray="3 3" strokeOpacity={0.15} />
                    <XAxis dataKey="value" tick={{ fontSize: 11 }} />
                    <YAxis tick={{ fontSize: 11 }} />
                    <Tooltip />
                    <Bar dataKey="count" name="Conteo" fill="#0F766E" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              )}
              {expandedChart.id === 'chart-eda-scatter' && (
                <ResponsiveContainer width="100%" height="100%">
                  <ScatterChart>
                    <CartesianGrid strokeDasharray="3 3" strokeOpacity={0.15} />
                    <XAxis type="number" dataKey="x" name={activeScatterX} tick={{ fontSize: 11 }} />
                    <YAxis type="number" dataKey="y" name={activeScatterY} tick={{ fontSize: 11 }} />
                    <Tooltip cursor={{ strokeDasharray: '3 3' }} />
                    <Scatter data={scatterData} fill="#1D4ED8" fillOpacity={0.65} />
                  </ScatterChart>
                </ResponsiveContainer>
              )}
              {expandedChart.id === 'chart-eda-temporal' && temporalSeriesData.length > 0 && (
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={temporalSeriesData}>
                    <CartesianGrid strokeDasharray="3 3" strokeOpacity={0.15} />
                    <XAxis dataKey="period" tick={{ fontSize: 11 }} />
                    <YAxis tick={{ fontSize: 11 }} />
                    <Tooltip />
                    <Line type="monotone" dataKey="value" stroke={CHART_COLORS[0]} strokeWidth={2.5} dot={{ r: 3.5 }} />
                  </LineChart>
                </ResponsiveContainer>
              )}
            </div>

            <div className="text-xs text-[#52525B] dark:text-[#A1A1AA]">{expandedChart.caption}</div>
          </div>
        </div>
      )}

      <ModuleFlowFooter
        stepNumber={4}
        prevModule="data"
        prevLabel="Carga y comprensión"
        nextModule="preparation"
        nextLabel="Continuar a Preparación de datos"
        nextHint="Limpia faltantes, trata atípicos o transforma variables antes de entrenar modelos."
      />
    </div>
  );
}
