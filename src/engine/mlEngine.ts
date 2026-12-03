import { DataTable, ModelRun, SplitConfig } from '../types/nexus';
import { detectUnitOfAnalysis } from './analyticalIntelligence';
import { mulberry32, parseNumberSafe, uid } from './dataEngine';
import { computeHistogram, pearsonCorrelation } from './statsEngine';

// ============================================================
// Math & Statistical Helpers
// ============================================================

function invertMatrix(A: number[][]): number[][] | null {
  const n = A.length;
  const M = A.map((row, i) => [
    ...row,
    ...Array.from({ length: n }, (_, j) => (i === j ? 1 : 0)),
  ]);

  for (let i = 0; i < n; i++) {
    let pivotRow = i;
    for (let r = i + 1; r < n; r++) {
      if (Math.abs(M[r][i]) > Math.abs(M[pivotRow][i])) pivotRow = r;
    }
    if (Math.abs(M[pivotRow][i]) < 1e-11) return null;
    [M[i], M[pivotRow]] = [M[pivotRow], M[i]];

    const div = M[i][i];
    for (let j = 0; j < 2 * n; j++) M[i][j] /= div;
    for (let r = 0; r < n; r++) {
      if (r === i) continue;
      const factor = M[r][i];
      for (let j = 0; j < 2 * n; j++) M[r][j] -= factor * M[i][j];
    }
  }
  return M.map((row) => row.slice(n));
}

function matMul(A: number[][], B: number[][]): number[][] {
  const rows = A.length;
  const cols = B[0].length;
  const inner = B.length;
  const out = Array.from({ length: rows }, () => new Array(cols).fill(0));
  for (let i = 0; i < rows; i++) {
    for (let k = 0; k < inner; k++) {
      const aik = A[i][k];
      if (aik === 0) continue;
      for (let j = 0; j < cols; j++) out[i][j] += aik * B[k][j];
    }
  }
  return out;
}

function transpose(A: number[][]): number[][] {
  if (A.length === 0) return [];
  const rows = A.length;
  const cols = A[0].length;
  const T = Array.from({ length: cols }, () => new Array(rows).fill(0));
  for (let i = 0; i < rows; i++) {
    for (let j = 0; j < cols; j++) T[j][i] = A[i][j];
  }
  return T;
}

function normalCdf(z: number): number {
  const t = 1 / (1 + 0.2316419 * Math.abs(z));
  const d = 0.3989422804014327 * Math.exp((-z * z) / 2);
  const p =
    d *
    t *
    (0.31938153 +
      t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
  return z > 0 ? 1 - p : p;
}

function twoTailedPValue(tStat: number, df: number): number {
  if (!Number.isFinite(tStat)) return 1;
  // For df >= 30 normal approx is tight; for smaller df adjust slightly
  const adj = df > 0 && df < 30 ? tStat * Math.sqrt(1 - 1 / (4 * df + 1)) : tStat;
  const p = 2 * (1 - normalCdf(Math.abs(adj)));
  return Math.max(0, Math.min(1, p));
}

function jacobiTop2EigenVectors(cov: number[][]): { v1: number[]; v2: number[] } {
  const n = cov.length;
  if (n === 0) return { v1: [], v2: [] };
  if (n === 1) return { v1: [1], v2: [0] };

  const A = cov.map((r) => [...r]);
  const V: number[][] = Array.from({ length: n }, (_, i) =>
    Array.from({ length: n }, (__, j): number => (i === j ? 1 : 0))
  );

  for (let iter = 0; iter < 50 * n; iter++) {
    let p = 0;
    let q = 1;
    let maxVal = 0;
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        if (Math.abs(A[i][j]) > maxVal) {
          maxVal = Math.abs(A[i][j]);
          p = i;
          q = j;
        }
      }
    }
    if (maxVal < 1e-9) break;
    const app = A[p][p];
    const aqq = A[q][q];
    const apq = A[p][q];
    const tau = (aqq - app) / (2 * apq);
    const t = tau >= 0 ? 1 / (tau + Math.sqrt(1 + tau * tau)) : -1 / (-tau + Math.sqrt(1 + tau * tau));
    const c = 1 / Math.sqrt(1 + t * t);
    const s = t * c;

    A[p][p] = app - t * apq;
    A[q][q] = aqq + t * apq;
    A[p][q] = 0;
    A[q][p] = 0;

    for (let k = 0; k < n; k++) {
      if (k !== p && k !== q) {
        const akp = A[k][p];
        const akq = A[k][q];
        A[k][p] = c * akp - s * akq;
        A[p][k] = A[k][p];
        A[k][q] = s * akp + c * akq;
        A[q][k] = A[k][q];
      }
      const vkp = V[k][p];
      const vkq = V[k][q];
      V[k][p] = c * vkp - s * vkq;
      V[k][q] = s * vkp + c * vkq;
    }
  }

  const pairs = Array.from({ length: n }, (_, i) => ({
    val: A[i][i],
    vec: V.map((row) => row[i]),
  })).sort((a, b) => b.val - a.val);

  return {
    v1: pairs[0]?.vec ?? new Array(n).fill(0),
    v2: pairs[1]?.vec ?? new Array(n).fill(0),
  };
}

// ============================================================
// Reproducible Train / Test Splitting
// ============================================================

export function splitDatasetIndices(
  rows: Record<string, unknown>[],
  config: SplitConfig,
  targetColumn?: string
): { trainIndices: number[]; testIndices: number[] } {
  const n = rows.length;
  const rng = mulberry32(config.seed || 42);
  const ratio = Math.max(0.5, Math.min(0.9, config.trainRatio || 0.7));

  if (config.method === 'chronological' && config.dateColumn) {
    const dated = rows.map((r, i) => {
      const ts = r[config.dateColumn!] ? new Date(String(r[config.dateColumn!])).getTime() : 0;
      return { i, ts: isNaN(ts) ? 0 : ts };
    });
    dated.sort((a, b) => a.ts - b.ts);
    const cut = Math.floor(n * ratio);
    return {
      trainIndices: dated.slice(0, cut).map((d) => d.i),
      testIndices: dated.slice(cut).map((d) => d.i),
    };
  }

  if (config.method === 'grouped' && config.groupColumn) {
    const groups = new Map<string, number[]>();
    rows.forEach((r, i) => {
      const g = String(r[config.groupColumn!] ?? `__row_${i}`);
      const list = groups.get(g);
      if (list) list.push(i);
      else groups.set(g, [i]);
    });
    const groupKeys = Array.from(groups.keys());
    for (let i = groupKeys.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [groupKeys[i], groupKeys[j]] = [groupKeys[j], groupKeys[i]];
    }
    const trainIndices: number[] = [];
    const testIndices: number[] = [];
    const targetTrainCount = Math.floor(n * ratio);
    for (const gk of groupKeys) {
      const idxs = groups.get(gk)!;
      if (trainIndices.length < targetTrainCount) trainIndices.push(...idxs);
      else testIndices.push(...idxs);
    }
    return { trainIndices, testIndices };
  }

  if (config.method === 'stratified' && targetColumn) {
    const strata = new Map<string, number[]>();
    rows.forEach((r, i) => {
      const label = String(r[targetColumn] ?? 'null');
      const list = strata.get(label);
      if (list) list.push(i);
      else strata.set(label, [i]);
    });
    const trainIndices: number[] = [];
    const testIndices: number[] = [];
    for (const idxs of strata.values()) {
      const copy = [...idxs];
      for (let i = copy.length - 1; i > 0; i--) {
        const j = Math.floor(rng() * (i + 1));
        [copy[i], copy[j]] = [copy[j], copy[i]];
      }
      const cut = Math.max(1, Math.floor(copy.length * ratio));
      trainIndices.push(...copy.slice(0, cut));
      testIndices.push(...copy.slice(cut));
    }
    return { trainIndices, testIndices };
  }

  const all = Array.from({ length: n }, (_, i) => i);
  for (let i = all.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [all[i], all[j]] = [all[j], all[i]];
  }
  const cut = Math.floor(n * ratio);
  return { trainIndices: all.slice(0, cut), testIndices: all.slice(cut) };
}

// ============================================================
// Feature Encoding (Strictly Fitted on Train Set)
// ============================================================

interface EncodedDesign {
  featureNames: string[];
  buildRowVector: (row: Record<string, unknown>) => number[] | null;
}

function fitFeatureEncoder(
  table: DataTable,
  trainRows: Record<string, unknown>[],
  predictorCols: string[]
): EncodedDesign {
  const dec = table.decimalSeparator || '.';
  const specs: Array<
    | { kind: 'num'; col: string; mean: number }
    | { kind: 'cat'; col: string; levels: string[] }
  > = [];
  const featureNames: string[] = [];

  for (const col of predictorCols) {
    const meta = table.columns.find((c) => c.name === col);
    if (!meta) continue;
    if (meta.type === 'numeric_continuous' || meta.type === 'numeric_discrete' || meta.type === 'binary') {
      const nums = trainRows.map((r) => parseNumberSafe(r[col], dec)).filter((n): n is number => n !== null);
      if (nums.length === 0) continue;
      const mean = nums.reduce((a, b) => a + b, 0) / nums.length;
      specs.push({ kind: 'num', col, mean });
      featureNames.push(col);
    } else if (meta.type === 'categorical_nominal' || meta.type === 'categorical_ordinal') {
      const counts = new Map<string, number>();
      for (const r of trainRows) {
        const v = r[col];
        if (v !== null && v !== undefined && String(v).trim() !== '') {
          const s = String(v).trim();
          counts.set(s, (counts.get(s) || 0) + 1);
        }
      }
      // Drop reference category (first) to avoid dummy variable trap
      const levels = Array.from(counts.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, 6)
        .map((e) => e[0]);
      if (levels.length >= 2) {
        const encodedLevels = levels.slice(1);
        specs.push({ kind: 'cat', col, levels: encodedLevels });
        for (const lv of encodedLevels) featureNames.push(`${col}=${lv}`);
      }
    }
  }

  return {
    featureNames,
    buildRowVector: (row: Record<string, unknown>) => {
      const vec: number[] = [];
      for (const sp of specs) {
        if (sp.kind === 'num') {
          const v = parseNumberSafe(row[sp.col], dec);
          if (v === null) return null;
          vec.push(v);
        } else {
          const raw = row[sp.col] !== null && row[sp.col] !== undefined ? String(row[sp.col]).trim() : '';
          for (const lv of sp.levels) vec.push(raw === lv ? 1 : 0);
        }
      }
      return vec;
    },
  };
}

// ============================================================
// 1. K-MEANS CLUSTERING
// ============================================================

export interface KMeansConfig {
  features: string[];
  scaling: 'zscore' | 'minmax';
  kMin: number;
  kMax: number;
  selectedK?: number;
  nInit: number;
  seed: number;
}

function fitKMeansSingle(
  X: number[][],
  k: number,
  nInit: number,
  seed: number,
  maxIter = 80
): { labels: number[]; centroids: number[][]; inertia: number } {
  const n = X.length;
  const d = X[0].length;
  let bestInertia = Infinity;
  let bestLabels = new Array<number>(n).fill(0);
  let bestCentroids: number[][] = [];

  for (let initIdx = 0; initIdx < nInit; initIdx++) {
    const rng = mulberry32(seed + initIdx * 997);
    // K-Means++ initialization
    const centroids: number[][] = [];
    const firstIdx = Math.floor(rng() * n);
    centroids.push([...X[firstIdx]]);

    const minDists = new Array<number>(n).fill(Infinity);
    while (centroids.length < k) {
      const lastC = centroids[centroids.length - 1];
      let sumDist = 0;
      for (let i = 0; i < n; i++) {
        let dist2 = 0;
        for (let j = 0; j < d; j++) {
          const diff = X[i][j] - lastC[j];
          dist2 += diff * diff;
        }
        if (dist2 < minDists[i]) minDists[i] = dist2;
        sumDist += minDists[i];
      }
      let target = rng() * (sumDist || 1);
      let chosen = 0;
      for (let i = 0; i < n; i++) {
        target -= minDists[i];
        if (target <= 0) {
          chosen = i;
          break;
        }
      }
      centroids.push([...X[chosen]]);
    }

    const labels = new Array<number>(n).fill(0);
    for (let iter = 0; iter < maxIter; iter++) {
      let changed = false;
      for (let i = 0; i < n; i++) {
        let bestC = 0;
        let bestD = Infinity;
        for (let c = 0; c < k; c++) {
          let dist2 = 0;
          for (let j = 0; j < d; j++) {
            const diff = X[i][j] - centroids[c][j];
            dist2 += diff * diff;
          }
          if (dist2 < bestD) {
            bestD = dist2;
            bestC = c;
          }
        }
        if (labels[i] !== bestC) {
          labels[i] = bestC;
          changed = true;
        }
      }
      if (!changed) break;

      const sums = Array.from({ length: k }, () => new Array<number>(d).fill(0));
      const counts = new Array<number>(k).fill(0);
      for (let i = 0; i < n; i++) {
        const c = labels[i];
        counts[c]++;
        for (let j = 0; j < d; j++) sums[c][j] += X[i][j];
      }
      for (let c = 0; c < k; c++) {
        if (counts[c] > 0) {
          for (let j = 0; j < d; j++) centroids[c][j] = sums[c][j] / counts[c];
        } else {
          centroids[c] = [...X[Math.floor(rng() * n)]];
        }
      }
    }

    let inertia = 0;
    for (let i = 0; i < n; i++) {
      const c = labels[i];
      for (let j = 0; j < d; j++) {
        const diff = X[i][j] - centroids[c][j];
        inertia += diff * diff;
      }
    }

    if (inertia < bestInertia) {
      bestInertia = inertia;
      bestLabels = labels;
      bestCentroids = centroids;
    }
  }

  return { labels: bestLabels, centroids: bestCentroids, inertia: bestInertia };
}

function computeSilhouette(X: number[][], labels: number[], k: number, seed: number): number {
  if (k <= 1 || X.length <= k) return 0;
  // Subsample to max 450 points for O(n^2) responsive silhouette computation
  const maxPts = 450;
  let idxs = Array.from({ length: X.length }, (_, i) => i);
  if (idxs.length > maxPts) {
    const rng = mulberry32(seed);
    for (let i = idxs.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [idxs[i], idxs[j]] = [idxs[j], idxs[i]];
    }
    idxs = idxs.slice(0, maxPts);
  }

  let totalSil = 0;
  let validCount = 0;
  for (const i of idxs) {
    const ci = labels[i];
    const clusterSums = new Array<number>(k).fill(0);
    const clusterCounts = new Array<number>(k).fill(0);
    for (const j of idxs) {
      if (i === j) continue;
      let d2 = 0;
      for (let f = 0; f < X[i].length; f++) {
        const diff = X[i][f] - X[j][f];
        d2 += diff * diff;
      }
      const cj = labels[j];
      clusterSums[cj] += Math.sqrt(d2);
      clusterCounts[cj]++;
    }
    if (clusterCounts[ci] === 0) continue;
    const a = clusterSums[ci] / clusterCounts[ci];
    let b = Infinity;
    for (let c = 0; c < k; c++) {
      if (c === ci || clusterCounts[c] === 0) continue;
      const avg = clusterSums[c] / clusterCounts[c];
      if (avg < b) b = avg;
    }
    if (!Number.isFinite(b)) continue;
    const sil = Math.max(a, b) > 0 ? (b - a) / Math.max(a, b) : 0;
    totalSil += sil;
    validCount++;
  }
  return validCount > 0 ? totalSil / validCount : 0;
}

export function runKMeans(table: DataTable, config: KMeansConfig): ModelRun {
  if (config.features.length < 2) throw new Error('Selecciona al menos 2 variables numéricas continuas.');
  const dec = table.decimalSeparator || '.';
  const validIndices: number[] = [];
  const rawMatrix: number[][] = [];

  table.rows.forEach((r, idx) => {
    const vec: number[] = [];
    for (const f of config.features) {
      const v = parseNumberSafe(r[f], dec);
      if (v === null) return;
      vec.push(v);
    }
    validIndices.push(idx);
    rawMatrix.push(vec);
  });

  if (rawMatrix.length < Math.max(10, config.kMax + 2)) {
    throw new Error('Insuficientes registros completos sin valores faltantes para ejecutar K-Means.');
  }

  const d = config.features.length;
  const n = rawMatrix.length;
  const mins = new Array<number>(d).fill(Infinity);
  const maxs = new Array<number>(d).fill(-Infinity);
  const means = new Array<number>(d).fill(0);
  const stds = new Array<number>(d).fill(0);

  for (let i = 0; i < n; i++) {
    for (let j = 0; j < d; j++) {
      const v = rawMatrix[i][j];
      if (v < mins[j]) mins[j] = v;
      if (v > maxs[j]) maxs[j] = v;
      means[j] += v;
    }
  }
  for (let j = 0; j < d; j++) means[j] /= n;
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < d; j++) stds[j] += (rawMatrix[i][j] - means[j]) ** 2;
  }
  for (let j = 0; j < d; j++) {
    stds[j] = Math.sqrt(stds[j] / Math.max(1, n - 1));
    if (stds[j] === 0 || maxs[j] === mins[j]) {
      throw new Error(`La variable "${config.features[j]}" es constante; exclúyela antes de segmentar.`);
    }
  }

  const scaledMatrix = rawMatrix.map((row) =>
    row.map((v, j) =>
      config.scaling === 'minmax' ? (v - mins[j]) / (maxs[j] - mins[j]) : (v - means[j]) / stds[j]
    )
  );

  // Scaled bounds for Gap Statistic reference uniform generation
  const scaledMins = new Array<number>(d).fill(Infinity);
  const scaledMaxs = new Array<number>(d).fill(-Infinity);
  for (const row of scaledMatrix) {
    for (let j = 0; j < d; j++) {
      if (row[j] < scaledMins[j]) scaledMins[j] = row[j];
      if (row[j] > scaledMaxs[j]) scaledMaxs[j] = row[j];
    }
  }

  const kMin = Math.max(2, config.kMin);
  const kMax = Math.min(10, Math.max(kMin, config.kMax));
  const kEvaluations: Array<{
    k: number;
    inertia: number;
    silhouette: number;
    gapStatistic: number;
    stability: number;
  }> = [];

  const fitsByK = new Map<number, ReturnType<typeof fitKMeansSingle>>();
  const refRng = mulberry32(config.seed + 555);

  // Pre-generate 3 uniform reference datasets for Gap Statistic
  const refSize = Math.min(n, 300);
  const refDatasets = Array.from({ length: 3 }, () =>
    Array.from({ length: refSize }, () =>
      Array.from({ length: d }, (_, j) => scaledMins[j] + refRng() * (scaledMaxs[j] - scaledMins[j]))
    )
  );

  for (let k = kMin; k <= kMax; k++) {
    const fit = fitKMeansSingle(scaledMatrix, k, config.nInit, config.seed);
    fitsByK.set(k, fit);
    const sil = computeSilhouette(scaledMatrix, fit.labels, k, config.seed);

    // Gap Statistic: E[log(W_k^*)] - log(W_k)
    let refLogSum = 0;
    for (const refX of refDatasets) {
      const refFit = fitKMeansSingle(refX, k, 2, config.seed + 11);
      refLogSum += Math.log((refFit.inertia / refSize) * n + 1e-9);
    }
    const gap = refLogSum / refDatasets.length - Math.log(fit.inertia + 1e-9);

    // Stability: agreement between two independent random seeds
    const altFit = fitKMeansSingle(scaledMatrix, k, 2, config.seed + 7919);
    let samePairs = 0;
    const checkN = Math.min(n, 200);
    let totalPairs = 0;
    for (let i = 0; i < checkN; i++) {
      for (let j = i + 1; j < checkN; j++) {
        const same1 = fit.labels[i] === fit.labels[j];
        const same2 = altFit.labels[i] === altFit.labels[j];
        if (same1 === same2) samePairs++;
        totalPairs++;
      }
    }
    const stability = totalPairs > 0 ? samePairs / totalPairs : 1;

    kEvaluations.push({
      k,
      inertia: Number(fit.inertia.toFixed(2)),
      silhouette: Number(sil.toFixed(4)),
      gapStatistic: Number(gap.toFixed(4)),
      stability: Number(stability.toFixed(4)),
    });
  }

  // Optimal K suggestions by criterion
  const bestSilK = [...kEvaluations].sort((a, b) => b.silhouette - a.silhouette)[0]?.k ?? kMin;
  const bestGapK = [...kEvaluations].sort((a, b) => b.gapStatistic - a.gapStatistic)[0]?.k ?? kMin;
  const selectedK = config.selectedK && fitsByK.has(config.selectedK) ? config.selectedK : bestSilK;
  const finalFit = fitsByK.get(selectedK)!;
  const selectedEval = kEvaluations.find((e) => e.k === selectedK)!;

  // Inverse transform centroids to original units + compute within-cluster dispersion
  const clusterSizes = new Array<number>(selectedK).fill(0);
  const clusterDispersion = new Array<number>(selectedK).fill(0);
  for (let i = 0; i < n; i++) {
    const c = finalFit.labels[i];
    clusterSizes[c]++;
    let dist2 = 0;
    for (let j = 0; j < d; j++) {
      dist2 += (scaledMatrix[i][j] - finalFit.centroids[c][j]) ** 2;
    }
    clusterDispersion[c] += dist2;
  }

  const formatFeatureLabel = (name: string) => name.replace(/_/g, ' ');
  const unitInfo = detectUnitOfAnalysis(table);
  const isAdsDomain = unitInfo.domain === 'advertising' || /campana|campaña/i.test(unitInfo.unitOfAnalysis);
  const entityNounCap = isAdsDomain
    ? 'Campañas'
    : /comensal/i.test(unitInfo.unitOfAnalysis)
      ? 'Comensales'
      : /paciente/i.test(unitInfo.unitOfAnalysis)
        ? 'Pacientes'
        : /estudiante/i.test(unitInfo.unitOfAnalysis)
          ? 'Estudiantes'
          : /transac|pedido/i.test(unitInfo.unitOfAnalysis)
            ? 'Transacciones'
            : /cliente/i.test(unitInfo.unitOfAnalysis)
              ? 'Clientes'
              : 'Registros';
  const entityNounLow = entityNounCap.toLowerCase();

  type SemanticDim =
    | 'risk'
    | 'monetary'
    | 'frequency'
    | 'loyalty'
    | 'digital'
    | 'satisfaction'
    | 'age'
    | 'discount'
    | 'efficiency'
    | 'reach'
    | 'unit_cost'
    | 'duration';

  const classifyFeatureDim = (colName: string): SemanticDim | null => {
    const s = colName.toLowerCase();
    if (/roas|roi|ctr|conversion_rate|tasa_conver/.test(s)) return 'efficiency';
    if (/cpa|cpc|cpm|cost_per/.test(s)) return 'unit_cost';
    if (/impres|reach|alcance|clicks|clics|conversions|conversiones|views|vistas/.test(s)) return 'reach';
    if (/duracion|duration|dias|days|start_date|end_date/.test(s)) return 'duration';
    if (/mora|riesg|risk|atras|default|reclam|queja|cancel|churn|aband|deuda|debt|inciden|falla|retras/.test(s)) {
      return 'risk';
    }
    if (/ingres|incom|gast|spend|mont|amount|vent|sale|factur|preci|price|ticket|sald|balanc|valor|valu|revenu|compr|presup|budget|cost|propin|tip|margen|utilid|ahorr/.test(s)) {
      return 'monetary';
    }
    if (/frecu|freq|visit|transac|orden|order|pedid|uso|usag|sesion|session|interac|product|cantid|qty|volum|activid|operac|llamad/.test(s)) {
      return 'frequency';
    }
    if (/antig|tenur|meses|months|anos|years|perman|fidel|lealt|loyal|recurr/.test(s)) {
      return 'loyalty';
    }
    if (/digit|app|web|onlin|movil|mobil|canal|electr|virtual|domicilio|delivery/.test(s)) {
      return 'digital';
    }
    if (/satisf|nps|calif|ratin|experi|resen|review|puntaj/.test(s)) {
      return 'satisfaction';
    }
    if (/edad|\bage\b/.test(s)) {
      return 'age';
    }
    if (/descuent|discount|promo|ofert|cupon/.test(s)) {
      return 'discount';
    }
    return null;
  };

  interface DraftClusterInfo {
    cluster: number;
    size: number;
    pct: number;
    withinDispersion: number;
    centroidOriginal: Record<string, number>;
    centroidScaled: Record<string, number>;
    zScores: Array<{ f: string; z: number; orig: number; mean: number }>;
    dims: Partial<Record<SemanticDim, number>>;
    overallScore: number;
    maxAbsZ: number;
    baseLabel: string;
    narrativeLead: string;
  }

  const drafts: DraftClusterInfo[] = finalFit.centroids.map((centroidScaled, cIdx) => {
    const originalCentroid: Record<string, number> = {};
    const scaledCentroid: Record<string, number> = {};
    const zScores: Array<{ f: string; z: number; orig: number; mean: number }> = [];
    const dimBuckets: Partial<Record<SemanticDim, number[]>> = {};

    config.features.forEach((f, j) => {
      const scaledVal = centroidScaled[j];
      scaledCentroid[f] = Number(scaledVal.toFixed(4));
      const origVal =
        config.scaling === 'minmax'
          ? scaledVal * (maxs[j] - mins[j]) + mins[j]
          : scaledVal * stds[j] + means[j];
      originalCentroid[f] = Number(origVal.toFixed(4));
      const z = stds[j] > 0 ? (origVal - means[j]) / stds[j] : 0;
      zScores.push({ f, z, orig: origVal, mean: means[j] });

      const dim = classifyFeatureDim(f);
      if (dim) {
        dimBuckets[dim] = [...(dimBuckets[dim] || []), z];
      }
    });

    const dims: Partial<Record<SemanticDim, number>> = {};
    (Object.keys(dimBuckets) as SemanticDim[]).forEach((k) => {
      const arr = dimBuckets[k] || [];
      if (arr.length > 0) {
        dims[k] = arr.reduce((a, b) => a + b, 0) / arr.length;
      }
    });

    const size = clusterSizes[cIdx];
    const pct = Number(((size / n) * 100).toFixed(2));
    const maxAbsZ = Math.max(...zScores.map((t) => Math.abs(t.z)), 0);
    const nonRiskZ = zScores.filter((t) => classifyFeatureDim(t.f) !== 'risk' && classifyFeatureDim(t.f) !== 'age');
    const overallScore =
      nonRiskZ.length > 0
        ? nonRiskZ.reduce((a, b) => a + b.z, 0) / nonRiskZ.length
        : zScores.reduce((a, b) => a + b.z, 0) / Math.max(1, zScores.length);

    const risk = dims.risk ?? null;
    const mon = dims.monetary ?? null;
    const freq = dims.frequency ?? null;
    const loy = dims.loyalty ?? null;
    const dig = dims.digital ?? null;
    const sat = dims.satisfaction ?? null;
    const age = dims.age ?? null;
    const disc = dims.discount ?? null;
    const eff = dims.efficiency ?? null;
    const reach = dims.reach ?? null;
    const unitCost = dims.unit_cost ?? null;
    const dur = dims.duration ?? null;

    let baseLabel = '';
    let narrativeLead = '';

    // Check if clustering only separated duration/dates rather than economic/performance dimensions
    const onlyDurationFeatures = config.features.every((f) => classifyFeatureDim(f) === 'duration');
    if (onlyDurationFeatures && dur !== null) {
      baseLabel = dur >= 0.3 ? `${entityNounCap} de mayor duración o periodo más reciente` : dur <= -0.3 ? `${entityNounCap} de ciclo corto o periodo anterior` : `${entityNounCap} de duración intermedia`;
      narrativeLead = `Agrupa ${entityNounLow} diferenciados principalmente por duración o ventana temporal en la base.`;
    } else if (isAdsDomain) {
      if (pct < 8 && maxAbsZ >= 1.4 && (mon !== null && mon >= 0.7 || reach !== null && reach >= 0.7)) {
        baseLabel = 'Campañas insignia de gran presupuesto y alcance';
        narrativeLead = 'Concentra un grupo reducido de campañas con inversión y volumen muy superiores al promedio.';
      } else if (eff !== null && eff >= 0.32 && (unitCost === null || unitCost <= 0.1)) {
        baseLabel = 'Campañas de alta eficiencia y retorno';
        narrativeLead = 'Destaca por indicadores superiores de eficiencia (ROAS / CTR) frente al promedio de pauta.';
      } else if (unitCost !== null && unitCost >= 0.4) {
        baseLabel = 'Campañas con costo de adquisición elevado';
        narrativeLead = 'Registra costos unitarios (CPA/CPC) por encima de la media; prioritario revisar optimización o segmentación.';
      } else if (reach !== null && reach >= 0.35 && mon !== null && mon >= 0.3) {
        baseLabel = 'Campañas de alto volumen e inversión';
        narrativeLead = 'Combina presupuestos elevados con alto alcance en impresiones, clics o conversiones.';
      } else if (mon !== null && mon <= -0.3 && (reach === null || reach <= -0.2)) {
        baseLabel = 'Campañas tácticas de presupuesto contenido';
        narrativeLead = 'Agrupa pautas de menor inversión y alcance moderado frente al promedio general.';
      } else if (dur !== null && Math.abs(dur) >= 0.35 && (mon === null || Math.abs(mon) < 0.25)) {
        baseLabel = dur >= 0 ? 'Campañas de ejecución prolongada' : 'Campañas de corta duración';
        narrativeLead = `Se distingue principalmente por el horizonte temporal (${dur >= 0 ? 'mayor' : 'menor'} duración) de ejecución.`;
      } else if (maxAbsZ < 0.25) {
        baseLabel = 'Campañas con desempeño estándar equilibrado';
        narrativeLead = 'Comportamiento muy cercano al promedio general en las métricas publicitarias evaluadas.';
      } else {
        baseLabel = overallScore >= 0.25 ? 'Campañas de desempeño superior al promedio' : 'Campañas de menor escala relativa';
        narrativeLead = 'Agrupación basada en similitud de inversión, alcance y rendimiento observado en pauta.';
      }
    } else if (pct < 8 && maxAbsZ >= 1.4) {
      if (risk !== null && risk >= 0.7) {
        baseLabel = `${entityNounCap} con alerta crítica`;
        narrativeLead = `Concentra un grupo pequeño de ${entityNounLow} con alertas muy marcadas de riesgo o incumplimiento.`;
      } else if (mon !== null && mon >= 0.7) {
        baseLabel = `${entityNounCap} de altísimo valor relativo`;
        narrativeLead = `Reúne un nicho exclusivo de ${entityNounLow} con los montos más altos de la base.`;
      } else {
        baseLabel = `${entityNounCap} atípicos especializados`;
        narrativeLead = `Agrupa ${entityNounLow} poco frecuentes con valores extremos frente al comportamiento típico.`;
      }
    } else if (risk !== null && risk >= 0.35) {
      if (mon !== null && mon >= 0.25) {
        baseLabel = `${entityNounCap} de alto valor con señal de alerta`;
        narrativeLead = `${entityNounCap} de buen aporte económico que muestran señales de riesgo o fricción operativa.`;
      } else if (freq !== null && freq <= -0.25) {
        baseLabel = `${entityNounCap} de baja actividad y riesgo`;
        narrativeLead = `Perfil con baja actividad reciente y señales de posible deterioro o inactividad.`;
      } else {
        baseLabel = `${entityNounCap} con alerta operativa`;
        narrativeLead = `Grupo caracterizado por mayor incidencia de alertas, reclamos o riesgo.`;
      }
    } else if (mon !== null && mon >= 0.32 && ((freq !== null && freq >= 0.2) || (loy !== null && loy >= 0.25))) {
      baseLabel = `${entityNounCap} de alto valor y alta vinculación`;
      narrativeLead = `Reúne a los ${entityNounLow} con mayor volumen económico combinado con alta frecuencia o antigüedad.`;
    } else if (mon !== null && mon >= 0.32 && dig !== null && dig >= 0.25) {
      baseLabel = `${entityNounCap} digitales de alto volumen`;
      narrativeLead = `Perfil de alta intensidad económica con marcada preferencia por canales digitales.`;
    } else if (mon !== null && mon >= 0.32) {
      baseLabel = `${entityNounCap} de alto monto promedio`;
      narrativeLead = `Segmento con capacidad de gasto o volumen monetario por encima del promedio general.`;
    } else if (dig !== null && dig >= 0.32 && age !== null && age <= -0.25) {
      baseLabel = `${entityNounCap} jóvenes de alta adopción digital`;
      narrativeLead = `Menor edad relativa combinada con fuerte uso de canales digitales.`;
    } else if (dig !== null && dig >= 0.32 && freq !== null && freq >= 0.2) {
      baseLabel = `${entityNounCap} digitales frecuentes`;
      narrativeLead = `Grupo altamente conectado en canales digitales y ritmo constante de actividad.`;
    } else if (dig !== null && dig >= 0.32) {
      baseLabel = `${entityNounCap} de perfil digital`;
      narrativeLead = `Destaca por su alta afinidad con canales web, app o modalidades digitales.`;
    } else if (sat !== null && sat <= -0.35) {
      baseLabel = `${entityNounCap} con experiencia por mejorar`;
      narrativeLead = `Presenta niveles de satisfacción por debajo del promedio, prioritario para revisión de servicio.`;
    } else if (sat !== null && sat >= 0.35 && ((loy !== null && loy >= 0.15) || (freq !== null && freq >= 0.15))) {
      baseLabel = `${entityNounCap} satisfechos y recurrentes`;
      narrativeLead = `Muestra alta satisfacción junto con continuidad en actividad.`;
    } else if (freq !== null && freq >= 0.32 && mon !== null && mon <= -0.15) {
      baseLabel = `${entityNounCap} frecuentes de ticket moderado`;
      narrativeLead = `Alta recurrencia operativa con montos individuales contenidos.`;
    } else if (freq !== null && freq >= 0.32) {
      baseLabel = `${entityNounCap} de alta frecuencia operativa`;
      narrativeLead = `Sobresalen por su constancia y alto volumen de interacciones u operaciones.`;
    } else if (disc !== null && disc >= 0.35) {
      baseLabel = `${entityNounCap} sensibles a descuentos`;
      narrativeLead = `Perfil altamente receptivo a descuentos o promociones.`;
    } else if (loy !== null && loy >= 0.32 && freq !== null && freq <= -0.2) {
      baseLabel = `${entityNounCap} antiguos de ritmo pausado`;
      narrativeLead = `Tienen trayectoria extensa pero menor actividad reciente.`;
    } else if (loy !== null && loy >= 0.32) {
      baseLabel = `${entityNounCap} de trayectoria consolidada`;
      narrativeLead = `Grupo estable con mayor permanencia histórica en la base.`;
    } else if (age !== null && age <= -0.42) {
      baseLabel = `${entityNounCap} de menor edad promedio`;
      narrativeLead = `Concentra los perfiles de menor edad de la base analizada.`;
    } else if (age !== null && age >= 0.42) {
      baseLabel = `${entityNounCap} de mayor edad promedio`;
      narrativeLead = `Reúne perfiles de mayor edad relativa en la base.`;
    } else if (loy !== null && loy <= -0.32 && mon !== null && mon <= -0.2) {
      baseLabel = `${entityNounCap} recientes de baja intensidad`;
      narrativeLead = `Registros con menor recorrido histórico y bajo volumen relativo.`;
    } else if (mon !== null && mon <= -0.28) {
      baseLabel = `${entityNounCap} de volumen económico moderado`;
      narrativeLead = `Agrupa ${entityNounLow} con menor volumen económico individual frente a la media.`;
    } else if (freq !== null && freq <= -0.28) {
      baseLabel = `${entityNounCap} de baja actividad relativa`;
      narrativeLead = `Participación baja en frecuencia frente al promedio general.`;
    } else if (maxAbsZ < 0.25) {
      baseLabel = `${entityNounCap} de perfil estándar equilibrado`;
      narrativeLead = `Comportamiento muy cercano al promedio general en todas las dimensiones analizadas.`;
    } else if (overallScore >= 0.3) {
      baseLabel = `${entityNounCap} de alta intensidad global`;
      narrativeLead = `Presenta valores consistentemente superiores al promedio en los indicadores principales.`;
    } else if (overallScore <= -0.3) {
      baseLabel = `${entityNounCap} de baja intensidad relativa`;
      narrativeLead = `Muestra niveles moderados o por debajo del promedio general en los indicadores clave.`;
    } else {
      baseLabel = `${entityNounCap} de perfil intermedio`;
      narrativeLead = `Combina rasgos moderados sin extremos marcados frente al promedio de la base.`;
    }

    return {
      cluster: cIdx + 1,
      size,
      pct,
      withinDispersion: Number(clusterDispersion[cIdx].toFixed(2)),
      centroidOriginal: originalCentroid,
      centroidScaled: scaledCentroid,
      zScores,
      dims,
      overallScore,
      maxAbsZ,
      baseLabel,
      narrativeLead,
    };
  });

  // Ensure every cluster has a distinct, human-understandable label if two fell into the same bucket
  const labelCounts = new Map<string, number>();
  drafts.forEach((dItem) => labelCounts.set(dItem.baseLabel, (labelCounts.get(dItem.baseLabel) || 0) + 1));
  const usedFinalNames = new Set<string>();

  const clusters = drafts.map((dItem) => {
    let finalName = dItem.baseLabel;
    if ((labelCounts.get(dItem.baseLabel) || 0) > 1 || usedFinalNames.has(finalName)) {
      const candidateQualifiers: string[] = [];
      const dimEntries: Array<{ dim: SemanticDim; z: number }> = (
        Object.entries(dItem.dims) as Array<[SemanticDim, number]>
      )
        .map(([dim, z]) => ({ dim, z }))
        .filter((item) => Math.abs(item.z) >= 0.2)
        .sort((a, b) => Math.abs(b.z) - Math.abs(a.z));

      for (const { dim, z } of dimEntries) {
        if (dim === 'loyalty') candidateQualifiers.push(z >= 0 ? 'mayor trayectoria' : 'recientes');
        else if (dim === 'monetary') candidateQualifiers.push(z >= 0 ? 'mayor gasto' : 'ticket moderado');
        else if (dim === 'frequency') candidateQualifiers.push(z >= 0 ? 'alta frecuencia' : 'menor frecuencia');
        else if (dim === 'satisfaction') candidateQualifiers.push(z >= 0 ? 'alta satisfacción' : 'satisfacción baja');
        else if (dim === 'digital') candidateQualifiers.push(z >= 0 ? 'enfoque digital' : 'canal tradicional');
        else if (dim === 'age') candidateQualifiers.push(z >= 0 ? 'público adulto' : 'público joven');
        else if (dim === 'risk') candidateQualifiers.push(z >= 0 ? 'con alertas' : 'bajo riesgo');
        else if (dim === 'discount') candidateQualifiers.push(z >= 0 ? 'sensible a ofertas' : 'precio pleno');
      }

      const rankByScore = [...drafts]
        .sort((a, b) => b.overallScore - a.overallScore)
        .findIndex((x) => x.cluster === dItem.cluster);
      const tierQualifiers = ['nivel superior', 'alcance intermedio', 'perfil moderado', 'nivel inicial'];
      if (dItem.pct >= 38) candidateQualifiers.push('mayor volumen');
      if (tierQualifiers[rankByScore]) candidateQualifiers.push(tierQualifiers[rankByScore]);

      let picked = false;
      for (const q of candidateQualifiers) {
        const candidate = `${dItem.baseLabel} (${q})`;
        if (!usedFinalNames.has(candidate)) {
          finalName = candidate;
          picked = true;
          break;
        }
      }
      if (!picked) {
        finalName = `${dItem.baseLabel} · Grupo ${dItem.cluster}`;
      }
    }
    usedFinalNames.add(finalName);

    const sortedTraits = [...dItem.zScores].sort((a, b) => Math.abs(b.z) - Math.abs(a.z));
    const strongTraits = sortedTraits.filter((t) => Math.abs(t.z) >= 0.25);
    const topTraits = (strongTraits.length > 0 ? strongTraits : sortedTraits).slice(0, 2);

    const traitDescriptions = topTraits.map((t) => {
      const dir =
        t.z >= 0.5
          ? 'muy por encima del promedio'
          : t.z >= 0.2
            ? 'por encima del promedio'
            : t.z <= -0.5
              ? 'muy por debajo del promedio'
              : t.z <= -0.2
                ? 'por debajo del promedio'
                : 'cercano al promedio';
      return `${formatFeatureLabel(t.f)} ${dir} (${Number(t.orig.toFixed(1)).toLocaleString('es-CO')} vs ${Number(t.mean.toFixed(1)).toLocaleString('es-CO')} prom.)`;
    });

    const autoDescription =
      strongTraits.length === 0
        ? `${dItem.narrativeLead} Representa el ${dItem.pct}% de la base (${dItem.size} registros).`
        : `${dItem.narrativeLead} En los datos destaca por ${traitDescriptions.join(' y ')}.`;

    return {
      cluster: dItem.cluster,
      autoName: finalName,
      autoDescription,
      size: dItem.size,
      pct: dItem.pct,
      withinDispersion: dItem.withinDispersion,
      centroidOriginal: dItem.centroidOriginal,
      centroidScaled: dItem.centroidScaled,
    };
  });

  // Pairwise centroid distances (scaled space)
  const centroidDistances: number[][] = Array.from({ length: selectedK }, () => new Array(selectedK).fill(0));
  for (let a = 0; a < selectedK; a++) {
    for (let b = a + 1; b < selectedK; b++) {
      let d2 = 0;
      for (let j = 0; j < d; j++) d2 += (finalFit.centroids[a][j] - finalFit.centroids[b][j]) ** 2;
      const dist = Number(Math.sqrt(d2).toFixed(3));
      centroidDistances[a][b] = dist;
      centroidDistances[b][a] = dist;
    }
  }

  // 2D PCA projection of scaled points & centroids
  const cov = Array.from({ length: d }, () => new Array<number>(d).fill(0));
  const scaledMeans = new Array<number>(d).fill(0);
  for (const row of scaledMatrix) {
    for (let j = 0; j < d; j++) scaledMeans[j] += row[j];
  }
  for (let j = 0; j < d; j++) scaledMeans[j] /= n;
  for (const row of scaledMatrix) {
    for (let a = 0; a < d; a++) {
      for (let b = a; b < d; b++) {
        cov[a][b] += (row[a] - scaledMeans[a]) * (row[b] - scaledMeans[b]);
      }
    }
  }
  for (let a = 0; a < d; a++) {
    for (let b = a; b < d; b++) {
      cov[a][b] /= Math.max(1, n - 1);
      cov[b][a] = cov[a][b];
    }
  }
  const { v1, v2 } = jacobiTop2EigenVectors(cov);
  const projectPca = (vec: number[]) => {
    let pc1 = 0;
    let pc2 = 0;
    for (let j = 0; j < d; j++) {
      const centered = vec[j] - scaledMeans[j];
      pc1 += centered * (v1[j] || 0);
      pc2 += centered * (v2[j] || 0);
    }
    return { pc1: Number(pc1.toFixed(4)), pc2: Number(pc2.toFixed(4)) };
  };

  // Sample up to 600 points for scatter plot rendering
  const step = Math.max(1, Math.floor(n / 600));
  const pcaPoints: Array<{
    pc1: number;
    pc2: number;
    xRaw: number;
    yRaw: number;
    cluster: number;
  }> = [];
  for (let i = 0; i < n; i += step) {
    const p = projectPca(scaledMatrix[i]);
    pcaPoints.push({
      ...p,
      xRaw: rawMatrix[i][0],
      yRaw: rawMatrix[i][1],
      cluster: finalFit.labels[i] + 1,
    });
  }

  // Row assignments map (for cross-model reuse!)
  const assignmentsByRowIndex: Record<number, number> = {};
  validIndices.forEach((origIdx, pos) => {
    assignmentsByRowIndex[origIdx] = finalFit.labels[pos] + 1;
  });

  const pairDistances = centroidDistances.flatMap((row, i) => row.filter((_, j) => j > i));
  const minInterClusterDist = pairDistances.length > 0 ? Number(Math.min(...pairDistances).toFixed(3)) : 0;

  return {
    id: uid('mod'),
    algorithm: 'kmeans',
    name: `K-Means (K=${selectedK}, ${config.scaling})`,
    tableId: table.id,
    tableName: table.name,
    tableVersionAtRun: table.version,
    isStale: false,
    createdAt: new Date().toISOString(),
    config: { ...config, selectedK, unitOfAnalysis: unitInfo.unitOfAnalysis },
    metrics: {
      selectedK,
      inertia: selectedEval.inertia,
      silhouette: selectedEval.silhouette,
      gapStatistic: selectedEval.gapStatistic,
      stability: selectedEval.stability,
      minInterClusterDist,
      nObservations: n,
    },
    details: {
      selectedK,
      bestSilK,
      bestGapK,
      unitOfAnalysis: unitInfo.unitOfAnalysis,
      features: config.features,
      kEvaluations,
      clusters,
      centroidDistances,
      minInterClusterDist,
      stabilityMethodology:
        'Concordancia por pares (Rand agreement) entre el ajuste principal y una corrida independiente con semilla alterna sobre una muestra de hasta 200 registros.',
      pcaPoints,
      assignmentsByRowIndex,
      inertia: selectedEval.inertia,
      silhouette: selectedEval.silhouette,
      gapStatistic: selectedEval.gapStatistic,
      stability: selectedEval.stability,
    },
  };
}

// ============================================================
// 2. SIMPLE LINEAR REGRESSION
// ============================================================

export function runSimpleLinearRegression(
  table: DataTable,
  targetCol: string,
  predictorCol: string,
  splitConfig: SplitConfig
): ModelRun {
  if (targetCol === predictorCol) throw new Error('Las variables dependiente e independiente deben ser distintas.');
  const dec = table.decimalSeparator || '.';

  const validRows: Array<{ row: Record<string, unknown>; x: number; y: number }> = [];
  for (const r of table.rows) {
    const x = parseNumberSafe(r[predictorCol], dec);
    const y = parseNumberSafe(r[targetCol], dec);
    if (x !== null && y !== null) validRows.push({ row: r, x, y });
  }
  if (validRows.length < 10) throw new Error('Se requieren al menos 10 observaciones válidas completas.');

  const { trainIndices, testIndices } = splitDatasetIndices(
    validRows.map((v) => v.row),
    splitConfig
  );
  if (trainIndices.length < 4 || testIndices.length < 2) throw new Error('División insuficiente para entrenar y evaluar.');

  const train = trainIndices.map((i) => validRows[i]);
  const test = testIndices.map((i) => validRows[i]);

  const nTr = train.length;
  const mx = train.reduce((a, b) => a + b.x, 0) / nTr;
  const my = train.reduce((a, b) => a + b.y, 0) / nTr;
  let sxx = 0;
  let sxy = 0;
  for (const p of train) {
    sxx += (p.x - mx) ** 2;
    sxy += (p.x - mx) * (p.y - my);
  }
  if (sxx === 0) throw new Error(`"${predictorCol}" no tiene varianza en el conjunto de entrenamiento.`);

  const slope = sxy / sxx;
  const intercept = my - slope * mx;

  const evalSplit = (pts: typeof train) => {
    const m = pts.reduce((a, b) => a + b.y, 0) / pts.length;
    let sse = 0;
    let sst = 0;
    let sae = 0;
    for (const p of pts) {
      const pred = intercept + slope * p.x;
      const err = p.y - pred;
      sse += err * err;
      sae += Math.abs(err);
      sst += (p.y - m) ** 2;
    }
    const mse = sse / pts.length;
    const rmse = Math.sqrt(mse);
    const mae = sae / pts.length;
    const r2 = sst > 0 ? 1 - sse / sst : 0;
    return { r2, mae, mse, rmse, sse };
  };

  const trEval = evalSplit(train);
  const teEval = evalSplit(test);

  const s2 = nTr > 2 ? trEval.sse / (nTr - 2) : 0;
  const seSlope = Math.sqrt(s2 / sxx);
  const seIntercept = Math.sqrt(s2 * (1 / nTr + (mx * mx) / sxx));
  const tSlope = seSlope > 0 ? slope / seSlope : 0;
  const tIntercept = seIntercept > 0 ? intercept / seIntercept : 0;
  const pSlope = twoTailedPValue(tSlope, nTr - 2);
  const pIntercept = twoTailedPValue(tIntercept, nTr - 2);

  const xMinTrain = Math.min(...train.map((p) => p.x));
  const xMaxTrain = Math.max(...train.map((p) => p.x));

  const step = Math.max(1, Math.floor(test.length / 250));
  const scatterTest = test
    .filter((_, idx) => idx % step === 0)
    .map((p) => {
      const predicted = intercept + slope * p.x;
      return {
        x: Number(p.x.toFixed(4)),
        observed: Number(p.y.toFixed(4)),
        predicted: Number(predicted.toFixed(4)),
        residual: Number((p.y - predicted).toFixed(4)),
      };
    });

  const allResiduals = test.map((p) => p.y - (intercept + slope * p.x));
  const residualHistogram = computeHistogram(allResiduals, 10);
  const equation = `${targetCol} = ${intercept.toFixed(4)} ${slope >= 0 ? '+' : '-'} ${Math.abs(slope).toFixed(4)} · ${predictorCol}`;

  const testMeanY = test.reduce((a, b) => a + b.y, 0) / test.length;
  const baselineRmseTest = Math.sqrt(test.reduce((a, b) => a + (b.y - testMeanY) ** 2, 0) / test.length);
  const trainMeanBaselineRmseTest = Math.sqrt(test.reduce((a, b) => a + (b.y - my) ** 2, 0) / test.length);
  const baselineMaeTest = test.reduce((a, b) => a + Math.abs(b.y - testMeanY), 0) / test.length;

  return {
    id: uid('mod'),
    algorithm: 'simple_linear',
    name: `Regresión Lineal Simple (${targetCol} ~ ${predictorCol})`,
    tableId: table.id,
    tableName: table.name,
    tableVersionAtRun: table.version,
    isStale: false,
    createdAt: new Date().toISOString(),
    config: { targetCol, predictorCol, predictors: [predictorCol] },
    splitConfig,
    trainSize: train.length,
    testSize: test.length,
    metrics: {
      r2Test: Number(teEval.r2.toFixed(4)),
      r2Train: Number(trEval.r2.toFixed(4)),
      rmseTest: Number(teEval.rmse.toFixed(4)),
      maeTest: Number(teEval.mae.toFixed(4)),
      mseTest: Number(teEval.mse.toFixed(4)),
      slope: Number(slope.toFixed(4)),
      intercept: Number(intercept.toFixed(4)),
    },
    details: {
      targetCol,
      predictorCol,
      equation,
      intercept,
      slope,
      baselineRmseTest: Number(baselineRmseTest.toFixed(4)),
      trainMeanBaselineRmseTest: Number(trainMeanBaselineRmseTest.toFixed(4)),
      baselineMaeTest: Number(baselineMaeTest.toFixed(4)),
      targetMeanTrain: Number(my.toFixed(4)),
      targetMeanTest: Number(testMeanY.toFixed(4)),
      coefficients: [
        {
          term: '(Intercepto)',
          estimate: Number(intercept.toFixed(6)),
          stdError: Number(seIntercept.toFixed(6)),
          tStat: Number(tIntercept.toFixed(4)),
          pValue: Number(pIntercept.toFixed(5)),
          ciLow: Number((intercept - 1.96 * seIntercept).toFixed(6)),
          ciHigh: Number((intercept + 1.96 * seIntercept).toFixed(6)),
        },
        {
          term: predictorCol,
          estimate: Number(slope.toFixed(6)),
          stdError: Number(seSlope.toFixed(6)),
          tStat: Number(tSlope.toFixed(4)),
          pValue: Number(pSlope.toFixed(5)),
          ciLow: Number((slope - 1.96 * seSlope).toFixed(6)),
          ciHigh: Number((slope + 1.96 * seSlope).toFixed(6)),
        },
      ],
      xMinTrain,
      xMaxTrain,
      scatterTest,
      residualHistogram,
    },
  };
}

// ============================================================
// 3. MULTIPLE LINEAR REGRESSION
// ============================================================

export function runMultipleLinearRegression(
  table: DataTable,
  targetCol: string,
  predictorCols: string[],
  splitConfig: SplitConfig
): ModelRun {
  const preds = predictorCols.filter((c) => c !== targetCol);
  if (preds.length < 2) throw new Error('Selecciona al menos 2 variables independientes para regresión múltiple.');
  const dec = table.decimalSeparator || '.';

  const nonNullTargetRows = table.rows.filter((r) => parseNumberSafe(r[targetCol], dec) !== null);
  if (nonNullTargetRows.length < 15) throw new Error('Insuficientes registros con variable objetivo válida.');

  const { trainIndices, testIndices } = splitDatasetIndices(nonNullTargetRows, splitConfig);
  const rawTrain = trainIndices.map((i) => nonNullTargetRows[i]);
  const rawTest = testIndices.map((i) => nonNullTargetRows[i]);

  const encoder = fitFeatureEncoder(table, rawTrain, preds);
  if (encoder.featureNames.length < 2) throw new Error('No se obtuvieron suficientes predictores numéricos o categóricos codificados.');

  const buildData = (src: Record<string, unknown>[]) => {
    const X: number[][] = [];
    const y: number[] = [];
    for (const r of src) {
      const vec = encoder.buildRowVector(r);
      const yv = parseNumberSafe(r[targetCol], dec);
      if (vec !== null && yv !== null) {
        X.push([1, ...vec]); // intercept + features
        y.push(yv);
      }
    }
    return { X, y };
  };

  const tr = buildData(rawTrain);
  const te = buildData(rawTest);
  if (tr.X.length <= encoder.featureNames.length + 3 || te.X.length < 3) {
    throw new Error('Insuficientes observaciones completas tras filtrar valores faltantes.');
  }

  const p = tr.X[0].length;
  const Xt = transpose(tr.X);
  const XtX = matMul(Xt, tr.X);
  // Tiny ridge fallback only if near-singular
  let XtXInv = invertMatrix(XtX);
  if (!XtXInv) {
    const regularized = XtX.map((row, i) => row.map((v, j) => (i === j ? v + 1e-6 : v)));
    XtXInv = invertMatrix(regularized);
  }
  if (!XtXInv) throw new Error('Matriz de diseño singular. Revisa variables colineales o constantes.');

  const Xty = matMul(
    Xt,
    tr.y.map((v) => [v])
  );
  const betaMat = matMul(XtXInv, Xty);
  const beta = betaMat.map((r) => r[0]);

  const predictVec = (xRow: number[]) => xRow.reduce((sum, xj, j) => sum + xj * beta[j], 0);

  const evalSet = (X: number[][], y: number[]) => {
    const my = y.reduce((a, b) => a + b, 0) / y.length;
    let sse = 0;
    let sst = 0;
    let sae = 0;
    const resids: number[] = [];
    const points: Array<{ observed: number; predicted: number; residual: number }> = [];
    for (let i = 0; i < X.length; i++) {
      const pred = predictVec(X[i]);
      const err = y[i] - pred;
      sse += err * err;
      sae += Math.abs(err);
      sst += (y[i] - my) ** 2;
      resids.push(err);
      points.push({ observed: y[i], predicted: pred, residual: err });
    }
    const mse = sse / X.length;
    const rmse = Math.sqrt(mse);
    const mae = sae / X.length;
    const r2 = sst > 0 ? 1 - sse / sst : 0;
    const n = X.length;
    const k = p - 1;
    const adjR2 = n - k - 1 > 0 ? 1 - ((1 - r2) * (n - 1)) / (n - k - 1) : r2;
    return { r2, adjR2, mae, mse, rmse, sse, resids, points };
  };

  const trEval = evalSet(tr.X, tr.y);
  const teEval = evalSet(te.X, te.y);

  const df = Math.max(1, tr.X.length - p);
  const s2 = trEval.sse / df;

  const coefficients = ['(Intercepto)', ...encoder.featureNames].map((term, j) => {
    const est = beta[j];
    const se = Math.sqrt(Math.max(0, s2 * XtXInv![j][j]));
    const tStat = se > 0 ? est / se : 0;
    const pValue = twoTailedPValue(tStat, df);
    return {
      term,
      estimate: Number(est.toFixed(6)),
      stdError: Number(se.toFixed(6)),
      tStat: Number(tStat.toFixed(4)),
      pValue: Number(pValue.toFixed(5)),
      ciLow: Number((est - 1.96 * se).toFixed(6)),
      ciHigh: Number((est + 1.96 * se).toFixed(6)),
    };
  });

  // Compute VIF for each feature using train design matrix (excluding intercept)
  const vif = encoder.featureNames.map((fname, fIdx) => {
    if (encoder.featureNames.length < 2) return { feature: fname, vif: 1 };
    const yj = tr.X.map((row) => row[fIdx + 1]);
    const Xother = tr.X.map((row) => [1, ...row.slice(1).filter((_, idx) => idx !== fIdx)]);
    const XoT = transpose(Xother);
    const inv = invertMatrix(matMul(XoT, Xother).map((r, i) => r.map((v, j) => (i === j ? v + 1e-6 : v))));
    if (!inv) return { feature: fname, vif: 99 };
    const b = matMul(inv, matMul(XoT, yj.map((v) => [v]))).map((r) => r[0]);
    const myj = yj.reduce((a, b2) => a + b2, 0) / yj.length;
    let ssej = 0;
    let sstj = 0;
    for (let i = 0; i < yj.length; i++) {
      const pred = Xother[i].reduce((s, xk, k) => s + xk * b[k], 0);
      ssej += (yj[i] - pred) ** 2;
      sstj += (yj[i] - myj) ** 2;
    }
    const r2j = sstj > 0 ? 1 - ssej / sstj : 0;
    const vifVal = r2j >= 0.995 ? 200 : 1 / Math.max(0.005, 1 - r2j);
    return { feature: fname, vif: Number(vifVal.toFixed(2)) };
  });

  // Feature bounds for scenario simulator
  const featureDefaults = encoder.featureNames.map((fname, idx) => {
    const vals = tr.X.map((row) => row[idx + 1]);
    const mean = vals.reduce((a, b) => a + b, 0) / vals.length;
    return {
      name: fname,
      min: Number(Math.min(...vals).toFixed(4)),
      max: Number(Math.max(...vals).toFixed(4)),
      mean: Number(mean.toFixed(4)),
    };
  });

  const step = Math.max(1, Math.floor(teEval.points.length / 250));
  const scatterTest = teEval.points
    .filter((_, i) => i % step === 0)
    .map((pt) => ({
      observed: Number(pt.observed.toFixed(4)),
      predicted: Number(pt.predicted.toFixed(4)),
      residual: Number(pt.residual.toFixed(4)),
    }));

  const equation = `${targetCol} = ${beta[0].toFixed(3)} ${encoder.featureNames
    .slice(0, 4)
    .map((fn, i) => `${beta[i + 1] >= 0 ? '+' : '-'} ${Math.abs(beta[i + 1]).toFixed(3)}·${fn}`)
    .join(' ')}${encoder.featureNames.length > 4 ? ' + ...' : ''}`;

  const trainMeanY = tr.y.reduce((a, b) => a + b, 0) / tr.y.length;
  const testMeanY = te.y.reduce((a, b) => a + b, 0) / te.y.length;
  const baselineRmseTest = Math.sqrt(te.y.reduce((a, yv) => a + (yv - testMeanY) ** 2, 0) / te.y.length);
  const trainMeanBaselineRmseTest = Math.sqrt(te.y.reduce((a, yv) => a + (yv - trainMeanY) ** 2, 0) / te.y.length);
  const baselineMaeTest = te.y.reduce((a, yv) => a + Math.abs(yv - testMeanY), 0) / te.y.length;

  return {
    id: uid('mod'),
    algorithm: 'multiple_linear',
    name: `Regresión Lineal Múltiple (${targetCol})`,
    tableId: table.id,
    tableName: table.name,
    tableVersionAtRun: table.version,
    isStale: false,
    createdAt: new Date().toISOString(),
    config: { targetCol, predictorCols: preds, predictors: preds },
    splitConfig,
    trainSize: tr.X.length,
    testSize: te.X.length,
    metrics: {
      r2Test: Number(teEval.r2.toFixed(4)),
      adjR2Test: Number(teEval.adjR2.toFixed(4)),
      r2Train: Number(trEval.r2.toFixed(4)),
      rmseTest: Number(teEval.rmse.toFixed(4)),
      maeTest: Number(teEval.mae.toFixed(4)),
      mseTest: Number(teEval.mse.toFixed(4)),
      maxVif: Math.max(...vif.map((v) => v.vif)),
    },
    details: {
      targetCol,
      equation,
      intercept: beta[0],
      baselineRmseTest: Number(baselineRmseTest.toFixed(4)),
      trainMeanBaselineRmseTest: Number(trainMeanBaselineRmseTest.toFixed(4)),
      baselineMaeTest: Number(baselineMaeTest.toFixed(4)),
      targetMeanTrain: Number(trainMeanY.toFixed(4)),
      targetMeanTest: Number(testMeanY.toFixed(4)),
      featureNames: encoder.featureNames,
      beta,
      coefficients,
      vif,
      featureDefaults,
      scatterTest,
      residualHistogram: computeHistogram(teEval.resids, 10),
    },
  };
}

// ============================================================
// 4. LOGISTIC REGRESSION (Binary Classification)
// ============================================================

function computeBinaryMetrics(
  yTrue: number[],
  probs: number[],
  threshold: number
) {
  let tp = 0;
  let tn = 0;
  let fp = 0;
  let fn = 0;
  for (let i = 0; i < yTrue.length; i++) {
    const pred = probs[i] >= threshold ? 1 : 0;
    if (yTrue[i] === 1 && pred === 1) tp++;
    else if (yTrue[i] === 0 && pred === 0) tn++;
    else if (yTrue[i] === 0 && pred === 1) fp++;
    else fn++;
  }
  const total = yTrue.length || 1;
  const accuracy = (tp + tn) / total;
  const precision = tp + fp > 0 ? tp / (tp + fp) : 0;
  const recall = tp + fn > 0 ? tp / (tp + fn) : 0;
  const specificity = tn + fp > 0 ? tn / (tn + fp) : 0;
  const f1 = precision + recall > 0 ? (2 * precision * recall) / (precision + recall) : 0;
  const balancedAccuracy = (recall + specificity) / 2;

  return { tp, tn, fp, fn, accuracy, precision, recall, specificity, f1, balancedAccuracy };
}

function computeRocAndPr(yTrue: number[], probs: number[]) {
  const paired = yTrue.map((y, i) => ({ y, p: probs[i] })).sort((a, b) => b.p - a.p);
  const totalPos = paired.filter((d) => d.y === 1).length || 1;
  const totalNeg = paired.filter((d) => d.y === 0).length || 1;

  const thresholds = Array.from({ length: 41 }, (_, i) => Number((i / 40).toFixed(3))).reverse();
  const rocCurve: Array<{ fpr: number; tpr: number; threshold: number }> = [];
  const prCurve: Array<{ recall: number; precision: number; threshold: number }> = [];

  for (const th of thresholds) {
    let tp = 0;
    let fp = 0;
    for (const d of paired) {
      if (d.p >= th) {
        if (d.y === 1) tp++;
        else fp++;
      }
    }
    const tpr = tp / totalPos;
    const fpr = fp / totalNeg;
    const prec = tp + fp > 0 ? tp / (tp + fp) : 1;
    rocCurve.push({ fpr: Number(fpr.toFixed(4)), tpr: Number(tpr.toFixed(4)), threshold: th });
    prCurve.push({ recall: Number(tpr.toFixed(4)), precision: Number(prec.toFixed(4)), threshold: th });
  }

  // Trapezoidal AUC
  const sortedRoc = [...rocCurve].sort((a, b) => a.fpr - b.fpr);
  let auc = 0;
  for (let i = 1; i < sortedRoc.length; i++) {
    const dx = sortedRoc[i].fpr - sortedRoc[i - 1].fpr;
    const avgY = (sortedRoc[i].tpr + sortedRoc[i - 1].tpr) / 2;
    auc += dx * avgY;
  }

  return { rocCurve, prCurve, rocAuc: Math.max(0, Math.min(1, auc)) };
}

export function runLogisticRegression(
  table: DataTable,
  targetCol: string,
  positiveLabel: string,
  predictorCols: string[],
  splitConfig: SplitConfig,
  threshold = 0.5,
  autoTuneThresholdOnTrain = false
): ModelRun {
  const preds = predictorCols.filter((c) => c !== targetCol);
  if (preds.length < 1) throw new Error('Selecciona al menos 1 predictor.');

  const labeledRows = table.rows.filter(
    (r) => r[targetCol] !== null && r[targetCol] !== undefined && String(r[targetCol]).trim() !== ''
  );
  if (labeledRows.length < 20) throw new Error('Se requieren al menos 20 registros con variable objetivo válida.');

  const { trainIndices, testIndices } = splitDatasetIndices(labeledRows, splitConfig, targetCol);
  const rawTrain = trainIndices.map((i) => labeledRows[i]);
  const rawTest = testIndices.map((i) => labeledRows[i]);

  const encoder = fitFeatureEncoder(table, rawTrain, preds);
  if (encoder.featureNames.length < 1) throw new Error('No hay predictores válidos tras codificación.');

  const extractXY = (src: Record<string, unknown>[]) => {
    const X: number[][] = [];
    const y: number[] = [];
    for (const r of src) {
      const vec = encoder.buildRowVector(r);
      if (vec !== null) {
        X.push(vec);
        y.push(String(r[targetCol]).trim() === positiveLabel ? 1 : 0);
      }
    }
    return { X, y };
  };

  const tr = extractXY(rawTrain);
  const te = extractXY(rawTest);
  if (tr.X.length < 12 || te.X.length < 5) throw new Error('Insuficientes registros completos para entrenar y probar.');

  const posTrain = tr.y.filter((v) => v === 1).length;
  if (posTrain === 0 || posTrain === tr.y.length) {
    throw new Error(`El conjunto de entrenamiento solo contiene una clase para "${positiveLabel}".`);
  }

  // Standardize features strictly on train
  const d = encoder.featureNames.length;
  const means = new Array<number>(d).fill(0);
  const stds = new Array<number>(d).fill(0);
  for (const row of tr.X) for (let j = 0; j < d; j++) means[j] += row[j];
  for (let j = 0; j < d; j++) means[j] /= tr.X.length;
  for (const row of tr.X) for (let j = 0; j < d; j++) stds[j] += (row[j] - means[j]) ** 2;
  for (let j = 0; j < d; j++) {
    stds[j] = Math.sqrt(stds[j] / Math.max(1, tr.X.length - 1));
    if (stds[j] === 0) stds[j] = 1;
  }

  const scaleX = (X: number[][]) =>
    X.map((row) => [1, ...row.map((v, j) => (v - means[j]) / stds[j])]);

  const XtrS = scaleX(tr.X);
  const XteS = scaleX(te.X);

  // IRLS / Newton-Raphson with L2 regularization (lambda = 0.01)
  const w = new Array<number>(d + 1).fill(0);
  const lambda = 0.05;
  for (let iter = 0; iter < 25; iter++) {
    const grad = new Array<number>(d + 1).fill(0);
    const H = Array.from({ length: d + 1 }, () => new Array<number>(d + 1).fill(0));
    for (let i = 0; i < XtrS.length; i++) {
      const z = XtrS[i].reduce((s, xj, j) => s + xj * w[j], 0);
      const p = 1 / (1 + Math.exp(-Math.max(-25, Math.min(25, z))));
      const err = p - tr.y[i];
      const wt = Math.max(1e-5, p * (1 - p));
      for (let j = 0; j <= d; j++) {
        grad[j] += err * XtrS[i][j];
        for (let k = j; k <= d; k++) {
          H[j][k] += wt * XtrS[i][j] * XtrS[i][k];
        }
      }
    }
    for (let j = 0; j <= d; j++) {
      if (j > 0) grad[j] += lambda * w[j];
      for (let k = 0; k < j; k++) H[j][k] = H[k][j];
      H[j][j] += j > 0 ? lambda : 1e-4;
    }
    const Hinv = invertMatrix(H);
    if (!Hinv) break;
    let maxStep = 0;
    for (let j = 0; j <= d; j++) {
      let delta = 0;
      for (let k = 0; k <= d; k++) delta += Hinv[j][k] * grad[k];
      w[j] -= delta;
      if (Math.abs(delta) > maxStep) maxStep = Math.abs(delta);
    }
    if (maxStep < 1e-6) break;
  }

  // Approximate standard errors from final Hessian inverse on scaled space
  const Hfinal = Array.from({ length: d + 1 }, () => new Array<number>(d + 1).fill(0));
  for (let i = 0; i < XtrS.length; i++) {
    const z = XtrS[i].reduce((s, xj, j) => s + xj * w[j], 0);
    const p = 1 / (1 + Math.exp(-Math.max(-25, Math.min(25, z))));
    const wt = Math.max(1e-5, p * (1 - p));
    for (let j = 0; j <= d; j++) {
      for (let k = 0; k <= d; k++) Hfinal[j][k] += wt * XtrS[i][j] * XtrS[i][k];
    }
  }
  for (let j = 0; j <= d; j++) Hfinal[j][j] += j > 0 ? lambda : 1e-4;
  const covS = invertMatrix(Hfinal);

  // Convert scaled coefficients back to original feature units
  const origWeights = new Array<number>(d + 1).fill(0);
  let interceptShift = 0;
  for (let j = 1; j <= d; j++) {
    origWeights[j] = w[j] / stds[j - 1];
    interceptShift += (w[j] * means[j - 1]) / stds[j - 1];
  }
  origWeights[0] = w[0] - interceptShift;

  const predictProbs = (XS: number[][]) =>
    XS.map((row) => {
      const z = row.reduce((s, xj, j) => s + xj * w[j], 0);
      return 1 / (1 + Math.exp(-Math.max(-25, Math.min(25, z))));
    });

  const trainProbs = predictProbs(XtrS);
  const testProbs = predictProbs(XteS);

  // If user wants threshold optimization, strictly calibrate on TRAIN set (never test!)
  let chosenThreshold = threshold;
  if (autoTuneThresholdOnTrain) {
    let bestF1 = -1;
    for (let th = 0.2; th <= 0.8; th += 0.05) {
      const m = computeBinaryMetrics(tr.y, trainProbs, th);
      if (m.f1 > bestF1) {
        bestF1 = m.f1;
        chosenThreshold = Number(th.toFixed(2));
      }
    }
  }

  const testEval = computeBinaryMetrics(te.y, testProbs, chosenThreshold);
  const { rocCurve, prCurve, rocAuc } = computeRocAndPr(te.y, testProbs);

  const coefficients = ['(Intercepto)', ...encoder.featureNames].map((term, j) => {
    const betaOrig = origWeights[j];
    const seScaled = covS ? Math.sqrt(Math.max(0, covS[j][j])) : 0;
    const seOrig = j === 0 ? seScaled : seScaled / stds[j - 1];
    const zStat = seScaled > 0 ? w[j] / seScaled : 0;
    const pValue = twoTailedPValue(zStat, tr.X.length - d - 1);
    return {
      term,
      coef: Number(betaOrig.toFixed(5)),
      oddsRatio: j === 0 ? null : Number(Math.exp(Math.max(-15, Math.min(15, betaOrig))).toFixed(4)),
      stdError: Number(seOrig.toFixed(5)),
      zStat: Number(zStat.toFixed(3)),
      pValue: Number(pValue.toFixed(5)),
    };
  });

  const posTestPct = (te.y.filter((v) => v === 1).length / te.y.length) * 100;
  const probHistogram = computeHistogram(testProbs, 10);

  return {
    id: uid('mod'),
    algorithm: 'logistic',
    name: `Regresión Logística (${targetCol} = ${positiveLabel})`,
    tableId: table.id,
    tableName: table.name,
    tableVersionAtRun: table.version,
    isStale: false,
    createdAt: new Date().toISOString(),
    config: { targetCol, positiveLabel, predictorCols: preds, threshold: chosenThreshold, autoTuneThresholdOnTrain },
    splitConfig,
    trainSize: tr.X.length,
    testSize: te.X.length,
    metrics: {
      accuracy: Number(testEval.accuracy.toFixed(4)),
      precision: Number(testEval.precision.toFixed(4)),
      recall: Number(testEval.recall.toFixed(4)),
      specificity: Number(testEval.specificity.toFixed(4)),
      f1: Number(testEval.f1.toFixed(4)),
      balancedAccuracy: Number(testEval.balancedAccuracy.toFixed(4)),
      rocAuc: Number(rocAuc.toFixed(4)),
      threshold: chosenThreshold,
    },
    details: {
      targetCol,
      positiveLabel,
      threshold: chosenThreshold,
      classBalance: {
        trainPositivePct: Number(((posTrain / tr.y.length) * 100).toFixed(1)),
        testPositivePct: Number(posTestPct.toFixed(1)),
        imbalanceWarning: posTrain / tr.y.length < 0.2 || posTrain / tr.y.length > 0.8,
      },
      confusionMatrix: {
        tp: testEval.tp,
        tn: testEval.tn,
        fp: testEval.fp,
        fn: testEval.fn,
      },
      coefficients,
      rocCurve,
      prCurve,
      probHistogram,
      testProbs,
      testY: te.y,
    },
  };
}

// ============================================================
// 5. DECISION TREE CLASSIFIER (CART + Cost-Complexity Pruning)
// ============================================================

export interface CartNode {
  id: string;
  depth: number;
  samples: number;
  posCount: number;
  negCount: number;
  impurity: number;
  predictedClass: 0 | 1;
  posProbability: number;
  isLeaf: boolean;
  splitFeature?: string;
  splitOperator?: '<=' | '==';
  splitThreshold?: number | string;
  left?: CartNode;
  right?: CartNode;
}

export interface CartConfig {
  targetCol: string;
  positiveLabel: string;
  predictorCols: string[];
  criterion: 'gini' | 'entropy';
  maxDepth: number;
  minSamplesSplit: number;
  minSamplesLeaf: number;
  enablePruning: boolean;
}

function calcImpurity(pos: number, neg: number, criterion: 'gini' | 'entropy'): number {
  const n = pos + neg;
  if (n === 0) return 0;
  const p1 = pos / n;
  const p0 = neg / n;
  if (criterion === 'gini') return 1 - p1 * p1 - p0 * p0;
  let ent = 0;
  if (p1 > 0) ent -= p1 * Math.log2(p1);
  if (p0 > 0) ent -= p0 * Math.log2(p0);
  return ent;
}

function buildCartTree(
  rows: Array<{ x: Record<string, number | string | null>; y: 0 | 1 }>,
  features: Array<{ name: string; isNumeric: boolean }>,
  criterion: 'gini' | 'entropy',
  maxDepth: number,
  minSamplesSplit: number,
  minSamplesLeaf: number,
  depth = 0,
  importanceAcc: Record<string, number> = {}
): CartNode {
  const n = rows.length;
  const posCount = rows.filter((r) => r.y === 1).length;
  const negCount = n - posCount;
  const impurity = calcImpurity(posCount, negCount, criterion);
  const predictedClass: 0 | 1 = posCount >= negCount ? 1 : 0;
  const posProbability = n > 0 ? posCount / n : 0;
  const nodeId = uid('nd');

  if (depth >= maxDepth || n < minSamplesSplit || posCount === 0 || negCount === 0) {
    return { id: nodeId, depth, samples: n, posCount, negCount, impurity, predictedClass, posProbability, isLeaf: true };
  }

  let bestGain = 0;
  let bestFeature: string | undefined;
  let bestOp: '<=' | '==' = '<=';
  let bestThreshold: number | string | undefined;
  let bestLeft: typeof rows = [];
  let bestRight: typeof rows = [];

  for (const feat of features) {
    if (feat.isNumeric) {
      const pairs = rows
        .map((r) => ({ val: r.x[feat.name], r }))
        .filter((p): p is { val: number; r: (typeof rows)[0] } => typeof p.val === 'number' && Number.isFinite(p.val))
        .sort((a, b) => a.val - b.val);
      if (pairs.length < minSamplesLeaf * 2) continue;

      // Candidate thresholds (up to 24 quantile midpoints for fast & exact splitting)
      const step = Math.max(1, Math.floor(pairs.length / 24));
      let lastT: number | null = null;
      for (let i = minSamplesLeaf - 1; i < pairs.length - minSamplesLeaf; i += step) {
        const thresh = (pairs[i].val + pairs[i + 1].val) / 2;
        if (lastT !== null && thresh === lastT) continue;
        lastT = thresh;

        let lPos = 0;
        let lNeg = 0;
        let rPos = 0;
        let rNeg = 0;
        for (const p of pairs) {
          if (p.val <= thresh) {
            if (p.r.y === 1) lPos++;
            else lNeg++;
          } else {
            if (p.r.y === 1) rPos++;
            else rNeg++;
          }
        }
        const ln = lPos + lNeg;
        const rn = rPos + rNeg;
        if (ln < minSamplesLeaf || rn < minSamplesLeaf) continue;
        const weightedImp = (ln / pairs.length) * calcImpurity(lPos, lNeg, criterion) + (rn / pairs.length) * calcImpurity(rPos, rNeg, criterion);
        const gain = impurity - weightedImp;
        if (gain > bestGain) {
          bestGain = gain;
          bestFeature = feat.name;
          bestOp = '<=';
          bestThreshold = Number(thresh.toFixed(4));
        }
      }
    } else {
      const cats = Array.from(new Set(rows.map((r) => String(r.x[feat.name] ?? '')))).slice(0, 10);
      for (const cat of cats) {
        let lPos = 0;
        let lNeg = 0;
        let rPos = 0;
        let rNeg = 0;
        for (const r of rows) {
          const match = String(r.x[feat.name] ?? '') === cat;
          if (match) {
            if (r.y === 1) lPos++;
            else lNeg++;
          } else {
            if (r.y === 1) rPos++;
            else rNeg++;
          }
        }
        const ln = lPos + lNeg;
        const rn = rPos + rNeg;
        if (ln < minSamplesLeaf || rn < minSamplesLeaf) continue;
        const weightedImp = (ln / n) * calcImpurity(lPos, lNeg, criterion) + (rn / n) * calcImpurity(rPos, rNeg, criterion);
        const gain = impurity - weightedImp;
        if (gain > bestGain) {
          bestGain = gain;
          bestFeature = feat.name;
          bestOp = '==';
          bestThreshold = cat;
        }
      }
    }
  }

  if (!bestFeature || bestGain <= 1e-6) {
    return { id: nodeId, depth, samples: n, posCount, negCount, impurity, predictedClass, posProbability, isLeaf: true };
  }

  for (const r of rows) {
    const val = r.x[bestFeature];
    const goLeft =
      bestOp === '<='
        ? typeof val === 'number' && val <= (bestThreshold as number)
        : String(val ?? '') === String(bestThreshold);
    if (goLeft) bestLeft.push(r);
    else bestRight.push(r);
  }

  if (bestLeft.length < minSamplesLeaf || bestRight.length < minSamplesLeaf) {
    return { id: nodeId, depth, samples: n, posCount, negCount, impurity, predictedClass, posProbability, isLeaf: true };
  }

  importanceAcc[bestFeature] = (importanceAcc[bestFeature] || 0) + n * bestGain;

  return {
    id: nodeId,
    depth,
    samples: n,
    posCount,
    negCount,
    impurity: Number(impurity.toFixed(4)),
    predictedClass,
    posProbability: Number(posProbability.toFixed(4)),
    isLeaf: false,
    splitFeature: bestFeature,
    splitOperator: bestOp,
    splitThreshold: bestThreshold,
    left: buildCartTree(bestLeft, features, criterion, maxDepth, minSamplesSplit, minSamplesLeaf, depth + 1, importanceAcc),
    right: buildCartTree(bestRight, features, criterion, maxDepth, minSamplesSplit, minSamplesLeaf, depth + 1, importanceAcc),
  };
}

function predictCartRow(node: CartNode, row: Record<string, number | string | null>): { pred: 0 | 1; prob: number } {
  if (node.isLeaf || !node.left || !node.right || !node.splitFeature) {
    return { pred: node.predictedClass, prob: node.posProbability };
  }
  const val = row[node.splitFeature];
  const goLeft =
    node.splitOperator === '<='
      ? typeof val === 'number' && val <= (node.splitThreshold as number)
      : String(val ?? '') === String(node.splitThreshold);
  return predictCartRow(goLeft ? node.left : node.right, row);
}

function countTreeStats(node: CartNode): { nodes: number; leaves: number; depth: number } {
  if (node.isLeaf || !node.left || !node.right) {
    return { nodes: 1, leaves: 1, depth: node.depth };
  }
  const l = countTreeStats(node.left);
  const r = countTreeStats(node.right);
  return {
    nodes: 1 + l.nodes + r.nodes,
    leaves: l.leaves + r.leaves,
    depth: Math.max(l.depth, r.depth),
  };
}

/**
 * Cost-Complexity Pruning: prunes subtrees whose validation error improvement
 * per removed leaf is below alpha, strictly evaluated on validation fold (never test!).
 */
function pruneTreeCostComplexity(
  node: CartNode,
  valRows: Array<{ x: Record<string, number | string | null>; y: 0 | 1 }>,
  alpha: number
): CartNode {
  if (node.isLeaf || !node.left || !node.right || valRows.length === 0) return node;
  const prunedLeft = pruneTreeCostComplexity(node.left, valRows, alpha);
  const prunedRight = pruneTreeCostComplexity(node.right, valRows, alpha);
  const candidate: CartNode = { ...node, left: prunedLeft, right: prunedRight };

  const statsSub = countTreeStats(candidate);
  const subErrors = valRows.filter((r) => predictCartRow(candidate, r.x).pred !== r.y).length / valRows.length;
  const leafErrors = valRows.filter((r) => node.predictedClass !== r.y).length / valRows.length;

  const costSub = subErrors + alpha * statsSub.leaves;
  const costLeaf = leafErrors + alpha * 1;

  if (costLeaf <= costSub) {
    return {
      ...node,
      isLeaf: true,
      left: undefined,
      right: undefined,
      splitFeature: undefined,
      splitThreshold: undefined,
    };
  }
  return candidate;
}

function extractCartRules(
  node: CartNode,
  totalTrain: number,
  positiveLabel: string,
  negativeLabel: string,
  conditions: string[] = []
): Array<{
  conditions: string[];
  predictedLabel: string;
  probability: number;
  samples: number;
  coveragePct: number;
}> {
  if (node.isLeaf || !node.left || !node.right || !node.splitFeature) {
    return [
      {
        conditions: conditions.length > 0 ? conditions : ['Raíz (sin divisiones)'],
        predictedLabel: node.predictedClass === 1 ? positiveLabel : negativeLabel,
        probability: node.predictedClass === 1 ? node.posProbability : 1 - node.posProbability,
        samples: node.samples,
        coveragePct: Number(((node.samples / Math.max(1, totalTrain)) * 100).toFixed(2)),
      },
    ];
  }
  const leftCond =
    node.splitOperator === '<='
      ? `${node.splitFeature} <= ${node.splitThreshold}`
      : `${node.splitFeature} = "${node.splitThreshold}"`;
  const rightCond =
    node.splitOperator === '<='
      ? `${node.splitFeature} > ${node.splitThreshold}`
      : `${node.splitFeature} != "${node.splitThreshold}"`;

  return [
    ...extractCartRules(node.left, totalTrain, positiveLabel, negativeLabel, [...conditions, leftCond]),
    ...extractCartRules(node.right, totalTrain, positiveLabel, negativeLabel, [...conditions, rightCond]),
  ];
}

export function runDecisionTreeCart(
  table: DataTable,
  config: CartConfig,
  splitConfig: SplitConfig
): ModelRun {
  const preds = config.predictorCols.filter((c) => c !== config.targetCol);
  if (preds.length < 1) throw new Error('Selecciona al menos 1 variable predictora.');
  const dec = table.decimalSeparator || '.';

  const features = preds.map((name) => {
    const meta = table.columns.find((c) => c.name === name);
    const isNumeric =
      meta?.type === 'numeric_continuous' || meta?.type === 'numeric_discrete' || meta?.type === 'binary';
    return { name, isNumeric };
  });

  const allLabels = Array.from(
    new Set(
      table.rows
        .map((r) => r[config.targetCol])
        .filter((v) => v !== null && v !== undefined && String(v).trim() !== '')
        .map((v) => String(v).trim())
    )
  );
  const negativeLabel = allLabels.find((l) => l !== config.positiveLabel) ?? `No ${config.positiveLabel}`;

  const dataset: Array<{ raw: Record<string, unknown>; x: Record<string, number | string | null>; y: 0 | 1 }> = [];
  for (const r of table.rows) {
    const tRaw = r[config.targetCol];
    if (tRaw === null || tRaw === undefined || String(tRaw).trim() === '') continue;
    const xObj: Record<string, number | string | null> = {};
    for (const f of features) {
      if (f.isNumeric) xObj[f.name] = parseNumberSafe(r[f.name], dec);
      else xObj[f.name] = r[f.name] !== null && r[f.name] !== undefined ? String(r[f.name]).trim() : null;
    }
    dataset.push({
      raw: r,
      x: xObj,
      y: String(tRaw).trim() === config.positiveLabel ? 1 : 0,
    });
  }

  if (dataset.length < 20) throw new Error('Se requieren al menos 20 registros válidos.');

  const { trainIndices, testIndices } = splitDatasetIndices(
    dataset.map((d) => d.raw),
    splitConfig,
    config.targetCol
  );
  const fullTrain = trainIndices.map((i) => dataset[i]);
  const test = testIndices.map((i) => dataset[i]);

  // Carve an internal 20% validation fold from TRAIN ONLY for pruning & optimization (never touches TEST!)
  const valCut = Math.max(5, Math.floor(fullTrain.length * 0.8));
  const subTrain = fullTrain.slice(0, valCut);
  const valSet = fullTrain.slice(valCut);

  const evalAcc = (tree: CartNode, rows: typeof fullTrain) => {
    let correct = 0;
    for (const r of rows) if (predictCartRow(tree, r.x).pred === r.y) correct++;
    return rows.length > 0 ? correct / rows.length : 0;
  };

  // 1. Initial unconstrained / deep tree on subTrain
  const initialTree = buildCartTree(subTrain, features, config.criterion, Math.min(10, config.maxDepth + 3), 2, 1);
  const initialStats = countTreeStats(initialTree);
  const initialValAcc = evalAcc(initialTree, valSet);

  // 2. Optimized tree with user's pre-pruning hyperparameters
  const impAcc: Record<string, number> = {};
  const optimizedTree = buildCartTree(
    subTrain,
    features,
    config.criterion,
    config.maxDepth,
    config.minSamplesSplit,
    config.minSamplesLeaf,
    0,
    impAcc
  );
  const optStats = countTreeStats(optimizedTree);
  const optValAcc = evalAcc(optimizedTree, valSet);

  // 3. Cost-Complexity Post-Pruned tree evaluated on validation set
  let finalTree = optimizedTree;
  let bestAlpha = 0;
  if (config.enablePruning && valSet.length >= 5) {
    let bestVal = optValAcc;
    for (const alpha of [0.005, 0.01, 0.02, 0.04]) {
      const candidate = pruneTreeCostComplexity(optimizedTree, valSet, alpha);
      const valScore = evalAcc(candidate, valSet);
      if (valScore >= bestVal - 0.005 && countTreeStats(candidate).leaves <= countTreeStats(finalTree).leaves) {
        bestVal = valScore;
        finalTree = candidate;
        bestAlpha = alpha;
      }
    }
  }
  const prunedStats = countTreeStats(finalTree);
  const prunedValAcc = evalAcc(finalTree, valSet);

  // Evaluate final chosen tree ONCE on held-out TEST set
  const testY = test.map((r) => r.y);
  const testProbs = test.map((r) => predictCartRow(finalTree, r.x).prob);
  const testEval = computeBinaryMetrics(testY, testProbs, 0.5);
  const trainAcc = evalAcc(finalTree, fullTrain);
  const { rocAuc } = computeRocAndPr(testY, testProbs);

  const totalImp = Object.values(impAcc).reduce((a, b) => a + b, 0) || 1;
  const featureImportance = Object.entries(impAcc)
    .map(([feature, val]) => ({ feature, importance: Number(((val / totalImp) * 100).toFixed(2)) }))
    .sort((a, b) => b.importance - a.importance);

  const extractedRules = extractCartRules(finalTree, fullTrain.length, config.positiveLabel, negativeLabel).sort(
    (a, b) => b.samples - a.samples
  );

  return {
    id: uid('mod'),
    algorithm: 'decision_tree',
    name: `Árbol de Decisión CART (${config.targetCol} = ${config.positiveLabel})`,
    tableId: table.id,
    tableName: table.name,
    tableVersionAtRun: table.version,
    isStale: false,
    createdAt: new Date().toISOString(),
    config: { ...config, bestAlpha },
    splitConfig,
    trainSize: fullTrain.length,
    testSize: test.length,
    metrics: {
      accuracy: Number(testEval.accuracy.toFixed(4)),
      precision: Number(testEval.precision.toFixed(4)),
      recall: Number(testEval.recall.toFixed(4)),
      specificity: Number(testEval.specificity.toFixed(4)),
      f1: Number(testEval.f1.toFixed(4)),
      balancedAccuracy: Number(testEval.balancedAccuracy.toFixed(4)),
      rocAuc: Number(rocAuc.toFixed(4)),
      trainAccuracy: Number(trainAcc.toFixed(4)),
      overfittingGap: Number((trainAcc - testEval.accuracy).toFixed(4)),
    },
    details: {
      targetCol: config.targetCol,
      positiveLabel: config.positiveLabel,
      negativeLabel,
      tree: finalTree,
      confusionMatrix: {
        tp: testEval.tp,
        tn: testEval.tn,
        fp: testEval.fp,
        fn: testEval.fn,
      },
      comparison: [
        { stage: 'Árbol Inicial', ...initialStats, valAccuracy: Number(initialValAcc.toFixed(4)) },
        { stage: 'Pre-podado (Optimizado)', ...optStats, valAccuracy: Number(optValAcc.toFixed(4)) },
        { stage: `Post-podado (α=${bestAlpha})`, ...prunedStats, valAccuracy: Number(prunedValAcc.toFixed(4)) },
      ],
      featureImportance,
      extractedRules,
    },
  };
}

// ============================================================
// 6. ASSOCIATION RULES (APRIORI)
// ============================================================

export interface AprioriConfig {
  inputFormat: 'long' | 'binary';
  groupingColumns: string[]; // e.g. ['transaction_id'] or ['customer_id', 'fecha']
  itemColumn: string; // for 'long'
  binaryColumns: string[]; // for 'binary'
  minSupport: number;
  minConfidence: number;
  minLift: number;
  minRuleLength: number;
  maxRuleLength: number;
  includedItems?: string[];
  excludedItems?: string[];
}

export interface AssociationRule {
  id: string;
  antecedent: string[];
  consequent: string[];
  support: number;
  confidence: number;
  lift: number;
  conviction: number;
  count: number;
  isRedundant: boolean;
}

export function runApriori(table: DataTable, config: AprioriConfig): ModelRun {
  const baskets: string[][] = [];
  const basketPreview: Array<{ key: string; items: string[] }> = [];
  const excludedSet = new Set(config.excludedItems || []);
  const includedSet = config.includedItems && config.includedItems.length > 0 ? new Set(config.includedItems) : null;

  if (config.inputFormat === 'long') {
    if (config.groupingColumns.length === 0 || !config.itemColumn) {
      throw new Error('Selecciona la(s) columna(s) de agrupación y la columna de producto/servicio.');
    }
    const groups = new Map<string, Set<string>>();
    for (const r of table.rows) {
      const itemRaw = r[config.itemColumn];
      if (itemRaw === null || itemRaw === undefined || String(itemRaw).trim() === '') continue;
      const item = String(itemRaw).trim();
      if (excludedSet.has(item)) continue;
      if (includedSet && !includedSet.has(item)) continue;

      const key = config.groupingColumns.map((g) => String(r[g] ?? '')).join(' · ');
      if (!key || key === ' · ') continue;
      let set = groups.get(key);
      if (!set) {
        set = new Set<string>();
        groups.set(key, set);
      }
      set.add(item);
    }
    for (const [key, itemSet] of groups.entries()) {
      const arr = Array.from(itemSet).sort();
      if (arr.length > 0) {
        baskets.push(arr);
        if (basketPreview.length < 5) basketPreview.push({ key, items: arr });
      }
    }
  } else {
    if (config.binaryColumns.length < 2) throw new Error('Selecciona al menos 2 columnas binarias de productos.');
    table.rows.forEach((r, idx) => {
      const items: string[] = [];
      for (const col of config.binaryColumns) {
        if (excludedSet.has(col)) continue;
        if (includedSet && !includedSet.has(col)) continue;
        const v = r[col];
        if (v === 1 || v === '1' || v === true || String(v).toLowerCase() === 'si' || String(v).toLowerCase() === 'sí') {
          items.push(col);
        }
      }
      if (items.length > 0) {
        baskets.push(items.sort());
        if (basketPreview.length < 5) basketPreview.push({ key: `Fila #${idx + 1}`, items });
      }
    });
  }

  const totalBaskets = baskets.length;
  if (totalBaskets < 5) throw new Error('Se requieren al menos 5 canastas válidas para ejecutar Apriori.');

  const minCount = Math.max(2, Math.ceil(config.minSupport * totalBaskets));

  // L1 item frequencies
  const itemCounts = new Map<string, number>();
  for (const b of baskets) {
    for (const it of b) itemCounts.set(it, (itemCounts.get(it) || 0) + 1);
  }

  const frequentItems = Array.from(itemCounts.entries())
    .filter(([, cnt]) => cnt >= minCount)
    .sort((a, b) => b[1] - a[1]);

  if (frequentItems.length < 2) {
    throw new Error('Muy pocos ítems superan el soporte mínimo configurado. Reduce el soporte mínimo.');
  }

  const itemFrequencies = frequentItems.slice(0, 20).map(([item, count]) => ({
    item,
    count,
    support: Number((count / totalBaskets).toFixed(4)),
  }));

  // Map frequent itemsets: key string -> { items, count }
  const frequentItemsets = new Map<string, { items: string[]; count: number }>();
  let currentLevel: string[][] = [];

  for (const [item, count] of frequentItems.slice(0, 35)) {
    frequentItemsets.set(item, { items: [item], count });
    currentLevel.push([item]);
  }

  const maxK = Math.min(4, Math.max(2, config.maxRuleLength));
  for (let k = 2; k <= maxK && currentLevel.length > 1; k++) {
    const candidatesMap = new Map<string, string[]>();
    for (let i = 0; i < currentLevel.length; i++) {
      for (let j = i + 1; j < currentLevel.length; j++) {
        const union = Array.from(new Set([...currentLevel[i], ...currentLevel[j]])).sort();
        if (union.length === k) {
          const key = union.join('||');
          if (!candidatesMap.has(key)) candidatesMap.set(key, union);
        }
      }
    }

    const nextLevel: string[][] = [];
    for (const [key, cand] of candidatesMap.entries()) {
      let count = 0;
      for (const b of baskets) {
        if (cand.every((it) => b.includes(it))) count++;
      }
      if (count >= minCount) {
        frequentItemsets.set(key, { items: cand, count });
        nextLevel.push(cand);
      }
    }
    currentLevel = nextLevel;
  }

  // Generate Association Rules
  const rawRules: AssociationRule[] = [];
  for (const { items, count } of frequentItemsets.values()) {
    if (items.length < Math.max(2, config.minRuleLength)) continue;
    if (items.length > config.maxRuleLength) continue;
    const supportAB = count / totalBaskets;

    // Generate all non-empty proper subsets as antecedents
    const n = items.length;
    for (let mask = 1; mask < (1 << n) - 1; mask++) {
      const ant: string[] = [];
      const cons: string[] = [];
      for (let bit = 0; bit < n; bit++) {
        if (mask & (1 << bit)) ant.push(items[bit]);
        else cons.push(items[bit]);
      }
      const antEntry = frequentItemsets.get(ant.join('||'));
      const consEntry = frequentItemsets.get(cons.join('||'));
      if (!antEntry || !consEntry) continue;

      const supA = antEntry.count / totalBaskets;
      const supB = consEntry.count / totalBaskets;
      const confidence = supportAB / supA;
      const lift = supB > 0 ? confidence / supB : 0;
      const conviction = confidence < 1 ? (1 - supB) / (1 - confidence) : 999;

      if (confidence >= config.minConfidence && lift >= config.minLift) {
        rawRules.push({
          id: uid('rul'),
          antecedent: ant,
          consequent: cons,
          support: Number(supportAB.toFixed(4)),
          confidence: Number(confidence.toFixed(4)),
          lift: Number(lift.toFixed(4)),
          conviction: Number(Math.min(999, conviction).toFixed(3)),
          count,
          isRedundant: false,
        });
      }
    }
  }

  // Mark redundant rules (a rule A->B is redundant if there is a subset A'->B with >= confidence)
  for (const r of rawRules) {
    for (const other of rawRules) {
      if (r.id === other.id) continue;
      if (
        other.consequent.join('||') === r.consequent.join('||') &&
        other.antecedent.length < r.antecedent.length &&
        other.antecedent.every((a) => r.antecedent.includes(a)) &&
        other.confidence >= r.confidence
      ) {
        r.isRedundant = true;
        break;
      }
    }
  }

  rawRules.sort((a, b) => b.lift - a.lift || b.confidence - a.confidence);
  const topFrequentSets = Array.from(frequentItemsets.values())
    .filter((fs) => fs.items.length >= 2)
    .sort((a, b) => b.count - a.count)
    .slice(0, 15)
    .map((fs) => ({
      items: fs.items,
      count: fs.count,
      support: Number((fs.count / totalBaskets).toFixed(4)),
    }));

  // Co-occurrence matrix for top 8 items
  const top8 = itemFrequencies.slice(0, 8).map((i) => i.item);
  const coOccurrence = top8.map((a) =>
    top8.map((b) => {
      let c = 0;
      for (const bk of baskets) if (bk.includes(a) && bk.includes(b)) c++;
      return Number((c / totalBaskets).toFixed(3));
    })
  );

  const avgLift = rawRules.length > 0 ? rawRules.reduce((s, r) => s + r.lift, 0) / rawRules.length : 0;

  return {
    id: uid('mod'),
    algorithm: 'apriori',
    name: `Apriori (${rawRules.length} reglas)`,
    tableId: table.id,
    tableName: table.name,
    tableVersionAtRun: table.version,
    isStale: false,
    createdAt: new Date().toISOString(),
    config: { ...config },
    metrics: {
      totalBaskets,
      rulesCount: rawRules.length,
      frequentSetsCount: topFrequentSets.length,
      avgLift: Number(avgLift.toFixed(3)),
      maxLift: rawRules[0]?.lift ?? 0,
    },
    details: {
      totalBaskets,
      basketPreview,
      itemFrequencies,
      topFrequentSets,
      rules: rawRules.slice(0, 80),
      coOccurrenceItems: top8,
      coOccurrenceMatrix: coOccurrence,
    },
  };
}
