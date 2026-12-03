import { BusinessRule, ColumnMeta, DataTable, KpiDefinition, SectorId } from '../types/nexus';
import {
  classifyCorrelationPair,
  CorrelationPairAnalysis,
  detectUnitOfAnalysis,
} from './analyticalIntelligence';
import { parseNumberSafe, uid } from './dataEngine';

export interface NumericStats {
  column: string;
  n: number;
  missing: number;
  missingPct: number;
  mean: number;
  median: number;
  q2: number;
  mode: number | null;
  min: number;
  max: number;
  range: number;
  variance: number;
  stdDev: number;
  cv: number | null; // %
  cvMeaningful: boolean;
  q1: number;
  q3: number;
  p5: number;
  p10: number;
  p25: number;
  p75: number;
  p90: number;
  p95: number;
  iqr: number;
  iqrMultiplier: number;
  skewness: number | null;
  kurtosis: number | null;
  outliersIqrCount: number;
  outliersIqrPct: number;
  outliersZCount: number;
  iqrLowerFence: number;
  iqrUpperFence: number;
  ruleViolations: number;
}

export interface CategoricalFrequency {
  value: string;
  count: number;
  relative: number;
  pct: number;
}

export interface CategoricalStats {
  column: string;
  n: number;
  missing: number;
  missingPct: number;
  uniqueCount: number;
  mode: string | null;
  frequencies: CategoricalFrequency[];
  leastFrequent: CategoricalFrequency[];
}

export interface BoxplotGroupStats {
  group: string;
  count: number;
  min: number;
  max: number;
  q1: number;
  q2: number;
  q3: number;
  iqr: number;
  lowerFence: number;
  upperFence: number;
  lowerWhisker: number;
  upperWhisker: number;
  mean: number;
  outliers: number[];
}

export interface TemporalSummary {
  column: string;
  validCount: number;
  missingCount: number;
  missingPct: number;
  startDate: string;
  endDate: string;
  spanDays: number;
  spanLabel: string;
  periodCount: number;
  peakPeriod: { period: string; count: number } | null;
  lowestPeriod: { period: string; count: number } | null;
  trendDirection: 'creciente' | 'decreciente' | 'estable';
  trendChangePct: number;
  seasonalityHint: string;
  series: Array<{ period: string; value: number; count: number }>;
}

export interface HistogramBin {
  label: string;
  min: number;
  max: number;
  count: number;
  density: number;
}

function percentileSorted(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  if (sorted.length === 1) return sorted[0];
  const idx = (sorted.length - 1) * p;
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  const weight = idx - lo;
  return sorted[lo] * (1 - weight) + sorted[hi] * weight;
}

export function extractNumericValues(table: DataTable, column: string): number[] {
  const out: number[] = [];
  for (const r of table.rows) {
    const n = parseNumberSafe(r[column], table.decimalSeparator || '.');
    if (n !== null) out.push(n);
  }
  return out;
}

export function computeNumericStats(
  table: DataTable,
  colMeta: ColumnMeta,
  rules: BusinessRule[] = [],
  iqrMultiplier = 1.5
): NumericStats | null {
  const vals = extractNumericValues(table, colMeta.name);
  const n = vals.length;
  const total = table.rows.length;
  const missing = total - n;
  const missingPct = total > 0 ? (missing / total) * 100 : 0;

  if (n === 0) return null;

  const mult = Number.isFinite(iqrMultiplier) && iqrMultiplier > 0 ? iqrMultiplier : 1.5;
  const sorted = [...vals].sort((a, b) => a - b);
  const min = sorted[0];
  const max = sorted[n - 1];
  const range = max - min;
  const sum = vals.reduce((a, b) => a + b, 0);
  const mean = sum / n;
  const median = percentileSorted(sorted, 0.5);
  const q1 = percentileSorted(sorted, 0.25);
  const q3 = percentileSorted(sorted, 0.75);
  const p5 = percentileSorted(sorted, 0.05);
  const p10 = percentileSorted(sorted, 0.1);
  const p90 = percentileSorted(sorted, 0.9);
  const p95 = percentileSorted(sorted, 0.95);
  const iqr = q3 - q1;

  // Mode (most frequent rounded to 4 decimals)
  const freqMap = new Map<number, number>();
  let bestMode: number | null = null;
  let bestCount = 1;
  for (const v of vals) {
    const key = Math.round(v * 10000) / 10000;
    const c = (freqMap.get(key) || 0) + 1;
    freqMap.set(key, c);
    if (c > bestCount) {
      bestCount = c;
      bestMode = key;
    }
  }

  const sqDiffs = vals.reduce((acc, v) => acc + (v - mean) ** 2, 0);
  const variance = n > 1 ? sqDiffs / (n - 1) : 0;
  const stdDev = Math.sqrt(variance);
  const cvMeaningful = mean !== 0 && min >= 0 && colMeta.type !== 'binary';
  const cv = cvMeaningful ? (stdDev / Math.abs(mean)) * 100 : null;

  // Skewness & excess kurtosis
  let skewness: number | null = null;
  let kurtosis: number | null = null;
  if (n >= 3 && stdDev > 0) {
    const m3 = vals.reduce((acc, v) => acc + ((v - mean) / stdDev) ** 3, 0) / n;
    skewness = m3;
    if (n >= 4) {
      const m4 = vals.reduce((acc, v) => acc + ((v - mean) / stdDev) ** 4, 0) / n;
      kurtosis = m4 - 3;
    }
  }

  const iqrLowerFence = q1 - mult * iqr;
  const iqrUpperFence = q3 + mult * iqr;
  let outliersIqrCount = 0;
  let outliersZCount = 0;
  for (const v of vals) {
    if (v < iqrLowerFence || v > iqrUpperFence) outliersIqrCount++;
    if (stdDev > 0 && Math.abs((v - mean) / stdDev) > 3) outliersZCount++;
  }
  const outliersIqrPct = n > 0 ? (outliersIqrCount / n) * 100 : 0;

  // Compare against active business rules targeting this column
  let ruleViolations = 0;
  const matchingRules = rules.filter(
    (r) => r.confirmed && (!r.column || r.column === colMeta.name) && (!r.tableId || r.tableId === table.id)
  );
  if (matchingRules.length > 0) {
    for (const v of vals) {
      for (const rule of matchingRules) {
        if (rule.operator === 'gt' && rule.minValue !== undefined && !(v > rule.minValue)) ruleViolations++;
        else if (rule.operator === 'gte' && rule.minValue !== undefined && !(v >= rule.minValue)) ruleViolations++;
        else if (rule.operator === 'lt' && rule.maxValue !== undefined && !(v < rule.maxValue)) ruleViolations++;
        else if (rule.operator === 'lte' && rule.maxValue !== undefined && !(v <= rule.maxValue)) ruleViolations++;
        else if (
          rule.operator === 'between' &&
          rule.minValue !== undefined &&
          rule.maxValue !== undefined &&
          (v < rule.minValue || v > rule.maxValue)
        ) {
          ruleViolations++;
        }
      }
    }
  }

  return {
    column: colMeta.name,
    n,
    missing,
    missingPct,
    mean,
    median,
    q2: median,
    mode: bestMode,
    min,
    max,
    range,
    variance,
    stdDev,
    cv,
    cvMeaningful,
    q1,
    q3,
    p5,
    p10,
    p25: q1,
    p75: q3,
    p90,
    p95,
    iqr,
    iqrMultiplier: mult,
    skewness,
    kurtosis,
    outliersIqrCount,
    outliersIqrPct,
    outliersZCount,
    iqrLowerFence,
    iqrUpperFence,
    ruleViolations,
  };
}

export function computeCategoricalStats(table: DataTable, colMeta: ColumnMeta): CategoricalStats {
  const counts = new Map<string, number>();
  let missing = 0;
  let n = 0;

  for (const r of table.rows) {
    const v = r[colMeta.name];
    if (v === null || v === undefined || String(v).trim() === '') {
      missing++;
    } else {
      n++;
      const s = String(v).trim();
      counts.set(s, (counts.get(s) || 0) + 1);
    }
  }

  const total = table.rows.length || 1;
  const frequencies: CategoricalFrequency[] = Array.from(counts.entries())
    .sort((a, b) => b[1] - a[1])
    .map(([value, count]) => ({
      value,
      count,
      relative: n > 0 ? count / n : 0,
      pct: n > 0 ? (count / n) * 100 : 0,
    }));

  const leastFrequent = [...frequencies].reverse().slice(0, 5);

  return {
    column: colMeta.name,
    n,
    missing,
    missingPct: (missing / total) * 100,
    uniqueCount: counts.size,
    mode: frequencies[0]?.value ?? null,
    frequencies,
    leastFrequent,
  };
}

export function computeBoxplotStats(
  table: DataTable,
  numCol: string,
  groupCol?: string,
  iqrMultiplier = 1.5,
  maxGroups = 8
): BoxplotGroupStats[] {
  const dec = table.decimalSeparator || '.';
  const mult = Number.isFinite(iqrMultiplier) && iqrMultiplier > 0 ? iqrMultiplier : 1.5;
  const buckets = new Map<string, number[]>();

  for (const r of table.rows) {
    const val = parseNumberSafe(r[numCol], dec);
    if (val === null) continue;
    const grp = groupCol
      ? r[groupCol] !== null && r[groupCol] !== undefined && String(r[groupCol]).trim() !== ''
        ? String(r[groupCol]).trim()
        : 'Sin dato'
      : numCol;
    const list = buckets.get(grp) || [];
    list.push(val);
    buckets.set(grp, list);
  }

  const orderedEntries = Array.from(buckets.entries())
    .filter(([, vals]) => vals.length > 0)
    .sort((a, b) => b[1].length - a[1].length)
    .slice(0, groupCol ? maxGroups : 1);

  return orderedEntries.map(([group, vals]) => {
    const sorted = [...vals].sort((a, b) => a - b);
    const min = sorted[0];
    const max = sorted[sorted.length - 1];
    const q1 = percentileSorted(sorted, 0.25);
    const q2 = percentileSorted(sorted, 0.5);
    const q3 = percentileSorted(sorted, 0.75);
    const iqr = q3 - q1;
    const lowerFence = q1 - mult * iqr;
    const upperFence = q3 + mult * iqr;
    const inside = sorted.filter((v) => v >= lowerFence && v <= upperFence);
    const lowerWhisker = inside.length > 0 ? inside[0] : min;
    const upperWhisker = inside.length > 0 ? inside[inside.length - 1] : max;
    const outliers = sorted.filter((v) => v < lowerFence || v > upperFence);
    const mean = vals.reduce((a, b) => a + b, 0) / vals.length;

    return {
      group,
      count: vals.length,
      min,
      max,
      q1,
      q2,
      q3,
      iqr,
      lowerFence,
      upperFence,
      lowerWhisker,
      upperWhisker,
      mean,
      outliers,
    };
  });
}

export function computeHistogram(vals: number[], binsCount = 12): HistogramBin[] {
  if (vals.length === 0) return [];
  const min = Math.min(...vals);
  const max = Math.max(...vals);
  if (min === max) {
    return [{ label: `${min.toFixed(2)}`, min, max, count: vals.length, density: 1 }];
  }
  const k = Math.max(4, Math.min(24, binsCount));
  const width = (max - min) / k;
  const bins: HistogramBin[] = [];
  for (let i = 0; i < k; i++) {
    const bMin = min + i * width;
    const bMax = i === k - 1 ? max : min + (i + 1) * width;
    bins.push({
      label: `${formatCompact(bMin)}–${formatCompact(bMax)}`,
      min: bMin,
      max: bMax,
      count: 0,
      density: 0,
    });
  }
  for (const v of vals) {
    let idx = Math.floor((v - min) / width);
    if (idx >= k) idx = k - 1;
    if (idx < 0) idx = 0;
    bins[idx].count++;
  }
  const n = vals.length;
  for (const b of bins) {
    b.density = b.count / (n * width || 1);
  }
  return bins;
}

export function formatCompact(num: number): string {
  if (!Number.isFinite(num)) return '0';
  if (Math.abs(num) >= 1_000_000) return `${(num / 1_000_000).toFixed(1)}M`;
  if (Math.abs(num) >= 1_000) return `${(num / 1_000).toFixed(1)}k`;
  if (Number.isInteger(num)) return String(num);
  return num.toFixed(2);
}

function rankArray(arr: number[]): number[] {
  const indexed = arr.map((v, i) => ({ v, i })).sort((a, b) => a.v - b.v);
  const ranks = new Array<number>(arr.length);
  let i = 0;
  while (i < indexed.length) {
    let j = i;
    while (j + 1 < indexed.length && indexed[j + 1].v === indexed[i].v) j++;
    const avgRank = (i + j) / 2 + 1;
    for (let k = i; k <= j; k++) ranks[indexed[k].i] = avgRank;
    i = j + 1;
  }
  return ranks;
}

export function pearsonCorrelation(x: number[], y: number[]): number {
  const n = Math.min(x.length, y.length);
  if (n < 2) return 0;
  let sx = 0;
  let sy = 0;
  for (let i = 0; i < n; i++) {
    sx += x[i];
    sy += y[i];
  }
  const mx = sx / n;
  const my = sy / n;
  let num = 0;
  let dx = 0;
  let dy = 0;
  for (let i = 0; i < n; i++) {
    const a = x[i] - mx;
    const b = y[i] - my;
    num += a * b;
    dx += a * a;
    dy += b * b;
  }
  const denom = Math.sqrt(dx * dy);
  return denom > 0 ? num / denom : 0;
}

export function computeCorrelationMatrix(
  table: DataTable,
  columns: string[],
  method: 'pearson' | 'spearman' = 'pearson'
): { columns: string[]; matrix: number[][] } {
  const dec = table.decimalSeparator || '.';
  const nCols = columns.length;
  const matrix: number[][] = Array.from({ length: nCols }, () => new Array(nCols).fill(0));

  for (let i = 0; i < nCols; i++) {
    matrix[i][i] = 1;
    for (let j = i + 1; j < nCols; j++) {
      const xs: number[] = [];
      const ys: number[] = [];
      for (const r of table.rows) {
        const vx = parseNumberSafe(r[columns[i]], dec);
        const vy = parseNumberSafe(r[columns[j]], dec);
        if (vx !== null && vy !== null) {
          xs.push(vx);
          ys.push(vy);
        }
      }
      const corr =
        xs.length < 3
          ? 0
          : method === 'spearman'
            ? pearsonCorrelation(rankArray(xs), rankArray(ys))
            : pearsonCorrelation(xs, ys);
      const rounded = Number(corr.toFixed(4));
      matrix[i][j] = rounded;
      matrix[j][i] = rounded;
    }
  }
  return { columns, matrix };
}

export function computeCrossTab(
  table: DataTable,
  rowCol: string,
  colCol: string,
  maxCategories = 8
): { rowValues: string[]; colValues: string[]; counts: number[][]; total: number } {
  const rowCounts = new Map<string, number>();
  const colCounts = new Map<string, number>();
  for (const r of table.rows) {
    const rv = r[rowCol] !== null && r[rowCol] !== undefined ? String(r[rowCol]) : 'Sin dato';
    const cv = r[colCol] !== null && r[colCol] !== undefined ? String(r[colCol]) : 'Sin dato';
    rowCounts.set(rv, (rowCounts.get(rv) || 0) + 1);
    colCounts.set(cv, (colCounts.get(cv) || 0) + 1);
  }
  const rowValues = Array.from(rowCounts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, maxCategories)
    .map((e) => e[0]);
  const colValues = Array.from(colCounts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, maxCategories)
    .map((e) => e[0]);

  const counts = rowValues.map(() => new Array(colValues.length).fill(0));
  let total = 0;
  for (const r of table.rows) {
    const rv = r[rowCol] !== null && r[rowCol] !== undefined ? String(r[rowCol]) : 'Sin dato';
    const cv = r[colCol] !== null && r[colCol] !== undefined ? String(r[colCol]) : 'Sin dato';
    const ri = rowValues.indexOf(rv);
    const ci = colValues.indexOf(cv);
    if (ri >= 0 && ci >= 0) {
      counts[ri][ci]++;
      total++;
    }
  }
  return { rowValues, colValues, counts, total };
}

export function computeTemporalSeries(
  table: DataTable,
  dateCol: string,
  valueCol?: string,
  agg: 'count' | 'sum' | 'mean' = 'count'
): Array<{ period: string; value: number; count: number }> {
  const buckets = new Map<string, { sum: number; count: number }>();
  const dec = table.decimalSeparator || '.';
  for (const r of table.rows) {
    const dRaw = r[dateCol];
    if (!dRaw) continue;
    const d = new Date(String(dRaw));
    if (isNaN(d.getTime())) continue;
    const period = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
    const entry = buckets.get(period) || { sum: 0, count: 0 };
    entry.count++;
    if (valueCol) {
      const v = parseNumberSafe(r[valueCol], dec);
      if (v !== null) entry.sum += v;
    }
    buckets.set(period, entry);
  }
  return Array.from(buckets.entries())
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([period, { sum, count }]) => ({
      period,
      count,
      value:
        agg === 'count'
          ? count
          : agg === 'sum'
            ? Number(sum.toFixed(2))
            : Number((count > 0 ? sum / count : 0).toFixed(2)),
    }));
}

export function computeTemporalSummary(table: DataTable, dateCol: string): TemporalSummary | null {
  const dates: number[] = [];
  for (const r of table.rows) {
    const raw = r[dateCol];
    if (!raw) continue;
    const d = new Date(String(raw));
    if (!isNaN(d.getTime())) dates.push(d.getTime());
  }
  const total = table.rows.length || 1;
  const validCount = dates.length;
  const missingCount = table.rows.length - validCount;
  if (validCount === 0) return null;

  const minTs = Math.min(...dates);
  const maxTs = Math.max(...dates);
  const startDate = new Date(minTs).toISOString().slice(0, 10);
  const endDate = new Date(maxTs).toISOString().slice(0, 10);
  const spanDays = Math.max(0, Math.round((maxTs - minTs) / (1000 * 60 * 60 * 24)));
  const monthsApprox = (spanDays / 30.4375).toFixed(1);
  const spanLabel =
    spanDays >= 30 ? `${spanDays.toLocaleString('es-CO')} días (~${monthsApprox} meses)` : `${spanDays} días`;

  const series = computeTemporalSeries(table, dateCol, undefined, 'count');
  const sortedByCount = [...series].sort((a, b) => b.count - a.count);
  const peakPeriod = sortedByCount[0] ? { period: sortedByCount[0].period, count: sortedByCount[0].count } : null;
  const lowestPeriod = sortedByCount[sortedByCount.length - 1]
    ? { period: sortedByCount[sortedByCount.length - 1].period, count: sortedByCount[sortedByCount.length - 1].count }
    : null;

  let trendDirection: 'creciente' | 'decreciente' | 'estable' = 'estable';
  let trendChangePct = 0;
  if (series.length >= 2) {
    const mid = Math.floor(series.length / 2);
    const firstHalfAvg = series.slice(0, mid).reduce((a, b) => a + b.count, 0) / Math.max(1, mid);
    const secondHalfAvg = series.slice(mid).reduce((a, b) => a + b.count, 0) / Math.max(1, series.length - mid);
    if (firstHalfAvg > 0) {
      trendChangePct = Number((((secondHalfAvg - firstHalfAvg) / firstHalfAvg) * 100).toFixed(1));
      if (trendChangePct > 8) trendDirection = 'creciente';
      else if (trendChangePct < -8) trendDirection = 'decreciente';
    }
  }

  let seasonalityHint = 'Periodo único o insuficiente para evaluar estacionalidad mensual.';
  if (series.length >= 4 && peakPeriod && lowestPeriod && lowestPeriod.count > 0) {
    const ratio = peakPeriod.count / lowestPeriod.count;
    seasonalityHint =
      ratio >= 1.5
        ? `Variación marcada entre periodos: "${peakPeriod.period}" (${peakPeriod.count} registros) supera en ${ratio.toFixed(1)}× a "${lowestPeriod.period}" (${lowestPeriod.count}).`
        : `Distribución mensual relativamente uniforme entre "${lowestPeriod.period}" (${lowestPeriod.count}) y "${peakPeriod.period}" (${peakPeriod.count}).`;
  }

  return {
    column: dateCol,
    validCount,
    missingCount,
    missingPct: (missingCount / total) * 100,
    startDate,
    endDate,
    spanDays,
    spanLabel,
    periodCount: series.length,
    peakPeriod,
    lowestPeriod,
    trendDirection,
    trendChangePct,
    seasonalityHint,
    series,
  };
}

export function interpretNumericStatsPlain(s: NumericStats): string[] {
  const lines: string[] = [];
  const gap = Math.abs(s.mean - s.median);
  const relGap = s.median !== 0 ? gap / Math.abs(s.median) : 0;

  if (relGap > 0.15) {
    lines.push(
      `El promedio (${formatCompact(s.mean)}) se aleja de la mediana (${formatCompact(s.median)}), lo que indica que valores extremos ${s.mean > s.median ? 'altos elevan' : 'bajos reducen'} la media; la mediana describe mejor el caso típico.`
    );
  } else {
    lines.push(
      `La media (${formatCompact(s.mean)}) y la mediana (${formatCompact(s.median)}) son cercanas, sugiriendo un centro equilibrado. El 50% central se ubica entre ${formatCompact(s.q1)} y ${formatCompact(s.q3)}.`
    );
  }

  if (s.cv !== null) {
    if (s.cv < 15) {
      lines.push(`Baja dispersión relativa (CV = ${s.cv.toFixed(1)}%): los registros son muy homogéneos alrededor del promedio.`);
    } else if (s.cv <= 35) {
      lines.push(`Dispersión moderada (CV = ${s.cv.toFixed(1)}%): existe variabilidad habitual sin fragmentación extrema.`);
    } else {
      lines.push(`Alta heterogeneidad (CV = ${s.cv.toFixed(1)}%): hay diferencias marcadas entre registros bajos y altos, ideal para segmentación.`);
    }
  } else {
    lines.push(`Desviación estándar de ${formatCompact(s.stdDev)} dentro de un rango observado entre ${formatCompact(s.min)} y ${formatCompact(s.max)}.`);
  }

  if (s.skewness !== null) {
    if (s.skewness > 1) {
      lines.push(`Asimetría positiva pronunciada (${s.skewness.toFixed(2)}): la mayoría de observaciones se concentra en valores bajos/medios con una cola derecha larga.`);
    } else if (s.skewness < -1) {
      lines.push(`Asimetría negativa pronunciada (${s.skewness.toFixed(2)}): la cola se extiende hacia valores bajos.`);
    }
  }

  if (s.outliersIqrCount > 0) {
    lines.push(
      `Se identificaron ${s.outliersIqrCount} valores atípicos (${s.outliersIqrPct.toFixed(1)}%) fuera del rango [${formatCompact(s.iqrLowerFence)}, ${formatCompact(s.iqrUpperFence)}] (${s.iqrMultiplier}×IQR). Conviene revisarlos antes de eliminar o acotar.`
    );
  } else {
    lines.push(`No se detectaron valores atípicos fuera del criterio ${s.iqrMultiplier}×IQR.`);
  }

  return lines;
}

export function interpretCategoricalStatsPlain(c: CategoricalStats): string[] {
  const lines: string[] = [];
  if (c.frequencies.length === 0) {
    return [`La variable "${c.column}" no presenta categorías válidas registradas.`];
  }
  const top = c.frequencies[0];
  const low = c.leastFrequent[0];
  lines.push(
    `Tiene ${c.uniqueCount} categorías distintas sobre ${c.n.toLocaleString('es-CO')} registros válidos${c.missing > 0 ? ` (${c.missingPct.toFixed(1)}% faltantes)` : ''}.`
  );
  lines.push(
    `La categoría predominante es "${top.value}" con ${top.count.toLocaleString('es-CO')} casos (${top.pct.toFixed(1)}% del total).`
  );
  if (low && c.uniqueCount > 1) {
    lines.push(
      `La categoría menos frecuente es "${low.value}" con ${low.count.toLocaleString('es-CO')} registros (${low.pct.toFixed(1)}%).`
    );
  }
  if (top.pct >= 75) {
    lines.push(`Alta concentración en una sola categoría (${top.pct.toFixed(1)}%); tenlo en cuenta si la usas en modelos clasificadores.`);
  }
  return lines;
}

export function interpretTemporalSummaryPlain(t: TemporalSummary): string[] {
  const lines: string[] = [
    `Cubre desde ${t.startDate} hasta ${t.endDate} (${t.spanLabel}) distribuidos en ${t.periodCount} periodos mensuales.`,
    `Tendencia general ${t.trendDirection}${t.trendChangePct !== 0 ? ` (${t.trendChangePct > 0 ? '+' : ''}${t.trendChangePct}% entre primera y segunda mitad del periodo)` : ''}.`,
    t.seasonalityHint,
  ];
  if (t.missingCount > 0) {
    lines.push(`Presenta ${t.missingCount} fechas faltantes o no interpretables (${t.missingPct.toFixed(1)}%).`);
  }
  return lines;
}

export function interpretCorrelationMatrixPlain(
  columns: string[],
  matrix: number[][]
): {
  topPositive: Array<{ a: string; b: string; r: number }>;
  topNegative: Array<{ a: string; b: string; r: number }>;
  summaryNotes: string[];
  substantivePairs: CorrelationPairAnalysis[];
  tautologyPairs: CorrelationPairAnalysis[];
} {
  const pairs: CorrelationPairAnalysis[] = [];
  for (let i = 0; i < columns.length; i++) {
    for (let j = i + 1; j < columns.length; j++) {
      const r = matrix[i][j] ?? 0;
      pairs.push(classifyCorrelationPair(columns[i], columns[j], r));
    }
  }
  const substantivePairs = pairs
    .filter((p) => p.category === 'substantive' && Math.abs(p.r) > 0.15)
    .sort((x, y) => Math.abs(y.r) - Math.abs(x.r));
  const tautologyPairs = pairs
    .filter((p) => p.category !== 'substantive' && Math.abs(p.r) > 0.2)
    .sort((x, y) => Math.abs(y.r) - Math.abs(x.r));

  const topPositive = substantivePairs
    .filter((p) => p.r > 0.15)
    .sort((x, y) => y.r - x.r)
    .slice(0, 4)
    .map(({ a, b, r }) => ({ a, b, r }));
  const topNegative = substantivePairs
    .filter((p) => p.r < -0.15)
    .sort((x, y) => x.r - y.r)
    .slice(0, 4)
    .map(({ a, b, r }) => ({ a, b, r }));

  const summaryNotes: string[] = [];
  if (topPositive[0]) {
    summaryNotes.push(
      `Asociación sustantiva positiva más fuerte: "${topPositive[0].a}" y "${topPositive[0].b}" (${topPositive[0].r.toFixed(3)}).`
    );
  }
  if (topNegative[0]) {
    summaryNotes.push(
      `Asociación sustantiva negativa más marcada: "${topNegative[0].a}" y "${topNegative[0].b}" (${topNegative[0].r.toFixed(3)}).`
    );
  }
  if (tautologyPairs.length > 0) {
    const ex = tautologyPairs[0];
    summaryNotes.push(
      `Se identificaron ${tautologyPairs.length} par(es) por definición matemática o escala redundante (ej. "${ex.a}" vs "${ex.b}", r=${ex.r.toFixed(3)}: ${ex.warning || 'fórmula derivada'}); no deben interpretarse como hallazgos independientes.`
    );
  }
  if (topPositive.length === 0 && topNegative.length === 0) {
    summaryNotes.push(
      'No se observan asociaciones lineales/monótonas sustantivas fuertes (> 0.15 o < −0.15) entre variables conceptualmente independientes.'
    );
  }
  summaryNotes.push(
    'Un valor cercano a 0 solo descarta relación lineal/monótona (no relaciones curvas o no lineales), y ninguna correlación demuestra causalidad por sí sola.'
  );
  return { topPositive, topNegative, summaryNotes, substantivePairs, tautologyPairs };
}

export function computeKpiValue(
  table: DataTable,
  spec: Omit<KpiDefinition, 'id' | 'value' | 'status'>
): { value: number | null; status: 'calculated' | 'missing_data' } {
  const colExists = table.columns.some((c) => c.name === spec.column);
  if (!colExists) return { value: null, status: 'missing_data' };

  const filteredRows =
    spec.filterColumn && spec.filterValue !== undefined && spec.filterValue !== ''
      ? table.rows.filter((r) => String(r[spec.filterColumn!] ?? '') === spec.filterValue)
      : table.rows;

  if (filteredRows.length === 0) return { value: null, status: 'missing_data' };

  if (spec.aggregation === 'count') {
    const nonNull = filteredRows.filter((r) => r[spec.column] !== null && r[spec.column] !== undefined).length;
    return { value: nonNull, status: 'calculated' };
  }
  if (spec.aggregation === 'nunique') {
    const uniq = new Set(
      filteredRows
        .map((r) => r[spec.column])
        .filter((v) => v !== null && v !== undefined && String(v).trim() !== '')
        .map((v) => String(v))
    );
    return { value: uniq.size, status: 'calculated' };
  }

  const dec = table.decimalSeparator || '.';
  const nums = filteredRows
    .map((r) => parseNumberSafe(r[spec.column], dec))
    .filter((n): n is number => n !== null);
  if (nums.length === 0) return { value: null, status: 'missing_data' };

  if (spec.aggregation === 'sum') {
    return { value: Number(nums.reduce((a, b) => a + b, 0).toFixed(2)), status: 'calculated' };
  }
  if (spec.aggregation === 'mean') {
    return { value: Number((nums.reduce((a, b) => a + b, 0) / nums.length).toFixed(2)), status: 'calculated' };
  }
  if (spec.aggregation === 'median') {
    const s = [...nums].sort((a, b) => a - b);
    return { value: Number(percentileSorted(s, 0.5).toFixed(2)), status: 'calculated' };
  }
  if (spec.aggregation === 'ratio' && spec.denominatorColumn) {
    const denomNums = filteredRows
      .map((r) => parseNumberSafe(r[spec.denominatorColumn!], dec))
      .filter((n): n is number => n !== null);
    const numSum = nums.reduce((a, b) => a + b, 0);
    const denSum = denomNums.reduce((a, b) => a + b, 0);
    if (denSum === 0) return { value: null, status: 'missing_data' };
    return { value: Number((numSum / denSum).toFixed(4)), status: 'calculated' };
  }
  return { value: null, status: 'missing_data' };
}

export function suggestSectorKpis(sector: SectorId | string, tables: DataTable[]): KpiDefinition[] {
  if (tables.length === 0) return [];
  const kpis: KpiDefinition[] = [];
  const sLower = sector.toLowerCase();

  for (const table of tables) {
    const cols = table.columns;
    const unitInfo = detectUnitOfAnalysis(table, { sector: sector as SectorId });
    const isNum = (c?: ColumnMeta) =>
      Boolean(c && (c.type === 'numeric_continuous' || c.type === 'numeric_discrete'));
    const findCol = (regex: RegExp) => cols.find((c) => regex.test(c.name.toLowerCase()));
    const findNumCol = (regex: RegExp) => cols.find((c) => isNum(c) && regex.test(c.name.toLowerCase()));

    // Sector-aware Advertising / Marketing Campaigns KPIs (weighted global + average distinction!)
    if (unitInfo.domain === 'advertising' || sLower.includes('market') || sLower.includes('public')) {
      const spendCol = findNumCol(/^(spend|gasto|inversion|cost|costo)$/);
      const budgetCol = findNumCol(/^(budget|presupuesto)$/);
      const impCol = findNumCol(/^(impressions|impresiones)$/);
      const clkCol = findNumCol(/^(clicks|clics)$/);
      const convCol = findNumCol(/^(conversions|conversiones)$/);
      const revCol = findNumCol(/^(revenue|ingresos|ingreso)$/);
      const ctrCol = findNumCol(/^(ctr|click_through)$/);
      const cpaCol = findNumCol(/^(cpa|cost_per_acquisition)$/);
      const roasCol = findNumCol(/^(roas|roi)$/);
      const campCol = findCol(/(campaign_id|id_campana|campaign_name|nombre_campana)/);

      if (campCol) {
        const res = computeKpiValue(table, { name: 'Campañas analizadas', tableId: table.id, column: campCol.name, aggregation: 'nunique', unit: 'campañas', description: `Conteo único en ${campCol.name}` });
        kpis.push({ id: uid('kpi'), name: 'Campañas analizadas', tableId: table.id, column: campCol.name, aggregation: 'nunique', unit: 'campañas', description: `Unidades únicas en ${campCol.name}`, ...res });
      }
      if (spendCol) {
        const res = computeKpiValue(table, { name: 'Inversión ejecutada total', tableId: table.id, column: spendCol.name, aggregation: 'sum', unit: 'u.m.', description: `Suma de ${spendCol.name}` });
        kpis.push({ id: uid('kpi'), name: 'Inversión ejecutada total', tableId: table.id, column: spendCol.name, aggregation: 'sum', unit: 'u.m.', description: `Suma acumulada de ${spendCol.name} (sin asumir moneda no declarada)`, ...res });
      }
      if (budgetCol && spendCol) {
        const execPct = computeKpiValue(table, { name: 'Ejecución presupuestal global', tableId: table.id, column: spendCol.name, denominatorColumn: budgetCol.name, aggregation: 'ratio', unit: 'ratio', description: `Σ(${spendCol.name}) / Σ(${budgetCol.name})` });
        kpis.push({ id: uid('kpi'), name: 'Ejecución presupuestal global', tableId: table.id, column: spendCol.name, denominatorColumn: budgetCol.name, aggregation: 'ratio', unit: 'ratio', description: `Relación total entre gasto y presupuesto`, ...execPct });
      }
      if (impCol) {
        const res = computeKpiValue(table, { name: 'Impresiones totales', tableId: table.id, column: impCol.name, aggregation: 'sum', unit: 'imp.', description: `Suma de ${impCol.name}` });
        kpis.push({ id: uid('kpi'), name: 'Impresiones totales', tableId: table.id, column: impCol.name, aggregation: 'sum', unit: 'imp.', description: `Total acumulado en ${impCol.name}`, ...res });
      }
      if (clkCol && impCol) {
        const res = computeKpiValue(table, { name: 'CTR global ponderado', tableId: table.id, column: clkCol.name, denominatorColumn: impCol.name, aggregation: 'ratio', unit: 'ratio', description: `Σ(${clkCol.name}) / Σ(${impCol.name})` });
        kpis.push({ id: uid('kpi'), name: 'CTR global ponderado (Σclics/Σimp.)', tableId: table.id, column: clkCol.name, denominatorColumn: impCol.name, aggregation: 'ratio', unit: 'ratio', description: `Tasa agregada ponderada por volumen (distinta del promedio simple entre campañas)`, ...res });
      } else if (ctrCol) {
        const res = computeKpiValue(table, { name: 'CTR promedio simple por campaña', tableId: table.id, column: ctrCol.name, aggregation: 'mean', unit: 'ratio', description: `Media simple de ${ctrCol.name}` });
        kpis.push({ id: uid('kpi'), name: 'CTR promedio simple por campaña', tableId: table.id, column: ctrCol.name, aggregation: 'mean', unit: 'ratio', description: `Media aritmética entre campañas`, ...res });
      }
      if (convCol) {
        const res = computeKpiValue(table, { name: 'Conversiones totales', tableId: table.id, column: convCol.name, aggregation: 'sum', unit: 'conv.', description: `Suma de ${convCol.name}` });
        kpis.push({ id: uid('kpi'), name: 'Conversiones totales', tableId: table.id, column: convCol.name, aggregation: 'sum', unit: 'conv.', description: `Total acumulado de conversiones`, ...res });
      }
      if (spendCol && convCol) {
        const res = computeKpiValue(table, { name: 'CPA global ponderado (Σgasto/Σconv.)', tableId: table.id, column: spendCol.name, denominatorColumn: convCol.name, aggregation: 'ratio', unit: 'u.m./conv.', description: `Costo agregado por adquisición` });
        kpis.push({ id: uid('kpi'), name: 'CPA global ponderado', tableId: table.id, column: spendCol.name, denominatorColumn: convCol.name, aggregation: 'ratio', unit: 'u.m./conv.', description: `Razón agregada de inversión total sobre conversiones totales`, ...res });
      } else if (cpaCol) {
        const res = computeKpiValue(table, { name: 'CPA promedio por campaña', tableId: table.id, column: cpaCol.name, aggregation: 'mean', unit: 'u.m./conv.', description: `Media simple de ${cpaCol.name}` });
        kpis.push({ id: uid('kpi'), name: 'CPA promedio por campaña', tableId: table.id, column: cpaCol.name, aggregation: 'mean', unit: 'u.m./conv.', description: `Media simple por campaña`, ...res });
      }
      if (revCol && spendCol) {
        const res = computeKpiValue(table, { name: 'ROAS global ponderado (Σing./Σgasto)', tableId: table.id, column: revCol.name, denominatorColumn: spendCol.name, aggregation: 'ratio', unit: 'x', description: `Retorno ponderado por inversión` });
        kpis.push({ id: uid('kpi'), name: 'ROAS global ponderado', tableId: table.id, column: revCol.name, denominatorColumn: spendCol.name, aggregation: 'ratio', unit: 'x', description: `Ingresos totales divididos entre gasto total (ponderado)`, ...res });
      } else if (roasCol) {
        const res = computeKpiValue(table, { name: 'ROAS promedio por campaña', tableId: table.id, column: roasCol.name, aggregation: 'mean', unit: 'x', description: `Media simple de ${roasCol.name}` });
        kpis.push({ id: uid('kpi'), name: 'ROAS promedio por campaña', tableId: table.id, column: roasCol.name, aggregation: 'mean', unit: 'x', description: `Promedio aritmético de ROAS`, ...res });
      }
      continue;
    }

    // Standard / Financial / Gastronomy / General KPIs
    const amountCol = findNumCol(/(monto|amount|venta|precio|ticket|ingreso|valor|propina|saldo)/);
    const custCol = findCol(/(customer_id|id_cliente|cliente_id|entity_id|comensal)/);
    const txCol = findCol(/(transaction_id|id_transaccion|id_pedido|order_id|event_id)/);
    const prodCol = findCol(/(producto|plato|categoria|servicio)/);
    const activeProdCol = findNumCol(/(productos_activos|active_products|num_productos)/);
    const digitalCol = findNumCol(/(uso_digital|indice_digital|digital_score|canal_digital)/);
    const satCol = findNumCol(/(satisfaccion|satisfaction|nps)/);

    if (amountCol) {
      const vol = computeKpiValue(table, {
        name: sLower.includes('gastron') ? 'Ventas totales' : `Volumen (${amountCol.name})`,
        tableId: table.id,
        column: amountCol.name,
        aggregation: 'sum',
        unit: 'u.m.',
        description: `Suma acumulada de ${amountCol.name}.`,
      });
      kpis.push({
        id: uid('kpi'),
        name: sLower.includes('gastron') ? 'Ventas totales' : `Volumen (${amountCol.name})`,
        tableId: table.id,
        column: amountCol.name,
        aggregation: 'sum',
        unit: 'u.m.',
        description: `Suma de ${amountCol.name}`,
        ...vol,
      });

      const avg = computeKpiValue(table, {
        name: `Promedio (${amountCol.name})`,
        tableId: table.id,
        column: amountCol.name,
        aggregation: 'mean',
        unit: 'u.m.',
        description: `Media aritmética de ${amountCol.name}`,
      });
      kpis.push({
        id: uid('kpi'),
        name: `Promedio (${amountCol.name})`,
        tableId: table.id,
        column: amountCol.name,
        aggregation: 'mean',
        unit: 'u.m.',
        description: `Promedio de ${amountCol.name} en ${table.name}`,
        ...avg,
      });
    }

    if (custCol) {
      const uniqCust = computeKpiValue(table, {
        name: `Clientes únicos (${table.name})`,
        tableId: table.id,
        column: custCol.name,
        aggregation: 'nunique',
        unit: 'clientes',
        description: `Conteo de identificadores únicos en ${custCol.name}`,
      });
      kpis.push({
        id: uid('kpi'),
        name: `Clientes únicos (${table.name})`,
        tableId: table.id,
        column: custCol.name,
        aggregation: 'nunique',
        unit: 'clientes',
        description: `Entidades únicas en ${custCol.name}`,
        ...uniqCust,
      });
    }

    if (activeProdCol) {
      const res = computeKpiValue(table, { name: 'Productos activos promedio', tableId: table.id, column: activeProdCol.name, aggregation: 'mean', unit: 'prod.', description: `Media de ${activeProdCol.name}` });
      kpis.push({ id: uid('kpi'), name: 'Productos activos promedio', tableId: table.id, column: activeProdCol.name, aggregation: 'mean', unit: 'prod.', description: `Tenencia promedio por cliente`, ...res });
    }
    if (digitalCol) {
      const res = computeKpiValue(table, { name: 'Uso digital promedio', tableId: table.id, column: digitalCol.name, aggregation: 'mean', unit: 'índice', description: `Media de ${digitalCol.name}` });
      kpis.push({ id: uid('kpi'), name: 'Uso digital promedio', tableId: table.id, column: digitalCol.name, aggregation: 'mean', unit: 'índice', description: `Adopción promedio de canal digital`, ...res });
    }
    if (satCol) {
      const res = computeKpiValue(table, { name: 'Satisfacción promedio', tableId: table.id, column: satCol.name, aggregation: 'mean', unit: 'pts', description: `Media de ${satCol.name}` });
      kpis.push({ id: uid('kpi'), name: 'Satisfacción promedio', tableId: table.id, column: satCol.name, aggregation: 'mean', unit: 'pts', description: `Puntaje promedio de experiencia`, ...res });
    }

    if (txCol) {
      const nTx = computeKpiValue(table, {
        name: `Total transacciones (${table.name})`,
        tableId: table.id,
        column: txCol.name,
        aggregation: 'nunique',
        unit: 'tx',
        description: `Transacciones únicas en ${txCol.name}`,
      });
      kpis.push({
        id: uid('kpi'),
        name: `Transacciones (${table.name})`,
        tableId: table.id,
        column: txCol.name,
        aggregation: 'nunique',
        unit: 'tx',
        description: `Registros únicos en ${txCol.name}`,
        ...nTx,
      });
    }

    if (prodCol) {
      const nProd = computeKpiValue(table, {
        name: `Productos / categorías (${table.name})`,
        tableId: table.id,
        column: prodCol.name,
        aggregation: 'nunique',
        unit: 'ítems',
        description: `Diversidad de oferta en ${prodCol.name}`,
      });
      kpis.push({
        id: uid('kpi'),
        name: `Oferta única (${prodCol.name})`,
        tableId: table.id,
        column: prodCol.name,
        aggregation: 'nunique',
        unit: 'ítems',
        description: `Categorías únicas en ${prodCol.name}`,
        ...nProd,
      });
    }
  }
  return kpis.slice(0, 8);
}

export function suggestStatisticalRulesFromData(
  tables: DataTable[],
  existingRules: BusinessRule[] = []
): BusinessRule[] {
  if (tables.length === 0) return [];
  const suggestions: BusinessRule[] = [];
  const existingSignatures = new Set(
    existingRules.map((r) => `${r.tableId ?? ''}::${r.column ?? ''}::${r.operator}::${r.name.toLowerCase()}`)
  );

  for (const table of tables) {
    for (const col of table.columns) {
      if (col.type === 'identifier' || col.type === 'temporal') continue;
      if (/(_zscore|_minmax|_log1p)$/i.test(col.name)) continue;

      // 1. Completeness rule for columns with notable missingness (>= 5%)
      if (col.missingPct >= 5) {
        const name = `Completitud en ${col.name}`;
        const sig = `${table.id}::${col.name}::not_null::${name.toLowerCase()}`;
        if (!existingSignatures.has(sig)) {
          suggestions.push({
            id: uid('rul'),
            name,
            ruleCategory: 'statistical',
            tableId: table.id,
            column: col.name,
            operator: 'not_null',
            description: `La columna "${col.name}" (${table.name}) presenta ${col.missingPct.toFixed(1)}% de valores nulos (${col.missingCount} registros). Validar si es dato faltante real o "no aplica" antes de imputar.`,
            confirmed: false,
            source: 'data_profiled',
          });
          existingSignatures.add(sig);
        }
      }

      if (col.type !== 'numeric_continuous' && col.type !== 'numeric_discrete') continue;
      const stats = computeNumericStats(table, col, []);
      if (!stats || stats.n < 8) continue;

      // 2. Non-negativity domain check when negative values exist in typically positive metrics
      if (
        stats.min < 0 &&
        /(monto|amount|venta|precio|ticket|ingreso|valor|edad|age|cantidad|qty|saldo|balance|frecuencia|duracion|propina|impres|clic|conver|budget|presup|spend|gasto|revenue|roas|cpa|ctr)/i.test(
          col.name
        )
      ) {
        const name = `No negatividad estadística en ${col.name}`;
        const sig = `${table.id}::${col.name}::gte::${name.toLowerCase()}`;
        if (!existingSignatures.has(sig)) {
          suggestions.push({
            id: uid('rul'),
            name,
            ruleCategory: 'statistical',
            tableId: table.id,
            column: col.name,
            operator: 'gte',
            minValue: 0,
            description: `Se detectaron valores negativos (mínimo ${formatCompact(stats.min)}) en "${col.name}" (${table.name}). Confirmar si corresponden a devoluciones válidas o anomalías.`,
            confirmed: false,
            source: 'data_profiled',
          });
          existingSignatures.add(sig);
        }
      }

      // 3. Tukey IQR fence rule when outliers exist
      if (stats.outliersIqrCount > 0 && stats.iqr > 0) {
        const lowerBound =
          stats.min >= 0 && stats.iqrLowerFence < 0 ? 0 : Number(stats.iqrLowerFence.toFixed(2));
        const upperBound = Number(stats.iqrUpperFence.toFixed(2));
        const name = `Cerco Tukey IQR en ${col.name}`;
        const sig = `${table.id}::${col.name}::between::${name.toLowerCase()}`;
        if (!existingSignatures.has(sig) && upperBound > lowerBound) {
          suggestions.push({
            id: uid('rul'),
            name,
            ruleCategory: 'statistical',
            tableId: table.id,
            column: col.name,
            operator: 'between',
            minValue: lowerBound,
            maxValue: upperBound,
            description: `Detectados ${stats.outliersIqrCount} atípicos por IQR en "${col.name}" (${table.name}). Rango esperado [${formatCompact(lowerBound)}, ${formatCompact(upperBound)}] (Q1=${formatCompact(stats.q1)}, Q3=${formatCompact(stats.q3)}).`,
            confirmed: false,
            source: 'data_profiled',
          });
          existingSignatures.add(sig);
        }
      }

      // 4. Skewness / robust percentile window when strongly skewed (|skewness| > 1.2)
      if (stats.skewness !== null && Math.abs(stats.skewness) > 1.2 && stats.p95 > stats.p5) {
        const p5 = Number(stats.p5.toFixed(2));
        const p95 = Number(stats.p95.toFixed(2));
        const name = `Ventana P5–P95 por asimetría en ${col.name}`;
        const sig = `${table.id}::${col.name}::between::${name.toLowerCase()}`;
        if (!existingSignatures.has(sig)) {
          suggestions.push({
            id: uid('rul'),
            name,
            ruleCategory: 'statistical',
            tableId: table.id,
            column: col.name,
            operator: 'between',
            minValue: p5,
            maxValue: p95,
            description: `Alta asimetría (skew=${stats.skewness.toFixed(2)}) en "${col.name}". Considerar winsorización o transformación logarítmica fuera de [${formatCompact(p5)}, ${formatCompact(p95)}].`,
            confirmed: false,
            source: 'data_profiled',
          });
          existingSignatures.add(sig);
        }
      }
    }
  }

  return suggestions.slice(0, 10);
}
