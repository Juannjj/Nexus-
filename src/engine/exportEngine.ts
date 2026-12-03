import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import * as XLSX from 'xlsx';
import { DataTable, ModelRun, NexusProject, StrategyItem } from '../types/nexus';
import {
  buildRowTraceability,
  derivePreliminaryBusinessContext,
  detectUnitOfAnalysis,
  evaluateDataQuality,
  validateProjectEvidence,
} from './analyticalIntelligence';
import { ALGORITHM_META, buildComparableGroups, getSegmentDescription, getSegmentDisplayName } from './mlGuide';
import {
  computeCategoricalStats,
  computeCorrelationMatrix,
  computeHistogram,
  computeNumericStats,
  extractNumericValues,
  interpretCorrelationMatrixPlain,
} from './statsEngine';
import { generateDataDrivenStrategies } from './strategyEngine';

function triggerDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function exportTableToCsv(table: DataTable) {
  const headers = table.columns.map((c) => c.name);
  const escapeCsv = (val: unknown) => {
    if (val === null || val === undefined) return '';
    const s = String(val);
    if (s.includes(',') || s.includes('"') || s.includes('\n')) {
      return `"${s.replace(/"/g, '""')}"`;
    }
    return s;
  };
  const lines = [
    headers.map(escapeCsv).join(','),
    ...table.rows.map((r) => headers.map((h) => escapeCsv(r[h])).join(',')),
  ];
  const blob = new Blob(['\uFEFF' + lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
  triggerDownload(blob, `${table.name.replace(/\s+/g, '_')}_v${table.version}.csv`);
}

export function exportProjectJson(project: NexusProject) {
  const blob = new Blob([JSON.stringify(project, null, 2)], { type: 'application/json' });
  triggerDownload(blob, `NEXUS_${project.name.replace(/\s+/g, '_')}_proyecto.json`);
}

export function exportStatsToExcel(project: NexusProject, table: DataTable) {
  const wb = XLSX.utils.book_new();

  // Sheet 1: Variable Dictionary
  const dictRows = table.columns.map((c) => ({
    Variable: c.name,
    Tipo: c.type,
    Es_Factor: c.isFactor ? 'Sí' : 'No',
    Significado_Negocio: c.description || '',
    Utilidad_Analitica: c.analyticalUtility || '',
    Faltantes: c.missingCount,
    Porc_Faltantes: Number(c.missingPct.toFixed(2)),
    Valores_Unicos: c.uniqueCount,
    Min: c.min ?? '',
    Max: c.max ?? '',
  }));
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(dictRows), 'Diccionario');

  // Sheet 2: Numeric Descriptive Stats
  const numStatsRows = table.columns
    .map((c) => computeNumericStats(table, c, project.business.rules))
    .filter((s): s is NonNullable<typeof s> => s !== null)
    .map((s) => ({
      Variable: s.column,
      N: s.n,
      Faltantes: s.missing,
      Media: Number(s.mean.toFixed(4)),
      Mediana: Number(s.median.toFixed(4)),
      Moda: s.mode !== null ? Number(s.mode.toFixed(4)) : '',
      Varianza: Number(s.variance.toFixed(4)),
      Desv_Estandar: Number(s.stdDev.toFixed(4)),
      CV_Pct: s.cv !== null ? Number(s.cv.toFixed(2)) : 'N/A',
      Min: s.min,
      P5: Number(s.p5.toFixed(4)),
      P10: Number(s.p10.toFixed(4)),
      Q1: s.q1,
      Q3: s.q3,
      P90: Number(s.p90.toFixed(4)),
      P95: Number(s.p95.toFixed(4)),
      Max: s.max,
      IQR: s.iqr,
      Asimetria: s.skewness !== null ? Number(s.skewness.toFixed(3)) : '',
      Curtosis: s.kurtosis !== null ? Number(s.kurtosis.toFixed(3)) : '',
      Outliers_IQR: s.outliersIqrCount,
      Atipicos_IQR_Pct: Number(s.outliersIqrPct.toFixed(2)),
    }));
  if (numStatsRows.length > 0) {
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(numStatsRows), 'Estadisticas_Num');
  }

  // Sheet 3: KPIs
  if (project.kpis.length > 0) {
    const kpiRows = project.kpis.map((k) => ({
      Indicador: k.name,
      Valor: k.value ?? 'N/A',
      Unidad: k.unit,
      Estado: k.status,
      Descripcion: k.description,
    }));
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(kpiRows), 'KPIs');
  }

  // Sheet 4: Models Summary
  if (project.modelRuns.length > 0) {
    const modRows = project.modelRuns.map((m) => ({
      Modelo: m.name,
      Algoritmo: m.algorithm,
      Base: m.tableName,
      Estado: m.isStale ? 'Desactualizado' : 'Vigente',
      Metricas: JSON.stringify(m.metrics),
      Fecha: m.createdAt,
    }));
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(modRows), 'Modelos_ML');
  }

  // Sheet 5: Strategies
  if (project.strategies.length > 0) {
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(project.strategies), 'Estrategias');
  }

  const wbout = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
  triggerDownload(
    new Blob([wbout], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }),
    `NEXUS_${project.name.replace(/\s+/g, '_')}_resultados.xlsx`
  );
}

export function exportModelArtifactCsv(run: ModelRun, table?: DataTable) {
  if (run.algorithm === 'kmeans') {
    const clusters = (run.details.clusters as Array<{
      cluster: number;
      size: number;
      pct: number;
      centroidOriginal: Record<string, number>;
    }>) || [];
    const rows = clusters.map((c) => ({
      Grupo: c.cluster,
      Nombre_Segmento: getSegmentDisplayName(run, c.cluster),
      Descripcion_Perfil: getSegmentDescription(run, c.cluster),
      Tamano: c.size,
      Participacion_Pct: c.pct,
      ...c.centroidOriginal,
    }));
    const ws = XLSX.utils.json_to_sheet(rows);
    const csv = XLSX.utils.sheet_to_csv(ws);
    triggerDownload(new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' }), `Centroides_${run.name.replace(/\s+/g, '_')}.csv`);
    return;
  }

  if (run.algorithm === 'apriori') {
    const rules = (run.details.rules as Array<{
      antecedent: string[];
      consequent: string[];
      support: number;
      confidence: number;
      lift: number;
      count: number;
    }>) || [];
    const rows = rules.map((r, i) => ({
      Ranking: i + 1,
      Antecedente: r.antecedent.join(' + '),
      Consecuente: r.consequent.join(' + '),
      Soporte: r.support,
      Confianza: r.confidence,
      Lift: r.lift,
      Frecuencia: r.count,
    }));
    const ws = XLSX.utils.json_to_sheet(rows);
    const csv = XLSX.utils.sheet_to_csv(ws);
    triggerDownload(new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' }), `Reglas_Apriori_${run.id}.csv`);
    return;
  }

  if (table && run.details.assignmentsByRowIndex) {
    const map = run.details.assignmentsByRowIndex as Record<number, number>;
    const rows = table.rows.map((r, idx) => ({ ...r, cluster_asignado: map[idx] ?? '' }));
    const ws = XLSX.utils.json_to_sheet(rows);
    const csv = XLSX.utils.sheet_to_csv(ws);
    triggerDownload(new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' }), `Asignaciones_${run.id}.csv`);
    return;
  }

  const metricsRows = Object.entries(run.metrics).map(([k, v]) => ({ Metrica: k, Valor: v }));
  const ws = XLSX.utils.json_to_sheet(metricsRows);
  const csv = XLSX.utils.sheet_to_csv(ws);
  triggerDownload(new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' }), `Metricas_${run.algorithm}_${run.id}.csv`);
}

export function exportSvgContainerAsPng(containerId: string, filename: string) {
  const container = document.getElementById(containerId);
  if (!container) return;
  const svg = container.querySelector('svg');
  if (!svg) return;

  const serializer = new XMLSerializer();
  const svgStr = serializer.serializeToString(svg);
  const svgBlob = new Blob([svgStr], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(svgBlob);

  const img = new Image();
  img.onload = () => {
    const canvas = document.createElement('canvas');
    const rect = svg.getBoundingClientRect();
    canvas.width = Math.max(800, rect.width * 2);
    canvas.height = Math.max(450, rect.height * 2);
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      canvas.toBlob((pngBlob) => {
        if (pngBlob) triggerDownload(pngBlob, `${filename}.png`);
        URL.revokeObjectURL(url);
      }, 'image/png');
    }
  };
  img.src = url;
}

type Rgb = [number, number, number];
const PDF_COLORS: Rgb[] = [
  [166, 25, 46],   // Crimson #A6192E
  [15, 118, 110],  // Teal #0F766E
  [29, 78, 216],   // Blue #1D4ED8
  [217, 119, 6],   // Amber #D97706
  [109, 40, 217],  // Violet #6D28D9
  [55, 65, 81],    // Slate #374151
];

function truncLabel(text: string, max = 26): string {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

function safeText(v: unknown, fallback = '-'): string {
  if (v === null || v === undefined) return fallback;
  const s = String(v)
    .replace(/→/g, '->')
    .replace(/↔/g, 'vs')
    .replace(/•/g, '-')
    .replace(/≥/g, '>=')
    .replace(/≤/g, '<=')
    .replace(/×/g, 'x')
    .replace(/−/g, '-');
  if (s === 'NaN' || s === 'undefined') return fallback;
  return s;
}

function fmtLocale(v: unknown, maxDec = 2): string {
  const n = Number(v);
  if (!Number.isFinite(n)) return '-';
  return n.toLocaleString('es-CO', { maximumFractionDigits: maxDec });
}

export function buildPdfDocument(project: NexusProject, reportType: 'academic' | 'executive'): jsPDF {
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const margin = 40;
  const contentW = pageW - margin * 2;
  let y = 50;

  const primaryTable = project.tables[0];
  const synthesis = generateDataDrivenStrategies(project);
  const projectEvidence = validateProjectEvidence(project);
  const traceability = buildRowTraceability(project, primaryTable, project.modelRuns[0]);
  const unitInfo = primaryTable ? detectUnitOfAnalysis(primaryTable, project.business) : null;
  const qualityBreakdown = primaryTable
    ? primaryTable.qualityBreakdown || evaluateDataQuality(primaryTable, project.business)
    : null;
  const prelimBusiness = derivePreliminaryBusinessContext(project.business, primaryTable);

  const effectiveSummary =
    project.executiveSummary && project.executiveSummary.trim().length >= 160
      ? project.executiveSummary
      : synthesis.executiveSummary;

  const effectiveStrategies: StrategyItem[] = synthesis.hasSufficientEvidence
    ? project.strategies.length > 0
      ? project.strategies
      : synthesis.strategies
    : project.strategies.filter((s) => s.observedResult === 'Definida manualmente por el usuario');

  const effectiveOpps =
    project.edaInterpretation?.opportunities.length
      ? project.edaInterpretation.opportunities
      : synthesis.keyOpportunities;
  const effectiveRisks =
    project.edaInterpretation?.risks.length
      ? project.edaInterpretation.risks
      : synthesis.keyRisks;

  const addHeaderBanner = (title: string, subtitle: string) => {
    doc.setFillColor(166, 25, 46);
    doc.rect(0, 0, pageW, 14, 'F');
    doc.setFillColor(23, 23, 23);
    doc.rect(0, 14, pageW, 80, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(19);
    doc.text('NEXUS Analytics', margin, 44);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10.5);
    doc.text(safeText(truncLabel(title, 82)), margin, 64);
    doc.setFontSize(8.2);
    doc.setTextColor(205, 205, 212);
    doc.text(safeText(truncLabel(subtitle, 102)), margin, 80);
    doc.setTextColor(23, 23, 23);
    y = 112;
  };

  const ensureSpace = (needed = 90) => {
    if (y + needed > pageH - 48) {
      doc.addPage();
      y = 44;
    }
  };

  const addSectionHeading = (heading: string, kicker?: string) => {
    ensureSpace(66);
    if (kicker) {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.5);
      doc.setTextColor(120, 120, 130);
      doc.text(safeText(kicker.toUpperCase()), margin, y);
      y += 11;
    }
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11.8);
    doc.setTextColor(166, 25, 46);
    doc.text(safeText(heading), margin, y);
    y += 5;
    doc.setDrawColor(228, 228, 231);
    doc.setLineWidth(0.7);
    doc.line(margin, y, pageW - margin, y);
    y += 12;
  };

  const addSectionText = (body: string) => {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.1);
    doc.setTextColor(35, 35, 42);
    const paragraphs = safeText(body || 'Sin informacion registrada.').split(/\n+/);
    for (const para of paragraphs) {
      const lines = doc.splitTextToSize(para, contentW);
      ensureSpace(lines.length * 12.2 + 8);
      doc.text(lines, margin, y);
      y += lines.length * 12.2 + 5;
    }
    y += 5;
  };

  const addSection = (heading: string, body: string, kicker?: string) => {
    addSectionHeading(heading, kicker);
    addSectionText(body);
  };

  const addTable = (
    head: string[],
    body: (string | number)[][],
    headFill: Rgb = [23, 23, 23],
    fontSize = 7.4
  ) => {
    if (body.length === 0) return;
    ensureSpace(75);
    autoTable(doc, {
      startY: y,
      margin: { left: margin, right: margin },
      head: [head.map((h) => safeText(h))],
      body: body.map((row) => row.map((cell) => safeText(cell))),
      headStyles: { fillColor: headFill },
      styles: { fontSize, cellPadding: 3.5, overflow: 'linebreak' },
      showHead: 'everyPage',
    });
    y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 14;
  };

  const drawScorecardRow = () => {
    ensureSpace(64);
    const executedAlgos = new Set(project.modelRuns.map((m) => m.algorithm)).size;
    const cards = [
      {
        label: 'MUESTRA ANALIZADA',
        value: primaryTable ? primaryTable.rowCount.toLocaleString('es-CO') : '0',
        sub: primaryTable
          ? `${primaryTable.columns.length} vars (${unitInfo?.unitOfAnalysis || 'Registros'})`
          : 'Sin carga',
      },
      {
        label: 'CALIDAD 7 DIM.',
        value: qualityBreakdown ? `${qualityBreakdown.overallScore}%` : '-',
        sub: qualityBreakdown ? `${qualityBreakdown.label} · ${qualityBreakdown.findings.length} hallazgos` : 'N/A',
      },
      {
        label: 'MODELOS / TECNICAS',
        value: `${project.modelRuns.length} / ${executedAlgos}`,
        sub: `${projectEvidence.actionableRuns.length} apto(s) para BI`,
      },
      {
        label: synthesis.hasSufficientEvidence ? 'ESTRATEGIAS' : 'VEREDICTO BI',
        value: synthesis.hasSufficientEvidence ? String(effectiveStrategies.length) : 'Pendiente',
        sub: synthesis.hasSufficientEvidence
          ? `${effectiveStrategies.filter((s) => s.priority === 'Alta').length} prioridad alta`
          : 'Evidencia insuficiente',
      },
    ];
    const gap = 10;
    const cardW = (contentW - gap * 3) / 4;
    const cardH = 54;
    cards.forEach((c, idx) => {
      const cx = margin + idx * (cardW + gap);
      doc.setFillColor(250, 249, 247);
      doc.setDrawColor(228, 228, 231);
      doc.roundedRect(cx, y, cardW, cardH, 5, 5, 'FD');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(6.8);
      doc.setTextColor(113, 113, 122);
      doc.text(safeText(c.label), cx + 9, y + 14);
      doc.setFontSize(13.5);
      doc.setTextColor(idx === 0 ? 166 : 23, idx === 0 ? 25 : 23, idx === 0 ? 46 : 23);
      doc.text(safeText(truncLabel(c.value, 16)), cx + 9, y + 32);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7);
      doc.setTextColor(100, 100, 110);
      doc.text(safeText(truncLabel(c.sub, 25)), cx + 9, y + 45);
    });
    y += cardH + 14;
  };

  // Vector Chart 1: Variable Types & Data Completeness
  const drawDataCompositionCharts = (table: DataTable) => {
    const boxH = 148;
    ensureSpace(boxH + 16);
    const colGap = 14;
    const boxW = (contentW - colGap) / 2;

    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(228, 228, 231);
    doc.roundedRect(margin, y, boxW, boxH, 5, 5, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.8);
    doc.setTextColor(23, 23, 23);
    doc.text('Composicion de variables por tipo', margin + 10, y + 16);

    const typeCounts: Array<{ label: string; count: number; color: Rgb }> = [
      {
        label: 'Numericas',
        count: table.columns.filter((c) => c.type === 'numeric_continuous' || c.type === 'numeric_discrete').length,
        color: [166, 25, 46],
      },
      {
        label: 'Categoricas',
        count: table.columns.filter((c) => c.type === 'categorical_nominal' || c.type === 'categorical_ordinal').length,
        color: [15, 118, 110],
      },
      {
        label: 'Binarias (0/1)',
        count: table.columns.filter((c) => c.type === 'binary').length,
        color: [29, 78, 216],
      },
      {
        label: 'Temporales',
        count: table.columns.filter((c) => c.type === 'temporal').length,
        color: [217, 119, 6],
      },
      {
        label: 'IDs / Texto',
        count: table.columns.filter((c) => c.type === 'identifier' || c.type === 'text').length,
        color: [100, 116, 139],
      },
    ];
    const maxCount = Math.max(1, ...typeCounts.map((t) => t.count));
    const barStartX = margin + 78;
    const barMaxW = boxW - 108;
    typeCounts.forEach((t, i) => {
      const ry = y + 32 + i * 21;
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.8);
      doc.setTextColor(60, 60, 68);
      doc.text(t.label, margin + 10, ry + 8);
      doc.setFillColor(244, 244, 245);
      doc.roundedRect(barStartX, ry, barMaxW, 10, 2, 2, 'F');
      if (t.count > 0) {
        doc.setFillColor(...t.color);
        doc.roundedRect(barStartX, ry, Math.max(4, (t.count / maxCount) * barMaxW), 10, 2, 2, 'F');
      }
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(23, 23, 23);
      doc.text(String(t.count), barStartX + barMaxW + 6, ry + 8);
    });

    const rx = margin + boxW + colGap;
    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(228, 228, 231);
    doc.roundedRect(rx, y, boxW, boxH, 5, 5, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.8);
    doc.setTextColor(23, 23, 23);
    doc.text('Completitud y mayor ausencia por variable', rx + 10, y + 16);

    const avgMissing =
      table.columns.length > 0
        ? table.columns.reduce((acc, c) => acc + c.missingPct, 0) / table.columns.length
        : 0;
    const completeness = Math.max(0, 100 - avgMissing);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.8);
    doc.setTextColor(70, 70, 80);
    doc.text(
      `Completitud media: ${completeness.toFixed(1)}% · Calidad global: ${qualityBreakdown?.overallScore ?? table.qualityScore}%`,
      rx + 10,
      y + 30
    );
    doc.setFillColor(244, 244, 245);
    doc.roundedRect(rx + 10, y + 35, boxW - 20, 9, 2, 2, 'F');
    doc.setFillColor(15, 118, 110);
    doc.roundedRect(rx + 10, y + 35, Math.max(4, ((boxW - 20) * completeness) / 100), 9, 2, 2, 'F');

    const topMiss = [...table.columns].sort((a, b) => b.missingPct - a.missingPct).slice(0, 4);
    const missMax = Math.max(5, ...topMiss.map((c) => c.missingPct));
    topMiss.forEach((c, i) => {
      const my = y + 54 + i * 21;
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.5);
      doc.setTextColor(60, 60, 68);
      doc.text(safeText(truncLabel(c.name, 16)), rx + 10, my + 8);
      const mbX = rx + 94;
      const mbW = boxW - 134;
      doc.setFillColor(244, 244, 245);
      doc.roundedRect(mbX, my, mbW, 9, 2, 2, 'F');
      if (c.missingPct > 0) {
        doc.setFillColor(217, 119, 6);
        doc.roundedRect(mbX, my, Math.max(3, (c.missingPct / missMax) * mbW), 9, 2, 2, 'F');
      }
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(23, 23, 23);
      doc.text(`${c.missingPct.toFixed(1)}%`, mbX + mbW + 5, my + 8);
    });

    y += boxH + 14;
  };

  // Vector Chart: 7-Dimension Quality Breakdown
  const drawQuality7DimChart = () => {
    if (!qualityBreakdown) return;
    const dims = [
      { label: 'Completitud (20%)', val: qualityBreakdown.dimensions.completeness },
      { label: 'Unicidad (14%)', val: qualityBreakdown.dimensions.uniqueness },
      { label: 'Consistencia (22%)', val: qualityBreakdown.dimensions.consistency },
      { label: 'Validez (16%)', val: qualityBreakdown.dimensions.validity },
      { label: 'Coherencia sem. (12%)', val: qualityBreakdown.dimensions.semanticCoherence },
      { label: 'Integridad (8%)', val: qualityBreakdown.dimensions.integrity },
      { label: 'Relevancia analit. (8%)', val: qualityBreakdown.dimensions.analyticalRelevance },
    ];
    const boxH = 34 + dims.length * 18;
    ensureSpace(boxH + 14);
    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(228, 228, 231);
    doc.roundedRect(margin, y, contentW, boxH, 5, 5, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.8);
    doc.setTextColor(23, 23, 23);
    doc.text(
      `Evaluacion Multidimensional de Calidad (Indice Global: ${qualityBreakdown.overallScore}% - ${qualityBreakdown.label})`,
      margin + 10,
      y + 16
    );
    const barX = margin + 135;
    const barW = contentW - 185;
    dims.forEach((d, idx) => {
      const ry = y + 28 + idx * 18;
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.5);
      doc.setTextColor(55, 55, 65);
      doc.text(d.label, margin + 10, ry + 8);
      doc.setFillColor(244, 244, 245);
      doc.roundedRect(barX, ry, barW, 9, 2, 2, 'F');
      const col: Rgb = d.val >= 85 ? [15, 118, 110] : d.val >= 65 ? [217, 119, 6] : [166, 25, 46];
      doc.setFillColor(...col);
      doc.roundedRect(barX, ry, Math.max(3, (d.val / 100) * barW), 9, 2, 2, 'F');
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(23, 23, 23);
      doc.text(`${d.val}%`, barX + barW + 6, ry + 8);
    });
    y += boxH + 14;
  };

  // Vector Chart 2: EDA Histogram + Substantive Diverging Correlations
  const drawEdaVisualCharts = (table: DataTable) => {
    const numCols = table.columns.filter(
      (c) => (c.type === 'numeric_continuous' || c.type === 'numeric_discrete') && !c.numericIdWarning
    );
    if (numCols.length === 0) return;

    const boxH = 158;
    ensureSpace(boxH + 16);
    const colGap = 14;
    const boxW = (contentW - colGap) / 2;

    const mainCol = numCols[0];
    const vals = extractNumericValues(table, mainCol.name);
    const bins = computeHistogram(vals, 10);
    const stats = computeNumericStats(table, mainCol, project.business.rules);

    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(228, 228, 231);
    doc.roundedRect(margin, y, boxW, boxH, 5, 5, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.8);
    doc.setTextColor(23, 23, 23);
    doc.text(safeText(truncLabel(`Distribucion: ${mainCol.name}`, 36)), margin + 10, y + 16);
    if (stats) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.2);
      doc.setTextColor(100, 100, 110);
      doc.text(
        `Media: ${fmtLocale(stats.mean, 1)} · Mediana: ${fmtLocale(stats.median, 1)} · DE: ${fmtLocale(stats.stdDev, 1)}`,
        margin + 10,
        y + 28
      );
    }

    if (bins.length > 0) {
      const plotX = margin + 16;
      const plotY = y + 38;
      const plotW = boxW - 32;
      const plotH = 90;
      const maxBin = Math.max(1, ...bins.map((b) => b.count));
      doc.setDrawColor(230, 230, 235);
      doc.line(plotX, plotY + plotH, plotX + plotW, plotY + plotH);
      const bw = plotW / bins.length;
      bins.forEach((b, i) => {
        const bh = (b.count / maxBin) * (plotH - 8);
        doc.setFillColor(166, 25, 46);
        doc.rect(plotX + i * bw + 1.5, plotY + plotH - bh, Math.max(2, bw - 3), bh, 'F');
      });
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(6.8);
      doc.setTextColor(110, 110, 120);
      doc.text(fmtLocale(bins[0].min, 1), plotX, plotY + plotH + 11);
      const maxLbl = fmtLocale(bins[bins.length - 1].max, 1);
      doc.text(maxLbl, plotX + plotW - doc.getTextWidth(maxLbl), plotY + plotH + 11);
    }

    const rx = margin + boxW + colGap;
    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(228, 228, 231);
    doc.roundedRect(rx, y, boxW, boxH, 5, 5, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.8);
    doc.setTextColor(23, 23, 23);
    doc.text('Correlaciones sustantivas (sin tautologias)', rx + 10, y + 16);

    const corrCols = numCols.filter((c) => !/(_zscore|_minmax|_log1p)$/i.test(c.name)).slice(0, 9).map((c) => c.name);
    if (corrCols.length >= 2) {
      const { columns, matrix } = computeCorrelationMatrix(table, corrCols, 'pearson');
      const interp = interpretCorrelationMatrixPlain(columns, matrix);
      const topPairs = interp.substantivePairs.slice(0, 5);
      if (topPairs.length === 0) {
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(7.6);
        doc.setTextColor(110, 110, 120);
        const msg = doc.splitTextToSize(
          'Sin correlaciones sustantivas relevantes (|r| > 0.15) tras separar tautologias matematicas o columnas derivadas.',
          boxW - 20
        );
        doc.text(msg, rx + 10, y + 48);
      } else {
        const centerX = rx + boxW - 58;
        const halfSpan = 42;
        doc.setDrawColor(200, 200, 210);
        doc.line(centerX, y + 28, centerX, y + boxH - 18);

        topPairs.forEach((p, idx) => {
          const cy = y + 36 + idx * 21;
          doc.setFont('helvetica', 'normal');
          doc.setFontSize(7);
          doc.setTextColor(50, 50, 58);
          doc.text(safeText(truncLabel(`${p.a} vs ${p.b}`, 23)), rx + 10, cy + 7);
          const w = Math.max(2, Math.abs(p.r) * halfSpan);
          if (p.r >= 0) {
            doc.setFillColor(166, 25, 46);
            doc.rect(centerX, cy, w, 9, 'F');
          } else {
            doc.setFillColor(15, 118, 110);
            doc.rect(centerX - w, cy, w, 9, 'F');
          }
          doc.setFont('helvetica', 'bold');
          doc.setFontSize(7);
          doc.setTextColor(23, 23, 23);
          doc.text(p.r.toFixed(2), rx + boxW - 14, cy + 7, { align: 'right' });
        });
      }
    } else {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8);
      doc.setTextColor(120, 120, 130);
      doc.text('Se requieren al menos 2 variables numericas.', rx + 10, y + 60);
    }

    y += boxH + 14;
  };

  // Vector Boxplot Summary (IQR Q1-Q3 + median + whiskers) for top numeric columns
  const drawBoxplotSummaryChart = (table: DataTable) => {
    const candidates = table.columns
      .filter((c) => (c.type === 'numeric_continuous' || c.type === 'numeric_discrete') && !c.numericIdWarning && !/(_zscore|_minmax|_log1p)$/i.test(c.name))
      .slice(0, 5)
      .map((c) => computeNumericStats(table, c, project.business.rules))
      .filter((s): s is NonNullable<typeof s> => s !== null && s.range > 0);
    if (candidates.length === 0) return;

    const boxH = 34 + candidates.length * 22;
    ensureSpace(boxH + 14);
    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(228, 228, 231);
    doc.roundedRect(margin, y, contentW, boxH, 5, 5, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.8);
    doc.setTextColor(23, 23, 23);
    doc.text('Resumen visual de dispersion (Boxplots normalizados Min - Q1 - Mediana - Q3 - Max)', margin + 10, y + 16);

    const trackX = margin + 122;
    const trackW = contentW - 210;
    candidates.forEach((s, idx) => {
      const ry = y + 30 + idx * 22;
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.2);
      doc.setTextColor(50, 50, 58);
      doc.text(safeText(truncLabel(s.column, 19)), margin + 10, ry + 8);

      const pos = (v: number) => trackX + Math.max(0, Math.min(1, (v - s.min) / s.range)) * trackW;
      const xMin = pos(s.min);
      const xQ1 = pos(s.q1);
      const xMed = pos(s.median);
      const xQ3 = pos(s.q3);
      const xMax = pos(s.max);

      doc.setDrawColor(160, 160, 170);
      doc.setLineWidth(1);
      doc.line(xMin, ry + 5, xMax, ry + 5);
      doc.line(xMin, ry + 2, xMin, ry + 8);
      doc.line(xMax, ry + 2, xMax, ry + 8);

      doc.setFillColor(166, 25, 46);
      doc.rect(xQ1, ry + 1, Math.max(3, xQ3 - xQ1), 8, 'F');
      doc.setDrawColor(255, 255, 255);
      doc.setLineWidth(1.3);
      doc.line(xMed, ry + 1, xMed, ry + 9);

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(6.8);
      doc.setTextColor(90, 90, 100);
      doc.text(`Med ${fmtLocale(s.median, 1)} | Atip ${s.outliersIqrCount}`, trackX + trackW + 6, ry + 8);
    });
    y += boxH + 14;
  };

  // Vector Chart 3: K-Means Segments Share + PCA 2D Scatter
  const drawKMeansVisuals = (kmRun: ModelRun) => {
    const clusters = (kmRun.details.clusters as Array<{ cluster: number; size: number; pct: number }>) || [];
    const pcaPoints = (kmRun.details.pcaPoints as Array<{ pc1: number; pc2: number; cluster: number }>) || [];
    if (clusters.length === 0) return;

    const boxH = 175;
    ensureSpace(boxH + 18);
    const colGap = 14;
    const boxW = (contentW - colGap) / 2;

    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(228, 228, 231);
    doc.roundedRect(margin, y, boxW, boxH, 5, 5, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.8);
    doc.setTextColor(23, 23, 23);
    doc.text(`Distribucion de segmentos (K=${clusters.length})`, margin + 10, y + 16);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.3);
    doc.setTextColor(100, 100, 110);
    doc.text(
      `Silueta: ${fmtLocale(kmRun.metrics.silhouette, 3)} · Estabilidad: ${(Number(kmRun.metrics.stability || 0) * 100).toFixed(1)}%`,
      margin + 10,
      y + 28
    );

    const maxPct = Math.max(10, ...clusters.map((c) => c.pct));
    clusters.slice(0, 5).forEach((c, idx) => {
      const sy = y + 38 + idx * 25;
      const segName = getSegmentDisplayName(kmRun, c.cluster);
      const col = PDF_COLORS[(c.cluster - 1) % PDF_COLORS.length];
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.2);
      doc.setTextColor(35, 35, 42);
      doc.text(safeText(truncLabel(segName, 36)), margin + 10, sy + 7);
      const barW = boxW - 64;
      doc.setFillColor(244, 244, 245);
      doc.roundedRect(margin + 10, sy + 10, barW, 8, 2, 2, 'F');
      doc.setFillColor(...col);
      doc.roundedRect(margin + 10, sy + 10, Math.max(4, (c.pct / maxPct) * barW), 8, 2, 2, 'F');
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.2);
      doc.setTextColor(23, 23, 23);
      doc.text(`${c.pct}% (${c.size})`, margin + 14 + barW, sy + 17);
    });

    const rx = margin + boxW + colGap;
    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(228, 228, 231);
    doc.roundedRect(rx, y, boxW, boxH, 5, 5, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.8);
    doc.setTextColor(23, 23, 23);
    doc.text('Mapa visual de segmentos (PCA 2D)', rx + 10, y + 16);

    if (pcaPoints.length > 0) {
      const pX = rx + 16;
      const pY = y + 26;
      const pW = boxW - 32;
      const pH = 112;
      const minX = Math.min(...pcaPoints.map((p) => p.pc1));
      const maxX = Math.max(...pcaPoints.map((p) => p.pc1));
      const minY = Math.min(...pcaPoints.map((p) => p.pc2));
      const maxY = Math.max(...pcaPoints.map((p) => p.pc2));
      const spanX = Math.max(1e-6, maxX - minX);
      const spanY = Math.max(1e-6, maxY - minY);

      doc.setFillColor(250, 249, 247);
      doc.rect(pX, pY, pW, pH, 'F');
      doc.setDrawColor(225, 225, 230);
      doc.rect(pX, pY, pW, pH, 'S');

      pcaPoints.slice(0, 350).forEach((pt) => {
        const px = pX + 6 + ((pt.pc1 - minX) / spanX) * (pW - 12);
        const py = pY + pH - 6 - ((pt.pc2 - minY) / spanY) * (pH - 12);
        const col = PDF_COLORS[(pt.cluster - 1) % PDF_COLORS.length];
        doc.setFillColor(...col);
        doc.circle(px, py, 1.8, 'F');
      });

      let lx = rx + 10;
      let ly = y + boxH - 22;
      clusters.slice(0, 4).forEach((c) => {
        const col = PDF_COLORS[(c.cluster - 1) % PDF_COLORS.length];
        doc.setFillColor(...col);
        doc.circle(lx + 3, ly, 2.5, 'F');
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(6.6);
        doc.setTextColor(60, 60, 68);
        const lbl = safeText(truncLabel(getSegmentDisplayName(kmRun, c.cluster), 20));
        doc.text(lbl, lx + 8, ly + 2);
        lx += boxW / 2 - 6;
        if (lx > rx + boxW - 30) {
          lx = rx + 10;
          ly += 10;
        }
      });
    }

    y += boxH + 14;
  };

  // Vector Chart 4: Classification, Regression, & Apriori Visuals (ONLY for executed models)
  const drawClassificationVisuals = (classRun: ModelRun) => {
    if (!classRun.details.confusionMatrix) return;
    const boxH = 152;
    ensureSpace(boxH + 16);
    const colGap = 14;
    const boxW = (contentW - colGap) / 2;
    const cm = classRun.details.confusionMatrix as { tp: number; tn: number; fp: number; fn: number };

    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(228, 228, 231);
    doc.roundedRect(margin, y, boxW, boxH, 5, 5, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.8);
    doc.setTextColor(23, 23, 23);
    doc.text(safeText(truncLabel(`Matriz de confusion (${classRun.name})`, 38)), margin + 10, y + 16);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.2);
    doc.setTextColor(100, 100, 110);
    doc.text(
      `ROC-AUC: ${fmtLocale(classRun.metrics.rocAuc, 3)} · Recall: ${(Number(classRun.metrics.recall || 0) * 100).toFixed(1)}% · Prec: ${(Number(classRun.metrics.precision || 0) * 100).toFixed(1)}%`,
      margin + 10,
      y + 28
    );

    const cellW = (boxW - 44) / 2;
    const cellH = 46;
    const gx = margin + 28;
    const gy = y + 40;
    const cells = [
      { title: 'VP (Aciertos +)', val: cm.tp, x: gx, y: gy, fill: [220, 252, 231] as Rgb, txt: [15, 118, 110] as Rgb },
      { title: 'FN (Omitidos)', val: cm.fn, x: gx + cellW + 4, y: gy, fill: [254, 226, 226] as Rgb, txt: [166, 25, 46] as Rgb },
      { title: 'FP (Falsa alerta)', val: cm.fp, x: gx, y: gy + cellH + 4, fill: [254, 243, 199] as Rgb, txt: [180, 83, 9] as Rgb },
      { title: 'VN (Aciertos -)', val: cm.tn, x: gx + cellW + 4, y: gy + cellH + 4, fill: [241, 245, 249] as Rgb, txt: [30, 41, 59] as Rgb },
    ];
    cells.forEach((cell) => {
      doc.setFillColor(...cell.fill);
      doc.roundedRect(cell.x, cell.y, cellW, cellH, 3, 3, 'F');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7);
      doc.setTextColor(...cell.txt);
      doc.text(cell.title, cell.x + 8, cell.y + 15);
      doc.setFontSize(14);
      doc.text(String(cell.val), cell.x + 8, cell.y + 35);
    });

    const rx = margin + boxW + colGap;
    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(228, 228, 231);
    doc.roundedRect(rx, y, boxW, boxH, 5, 5, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.8);
    doc.setTextColor(23, 23, 23);
    const rocCurve = (classRun.details.rocCurve as Array<{ fpr: number; tpr: number }>) || [];
    if (classRun.algorithm === 'logistic' && rocCurve.length > 2) {
      doc.text(`Curva ROC (AUC = ${fmtLocale(classRun.metrics.rocAuc, 3)})`, rx + 10, y + 16);
      const pX = rx + 18;
      const pY = y + 28;
      const pW = boxW - 36;
      const pH = 108;
      doc.setFillColor(250, 249, 247);
      doc.rect(pX, pY, pW, pH, 'F');
      doc.setDrawColor(190, 190, 200);
      doc.line(pX, pY + pH, pX + pW, pY);
      doc.setDrawColor(166, 25, 46);
      doc.setLineWidth(1.5);
      const sortedRoc = [...rocCurve].sort((a, b) => a.fpr - b.fpr);
      for (let i = 1; i < sortedRoc.length; i++) {
        const x1 = pX + sortedRoc[i - 1].fpr * pW;
        const y1 = pY + pH - sortedRoc[i - 1].tpr * pH;
        const x2 = pX + sortedRoc[i].fpr * pW;
        const y2 = pY + pH - sortedRoc[i].tpr * pH;
        doc.line(x1, y1, x2, y2);
      }
      doc.setLineWidth(0.7);
    } else {
      doc.text('Principales variables explicativas', rx + 10, y + 16);
      const drivers: Array<{ label: string; score: number }> =
        classRun.algorithm === 'decision_tree'
          ? ((classRun.details.featureImportance as Array<{ feature: string; importance: number }>) || [])
              .slice(0, 5)
              .map((d) => ({ label: d.feature, score: d.importance * 100 }))
          : ((classRun.details.coefficients as Array<{ term: string; estimate?: number; coef?: number }>) || [])
              .filter((c) => c.term !== '(Intercepto)')
              .sort((a, b) => Math.abs(b.estimate ?? b.coef ?? 0) - Math.abs(a.estimate ?? a.coef ?? 0))
              .slice(0, 5)
              .map((c) => ({ label: c.term, score: Math.abs(c.estimate ?? c.coef ?? 0) }));

      const maxD = Math.max(1e-4, ...drivers.map((d) => d.score));
      drivers.forEach((d, idx) => {
        const dy = y + 34 + idx * 22;
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(7.4);
        doc.setTextColor(55, 55, 65);
        doc.text(safeText(truncLabel(d.label, 18)), rx + 10, dy + 8);
        const bx = rx + 96;
        const bw = boxW - 140;
        doc.setFillColor(244, 244, 245);
        doc.roundedRect(bx, dy, bw, 9, 2, 2, 'F');
        doc.setFillColor(29, 78, 216);
        doc.roundedRect(bx, dy, Math.max(4, (d.score / maxD) * bw), 9, 2, 2, 'F');
        doc.setFont('helvetica', 'bold');
        doc.setTextColor(23, 23, 23);
        doc.text(
          classRun.algorithm === 'decision_tree' ? `${d.score.toFixed(1)}%` : d.score.toFixed(2),
          bx + bw + 5,
          dy + 8
        );
      });
    }

    y += boxH + 14;
  };

  const drawRegressionVisuals = (regRun: ModelRun) => {
    const boxH = 148;
    ensureSpace(boxH + 16);
    const colGap = 14;
    const boxW = (contentW - colGap) / 2;
    const scatter = (regRun.details.scatterTest as Array<{ observed: number; predicted: number; residual?: number }>) || [];
    const resHist = (regRun.details.residualHistogram as Array<{ label: string; count: number }>) || [];
    const r2Test = Number(regRun.metrics.r2Test ?? 0);

    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(228, 228, 231);
    doc.roundedRect(margin, y, boxW, boxH, 5, 5, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.8);
    doc.setTextColor(23, 23, 23);
    doc.text(safeText(truncLabel(`Real vs Predicho (${regRun.name})`, 38)), margin + 10, y + 16);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.2);
    doc.setTextColor(r2Test < 0 ? 166 : 100, r2Test < 0 ? 25 : 100, r2Test < 0 ? 46 : 110);
    doc.text(
      `R2 Prueba: ${(r2Test * 100).toFixed(1)}% · RMSE: ${fmtLocale(regRun.metrics.rmseTest, 2)}${r2Test < 0 ? ' (RECHAZADO)' : ''}`,
      margin + 10,
      y + 28
    );

    if (scatter.length > 0) {
      const pX = margin + 16;
      const pY = y + 36;
      const pW = boxW - 32;
      const pH = 98;
      const allVals = scatter.flatMap((s) => [s.observed, s.predicted]);
      const minV = Math.min(...allVals);
      const maxV = Math.max(...allVals);
      const span = Math.max(1e-6, maxV - minV);
      doc.setFillColor(250, 249, 247);
      doc.rect(pX, pY, pW, pH, 'F');
      doc.setDrawColor(166, 25, 46);
      doc.line(pX + 4, pY + pH - 4, pX + pW - 4, pY + 4);
      scatter.slice(0, 150).forEach((pt) => {
        const sx = pX + 4 + ((pt.observed - minV) / span) * (pW - 8);
        const sy = pY + pH - 4 - ((pt.predicted - minV) / span) * (pH - 8);
        doc.setFillColor(29, 78, 216);
        doc.circle(sx, sy, 1.7, 'F');
      });
    }

    const rx = margin + boxW + colGap;
    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(228, 228, 231);
    doc.roundedRect(rx, y, boxW, boxH, 5, 5, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.8);
    doc.setTextColor(23, 23, 23);
    doc.text('Distribucion de residuos en prueba', rx + 10, y + 16);

    if (resHist.length > 0) {
      const pX = rx + 16;
      const pY = y + 34;
      const pW = boxW - 32;
      const pH = 96;
      const maxC = Math.max(1, ...resHist.map((b) => b.count));
      doc.setDrawColor(225, 225, 230);
      doc.line(pX, pY + pH, pX + pW, pY + pH);
      const bw = pW / resHist.length;
      resHist.forEach((b, i) => {
        const bh = (b.count / maxC) * (pH - 8);
        doc.setFillColor(29, 78, 216);
        doc.rect(pX + i * bw + 1.5, pY + pH - bh, Math.max(2, bw - 3), bh, 'F');
      });
    } else {
      const coeffs = ((regRun.details.coefficients as Array<{ term: string; estimate: number }>) || [])
        .filter((c) => c.term !== '(Intercepto)')
        .sort((a, b) => Math.abs(b.estimate) - Math.abs(a.estimate))
        .slice(0, 5);
      const maxC = Math.max(1e-4, ...coeffs.map((c) => Math.abs(c.estimate)));
      coeffs.forEach((c, idx) => {
        const cy = y + 34 + idx * 21;
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(7.3);
        doc.setTextColor(55, 55, 65);
        doc.text(safeText(truncLabel(c.term, 18)), rx + 10, cy + 8);
        const bx = rx + 96;
        const bw = boxW - 144;
        doc.setFillColor(244, 244, 245);
        doc.roundedRect(bx, cy, bw, 9, 2, 2, 'F');
        doc.setFillColor(c.estimate >= 0 ? 15 : 166, c.estimate >= 0 ? 118 : 25, c.estimate >= 0 ? 110 : 46);
        doc.roundedRect(bx, cy, Math.max(4, (Math.abs(c.estimate) / maxC) * bw), 9, 2, 2, 'F');
        doc.setFont('helvetica', 'bold');
        doc.setTextColor(23, 23, 23);
        doc.text(`${c.estimate >= 0 ? '+' : ''}${c.estimate.toFixed(2)}`, bx + bw + 4, cy + 8);
      });
    }

    y += boxH + 14;
  };

  const drawAprioriVisuals = (aprioriRun: ModelRun) => {
    const rules =
      (aprioriRun.details.rules as Array<{
        antecedent: string[];
        consequent: string[];
        confidence: number;
        lift: number;
        isRedundant?: boolean;
      }>) || [];
    const topRules = rules.filter((r) => !r.isRedundant).slice(0, 5);
    if (topRules.length === 0) return;

    const boxH = 38 + topRules.length * 22;
    ensureSpace(boxH + 16);
    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(228, 228, 231);
    doc.roundedRect(margin, y, contentW, boxH, 5, 5, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.8);
    doc.setTextColor(23, 23, 23);
    doc.text('Principales reglas de asociacion (Apriori - Lift y Confianza)', margin + 10, y + 16);

    const maxLift = Math.max(1.5, ...topRules.map((r) => r.lift));
    topRules.forEach((r, idx) => {
      const ry = y + 28 + idx * 21;
      const lbl = `${r.antecedent.join('+')} -> ${r.consequent.join('+')}`;
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.6);
      doc.setTextColor(45, 45, 55);
      doc.text(safeText(truncLabel(lbl, 42)), margin + 10, ry + 8);
      const bx = margin + 218;
      const bw = contentW - 310;
      doc.setFillColor(244, 244, 245);
      doc.roundedRect(bx, ry, bw, 9, 2, 2, 'F');
      doc.setFillColor(217, 119, 6);
      doc.roundedRect(bx, ry, Math.max(4, (r.lift / maxLift) * bw), 9, 2, 2, 'F');
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(23, 23, 23);
      doc.text(`Lift ${r.lift.toFixed(2)}x · Conf ${(r.confidence * 100).toFixed(0)}%`, bx + bw + 6, ry + 8);
    });

    y += boxH + 14;
  };

  const drawStrategyOverviewChart = (strategies: StrategyItem[]) => {
    if (strategies.length === 0) return;
    const boxH = 74;
    ensureSpace(boxH + 14);
    doc.setFillColor(250, 249, 247);
    doc.setDrawColor(228, 228, 231);
    doc.roundedRect(margin, y, contentW, boxH, 5, 5, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(23, 23, 23);
    doc.text('Distribucion del Portafolio de Estrategias por Prioridad', margin + 10, y + 16);

    const prioCounts = [
      { label: 'Prioridad Alta', count: strategies.filter((s) => s.priority === 'Alta').length, color: [166, 25, 46] as Rgb },
      { label: 'Prioridad Media', count: strategies.filter((s) => s.priority === 'Media').length, color: [217, 119, 6] as Rgb },
      { label: 'Prioridad Baja', count: strategies.filter((s) => s.priority === 'Baja').length, color: [100, 116, 139] as Rgb },
    ];
    const total = Math.max(1, strategies.length);
    const barW = contentW - 20;
    let curX = margin + 10;
    prioCounts.forEach((p) => {
      if (p.count > 0) {
        const w = (p.count / total) * barW;
        doc.setFillColor(...p.color);
        doc.rect(curX, y + 26, w, 12, 'F');
        curX += w;
      }
    });

    let lx = margin + 10;
    prioCounts.forEach((p) => {
      doc.setFillColor(...p.color);
      doc.circle(lx + 4, y + 52, 3, 'F');
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.8);
      doc.setTextColor(55, 55, 65);
      doc.text(`${p.label}: ${p.count}`, lx + 11, y + 55);
      lx += 140;
    });

    y += boxH + 14;
  };

  if (reportType === 'academic') {
    const sectorName =
      project.business.sector === 'Otro'
        ? project.business.customSector || 'General'
        : project.business.sector;
    addHeaderBanner(
      `Informe Academico Integral (20 Secciones) — ${project.name}`,
      `Organizacion: ${project.business.companyName || project.name} | Sector: ${sectorName} | ${new Date().toLocaleDateString('es-CO')} | CRISP-DM`
    );

    // 1. Portada ejecutiva / ficha del proyecto
    addSectionHeading('1. Portada Ejecutiva y Ficha Tecnica del Proyecto', 'Fase 0 · Identificacion');
    drawScorecardRow();
    addTable(
      ['Campo del Proyecto', 'Valor Registrado'],
      [
        ['Proyecto / Organizacion', `${project.name} (${project.business.companyName || 'No especificada'})`],
        ['Sector economico', sectorName],
        ['Base de datos activa', primaryTable ? `${primaryTable.name} (v${primaryTable.version})` : 'Sin base cargada'],
        ['Unidad de analisis', unitInfo ? `${unitInfo.unitOfAnalysis} (${unitInfo.confidence})` : 'No definida'],
        ['Estado de objetivos', prelimBusiness.isConfirmedByUser ? 'Confirmados por usuario' : 'Preliminares / sugeridos'],
        ['Veredicto de evidencia BI', projectEvidence.overallVerdict],
      ],
      [23, 23, 23],
      7.8
    );

    // 2. Resumen ejecutivo
    addSection('2. Resumen Ejecutivo', effectiveSummary, 'Sintesis integral');
    if (project.kpis.length > 0) {
      addTable(
        ['Indicador KPI', 'Valor', 'Unidad', 'Descripcion / Formula'],
        project.kpis.map((k) => [
          k.name,
          k.value !== null ? fmtLocale(k.value, 4) : 'N/A',
          k.unit || '-',
          k.description || k.status,
        ]),
        [166, 25, 46],
        7.6
      );
    }

    // 3. Comprensión del negocio
    const objStatusLabel = prelimBusiness.isConfirmedByUser
      ? 'Confirmados por el usuario'
      : 'Objetivos preliminares sugeridos (pendientes de confirmacion explicita)';
    addSection(
      '3. Comprension del Negocio, Objetivos e Hipotesis',
      [
        `- Descripcion del negocio: ${project.business.description || 'No registrada'}`,
        `- Problematica central: ${project.business.problemStatement || 'No registrada'}`,
        `- Estado metodologico: ${objStatusLabel}`,
        `- Objetivo general: ${prelimBusiness.generalObjective}`,
        `- Objetivos especificos:\n  * ${prelimBusiness.specificObjectives.join('\n  * ') || 'Sin objetivos definidos'}`,
        `- Hipotesis analiticas preliminares:\n  * ${prelimBusiness.analyticalHypotheses.join('\n  * ') || 'Sin hipotesis registradas'}`,
        prelimBusiness.candidateTargets.length > 0
          ? `- Variables objetivo candidatas detectadas: ${prelimBusiness.candidateTargets.join(', ')}`
          : '',
        project.business.successCriteria ? `- Criterios de exito: ${project.business.successCriteria}` : '',
      ]
        .filter(Boolean)
        .join('\n'),
      'Fase 1 CRISP-DM'
    );
    if (project.business.questions.length > 0) {
      addTable(
        ['Pregunta de Negocio', 'Modelo(s) Sugerido(s)', 'Viabilidad'],
        project.business.questions.map((q) => [
          q.question,
          q.suggestedModels?.join(', ') || q.suggestedModel || '-',
          q.viability,
        ]),
        [166, 25, 46],
        7.6
      );
    }

    // 4. Alcance y trazabilidad de la muestra
    addSection(
      '4. Alcance y Trazabilidad de la Muestra',
      [
        `- Conciliacion de registros: ${traceability.reconciliationSummary}`,
        `- Filas en archivo original: ${traceability.originalFileRows.toLocaleString('es-CO')}`,
        `- Filas importadas al workspace: ${traceability.importedRows.toLocaleString('es-CO')}${
          traceability.sampledApplied
            ? ` (Muestreo ${traceability.samplingMethod || 'estratificado/aleatorio'} del ${traceability.samplingPercentage}%, semilla ${traceability.samplingSeed ?? 'N/A'})`
            : ' (Base completa sin muestreo)'
        }`,
        `- Filas eliminadas durante preparacion: ${traceability.removedByTransformations.toLocaleString('es-CO')}`,
        `- Filas vigentes post-preparacion: ${traceability.postPrepRows.toLocaleString('es-CO')}`,
        traceability.samplingLimitation ? `- Nota de muestreo: ${traceability.samplingLimitation}` : '',
      ]
        .filter(Boolean)
        .join('\n'),
      'Control muestral'
    );
    if (project.modelRuns.length > 0) {
      addTable(
        ['Modelo Ejecutado', 'Filas Analizadas', 'Entrenamiento', 'Prueba', 'Excluidas por nulos'],
        project.modelRuns.map((r) => {
          const rt = buildRowTraceability(project, primaryTable, r);
          return [
            r.name,
            (rt.modelRowsUsed ?? 0).toLocaleString('es-CO'),
            rt.trainRows ? rt.trainRows.toLocaleString('es-CO') : '-',
            rt.testRows ? rt.testRows.toLocaleString('es-CO') : '-',
            String(rt.excludedInModelRows ?? 0),
          ];
        }),
        [23, 23, 23],
        7.5
      );
    }

    // 5. Comprensión de los datos y unidad de análisis
    addSection(
      '5. Comprension de los Datos y Unidad de Analisis',
      !primaryTable
        ? 'No se ha cargado una base de datos activa.'
        : [
            `- Base activa: ${primaryTable.name} (${primaryTable.isSynthetic ? 'Datos sinteticos' : primaryTable.sourceType.toUpperCase()})`,
            `- Unidad de analisis: ${unitInfo?.unitOfAnalysis || 'No especificada'} (Confianza: ${unitInfo?.confidence || 'preliminar'}; ${primaryTable.understanding?.confirmed ? 'Confirmada por usuario' : 'Inferida automaticamente'})`,
            unitInfo?.reason ? `- Sustento de granularidad: ${unitInfo.reason}` : '',
            primaryTable.understanding?.summary ? `- Interpretacion del contenido: ${primaryTable.understanding.summary}` : '',
          ]
            .filter(Boolean)
            .join('\n'),
      'Fase 2 CRISP-DM'
    );
    if (primaryTable) {
      drawDataCompositionCharts(primaryTable);
    }

    // 6. Evaluación multidimensional de la calidad de los datos
    addSectionHeading('6. Evaluacion Multidimensional de la Calidad de los Datos', 'Auditoria en 7 dimensiones');
    if (qualityBreakdown) {
      addSectionText(qualityBreakdown.methodologyNote);
      drawQuality7DimChart();
      if (qualityBreakdown.findings.length > 0) {
        addTable(
          ['Severidad', 'Dimension', 'Columna(s)', 'Casos', 'Hallazgo y Recomendacion'],
          qualityBreakdown.findings.map((f) => [
            f.severity === 'confirmed_error'
              ? 'Error confirmado'
              : f.severity === 'possible_inconsistency'
                ? 'Posible inconsistencia'
                : 'Revision requerida',
            f.dimension,
            f.column || 'General',
            f.count !== undefined ? String(f.count) : '-',
            `${f.message} (${f.recommendation})`,
          ]),
          [166, 25, 46],
          7.3
        );
      } else {
        addSectionText('No se detectaron inconsistencias criticas ni violaciones estructurales en las 7 dimensiones.');
      }
    } else {
      addSectionText('Sin base de datos cargada para evaluar calidad multidimensional.');
    }

    // 7. Limpieza y preparación de datos
    addSection(
      '7. Limpieza y Preparacion de Datos',
      project.transformations.length > 0
        ? `Total de transformaciones registradas: ${project.transformations.length}. El detalle integro se documenta a continuacion y en la Seccion 20.3.`
        : 'No se aplicaron transformaciones de limpieza adicionales sobre la base importada.',
      'Fase 3 CRISP-DM'
    );
    if (project.transformations.length > 0) {
      addTable(
        ['Tipo', 'Columna', 'Resultado / Impacto'],
        project.transformations.map((tr) => [tr.type, tr.column, tr.resultSummary]),
        [23, 23, 23],
        7.3
      );
    }

    // 8. Reglas empresariales y estadísticas
    addSectionHeading('8. Reglas Empresariales y Estadisticas', 'Gobernanza y validacion de dominio');
    if (project.business.rules.length > 0) {
      addTable(
        ['Regla', 'Categoria', 'Columna', 'Estado', 'Descripcion'],
        project.business.rules.map((r) => [
          r.name,
          r.ruleCategory === 'statistical' ? 'Estadistica' : 'Empresarial',
          r.column || 'Global',
          r.confirmed ? 'Confirmada' : 'Sugerida (sin confirmar)',
          r.description || `${r.operator}`,
        ]),
        [23, 23, 23],
        7.3
      );
    } else {
      addSectionText('No se han registrado ni confirmado reglas empresariales o estadisticas explicitas.');
    }

    // 9. Diccionario inteligente de variables (resumen y referencia a Anexo 20)
    addSection(
      '9. Diccionario Inteligente de Variables (Resumen Semantico)',
      !primaryTable
        ? 'Sin base activa.'
        : [
            `La base contiene ${primaryTable.columns.length} variables clasificadas por tipo estadistico, rol de negocio e intervenibilidad operativa.`,
            `- Variables intervenibles (directas/indirectas): ${primaryTable.columns.filter((c) => c.intervenability === 'direct' || c.intervenability === 'indirect').map((c) => c.name).join(', ') || 'Ninguna'}`,
            `- Rasgos no controlables (solo segmentacion/riesgo): ${primaryTable.columns.filter((c) => c.intervenability === 'non_controllable').map((c) => c.name).join(', ') || 'Ninguno'}`,
            `- Variables con formula derivada detectada: ${primaryTable.columns.filter((c) => c.derivedFormulaHint).map((c) => `${c.name} (${c.derivedFormulaHint})`).join('; ') || 'Ninguna'}`,
            'Nota: El diccionario completo con el 100% de las variables y sus metadatos se presenta sin truncamiento en la Seccion 20 (Anexos Tecnicos).',
          ].join('\n'),
      'Semantica e intervenibilidad'
    );

    // 10. Análisis exploratorio de datos (EDA)
    addSectionHeading('10. Analisis Exploratorio de Datos (EDA)', 'Distribuciones, atipicos y asociaciones');
    if (primaryTable) {
      drawEdaVisualCharts(primaryTable);
      drawBoxplotSummaryChart(primaryTable);

      const corrCols = primaryTable.columns
        .filter((c) => (c.type === 'numeric_continuous' || c.type === 'numeric_discrete') && !c.numericIdWarning && !/(_zscore|_minmax|_log1p)$/i.test(c.name))
        .slice(0, 10)
        .map((c) => c.name);
      if (corrCols.length >= 2) {
        const { columns, matrix } = computeCorrelationMatrix(primaryTable, corrCols, 'pearson');
        const interp = interpretCorrelationMatrixPlain(columns, matrix);
        addSectionText(
          [
            ...interp.summaryNotes,
            interp.tautologyPairs.length > 0
              ? `Pares tautologicos/derivados separados del analisis causal: ${interp.tautologyPairs.slice(0, 5).map((p) => `${p.a} vs ${p.b} (r=${p.r.toFixed(2)})`).join('; ')}.`
              : '',
          ]
            .filter(Boolean)
            .join('\n')
        );
      }

      const catSummary = primaryTable.columns
        .filter((c) => c.isFactor)
        .slice(0, 6)
        .map((c) => {
          const cs = computeCategoricalStats(primaryTable, c);
          return `- ${c.name}: moda="${cs.mode ?? '-'}" (${cs.frequencies[0]?.pct.toFixed(1) ?? 0}%), ${cs.uniqueCount} categorias`;
        })
        .join('\n');
      if (catSummary) addSectionText(`Variables categoricas principales:\n${catSummary}`);
    } else {
      addSectionText('Sin base cargada para analisis exploratorio.');
    }

    // 11. Selección de modelos y justificación
    addSectionHeading('11. Seleccion de Modelos y Justificacion Metodologica', 'Fase 4 CRISP-DM · Diseno');
    if (project.modelRuns.length > 0) {
      const usedAlgos = Array.from(new Set(project.modelRuns.map((m) => m.algorithm)));
      addTable(
        ['Tecnica Ejecutada', 'Categoria', 'Objetivo Metodologico', 'Limitaciones Principales'],
        usedAlgos.map((alg) => {
          const meta = ALGORITHM_META[alg];
          return [meta.title, meta.category, meta.objective, meta.limitations];
        }),
        [23, 23, 23],
        7.3
      );
    } else {
      addSectionText('No se han seleccionado ni ejecutado tecnicas de Machine Learning en este proyecto.');
    }

    // 12. Modelado: resultados detallados por técnica (solo técnicas realmente ejecutadas)
    const executedAlgosCount = new Set(project.modelRuns.map((m) => m.algorithm)).size;
    addSectionHeading(
      '12. Modelado: Resultados Detallados por Tecnica',
      `${project.modelRuns.length} corrida(s) · ${executedAlgosCount} tecnica(s) ejecutada(s)`
    );
    if (project.modelRuns.length === 0) {
      addSectionText('No se ejecutaron modelos de Machine Learning.');
    } else {
      const kmeansModels = project.modelRuns.filter((m) => m.algorithm === 'kmeans');
      if (kmeansModels.length > 0) {
        addSectionText(`Segmentacion K-Means (${kmeansModels[0].name}):`);
        drawKMeansVisuals(kmeansModels[0]);
        const kmClusters = (kmeansModels[0].details.clusters as Array<{ cluster: number; size: number; pct: number }>) || [];
        addTable(
          ['Grupo', 'Nombre del Segmento', 'Registros', '%', 'Perfil Descriptivo'],
          kmClusters.map((c) => [
            `#${c.cluster}`,
            getSegmentDisplayName(kmeansModels[0], c.cluster),
            String(c.size),
            `${c.pct}%`,
            getSegmentDescription(kmeansModels[0], c.cluster),
          ]),
          [23, 23, 23],
          7.4
        );
      }

      const regModels = project.modelRuns.filter((m) => m.algorithm === 'simple_linear' || m.algorithm === 'multiple_linear');
      for (const reg of regModels) {
        addSectionText(`Regresion Lineal (${reg.name}) — R2 Prueba: ${(Number(reg.metrics.r2Test ?? 0) * 100).toFixed(1)}%, RMSE: ${fmtLocale(reg.metrics.rmseTest, 2)}:`);
        drawRegressionVisuals(reg);
      }

      const classModels = project.modelRuns.filter((m) => m.algorithm === 'logistic' || m.algorithm === 'decision_tree');
      for (const cls of classModels) {
        addSectionText(`Clasificacion (${cls.name}) — Balanced Acc: ${(Number(cls.metrics.balancedAccuracy ?? 0) * 100).toFixed(1)}%, ROC-AUC: ${fmtLocale(cls.metrics.rocAuc, 3)}:`);
        drawClassificationVisuals(cls);
      }

      const aprioriModels = project.modelRuns.filter((m) => m.algorithm === 'apriori');
      for (const ap of aprioriModels) {
        const ev = projectEvidence.reports.find((r) => r.runId === ap.id);
        addSectionText(
          `Reglas de Asociacion Apriori (${ap.name})${ev?.classification === 'not_pertinent' ? ' [ADVERTENCIA: NO PERTINENTE PARA VENTA CRUZADA]' : ''}:`
        );
        drawAprioriVisuals(ap);
      }
    }

    // 13. Comparación y evaluación de modelos
    addSectionHeading('13. Comparacion y Evaluacion de Modelos', 'Fase 5 CRISP-DM');
    if (project.modelRuns.length > 0) {
      const groups = buildComparableGroups(project.modelRuns, 'balanced');
      for (const g of groups) {
        addSectionText(`${g.title}: ${g.recommendationReason}`);
      }
      addTable(
        ['Modelo', 'Algoritmo', 'Version', 'Metricas Clave', 'Estado'],
        project.modelRuns.map((m) => [
          m.name,
          ALGORITHM_META[m.algorithm].shortTitle,
          `v${m.tableVersionAtRun}`,
          Object.entries(m.metrics)
            .slice(0, 5)
            .map(([k, v]) => `${k}: ${v}`)
            .join(', '),
          m.isStale ? 'Desactualizado' : 'Vigente',
        ]),
        [166, 25, 46],
        7.3
      );
    } else {
      addSectionText('Sin modelos para comparar.');
    }

    // 14. Validación de la evidencia analítica (5 compuertas)
    addSectionHeading('14. Validacion de la Evidencia Analitica (Matriz de 5 Compuertas)', 'Rigor antes de BI');
    addSectionText(projectEvidence.overallVerdict);
    if (projectEvidence.reports.length > 0) {
      addTable(
        ['Modelo', 'Clasificacion de Evidencia', 'Compuertas', 'Palancas vs No Controlables', 'Detalle'],
        projectEvidence.reports.map((rep) => {
          const runObj = project.modelRuns.find((r) => r.id === rep.runId);
          const passed = rep.gates.filter((g) => g.passed).length;
          return [
            runObj?.name || rep.runId,
            rep.classificationLabel,
            `${passed}/5`,
            `Controlables: ${rep.controllableLevers.join(', ') || 'Ninguna'}\nNo controlables: ${rep.nonControllableFactors.join(', ') || 'Ninguno'}`,
            rep.summary,
          ];
        }),
        [166, 25, 46],
        7.2
      );
    }

    // 15. Hallazgos clave e interpretación integral
    addSection(
      '15. Hallazgos Clave e Interpretacion Integral',
      [
        'Resultados observados y oportunidades identificadas:',
        ...effectiveOpps.map((o) => `- ${o}`),
        '',
        'Riesgos y alertas analiticas:',
        ...effectiveRisks.map((r) => `- ${r}`),
      ].join('\n'),
      'Observacion vs Hipotesis'
    );

    // 16. Estrategias y recomendaciones accionables (o veredicto honesto)
    addSectionHeading('16. Estrategias y Recomendaciones Accionables', 'Fase 6 CRISP-DM · Despliegue');
    if (synthesis.hasSufficientEvidence && effectiveStrategies.length > 0) {
      drawStrategyOverviewChart(effectiveStrategies);
      addTable(
        ['Estrategia / Evidencia', 'Resultado Observado vs Hipotesis', 'Segmento / Objetivo', 'Accion, Canal y Responsable', 'KPI y Validacion Piloto'],
        effectiveStrategies.map((s) => [
          `${s.name}\n[${s.evidenceLabel || s.priority}]`,
          `Obs: ${s.observedResult || s.statisticalFinding}\nHip: ${s.analyticalHypothesis || '-'}`,
          s.targetSegment,
          `${s.proposedAction}\nCanal: ${s.channel}\nResp: ${s.responsibleRole || 'Por definir'}`,
          `KPI: ${s.trackingKpi}\nVal: ${s.validationMethod || 'Prueba piloto controlada'}`,
        ]),
        [23, 23, 23],
        7.1
      );
    } else {
      ensureSpace(75);
      doc.setFillColor(254, 243, 199);
      doc.setDrawColor(217, 119, 6);
      doc.roundedRect(margin, y, contentW, 56, 4, 4, 'FD');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.5);
      doc.setTextColor(146, 64, 14);
      doc.text('Veredicto de Evidencia Analitica: No se formulan estrategias comerciales forzadas', margin + 10, y + 16);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.8);
      const verdictLines = doc.splitTextToSize(safeText(synthesis.evidenceSummary), contentW - 20);
      doc.text(verdictLines.slice(0, 3), margin + 10, y + 30);
      y += 66;

      if (synthesis.methodologicalNextSteps.length > 0) {
        addSectionText(
          'Acciones metodologicas requeridas antes de formular estrategias comerciales:\n' +
            synthesis.methodologicalNextSteps.map((s) => `- ${s}`).join('\n')
        );
      }
    }

    // 17. Supuestos, limitaciones y riesgos
    addSection(
      '17. Supuestos, Limitaciones y Riesgos Metodologicos',
      [
        '- Ninguna correlacion estadistica, segmentacion K-Means o regla Apriori demuestra causalidad directa sin validacion experimental (A/B test).',
        '- Los atributos demograficos o inherentes no controlables (ej. edad, genero, nivel educativo) no deben presentarse como palancas operativas manipulables.',
        traceability.sampledApplied
          ? `- Analisis realizado sobre muestra del ${traceability.samplingPercentage}% (${traceability.importedRows.toLocaleString('es-CO')} de ${traceability.originalFileRows.toLocaleString('es-CO')} filas); existe margen de variabilidad muestral.`
          : '- Evaluacion realizada sobre el total de registros importados vigentes tras preparacion.',
        ...projectEvidence.reports
          .filter((r) => !r.supportsCommercialAction)
          .map((r) => `- Exclusion de accion comercial en modelo: ${r.summary}`),
      ].join('\n')
    );

    // 18. Conclusiones
    addSection(
      '18. Conclusiones',
      [
        `El estudio sobre "${project.name}" evaluo ${traceability.postPrepRows.toLocaleString('es-CO')} ${unitInfo?.entityPlural || 'registros'} vigentes con un indice de calidad multidimensional de ${qualityBreakdown?.overallScore ?? '-'}%.`,
        `Se ejecutaron ${project.modelRuns.length} corrida(s) en ${executedAlgosCount} tecnica(s), de las cuales ${projectEvidence.actionableRuns.length} superaron la validacion de evidencia de 5 compuertas.`,
        synthesis.hasSufficientEvidence
          ? 'Las iniciativas priorizadas deben implementarse mediante pruebas piloto controladas antes de su despliegue masivo, monitoreando los KPI definidos sin asumir retornos financieros no calculados.'
          : 'Por rigor estadistico y de negocio, la prioridad inmediata es fortalecer las variables predictivas y la calidad de datos antes de desplegar campanas o decisiones comerciales.',
      ].join('\n\n')
    );

    // 19. Próximos pasos / hoja de ruta
    addSection(
      '19. Proximos Pasos y Hoja de Ruta',
      [
        ...(synthesis.methodologicalNextSteps.length > 0
          ? synthesis.methodologicalNextSteps.map((s, idx) => `${idx + 1}. ${s}`)
          : [
              '1. Confirmar con el equipo operativo el diccionario semantico y las palancas intervenibles.',
              '2. Ejecutar pruebas piloto controladas con grupo de control para validar impacto real de las iniciativas priorizadas.',
              '3. Recalibrar los modelos ante nuevos periodos de datos para detectar deriva (drift).',
            ]),
      ].join('\n')
    );

    // 20. Anexos técnicos (Íntegros sin truncamiento)
    addSectionHeading('20. Anexos Tecnicos Completos (Sin Truncamiento)', 'Trazabilidad total');
    if (primaryTable) {
      addSectionText(
        `20.1 Diccionario completo de variables (${primaryTable.columns.length} de ${primaryTable.columns.length} variables incluidas):`
      );
      addTable(
        ['Variable', 'Nombre Amigable', 'Tipo', 'Rol / Intervenibilidad', 'Falt.', 'Unicos', 'Significado / Formula'],
        primaryTable.columns.map((c) => [
          c.name,
          c.friendlyName || c.name,
          c.type,
          `${c.businessRole || 'N/A'} / ${c.intervenability || 'N/A'}`,
          `${c.missingPct.toFixed(1)}%`,
          String(c.uniqueCount),
          c.derivedFormulaHint ? `${c.description || ''} [${c.derivedFormulaHint}]` : c.description || c.analyticalUtility || '-',
        ]),
        [23, 23, 23],
        6.8
      );

      const allNumStats = primaryTable.columns
        .map((c) => computeNumericStats(primaryTable, c, project.business.rules))
        .filter((s): s is NonNullable<typeof s> => s !== null);
      if (allNumStats.length > 0) {
        addSectionText(
          `20.2 Estadistica descriptiva numerica completa (${allNumStats.length} de ${allNumStats.length} variables numericas):`
        );
        addTable(
          ['Variable', 'N', 'Media', 'Mediana', 'DE', 'CV%', 'P5', 'Q1', 'Q3', 'P95', 'Atip. IQR'],
          allNumStats.map((s) => [
            s.column,
            String(s.n),
            s.mean.toFixed(2),
            s.median.toFixed(2),
            s.stdDev.toFixed(2),
            s.cv !== null ? `${s.cv.toFixed(1)}%` : 'N/A',
            s.p5.toFixed(2),
            s.q1.toFixed(2),
            s.q3.toFixed(2),
            s.p95.toFixed(2),
            `${s.outliersIqrCount} (${s.outliersIqrPct.toFixed(1)}%)`,
          ]),
          [166, 25, 46],
          6.8
        );
      }
    }

    if (project.modelRuns.length > 0) {
      addSectionText('20.3 Especificaciones, ecuaciones y reglas tecnicas de modelos:');
      const techRows: string[][] = [];
      for (const m of project.modelRuns) {
        if (m.details.equation) {
          techRows.push([m.name, 'Ecuacion lineal', String(m.details.equation)]);
        } else if (m.algorithm === 'apriori') {
          const rules = (m.details.rules as Array<{ antecedent: string[]; consequent: string[]; lift: number; confidence: number }>) || [];
          const topStr = rules
            .slice(0, 6)
            .map((r) => `${r.antecedent.join('+')} -> ${r.consequent.join('+')} (Lift ${r.lift}x, Conf ${(r.confidence * 100).toFixed(0)}%)`)
            .join(' | ');
          techRows.push([m.name, 'Reglas principales', topStr || 'Sin reglas']);
        } else if (m.algorithm === 'decision_tree') {
          const ext = (m.details.extractedRules as Array<{ conditions: string[]; predictedLabel: string; probability: number }>) || [];
          const treeStr = ext
            .slice(0, 5)
            .map((r) => `${r.conditions.join(' Y ')} -> ${r.predictedLabel} (${(r.probability * 100).toFixed(0)}%)`)
            .join(' | ');
          techRows.push([m.name, 'Reglas CART', treeStr || 'Ver arbol']);
        } else {
          techRows.push([
            m.name,
            ALGORITHM_META[m.algorithm].shortTitle,
            Object.entries(m.metrics).map(([k, v]) => `${k}=${v}`).join(', '),
          ]);
        }
      }
      addTable(['Modelo', 'Artefacto', 'Detalle Tecnico'], techRows, [23, 23, 23], 7.0);
    }
  } else {
    // Executive Visual Report
    const sectorName =
      project.business.sector === 'Otro'
        ? project.business.customSector || 'General'
        : project.business.sector;
    addHeaderBanner(
      `Informe Ejecutivo de Decisiones — ${project.name}`,
      `${project.business.companyName || sectorName} · Sector ${sectorName} | ${new Date().toLocaleDateString('es-CO')}`
    );

    drawScorecardRow();

    addSection(
      '1. Resumen Ejecutivo Integral',
      `${effectiveSummary}\n\nTrazabilidad muestral: ${traceability.reconciliationSummary}${unitInfo ? ` | Unidad de analisis: ${unitInfo.unitOfAnalysis}` : ''}.`,
      'Vision gerencial'
    );

    if (project.kpis.length > 0) {
      addSectionHeading('2. Tablero de Indicadores Principales (KPI)');
      addTable(
        ['Indicador KPI', 'Valor Actual', 'Unidad', 'Interpretacion'],
        project.kpis.map((k) => [
          k.name,
          k.value !== null ? k.value.toLocaleString('es-CO', { maximumFractionDigits: 2 }) : 'N/A',
          k.unit || '-',
          k.description || k.status,
        ]),
        [166, 25, 46],
        8.0
      );
    }

    if (primaryTable) {
      addSectionHeading('3. Panorama Visual de Datos, Calidad y Hallazgos Exploratorios');
      drawDataCompositionCharts(primaryTable);
      drawQuality7DimChart();
      drawEdaVisualCharts(primaryTable);
    }

    addSection(
      '4–5. Oportunidades Estrategicas y Riesgos Prioritarios',
      [
        'Oportunidades identificadas:',
        ...effectiveOpps.map((o) => `- ${o}`),
        '',
        'Riesgos y alertas operativas:',
        ...effectiveRisks.map((r) => `- ${r}`),
      ].join('\n')
    );

    if (project.modelRuns.length > 0) {
      addSectionHeading('6. Resultados Visuales y Validacion de Modelos');
      addSectionText(projectEvidence.overallVerdict);
      const kmeansModels = project.modelRuns.filter((m) => m.algorithm === 'kmeans');
      if (kmeansModels.length > 0) {
        drawKMeansVisuals(kmeansModels[0]);
        const kmClusters = (kmeansModels[0].details.clusters as Array<{ cluster: number; size: number; pct: number }>) || [];
        addTable(
          ['Grupo', 'Segmento Identificado', 'Registros', '%', 'Perfil'],
          kmClusters.map((c) => [
            `#${c.cluster}`,
            getSegmentDisplayName(kmeansModels[0], c.cluster),
            String(c.size),
            `${c.pct}%`,
            getSegmentDescription(kmeansModels[0], c.cluster),
          ]),
          [23, 23, 23],
          7.4
        );
      }
      const regModels = project.modelRuns.filter((m) => m.algorithm === 'simple_linear' || m.algorithm === 'multiple_linear');
      if (regModels[0]) drawRegressionVisuals(regModels[0]);
      const clsModels = project.modelRuns.filter((m) => m.algorithm === 'logistic' || m.algorithm === 'decision_tree');
      if (clsModels[0]) drawClassificationVisuals(clsModels[0]);
      const apModels = project.modelRuns.filter((m) => m.algorithm === 'apriori');
      if (apModels[0]) drawAprioriVisuals(apModels[0]);
    }

    addSectionHeading('7–9. Estrategias Recomendadas, Evidencia y Hoja de Ruta', 'Plan de accion');
    if (synthesis.hasSufficientEvidence && effectiveStrategies.length > 0) {
      drawStrategyOverviewChart(effectiveStrategies);
      addTable(
        ['Estrategia', 'Segmento Objetivo', 'Resultado Observado / Hipotesis', 'Accion y Responsable', 'KPI y Validacion'],
        effectiveStrategies.map((s) => [
          s.name,
          s.targetSegment,
          s.observedResult || s.statisticalFinding,
          `${s.proposedAction}\nCanal: ${s.channel}${s.responsibleRole ? `\nResp: ${s.responsibleRole}` : ''}`,
          `${s.trackingKpi}\n[${s.priority} · ${s.horizon}]`,
        ]),
        [166, 25, 46],
        7.3
      );
    } else {
      addSectionText(
        `Veredicto de Evidencia Analitica: ${synthesis.evidenceSummary}\n\nProximos pasos recomendados:\n` +
          synthesis.methodologicalNextSteps.map((s) => `- ${s}`).join('\n')
      );
    }
  }

  // Footer with page numbering on every page
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    doc.setDrawColor(228, 228, 231);
    doc.line(margin, pageH - 30, pageW - margin, pageH - 30);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(120, 120, 130);
    doc.text(safeText(`NEXUS Analytics · ${project.name} · Evidencia estadistica trazable`), margin, pageH - 18);
    doc.text(`Pagina ${p} de ${totalPages}`, pageW - margin, pageH - 18, { align: 'right' });
  }

  return doc;
}

export function generatePdfReport(project: NexusProject, reportType: 'academic' | 'executive') {
  const doc = buildPdfDocument(project, reportType);
  doc.save(
    `NEXUS_${reportType === 'academic' ? 'Informe_Academico' : 'Informe_Ejecutivo'}_${project.name.replace(/\s+/g, '_')}.pdf`
  );
}
