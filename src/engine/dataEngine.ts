import Papa from 'papaparse';
import * as XLSX from 'xlsx';
import {
  BusinessContext,
  BusinessQuestion,
  Cardinality,
  ColumnMeta,
  DataTable,
  QuestionViability,
  RelationshipStatus,
  SamplingInfo,
  TableRelationship,
  VariableType,
} from '../types/nexus';
import {
  detectUnitOfAnalysis,
  enrichTableDictionary,
  excelSerialToIsoDate,
  isProbableExcelSerialColumn,
} from './analyticalIntelligence';

export function uid(prefix = 'id'): string {
  return `${prefix}_${Math.random().toString(36).slice(2, 9)}_${Date.now().toString(36).slice(-4)}`;
}

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function parseNumberSafe(val: unknown, decimalSep: '.' | ',' = '.'): number | null {
  if (val === null || val === undefined) return null;
  if (typeof val === 'number') return Number.isFinite(val) ? val : null;
  const s = String(val).trim();
  if (!s || s === 'null' || s === 'NULL' || s === 'NA' || s === 'N/A' || s === 'NaN' || s === '-') {
    return null;
  }
  let cleaned = s.replace(/[$€£%\s]/g, '');
  if (decimalSep === ',') {
    cleaned = cleaned.replace(/\./g, '').replace(',', '.');
  } else {
    cleaned = cleaned.replace(/,/g, '');
  }
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}

export function isDateLike(val: unknown): boolean {
  if (val instanceof Date) return !isNaN(val.getTime());
  if (typeof val !== 'string') return false;
  const s = val.trim();
  if (s.length < 6 || s.length > 32) return false;
  if (/^\d+$/.test(s)) return false;
  const dateRegex = /^(\d{4}[-/]\d{1,2}[-/]\d{1,2}|\d{1,2}[-/]\d{1,2}[-/]\d{2,4})([T\s]\d{1,2}:\d{2}(:\d{2})?)?/;
  if (!dateRegex.test(s)) return false;
  const d = new Date(s);
  return !isNaN(d.getTime());
}

export function detectDecimalSeparator(rows: Record<string, unknown>[], headers: string[]): '.' | ',' {
  let commaDecimalHits = 0;
  let dotDecimalHits = 0;
  const sample = rows.slice(0, 120);
  for (const row of sample) {
    for (const h of headers) {
      const v = row[h];
      if (typeof v !== 'string') continue;
      const t = v.trim();
      if (/^-?\d{1,3}(\.\d{3})*,\d{1,4}$/.test(t) || /^-?\d+,\d{1,4}$/.test(t)) commaDecimalHits++;
      else if (/^-?\d+(\.\d{1,6})?$/.test(t) && t.includes('.')) dotDecimalHits++;
    }
  }
  return commaDecimalHits > dotDecimalHits * 1.5 ? ',' : '.';
}

export function inferColumnMeta(
  name: string,
  rows: Record<string, unknown>[],
  decimalSep: '.' | ',' = '.'
): ColumnMeta {
  const total = rows.length;
  let missingCount = 0;
  const nonNullValues: unknown[] = [];
  const uniqueSet = new Set<string>();

  for (const r of rows) {
    const v = r[name];
    if (v === null || v === undefined || String(v).trim() === '' || String(v).trim().toLowerCase() === 'null' || String(v).trim().toLowerCase() === 'na') {
      missingCount++;
    } else {
      nonNullValues.push(v);
      uniqueSet.add(String(v).trim());
    }
  }

  const uniqueCount = uniqueSet.size;
  const sampleValues = Array.from(uniqueSet).slice(0, 5);
  const missingPct = total > 0 ? (missingCount / total) * 100 : 0;

  let numericCount = 0;
  let integerCount = 0;
  let dateCount = 0;
  let minVal = Infinity;
  let maxVal = -Infinity;

  for (const v of nonNullValues) {
    if (isDateLike(v)) {
      dateCount++;
      continue;
    }
    const n = parseNumberSafe(v, decimalSep);
    if (n !== null) {
      numericCount++;
      if (Number.isInteger(n)) integerCount++;
      if (n < minVal) minVal = n;
      if (n > maxVal) maxVal = n;
    }
  }

  const nn = nonNullValues.length || 1;
  const lowerName = name.toLowerCase();
  const isIdByName =
    /(^|_)(id|codigo|code|cod|sku|dni|cedula|nit|uuid|key|clave)($|_)/.test(lowerName) ||
    lowerName === 'id' ||
    lowerName.endsWith('_id') ||
    lowerName.startsWith('id_');

  let detectedType: VariableType = 'text';
  let numericIdWarning = false;

  const isMetricNameExempt =
    /(edad|age|monto|amount|precio|price|ingreso|income|saldo|balance|score|dias|days|cantidad|qty|count|impres|clic|click|conver|presup|budget|spend|cost|revenu|gasto|venta|roas|cpa|ctr|cpc|cpm|reach|alcance|lead|session|view|vista|utiliz|frecuenc|ticket|margen|tasa|rate|ratio|duracion)/.test(
      lowerName
    );

  if (dateCount / nn > 0.75) {
    detectedType = 'temporal';
  } else if (numericCount / nn > 0.85) {
    if (uniqueCount === 2 && (minVal === 0 || minVal === 1)) {
      detectedType = 'binary';
    } else if (
      isIdByName ||
      (!isMetricNameExempt &&
        integerCount === numericCount &&
        uniqueCount / nn > 0.92 &&
        total >= 20 &&
        minVal >= 0)
    ) {
      detectedType = 'identifier';
      if (isIdByName || uniqueCount / nn > 0.92) {
        numericIdWarning = true;
      }
    } else if (integerCount / (numericCount || 1) > 0.95 && uniqueCount <= 30) {
      detectedType = 'numeric_discrete';
    } else {
      detectedType = 'numeric_continuous';
    }
  } else {
    // Non-numeric
    if (uniqueCount === 2) {
      detectedType = 'binary';
    } else if (isIdByName && uniqueCount / nn > 0.5) {
      detectedType = 'identifier';
    } else if (uniqueCount <= Math.max(25, total * 0.2)) {
      if (/(nivel|level|grado|grade|riesgo|risk|tier|segmento|tamano|size|bajo|medio|alto|frecuencia|rating)/.test(lowerName)) {
        detectedType = 'categorical_ordinal';
      } else {
        detectedType = 'categorical_nominal';
      }
    } else {
      detectedType = 'text';
    }
  }

  const isFactor =
    detectedType === 'categorical_nominal' ||
    detectedType === 'categorical_ordinal' ||
    detectedType === 'binary';

  return {
    name,
    detectedType,
    type: detectedType,
    isFactor,
    missingCount,
    missingPct,
    uniqueCount,
    sampleValues,
    min: numericCount > 0 ? minVal : undefined,
    max: numericCount > 0 ? maxVal : undefined,
    numericIdWarning,
  };
}

export function normalizeRows(
  rawRows: Record<string, unknown>[],
  columns: string[],
  decimalSep: '.' | ','
): Record<string, unknown>[] {
  return rawRows.map((r) => {
    const out: Record<string, unknown> = {};
    for (const col of columns) {
      const v = r[col];
      if (v === undefined || v === null || String(v).trim() === '') {
        out[col] = null;
      } else if (typeof v === 'number') {
        out[col] = Number.isFinite(v) ? v : null;
      } else {
        const s = String(v).trim();
        if (s.toLowerCase() === 'null' || s.toLowerCase() === 'na' || s === 'N/A') {
          out[col] = null;
        } else {
          out[col] = s;
        }
      }
    }
    return out;
  });
}

export function computeTableMetrics(rows: Record<string, unknown>[], columnsMeta: ColumnMeta[]): {
  duplicateCount: number;
  qualityScore: number;
} {
  const seen = new Set<string>();
  let duplicateCount = 0;
  for (const r of rows) {
    const key = JSON.stringify(r);
    if (seen.has(key)) duplicateCount++;
    else seen.add(key);
  }
  const avgMissingPct =
    columnsMeta.length > 0
      ? columnsMeta.reduce((acc, c) => acc + c.missingPct, 0) / columnsMeta.length
      : 0;
  const dupPct = rows.length > 0 ? (duplicateCount / rows.length) * 100 : 0;
  const qualityScore = Math.max(0, Math.min(100, Math.round(100 - avgMissingPct * 0.8 - dupPct * 0.6)));
  return { duplicateCount, qualityScore };
}

export function buildDataTable(params: {
  name: string;
  sourceType: DataTable['sourceType'];
  rawRows: Record<string, unknown>[];
  headers: string[];
  isSynthetic?: boolean;
  syntheticNote?: string;
  fileSizeBytes?: number;
  sheetName?: string;
  delimiter?: string;
  sampling?: SamplingInfo;
  provenance?: DataTable['provenance'];
}): DataTable {
  const decimalSep = detectDecimalSeparator(params.rawRows, params.headers);
  // Pre-convert Date objects and Excel serial date numbers when column semantics clearly denote dates
  const serialConvertedCols = new Set<string>();
  const preprocessedRows = params.rawRows.map((r) => ({ ...r }));
  for (const h of params.headers) {
    const colVals = preprocessedRows.map((r) => r[h]);
    const hasDateInstances = colVals.some((v) => v instanceof Date);
    const hasExcelSerial = isProbableExcelSerialColumn(h, colVals, decimalSep);
    if (hasDateInstances || hasExcelSerial) {
      if (hasExcelSerial) serialConvertedCols.add(h);
      for (const r of preprocessedRows) {
        const v = r[h];
        if (v instanceof Date && !isNaN(v.getTime())) {
          r[h] = v.toISOString().slice(0, 10);
        } else if (hasExcelSerial) {
          const n = parseNumberSafe(v, decimalSep);
          if (n !== null && Number.isInteger(n)) {
            const iso = excelSerialToIsoDate(n);
            if (iso) r[h] = iso;
          }
        }
      }
    }
  }

  const rows = normalizeRows(preprocessedRows, params.headers, decimalSep);
  const columns = params.headers.map((h) => {
    const meta = inferColumnMeta(h, rows, decimalSep);
    if (serialConvertedCols.has(h)) {
      return {
        ...meta,
        excelSerialDateDetected: true,
        description: `Fecha convertida automáticamente desde formato serial Excel en "${h}".`,
      };
    }
    return meta;
  });

  // Normalize numeric columns in rows so calculations are fast and accurate
  const numericCols = new Set(
    columns
      .filter((c) => c.type === 'numeric_continuous' || c.type === 'numeric_discrete' || c.type === 'binary')
      .map((c) => c.name)
  );
  const cleanRows = rows.map((r) => {
    const copy = { ...r };
    for (const col of numericCols) {
      if (copy[col] !== null) {
        const parsed = parseNumberSafe(copy[col], decimalSep);
        if (parsed !== null) copy[col] = parsed;
      }
    }
    return copy;
  });

  const { duplicateCount, qualityScore } = computeTableMetrics(cleanRows, columns);
  const now = new Date().toISOString();

  const initialTable: DataTable = {
    id: uid('tbl'),
    name: params.name,
    sourceType: params.sourceType,
    isSynthetic: Boolean(params.isSynthetic),
    syntheticNote: params.syntheticNote,
    fileSizeBytes: params.fileSizeBytes,
    sheetName: params.sheetName,
    delimiter: params.delimiter,
    decimalSeparator: decimalSep,
    rowCount: cleanRows.length,
    duplicateCount,
    qualityScore,
    traceability: {
      originalFileRows: params.sampling?.isSampled ? params.sampling.populationSize : cleanRows.length,
      importedRows: cleanRows.length,
      sampledApplied: Boolean(params.sampling?.isSampled),
      samplingMethod: params.sampling?.method,
      samplingSeed: params.sampling?.seed,
      samplingPercentage: params.sampling?.percentage,
      removedByTransformations: 0,
      currentRows: cleanRows.length,
      originalColumns: columns.length,
      currentColumns: columns.length,
      stages: [
        {
          stage: params.sampling?.isSampled ? 'Carga con muestreo representativo' : 'Carga inicial de base de datos',
          rows: cleanRows.length,
          columns: columns.length,
          note: params.sampling?.isSampled
            ? `Archivo original de ${params.sampling.populationSize.toLocaleString('es-CO')} filas muestreado a ${cleanRows.length.toLocaleString('es-CO')} (${params.sampling.percentage}%).`
            : `Base importada íntegramente con ${cleanRows.length.toLocaleString('es-CO')} registros y ${columns.length} columnas.`,
          timestamp: now,
        },
      ],
    },
    columns,
    rows: cleanRows,
    sampling: params.sampling,
    version: 1,
    createdAt: now,
    updatedAt: now,
    provenance: params.provenance,
  };

  return enrichTableDictionary(initialTable);
}

/**
 * Progressive streaming CSV/TXT parser with reservoir sampling for huge files (> sampleLimit)
 */
export async function parseCsvFileProgressive(
  file: File,
  options: {
    sampleLimit: number;
    seed?: number;
    onProgress?: (pct: number, rowsSeen: number) => void;
    signal?: AbortSignal;
  }
): Promise<DataTable> {
  const { sampleLimit, seed = 42, onProgress, signal } = options;
  const rng = mulberry32(seed);
  const reservoir: Record<string, unknown>[] = [];
  let totalRowsSeen = 0;
  let headers: string[] = [];
  let detectedDelimiter = ',';

  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new Error('Carga cancelada por el usuario.'));
      return;
    }

    const abortHandler = () => {
      reject(new Error('Carga cancelada por el usuario.'));
    };
    signal?.addEventListener('abort', abortHandler, { once: true });

    Papa.parse<Record<string, unknown>>(file, {
      header: true,
      skipEmptyLines: true,
      worker: false,
      chunkSize: 1024 * 512,
      chunk: (results, parser) => {
        if (signal?.aborted) {
          parser.abort();
          return;
        }
        if (results.meta?.delimiter) detectedDelimiter = results.meta.delimiter;
        if (headers.length === 0 && results.meta?.fields) {
          headers = results.meta.fields.filter((f) => f && f.trim() !== '');
        }
        for (const row of results.data) {
          totalRowsSeen++;
          if (reservoir.length < sampleLimit) {
            reservoir.push(row);
          } else {
            // Algorithm R reservoir sampling
            const j = Math.floor(rng() * totalRowsSeen);
            if (j < sampleLimit) {
              reservoir[j] = row;
            }
          }
        }
        const pct = file.size > 0 && results.meta?.cursor ? Math.min(99, Math.round((results.meta.cursor / file.size) * 100)) : 50;
        onProgress?.(pct, totalRowsSeen);
      },
      complete: () => {
        signal?.removeEventListener('abort', abortHandler);
        onProgress?.(100, totalRowsSeen);
        if (headers.length === 0 || reservoir.length === 0) {
          reject(new Error('El archivo no contiene encabezados o registros válidos.'));
          return;
        }
        const isSampled = totalRowsSeen > sampleLimit;
        const sampling: SamplingInfo | undefined = isSampled
          ? {
              isSampled: true,
              populationSize: totalRowsSeen,
              sampleSize: reservoir.length,
              method: 'Muestreo por reservorio uniforme (Algoritmo R)',
              seed,
              percentage: Number(((reservoir.length / totalRowsSeen) * 100).toFixed(2)),
              limitationNote: `Archivo con ${totalRowsSeen.toLocaleString('es-CO')} registros procesado mediante muestra representativa de ${reservoir.length.toLocaleString('es-CO')} filas en memoria del navegador.`,
            }
          : undefined;

        const ext = file.name.toLowerCase().endsWith('.txt') ? 'txt' : 'csv';
        resolve(
          buildDataTable({
            name: file.name.replace(/\.[^.]+$/, ''),
            sourceType: ext,
            rawRows: reservoir,
            headers,
            isSynthetic: false,
            fileSizeBytes: file.size,
            delimiter: detectedDelimiter,
            sampling,
          })
        );
      },
      error: (err) => {
        signal?.removeEventListener('abort', abortHandler);
        reject(new Error(`Error al leer archivo: ${err.message}`));
      },
    });
  });
}

export async function inspectExcelSheets(file: File): Promise<{ sheetNames: string[]; buffer: ArrayBuffer }> {
  const buffer = await file.arrayBuffer();
  const wb = XLSX.read(buffer, { type: 'array', bookSheets: true });
  return { sheetNames: wb.SheetNames, buffer };
}

export function parseExcelSheet(
  file: File,
  buffer: ArrayBuffer,
  sheetName: string,
  sampleLimit: number,
  seed = 42
): DataTable {
  const wb = XLSX.read(buffer, { type: 'array', cellDates: true });
  const ws = wb.Sheets[sheetName];
  if (!ws) throw new Error(`Hoja "${sheetName}" no encontrada.`);
  const rawRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(ws, { defval: null });
  if (rawRows.length === 0) throw new Error(`La hoja "${sheetName}" está vacía.`);

  const headers = Object.keys(rawRows[0]);
  const total = rawRows.length;
  let finalRows = rawRows;
  let sampling: SamplingInfo | undefined;

  if (total > sampleLimit) {
    const rng = mulberry32(seed);
    const copy = [...rawRows];
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    finalRows = copy.slice(0, sampleLimit);
    sampling = {
      isSampled: true,
      populationSize: total,
      sampleSize: sampleLimit,
      method: 'Muestreo aleatorio simple reproducible',
      seed,
      percentage: Number(((sampleLimit / total) * 100).toFixed(2)),
      limitationNote: `Hoja con ${total.toLocaleString('es-CO')} filas muestreada a ${sampleLimit.toLocaleString('es-CO')} registros.`,
    };
  }

  const ext = file.name.toLowerCase().endsWith('.xls') ? 'xls' : 'xlsx';
  return buildDataTable({
    name: `${file.name.replace(/\.[^.]+$/, '')} (${sheetName})`,
    sourceType: ext,
    rawRows: finalRows,
    headers,
    isSynthetic: false,
    fileSizeBytes: file.size,
    sheetName,
    sampling,
  });
}

// ============================================================
// 4-Level Intelligent Relationship Detection
// ============================================================

const SEMANTIC_ENTITY_GROUPS: Array<{ entity: string; tokens: string[] }> = [
  { entity: 'customer', tokens: ['customer_id', 'id_cliente', 'cliente_id', 'cod_cliente', 'client_id', 'cust_id', 'cedula', 'nit_cliente'] },
  { entity: 'product', tokens: ['product_id', 'id_producto', 'producto_id', 'codigo_producto', 'cod_producto', 'sku', 'item_id'] },
  { entity: 'transaction', tokens: ['transaction_id', 'id_transaccion', 'transaccion_id', 'tx_id', 'order_id', 'id_pedido', 'pedido_id', 'factura_id'] },
  { entity: 'store', tokens: ['store_id', 'id_tienda', 'sucursal_id', 'id_sucursal', 'establecimiento_id', 'sede_id'] },
  { entity: 'date', tokens: ['fecha', 'date', 'created_at', 'timestamp', 'periodo', 'mes'] },
];

function canonicalConcept(colName: string): string | null {
  const clean = colName.toLowerCase().trim();
  for (const grp of SEMANTIC_ENTITY_GROUPS) {
    if (grp.tokens.includes(clean)) return grp.entity;
  }
  return null;
}

function inferTableDomainTag(table: DataTable): string {
  const txt = `${table.name} ${table.columns.map((c) => c.name).join(' ')}`.toLowerCase();
  if (/(plato|restaurante|menu|mesa|propina|comensal|cocina|bebida|gastronomia|postre)/.test(txt)) return 'gastronomia';
  if (/(paciente|diagnostico|clinica|hospital|medico|cita|medicamento)/.test(txt)) return 'salud';
  if (/(cuenta|credito|prestamo|tarjeta|ahorro|financ|transacc|saldo|cofinfad|tasa|mora)/.test(txt)) return 'financiero';
  if (/(producto|sku|inventario|tienda|carrito|ecommerce|venta|pedido)/.test(txt)) return 'retail';
  if (/(plan|recarga|minutos|datos|antena|churn|telecom|linea)/.test(txt)) return 'telecom';
  return 'general';
}

function extractCompositeKey(row: Record<string, unknown>, keys: string[]): string | null {
  const parts: string[] = [];
  for (const k of keys) {
    const v = row[k];
    if (v === null || v === undefined || String(v).trim() === '') return null;
    parts.push(String(v).trim());
  }
  return parts.join(' | ');
}

export function validateRelationshipPair(
  left: DataTable,
  right: DataTable,
  leftKeyInput: string | string[],
  rightKeyInput: string | string[],
  business?: BusinessContext
): TableRelationship {
  const leftKeys = (Array.isArray(leftKeyInput) ? leftKeyInput : [leftKeyInput]).filter(Boolean);
  const rightKeys = (Array.isArray(rightKeyInput) ? rightKeyInput : [rightKeyInput]).filter(Boolean);
  const isComposite = leftKeys.length > 1 || rightKeys.length > 1;
  const primaryLeftKey = leftKeys[0] || '';
  const primaryRightKey = rightKeys[0] || '';

  const leftCols = leftKeys.map((k) => left.columns.find((c) => c.name === k)).filter((c): c is ColumnMeta => Boolean(c));
  const rightCols = rightKeys.map((k) => right.columns.find((c) => c.name === k)).filter((c): c is ColumnMeta => Boolean(c));

  // Level 1: Contextual validation
  const leftDomain = inferTableDomainTag(left);
  const rightDomain = inferTableDomainTag(right);
  const domainsConflict =
    leftDomain !== 'general' &&
    rightDomain !== 'general' &&
    leftDomain !== rightDomain;

  const contextualValid = !domainsConflict;
  const contextualReason = domainsConflict
    ? `Conflicto contextual: "${left.name}" pertenece al dominio ${leftDomain} mientras "${right.name}" pertenece al dominio ${rightDomain}. No deben integrarse aunque compartan nombres similares.`
    : `Ambas tablas son compatibles con el contexto del negocio${business?.sector ? ` (${business.sector})` : ''}.`;

  // Level 2: Structural validation
  const sameKeyArity = leftKeys.length > 0 && leftKeys.length === rightKeys.length;
  const compatibleTypePair = (lc?: ColumnMeta, rc?: ColumnMeta) =>
    Boolean(
      lc &&
        rc &&
        lc.type !== 'temporal' &&
        rc.type !== 'temporal' &&
        (lc.type === rc.type ||
          (['identifier', 'categorical_nominal', 'numeric_discrete', 'text'].includes(lc.type) &&
            ['identifier', 'categorical_nominal', 'numeric_discrete', 'text'].includes(rc.type)))
    );

  const allPairsStructValid =
    sameKeyArity &&
    leftCols.length === leftKeys.length &&
    rightCols.length === rightKeys.length &&
    leftCols.every((lc, idx) => compatibleTypePair(lc, rightCols[idx]));

  const structuralValid = Boolean(allPairsStructValid);
  const structuralReason = !sameKeyArity
    ? `Cantidad distinta de columnas en clave compuesta (${leftKeys.length} vs ${rightKeys.length}).`
    : !structuralValid
      ? `Tipos incompatibles o variable no apta como llave (${leftCols[0]?.type ?? '?'} vs ${rightCols[0]?.type ?? '?'}).`
      : isComposite
        ? `Clave compuesta estructuralmente compatible (${leftKeys.join(' + ')} ↔ ${rightKeys.join(' + ')}).`
        : `Tipos estructuralmente compatibles (${leftCols[0]?.type} ↔ ${rightCols[0]?.type}).`;

  // Level 3: Semantic validation
  const lConcept = canonicalConcept(primaryLeftKey);
  const rConcept = canonicalConcept(primaryRightKey);
  const exactSameName = leftKeys.join(',').toLowerCase() === rightKeys.join(',').toLowerCase();
  const sameConcept =
    !isComposite
      ? lConcept !== null && lConcept === rConcept
      : leftKeys.every((lk, idx) => {
          const rk = rightKeys[idx] || '';
          const c1 = canonicalConcept(lk);
          const c2 = canonicalConcept(rk);
          return lk.toLowerCase() === rk.toLowerCase() || (c1 !== null && c1 === c2);
        });
  const semanticMatch = !domainsConflict && (sameConcept || exactSameName);
  const semanticReason = domainsConflict
    ? `Homónimo riesgoso: "${leftKeys.join(' + ')}" y "${rightKeys.join(' + ')}" pertenecen a entidades de negocios distintos.`
    : sameConcept
      ? isComposite
        ? `Coincidencia semántica en clave compuesta (${leftKeys.join(' + ')} ↔ ${rightKeys.join(' + ')}).`
        : `Coincidencia semántica confirmada para entidad "${lConcept}" (${primaryLeftKey} ↔ ${primaryRightKey}).`
      : exactSameName
        ? `Nombre idéntico "${leftKeys.join(' + ')}", sujeto a verificación de integridad de valores.`
        : `Posible relación semántica entre "${leftKeys.join(' + ')}" y "${rightKeys.join(' + ')}" que requiere validación manual.`;

  // Level 4: Integrity validation (real intersection!)
  const leftCounts = new Map<string, number>();
  const rightCounts = new Map<string, number>();
  let nullKeyCount = 0;

  for (const r of left.rows) {
    const k = extractCompositeKey(r, leftKeys);
    if (k === null) {
      nullKeyCount++;
    } else {
      leftCounts.set(k, (leftCounts.get(k) || 0) + 1);
    }
  }
  for (const r of right.rows) {
    const k = extractCompositeKey(r, rightKeys);
    if (k === null) {
      nullKeyCount++;
    } else {
      rightCounts.set(k, (rightCounts.get(k) || 0) + 1);
    }
  }

  let leftMatches = 0;
  let rightMatches = 0;
  for (const [k, cnt] of leftCounts.entries()) {
    if (rightCounts.has(k)) leftMatches += cnt;
  }
  for (const [k, cnt] of rightCounts.entries()) {
    if (leftCounts.has(k)) rightMatches += cnt;
  }

  const totalLeftNonNull = Array.from(leftCounts.values()).reduce((a, b) => a + b, 0) || 1;
  const totalRightNonNull = Array.from(rightCounts.values()).reduce((a, b) => a + b, 0) || 1;
  const leftMatchRate = (leftMatches / totalLeftNonNull) * 100;
  const rightMatchRate = (rightMatches / totalRightNonNull) * 100;
  const unmatchedLeftCount = totalLeftNonNull - leftMatches;
  const unmatchedRightCount = totalRightNonNull - rightMatches;

  const leftUnique = leftCounts.size === totalLeftNonNull;
  const rightUnique = rightCounts.size === totalRightNonNull;

  let cardinality: Cardinality = 'N:M';
  if (leftUnique && rightUnique) cardinality = '1:1';
  else if (leftUnique && !rightUnique) cardinality = '1:N';
  else if (!leftUnique && rightUnique) cardinality = 'N:1';

  const potentialRowMultiplication = cardinality === 'N:M';

  let status: RelationshipStatus = 'no_relation';
  if (!contextualValid || !structuralValid || (leftMatchRate < 5 && rightMatchRate < 5)) {
    status = 'no_relation';
  } else if (cardinality === 'N:M' || (leftMatchRate < 40 && rightMatchRate < 40)) {
    status = 'inconsistent';
  } else if (semanticMatch && (leftMatchRate >= 60 || rightMatchRate >= 60)) {
    status = 'valid';
  } else {
    status = 'potential';
  }

  return {
    id: uid('rel'),
    leftTableId: left.id,
    rightTableId: right.id,
    leftKeys,
    rightKeys,
    cardinality,
    status,
    confirmedByUser: false,
    validation: {
      contextualValid,
      contextualReason,
      structuralValid,
      structuralReason,
      semanticMatch,
      semanticReason,
      leftMatchRate: Number(leftMatchRate.toFixed(1)),
      rightMatchRate: Number(rightMatchRate.toFixed(1)),
      unmatchedLeftCount,
      unmatchedRightCount,
      nullKeyCount,
      potentialRowMultiplication,
    },
  };
}

export function detectAllCandidateRelationships(
  tables: DataTable[],
  business?: BusinessContext
): TableRelationship[] {
  const results: TableRelationship[] = [];
  for (let i = 0; i < tables.length; i++) {
    for (let j = i + 1; j < tables.length; j++) {
      const left = tables[i];
      const right = tables[j];
      const candidates: Array<{ l: string; r: string }> = [];

      for (const lc of left.columns) {
        if (lc.type === 'temporal' || lc.type === 'numeric_continuous') continue;
        for (const rc of right.columns) {
          if (rc.type === 'temporal' || rc.type === 'numeric_continuous') continue;
          const lConcept = canonicalConcept(lc.name);
          const rConcept = canonicalConcept(rc.name);
          const sameName = lc.name.toLowerCase() === rc.name.toLowerCase();
          const sameConcept = lConcept !== null && lConcept === rConcept && lConcept !== 'date';
          if (sameName || sameConcept) {
            candidates.push({ l: lc.name, r: rc.name });
          }
        }
      }

      for (const pair of candidates) {
        const rel = validateRelationshipPair(left, right, pair.l, pair.r, business);
        if (rel.status !== 'no_relation' || rel.validation.leftMatchRate > 0 || !rel.validation.contextualValid) {
          results.push(rel);
        }
      }
    }
  }
  return results;
}

// ============================================================
// Analytical Base Builder (Joins + Pre-Aggregation + Temporal Cutoff)
// ============================================================

export type AggMethod = 'sum' | 'mean' | 'median' | 'count' | 'min' | 'max' | 'std' | 'nunique';

export interface AggregationSpec {
  column: string;
  method: AggMethod;
  alias: string;
}

export interface JoinBuildConfig {
  name: string;
  unitOfAnalysis: string;
  leftTableId: string;
  rightTableId?: string;
  leftKey?: string;
  rightKey?: string;
  leftKeys?: string[];
  rightKeys?: string[];
  joinType?: 'INNER' | 'LEFT' | 'RIGHT' | 'FULL';
  /** Aggregate right table by rightKey before joining */
  aggregateRight?: boolean;
  rightAggregations?: AggregationSpec[];
  /** Optional temporal cutoff to prevent data leakage */
  temporalDateColumn?: string;
  temporalCutoffDate?: string;
  createPostCutoffInactivityTarget?: boolean;
  postCutoffTargetName?: string;
}

function computeAgg(values: unknown[], method: AggMethod): number | null {
  if (method === 'count') return values.length;
  if (method === 'nunique') return new Set(values.map((v) => String(v))).size;
  const nums = values.map((v) => parseNumberSafe(v)).filter((n): n is number => n !== null);
  if (nums.length === 0) return null;
  if (method === 'sum') return Number(nums.reduce((a, b) => a + b, 0).toFixed(4));
  if (method === 'mean') return Number((nums.reduce((a, b) => a + b, 0) / nums.length).toFixed(4));
  if (method === 'min') return Math.min(...nums);
  if (method === 'max') return Math.max(...nums);
  if (method === 'median') {
    const s = [...nums].sort((a, b) => a - b);
    const m = Math.floor(s.length / 2);
    return s.length % 2 === 0 ? (s[m - 1] + s[m]) / 2 : s[m];
  }
  if (method === 'std') {
    if (nums.length < 2) return 0;
    const mean = nums.reduce((a, b) => a + b, 0) / nums.length;
    const variance = nums.reduce((acc, x) => acc + (x - mean) ** 2, 0) / (nums.length - 1);
    return Number(Math.sqrt(variance).toFixed(4));
  }
  return null;
}

export function buildAnalyticalTable(
  tables: DataTable[],
  config: JoinBuildConfig
): DataTable {
  const left = tables.find((t) => t.id === config.leftTableId);
  if (!left) throw new Error('Tabla principal no encontrada.');

  const operations: string[] = [];
  const leftKeys = (config.leftKeys && config.leftKeys.length > 0 ? config.leftKeys : config.leftKey ? [config.leftKey] : []).filter(Boolean);
  const rightKeys = (config.rightKeys && config.rightKeys.length > 0 ? config.rightKeys : config.rightKey ? [config.rightKey] : []).filter(Boolean);

  if (!config.rightTableId || leftKeys.length === 0 || rightKeys.length === 0) {
    // Single-table analytical copy
    const headers = left.columns.map((c) => c.name);
    operations.push(`Base analítica derivada de "${left.name}" (${left.rowCount} filas)`);
    return buildDataTable({
      name: config.name,
      sourceType: 'analytical',
      rawRows: left.rows.map((r) => ({ ...r })),
      headers,
      isSynthetic: left.isSynthetic,
      syntheticNote: left.syntheticNote,
      provenance: {
        unitOfAnalysis: config.unitOfAnalysis,
        sourceTableIds: [left.id],
        operations,
      },
    });
  }

  const right = tables.find((t) => t.id === config.rightTableId);
  if (!right) throw new Error('Tabla secundaria no encontrada.');

  const leftKeyLabel = leftKeys.join(' + ');
  const rightKeyLabel = rightKeys.join(' + ');
  let rightRowsToUse = right.rows;
  const activeRightKeysSet = new Set<string>();

  // Optional temporal split to prevent data leakage
  if (config.temporalDateColumn && config.temporalCutoffDate) {
    const cutoffTs = new Date(config.temporalCutoffDate).getTime();
    if (!isNaN(cutoffTs)) {
      const preRows: Record<string, unknown>[] = [];
      for (const r of right.rows) {
        const dVal = r[config.temporalDateColumn];
        const ts = dVal ? new Date(String(dVal)).getTime() : NaN;
        if (!isNaN(ts)) {
          if (ts <= cutoffTs) {
            preRows.push(r);
          } else {
            const k = extractCompositeKey(r, rightKeys);
            if (k !== null) activeRightKeysSet.add(k);
          }
        }
      }
      rightRowsToUse = preRows;
      operations.push(`Corte temporal aplicado en "${config.temporalDateColumn}" <= ${config.temporalCutoffDate} (${preRows.length} registros históricos pre-corte).`);
    }
  }

  // Group/Aggregate right table by rightKeys if requested
  const rightMap = new Map<string, Record<string, unknown>[]>();
  for (const r of rightRowsToUse) {
    const keyStr = extractCompositeKey(r, rightKeys);
    if (keyStr === null) continue;
    const list = rightMap.get(keyStr);
    if (list) list.push(r);
    else rightMap.set(keyStr, [r]);
  }

  const aggregatedRightMap = new Map<string, Record<string, unknown>>();
  const rightAggSpecs = config.rightAggregations ?? [];
  const rightResultCols: string[] = [];

  if (config.aggregateRight) {
    for (const spec of rightAggSpecs) {
      rightResultCols.push(spec.alias);
    }
    if (config.createPostCutoffInactivityTarget && config.temporalCutoffDate) {
      const targetCol = config.postCutoffTargetName || 'riesgo_inactividad_post';
      rightResultCols.push(targetCol);
    }
    for (const [keyStr, groupRows] of rightMap.entries()) {
      const aggRow: Record<string, unknown> = { [rightKeys[0]]: keyStr };
      for (const spec of rightAggSpecs) {
        aggRow[spec.alias] = computeAgg(groupRows.map((gr) => gr[spec.column]), spec.method);
      }
      if (config.createPostCutoffInactivityTarget && config.temporalCutoffDate) {
        const targetCol = config.postCutoffTargetName || 'riesgo_inactividad_post';
        aggRow[targetCol] = activeRightKeysSet.has(keyStr) ? 0 : 1; // 1 = inactivo post-corte
      }
      aggregatedRightMap.set(keyStr, aggRow);
    }
    operations.push(`Pre-agregación de "${right.name}" por "${rightKeyLabel}" (${rightAggSpecs.length} indicadores).`);
  } else {
    const rightKeySet = new Set(rightKeys);
    for (const c of right.columns) {
      if (!rightKeySet.has(c.name)) {
        rightResultCols.push(left.columns.some((lc) => lc.name === c.name) ? `${right.name}_${c.name}` : c.name);
      }
    }
  }

  const joinType = config.joinType || 'LEFT';
  const joinedRows: Record<string, unknown>[] = [];
  const matchedRightKeys = new Set<string>();
  const rightKeySet = new Set(rightKeys);

  for (const lRow of left.rows) {
    const lk = extractCompositeKey(lRow, leftKeys) || '';

    if (config.aggregateRight) {
      const rAgg = lk ? aggregatedRightMap.get(lk) : undefined;
      if (rAgg) matchedRightKeys.add(lk);
      if (rAgg || joinType === 'LEFT' || joinType === 'FULL') {
        const merged: Record<string, unknown> = { ...lRow };
        for (const col of rightResultCols) {
          if (rAgg) {
            merged[col] = rAgg[col] ?? null;
          } else if (col === (config.postCutoffTargetName || 'riesgo_inactividad_post')) {
            merged[col] = lk && activeRightKeysSet.has(lk) ? 0 : 1;
          } else {
            merged[col] = col.startsWith('num_') || col.startsWith('total_') || col.startsWith('conteo_') ? 0 : null;
          }
        }
        joinedRows.push(merged);
      }
    } else {
      const rMatches = lk ? rightMap.get(lk) : undefined;
      if (rMatches && rMatches.length > 0) {
        matchedRightKeys.add(lk);
        for (const rm of rMatches) {
          const merged: Record<string, unknown> = { ...lRow };
          for (const rc of right.columns) {
            if (rightKeySet.has(rc.name)) continue;
            const outName = left.columns.some((lc) => lc.name === rc.name) ? `${right.name}_${rc.name}` : rc.name;
            merged[outName] = rm[rc.name] ?? null;
          }
          joinedRows.push(merged);
        }
      } else if (joinType === 'LEFT' || joinType === 'FULL') {
        const merged: Record<string, unknown> = { ...lRow };
        for (const col of rightResultCols) merged[col] = null;
        joinedRows.push(merged);
      }
    }
  }

  if (joinType === 'RIGHT' || joinType === 'FULL') {
    for (const [rk, groupRows] of rightMap.entries()) {
      if (matchedRightKeys.has(rk)) continue;
      if (config.aggregateRight) {
        const rAgg = aggregatedRightMap.get(rk);
        if (!rAgg) continue;
        const merged: Record<string, unknown> = {};
        for (const lc of left.columns) merged[lc.name] = lc.name === leftKeys[0] ? rk : null;
        for (const col of rightResultCols) merged[col] = rAgg[col] ?? null;
        joinedRows.push(merged);
      } else {
        for (const rm of groupRows) {
          const merged: Record<string, unknown> = {};
          for (const lc of left.columns) merged[lc.name] = lc.name === leftKeys[0] ? rk : null;
          for (const rc of right.columns) {
            if (rightKeySet.has(rc.name)) continue;
            const outName = left.columns.some((lc) => lc.name === rc.name) ? `${right.name}_${rc.name}` : rc.name;
            merged[outName] = rm[rc.name] ?? null;
          }
          joinedRows.push(merged);
        }
      }
    }
  }

  if (joinedRows.length === 0) {
    throw new Error('La operación de unión no produjo registros coincidentes. Revisa el tipo de JOIN o las llaves.');
  }

  operations.push(`${joinType} JOIN entre "${left.name}.${leftKeyLabel}" y "${right.name}.${rightKeyLabel}" → ${joinedRows.length} registros resultantes.`);
  const allHeaders = Array.from(new Set([...left.columns.map((c) => c.name), ...rightResultCols]));

  return buildDataTable({
    name: config.name,
    sourceType: 'analytical',
    rawRows: joinedRows,
    headers: allHeaders,
    isSynthetic: left.isSynthetic || right.isSynthetic,
    syntheticNote: left.isSynthetic || right.isSynthetic ? 'Base analítica integrada con datos sintéticos.' : undefined,
    provenance: {
      unitOfAnalysis: config.unitOfAnalysis,
      sourceTableIds: [left.id, right.id],
      joinType,
      temporalCutoff: config.temporalCutoffDate,
      operations,
    },
  });
}

export const NEXUS_ML_MODELS = [
  'K-Means Clustering',
  'Regresión Lineal Simple',
  'Regresión Lineal Múltiple',
  'Regresión Logística',
  'Árboles de Decisión',
  'Apriori',
] as const;

export function canonicalizeModelName(raw: string): string {
  const s = raw.trim().toLowerCase();
  if (!s) return '';
  if (s.includes('k-means') || s.includes('kmeans') || s.includes('cluster') || s.includes('segment')) {
    return 'K-Means Clustering';
  }
  if (s.includes('simple')) return 'Regresión Lineal Simple';
  if (s.includes('múltiple') || s.includes('multiple') || (s.includes('lineal') && !s.includes('simple'))) {
    return 'Regresión Lineal Múltiple';
  }
  if (s.includes('logístic') || s.includes('logistic')) return 'Regresión Logística';
  if (s.includes('árbol') || s.includes('arbol') || s.includes('cart') || s.includes('decision') || s.includes('decisión')) {
    return 'Árboles de Decisión';
  }
  if (s.includes('apriori') || s.includes('asoci') || s.includes('canasta')) return 'Apriori';
  return raw.trim();
}

export function normalizeQuestionModels(q: Pick<BusinessQuestion, 'suggestedModel' | 'suggestedModels'>): string[] {
  const rawList: string[] = [];
  if (Array.isArray(q.suggestedModels) && q.suggestedModels.length > 0) {
    rawList.push(...q.suggestedModels);
  } else if (q.suggestedModel) {
    rawList.push(...q.suggestedModel.split(/[/,;]+/));
  }
  const normalized = rawList
    .map(canonicalizeModelName)
    .filter((m) => Boolean(m));
  return Array.from(new Set(normalized));
}

function evaluateSingleModelViability(
  model: string,
  tables: DataTable[],
  numericCols: ColumnMeta[],
  binaryCols: ColumnMeta[],
  temporalCols: ColumnMeta[],
  catCols: ColumnMeta[],
  idCols: ColumnMeta[]
): { model: string; status: QuestionViability; reason: string } {
  const totalRows = Math.max(...tables.map((t) => t.rowCount), 0);
  const numNames = numericCols.slice(0, 3).map((c) => c.name).join(', ');
  const binNames = binaryCols.slice(0, 2).map((c) => c.name).join(', ');
  const catNames = catCols.slice(0, 3).map((c) => c.name).join(', ');

  if (totalRows < 15) {
    return {
      model,
      status: 'requires_extra_data',
      reason: `Muestra muy pequeña (${totalRows} filas); se recomiendan al menos 20–30 registros para entrenar ${model}.`,
    };
  }

  switch (model) {
    case 'K-Means Clustering': {
      if (numericCols.length >= 2) {
        return {
          model,
          status: 'viable',
          reason: `Viable con ${numericCols.length} variables numéricas (${numNames}) para agrupar perfiles.`,
        };
      }
      if (numericCols.length === 1 && catCols.length >= 1) {
        return {
          model,
          status: 'requires_transform',
          reason: `Solo hay 1 variable numérica (${numNames}); codifica categóricas (${catNames}) o agrega otra métrica continua.`,
        };
      }
      return {
        model,
        status: 'requires_extra_data',
        reason: 'K-Means requiere al menos 2 variables numéricas para calcular distancias entre centroides.',
      };
    }

    case 'Regresión Lineal Simple': {
      if (numericCols.length >= 2) {
        return {
          model,
          status: 'viable',
          reason: `Viable: existen ${numericCols.length} variables numéricas (${numNames}) para definir par X -> Y.`,
        };
      }
      return {
        model,
        status: 'requires_extra_data',
        reason: 'Regresión Lineal Simple requiere 1 predictor numérico (X) y 1 variable objetivo numérica (Y).',
      };
    }

    case 'Regresión Lineal Múltiple': {
      if (numericCols.length >= 3) {
        return {
          model,
          status: 'viable',
          reason: `Viable con ${numericCols.length} variables numéricas (${numNames}) para ajustar múltiples predictores.`,
        };
      }
      if (numericCols.length === 2 && catCols.length + binaryCols.length >= 1) {
        return {
          model,
          status: 'requires_transform',
          reason: `Hay 2 variables numéricas (${numNames}); requiere codificar variables categóricas (One-Hot) para usar ≥2 predictores.`,
        };
      }
      return {
        model,
        status: 'requires_extra_data',
        reason: 'Regresión Lineal Múltiple requiere al menos 1 variable numérica objetivo y ≥2 predictores numéricos o codificados.',
      };
    }

    case 'Regresión Logística': {
      if (binaryCols.length >= 1 && numericCols.length >= 1) {
        return {
          model,
          status: 'viable',
          reason: `Viable: variable objetivo binaria (${binNames}) y ${numericCols.length} predictor(es) numérico(s) (${numNames}).`,
        };
      }
      if (temporalCols.length >= 1 || catCols.some((c) => c.uniqueCount >= 2 && c.uniqueCount <= 4)) {
        return {
          model,
          status: 'requires_transform',
          reason: 'No hay columna binaria explícita; puedes derivar un objetivo binario por corte temporal o binarizando una categoría en Preparación.',
        };
      }
      return {
        model,
        status: 'requires_extra_data',
        reason: 'Regresión Logística requiere una variable objetivo binaria (0/1) y al menos un predictor.',
      };
    }

    case 'Árboles de Decisión': {
      const targetCandidates = [...binaryCols, ...catCols.filter((c) => c.uniqueCount >= 2 && c.uniqueCount <= 6)];
      const predictorCount = numericCols.length + catCols.length + binaryCols.length - 1;
      if (targetCandidates.length >= 1 && predictorCount >= 1) {
        const tNames = targetCandidates.slice(0, 2).map((c) => c.name).join(', ');
        return {
          model,
          status: 'viable',
          reason: `Viable: objetivo discreto/binario (${tNames}) y ${predictorCount} variables predictoras disponibles.`,
        };
      }
      if (numericCols.length >= 2) {
        return {
          model,
          status: 'requires_transform',
          reason: 'Para clasificación CART se recomienda discretizar o derivar una clase objetivo binaria/categórica en Preparación.',
        };
      }
      return {
        model,
        status: 'requires_extra_data',
        reason: 'Árboles de Decisión requiere una variable objetivo categórica/binaria y al menos una variable predictora.',
      };
    }

    case 'Apriori': {
      const hasBasketId = idCols.length >= 1 || catCols.some((c) => c.uniqueCount > 10);
      if ((catCols.length >= 1 && hasBasketId) || binaryCols.length >= 3) {
        return {
          model,
          status: 'viable',
          reason:
            binaryCols.length >= 3
              ? `Viable sobre ${binaryCols.length} columnas binarias de productos/atributos.`
              : `Viable sobre categorías (${catNames}) agrupadas por identificador de transacción/cliente.`,
        };
      }
      if (catCols.length >= 1) {
        return {
          model,
          status: 'partially_viable',
          reason: `Existe variable categórica (${catNames}), pero conviene verificar columna de canasta/pedido o usar matriz binaria en Preparación.`,
        };
      }
      return {
        model,
        status: 'requires_extra_data',
        reason: 'Apriori requiere columnas de productos/categorías por transacción o ≥3 indicadores binarios de adopción.',
      };
    }

    default: {
      if (numericCols.length + catCols.length >= 2) {
        return {
          model,
          status: 'partially_viable',
          reason: `Esquema compatible (${numericCols.length} numéricas, ${catCols.length} categóricas); confirma modelo en Modelado.`,
        };
      }
      return {
        model,
        status: 'requires_extra_data',
        reason: 'Faltan variables suficientes para evaluar este enfoque analítico.',
      };
    }
  }
}

export function evaluateQuestionsViability(
  questions: BusinessQuestion[],
  tables: DataTable[]
): BusinessQuestion[] {
  if (tables.length === 0) {
    return questions.map((q) => {
      const models = normalizeQuestionModels(q);
      return {
        ...q,
        suggestedModels: models.length > 0 ? models : undefined,
        suggestedModel: models.length > 0 ? models.join(' / ') : q.suggestedModel,
        viability: 'pending',
        viabilityReason: 'Carga al menos una base de datos para validar viabilidad.',
        modelViability: models.map((m) => ({
          model: m,
          status: 'pending',
          reason: 'Esperando carga de datos para verificar variables.',
        })),
      };
    });
  }

  const allCols = tables.flatMap((t) => t.columns);
  const numericCols = allCols.filter((c) => c.type === 'numeric_continuous' || c.type === 'numeric_discrete');
  const binaryCols = allCols.filter((c) => c.type === 'binary');
  const temporalCols = allCols.filter((c) => c.type === 'temporal');
  const catCols = allCols.filter((c) => c.type === 'categorical_nominal' || c.type === 'categorical_ordinal');
  const idCols = allCols.filter((c) => c.type === 'identifier');

  return questions.map((q) => {
    const models = normalizeQuestionModels(q);

    // If question has explicit associated ML model(s), validate each one against real columns
    if (models.length > 0) {
      const perModel = models.map((model) =>
        evaluateSingleModelViability(model, tables, numericCols, binaryCols, temporalCols, catCols, idCols)
      );

      const viableCount = perModel.filter((m) => m.status === 'viable').length;
      const transformCount = perModel.filter((m) => m.status === 'requires_transform').length;
      const partialCount = perModel.filter((m) => m.status === 'partially_viable').length;

      let viability: QuestionViability = 'not_viable';
      if (viableCount === perModel.length) {
        viability = 'viable';
      } else if (viableCount > 0 || partialCount > 0) {
        viability = 'partially_viable';
      } else if (transformCount > 0) {
        viability = 'requires_transform';
      } else {
        viability = 'requires_extra_data';
      }

      const viabilityReason = perModel.map((m) => `${m.model}: ${m.reason}`).join(' | ');

      return {
        ...q,
        suggestedModels: models,
        suggestedModel: models.join(' / '),
        viability,
        viabilityReason,
        modelViability: perModel,
      };
    }

    // Fallback heuristic when no ML model has been assigned yet
    const txt = q.question.toLowerCase();
    let viability: QuestionViability = 'partially_viable';
    let viabilityReason = '';

    if (/(segment|perfil|cluster|grupo)/.test(txt)) {
      if (numericCols.length >= 2) {
        viability = 'viable';
        viabilityReason = `Viable con ${numericCols.length} variables numéricas disponibles para K-Means Clustering.`;
      } else {
        viability = 'requires_extra_data';
        viabilityReason = 'Se requieren al menos 2 variables numéricas continuas para segmentación.';
      }
    } else if (/(inactiv|churn|abandono|riesgo|clasific|probabilidad|renueva|paga|compra)/.test(txt)) {
      if (binaryCols.length >= 1 && numericCols.length >= 1) {
        viability = 'viable';
        viabilityReason = `Viable: existen variables binarias objetivo (${binaryCols.map((b) => b.name).slice(0, 2).join(', ')}) y predictores.`;
      } else if (temporalCols.length >= 1 && tables.length >= 1) {
        viability = 'requires_transform';
        viabilityReason = 'Requiere construir una variable objetivo binaria mediante corte temporal en Preparación de datos.';
      } else {
        viability = 'requires_extra_data';
        viabilityReason = 'No se detecta una variable objetivo binaria ni fechas para derivarla.';
      }
    } else if (/(asoci|combo|juntos|canasta|apriori|cross-sell|cruzada|coexist)/.test(txt)) {
      if (catCols.length >= 1 || binaryCols.length >= 2) {
        viability = 'viable';
        viabilityReason = 'Viable mediante algoritmo Apriori sobre productos/categorías o matriz binaria.';
      } else {
        viability = 'requires_extra_data';
        viabilityReason = 'Requiere columnas de productos, servicios o categorías por transacción.';
      }
    } else if (/(cuanto|predic|volumen|proyecc|ticket|ventas|ingreso|relacion|asociad)/.test(txt)) {
      if (numericCols.length >= 2) {
        viability = 'viable';
        viabilityReason = `Viable para Regresión Lineal con ${numericCols.length} variables numéricas disponibles.`;
      } else {
        viability = 'requires_extra_data';
        viabilityReason = 'Se necesitan al menos 2 variables numéricas (dependiente e independiente).';
      }
    } else {
      viability = numericCols.length + catCols.length >= 2 ? 'partially_viable' : 'requires_extra_data';
      viabilityReason = 'Asigna al menos un modelo analítico para validar requisitos exactos frente a tus columnas.';
    }

    return { ...q, viability, viabilityReason };
  });
}

// ============================================================
// Plain-language table diagnostic & guided integration helpers
// ============================================================

export function describeTableContent(table: DataTable): string {
  const unitInfo = detectUnitOfAnalysis(table);
  const numCols = table.columns.filter((c) => c.type === 'numeric_continuous' || c.type === 'numeric_discrete');
  const catCols = table.columns.filter((c) => c.type === 'categorical_nominal' || c.type === 'categorical_ordinal');
  const dateCols = table.columns.filter((c) => c.type === 'temporal');
  const idCols = table.columns.filter((c) => c.type === 'identifier');

  const parts: string[] = [
    `Contiene ${table.rowCount.toLocaleString('es-CO')} registros sobre ${unitInfo.entityPlural} (unidad de análisis: ${unitInfo.unitOfAnalysis})`,
  ];
  if (numCols.length > 0) {
    parts.push(`${numCols.length} variable(s) cuantitativa(s)`);
  }
  if (catCols.length > 0) parts.push(`${catCols.length} categórica(s)`);
  if (dateCols.length > 0) parts.push(`${dateCols.length} fecha(s) (${dateCols[0].name})`);
  if (idCols.length > 0) parts.push(`identificador(es) como ${idCols.slice(0, 2).map((c) => c.name).join(', ')}`);

  return `${parts[0]}, con ${parts.slice(1).join(', ')}.`;
}

export interface PrimaryRelationshipRecommendation {
  relationship: TableRelationship | null;
  leftTable?: DataTable;
  rightTable?: DataTable;
  plainMeaning: string;
  whyRecommended: string;
  enabledAnalyses: string[];
  incompatibilityReason?: string;
}

export function recommendPrimaryRelationship(
  tables: DataTable[],
  relationships: TableRelationship[]
): PrimaryRelationshipRecommendation {
  if (tables.length < 2) {
    return {
      relationship: null,
      plainMeaning: 'Solo hay una base cargada, por lo que no se requiere integración entre tablas.',
      whyRecommended: 'Puedes trabajar directamente sobre tu tabla actual.',
      enabledAnalyses: [],
    };
  }

  const compatible = relationships.filter(
    (r) =>
      r.validation.contextualValid &&
      r.validation.structuralValid &&
      r.status !== 'no_relation'
  );

  if (compatible.length === 0) {
    const blocked = relationships.find((r) => !r.validation.contextualValid || r.status === 'no_relation');
    return {
      relationship: null,
      plainMeaning:
        'No se encontró una relación compatible y segura entre las bases cargadas.',
      whyRecommended:
        'Se recomienda analizar las bases por separado para evitar cruzar dominios distintos o duplicar registros sin correspondencia.',
      enabledAnalyses: [],
      incompatibilityReason:
        blocked?.validation.contextualReason ||
        'Las tablas no comparten identificadores compatibles ni coincidencia suficiente de valores.',
    };
  }

  const rankScore = (r: TableRelationship) => {
    const statusWeight =
      r.status === 'valid' ? 300 : r.status === 'potential' ? 200 : r.status === 'inconsistent' ? 100 : 0;
    const cardWeight = r.cardinality === '1:N' || r.cardinality === 'N:1' || r.cardinality === '1:1' ? 50 : 0;
    const matchAvg = (r.validation.leftMatchRate + r.validation.rightMatchRate) / 2;
    return statusWeight + cardWeight + matchAvg + (r.confirmedByUser ? 10 : 0);
  };

  const best = [...compatible].sort((a, b) => rankScore(b) - rankScore(a))[0];
  const leftTable = tables.find((t) => t.id === best.leftTableId);
  const rightTable = tables.find((t) => t.id === best.rightTableId);
  if (!leftTable || !rightTable) {
    return {
      relationship: null,
      plainMeaning: 'No se encontraron las tablas referenciadas.',
      whyRecommended: 'Verifica las bases cargadas.',
      enabledAnalyses: [],
    };
  }

  const lKey = best.leftKeys.join(' + ');
  const rKey = best.rightKeys.join(' + ');

  let plainMeaning = '';
  if (best.cardinality === '1:1') {
    plainMeaning = `Cada registro de "${leftTable.name}" corresponde exactamente a un registro en "${rightTable.name}" usando "${lKey}".`;
  } else if (best.cardinality === '1:N') {
    plainMeaning = `Cada registro en "${leftTable.name}" (por ejemplo, un cliente o entidad) puede tener múltiples registros en "${rightTable.name}" vinculados por "${lKey}".`;
  } else if (best.cardinality === 'N:1') {
    plainMeaning = `Varios registros de "${leftTable.name}" pertenecen a un único registro de "${rightTable.name}" vinculados por "${lKey}".`;
  } else {
    plainMeaning = `Ambas tablas repiten el valor de "${lKey}". Para unirlas sin multiplicar filas se requiere resumir (pre-agregar) primero una de las tablas.`;
  }

  const avgMatch = Math.round((best.validation.leftMatchRate + best.validation.rightMatchRate) / 2);
  const whyRecommended = `Las dos bases pertenecen al mismo contexto de negocio, sus llaves (${lKey} ↔ ${rKey}) coinciden en estructura y significado, y comparten una coincidencia real promedio del ${avgMatch}% de registros.`;

  const enabledAnalyses = [
    'Enriquecer el perfil principal con métricas acumuladas (frecuencia, gasto total o promedio) sin duplicar filas.',
    'Explorar diferencias entre segmentos combinando atributos de perfil con comportamiento operativo.',
    'Preparar variables predictivas y segmentación K-Means o modelos supervisados sin fuga de información futura.',
  ];

  return {
    relationship: best,
    leftTable,
    rightTable,
    plainMeaning,
    whyRecommended,
    enabledAnalyses,
  };
}

export interface AnalysisUnitSuggestion {
  id: string;
  unitName: string;
  sourceTableId: string;
  sourceTableName: string;
  meaning: string;
  example: string;
  recommendedFor: string[];
  requiresAggregationJoin?: boolean;
  parentTableId?: string;
  childTableId?: string;
  leftKey?: string;
  rightKey?: string;
}

export function suggestAnalysisUnits(
  tables: DataTable[],
  relationships: TableRelationship[],
  business: BusinessContext
): AnalysisUnitSuggestion[] {
  if (tables.length === 0) return [];
  const suggestions: AnalysisUnitSuggestion[] = [];
  const seenUnits = new Set<string>();

  const questionHints = business.questions.map((q) => q.question.toLowerCase()).join(' ');

  for (const tbl of tables) {
    const colLower = tbl.columns.map((c) => c.name.toLowerCase());
    const hasTx = colLower.some((n) => /(transaction_id|id_transaccion|tx_id|order_id|id_pedido|pedido_id)/.test(n));
    const hasCust = colLower.some((n) => /(customer_id|id_cliente|cliente_id|client_id|comensal|paciente)/.test(n));
    const hasDate = tbl.columns.some((c) => c.type === 'temporal');

    let unitName = `Registro de ${tbl.name}`;
    let meaning = `Cada fila analizada corresponde a un registro individual de "${tbl.name}".`;
    let example = `Ejemplo: 1 fila = 1 registro de ${tbl.name} (total ${tbl.rowCount.toLocaleString('es-CO')} unidades).`;
    const recommendedFor: string[] = [];

    if (hasTx) {
      unitName = 'Transacción / Operación';
      meaning = `Cada fila representa una compra, pedido o evento individual registrado en "${tbl.name}".`;
      example = `Ejemplo: 1 fila = 1 compra o pedido específico con su fecha, producto y monto.`;
      recommendedFor.push('Análisis de canasta y reglas de asociación (Apriori)', 'Comportamiento del ticket y estacionalidad');
    } else if (hasCust) {
      unitName = 'Cliente / Entidad';
      meaning = `Cada fila representa una persona, cliente o entidad única en "${tbl.name}".`;
      example = `Ejemplo: 1 fila = 1 cliente con sus atributos demográficos o resumen de actividad.`;
      recommendedFor.push('Segmentación de clientes (K-Means)', 'Predicción de riesgo de inactividad o fuga');
    } else if (tbl.provenance?.unitOfAnalysis) {
      unitName = tbl.provenance.unitOfAnalysis;
      meaning = `Vista analítica consolidada por ${tbl.provenance.unitOfAnalysis} (${tbl.name}).`;
      example = `Ejemplo: 1 fila = 1 ${tbl.provenance.unitOfAnalysis.toLowerCase()} con sus indicadores agregados.`;
      recommendedFor.push('Modelado predictivo y comparación directa sin duplicación');
    }

    if (hasDate && !recommendedFor.some((r) => r.includes('temporal'))) {
      recommendedFor.push('Tendencias por periodo (día o mes)');
    }
    if (/segment|cliente|inactiv|churn/.test(questionHints) && unitName.includes('Cliente')) {
      recommendedFor.unshift('Alineada directamente con tus preguntas de clientes');
    }
    if (/asoci|combo|producto|canasta|coexist/.test(questionHints) && unitName.includes('Transacción')) {
      recommendedFor.unshift('Alineada directamente con tus preguntas de productos/canasta');
    }

    const key = `${unitName}::${tbl.id}`;
    if (!seenUnits.has(key)) {
      seenUnits.add(key);
      suggestions.push({
        id: key,
        unitName,
        sourceTableId: tbl.id,
        sourceTableName: tbl.name,
        meaning,
        example,
        recommendedFor: recommendedFor.length > 0 ? recommendedFor : ['Análisis exploratorio y modelado descriptivo'],
      });
    }
  }

  // Also suggest an integrated Entity view when a 1:N or N:1 relationship connects a master & detail table
  const bestRel = relationships.find(
    (r) =>
      r.validation.contextualValid &&
      r.status !== 'no_relation' &&
      (r.cardinality === '1:N' || r.cardinality === 'N:1')
  );
  if (bestRel) {
    const parentId = bestRel.cardinality === '1:N' ? bestRel.leftTableId : bestRel.rightTableId;
    const childId = bestRel.cardinality === '1:N' ? bestRel.rightTableId : bestRel.leftTableId;
    const parentTbl = tables.find((t) => t.id === parentId);
    const childTbl = tables.find((t) => t.id === childId);
    const alreadyConsolidated = tables.some((t) => t.sourceType === 'analytical');

    if (parentTbl && childTbl && !alreadyConsolidated) {
      const lKey = bestRel.cardinality === '1:N' ? bestRel.leftKeys[0] : bestRel.rightKeys[0];
      const rKey = bestRel.cardinality === '1:N' ? bestRel.rightKeys[0] : bestRel.leftKeys[0];
      suggestions.push({
        id: `integrated::${parentTbl.id}::${childTbl.id}`,
        unitName: `Cliente / Entidad consolidada (${parentTbl.name} + resumen de ${childTbl.name})`,
        sourceTableId: parentTbl.id,
        sourceTableName: `${parentTbl.name} + ${childTbl.name}`,
        meaning: `Mantiene 1 fila por cada entidad en "${parentTbl.name}" y resume automáticamente los eventos de "${childTbl.name}" para evitar duplicar registros.`,
        example: `Ejemplo: 1 fila = 1 cliente con su número de transacciones y monto acumulado.`,
        recommendedFor: ['Modelos por cliente sin inflar métricas ni duplicar filas'],
        requiresAggregationJoin: true,
        parentTableId: parentTbl.id,
        childTableId: childTbl.id,
        leftKey: lKey,
        rightKey: rKey,
      });
    }
  }

  return suggestions;
}
