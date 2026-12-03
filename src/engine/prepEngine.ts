import { ColumnMeta, DataTable, TransformationRecord, VariableType } from '../types/nexus';
import { enrichTableDictionary, evaluateDataQuality } from './analyticalIntelligence';
import { computeTableMetrics, inferColumnMeta, parseNumberSafe, uid } from './dataEngine';
import { computeNumericStats } from './statsEngine';

export interface LeakageWarning {
  column: string;
  severity: 'high' | 'medium';
  reason: string;
  recommendation: string;
}

export function detectDataLeakage(
  table: DataTable,
  targetColumn?: string,
  predictorColumns: string[] = []
): LeakageWarning[] {
  const warnings: LeakageWarning[] = [];
  const colsToCheck = predictorColumns.length > 0 ? predictorColumns : table.columns.map((c) => c.name);

  for (const colName of colsToCheck) {
    if (colName === targetColumn) continue;
    const meta = table.columns.find((c) => c.name === colName);
    if (!meta) continue;
    const low = colName.toLowerCase();

    if (meta.type === 'identifier') {
      warnings.push({
        column: colName,
        severity: 'high',
        reason: `"${colName}" es un identificador único; incluirlo como predictor causa memorización y fuga de identidad.`,
        recommendation: 'Excluye este identificador de las variables independientes.',
      });
    }

    if (/(prob|pred|score_modelo|riesgo_calc|churn_prob|post_|futuro|despues|q4_real)/.test(low)) {
      warnings.push({
        column: colName,
        severity: 'high',
        reason: `"${colName}" sugiere una probabilidad precalculada o un evento posterior al periodo de predicción (Data Leakage temporal/objetivo).`,
        recommendation: 'Verifica su fecha de disponibilidad histórica o exclúyela antes de entrenar.',
      });
    }

    if (targetColumn) {
      const tLow = targetColumn.toLowerCase();
      if (low.includes(tLow) || tLow.includes(low)) {
        warnings.push({
          column: colName,
          severity: 'medium',
          reason: `El nombre "${colName}" comparte raíz con la variable objetivo "${targetColumn}". Podría reproducir directa o indirectamente el resultado.`,
          recommendation: 'Revisa su correlación y definición de negocio antes de incluirla.',
        });
      }
    }
  }

  return warnings;
}

function refreshTableMetadata(
  table: DataTable,
  rows: Record<string, unknown>[],
  explicitHeaders?: string[],
  stageSummary?: string
): DataTable {
  const headers = explicitHeaders ?? (rows[0] ? Object.keys(rows[0]) : table.columns.map((c) => c.name));
  const dec = table.decimalSeparator || '.';
  const prevTypeMap = new Map<string, ColumnMeta>();
  for (const c of table.columns) prevTypeMap.set(c.name, c);

  const columns: ColumnMeta[] = headers.map((h) => {
    const inferred = inferColumnMeta(h, rows, dec);
    const prev = prevTypeMap.get(h);
    if (prev && prev.type !== prev.detectedType) {
      return {
        ...inferred,
        type: prev.type,
        isFactor: prev.isFactor,
        isSensitive: prev.isSensitive,
        isAnonymized: prev.isAnonymized,
        friendlyName: prev.friendlyName,
        unitOfMeasure: prev.unitOfMeasure,
        description: prev.description,
        analyticalUtility: prev.analyticalUtility,
      };
    }
    if (prev) {
      return {
        ...inferred,
        isSensitive: prev.isSensitive,
        isAnonymized: prev.isAnonymized,
        friendlyName: prev.friendlyName,
        unitOfMeasure: prev.unitOfMeasure,
        description: prev.description,
        analyticalUtility: prev.analyticalUtility,
      };
    }
    return inferred;
  });

  const { duplicateCount } = computeTableMetrics(rows, columns);
  const now = new Date().toISOString();
  const prevTrace = table.traceability;
  const importedRows = prevTrace?.importedRows ?? table.rowCount;
  const originalFileRows = prevTrace?.originalFileRows ?? (table.sampling?.isSampled ? table.sampling.populationSize : importedRows);

  const baseUpdated: DataTable = {
    ...table,
    rows,
    rowCount: rows.length,
    columns,
    duplicateCount,
    traceability: {
      originalFileRows,
      importedRows,
      sampledApplied: Boolean(table.sampling?.isSampled || prevTrace?.sampledApplied),
      samplingMethod: table.sampling?.method ?? prevTrace?.samplingMethod,
      samplingSeed: table.sampling?.seed ?? prevTrace?.samplingSeed,
      samplingPercentage: table.sampling?.percentage ?? prevTrace?.samplingPercentage,
      removedByTransformations: Math.max(0, importedRows - rows.length),
      currentRows: rows.length,
      originalColumns: prevTrace?.originalColumns ?? table.columns.length,
      currentColumns: columns.length,
      stages: [
        ...(prevTrace?.stages || []),
        {
          stage: stageSummary || `Transformación v${table.version + 1}`,
          rows: rows.length,
          columns: columns.length,
          note: `${rows.length.toLocaleString('es-CO')} filas · ${columns.length} columnas`,
          timestamp: now,
        },
      ],
    },
    version: table.version + 1,
    updatedAt: now,
  };

  const enriched = enrichTableDictionary(baseUpdated);
  const qualityBreakdown = evaluateDataQuality(enriched);
  return {
    ...enriched,
    qualityScore: qualityBreakdown.overallScore,
    qualityBreakdown,
  };
}

export function applyMissingValueHandling(
  table: DataTable,
  column: string,
  method: 'drop_rows' | 'mean' | 'median' | 'mode' | 'category_unknown'
): { table: DataTable; record: TransformationRecord } {
  const dec = table.decimalSeparator || '.';
  let newRows = table.rows.map((r) => ({ ...r }));
  let affected = 0;

  if (method === 'drop_rows') {
    const before = newRows.length;
    newRows = newRows.filter((r) => r[column] !== null && r[column] !== undefined && String(r[column]).trim() !== '');
    affected = before - newRows.length;
  } else if (method === 'mean' || method === 'median') {
    const colMeta = table.columns.find((c) => c.name === column);
    const stats = colMeta ? computeNumericStats(table, colMeta) : null;
    if (!stats) throw new Error(`"${column}" no contiene valores numéricos suficientes para imputar por ${method}.`);
    const fillVal = method === 'mean' ? Number(stats.mean.toFixed(4)) : Number(stats.median.toFixed(4));
    for (const r of newRows) {
      if (r[column] === null || r[column] === undefined || parseNumberSafe(r[column], dec) === null) {
        r[column] = fillVal;
        affected++;
      }
    }
  } else if (method === 'mode') {
    const counts = new Map<string, number>();
    for (const r of newRows) {
      const v = r[column];
      if (v !== null && v !== undefined && String(v).trim() !== '') {
        const s = String(v);
        counts.set(s, (counts.get(s) || 0) + 1);
      }
    }
    const top = Array.from(counts.entries()).sort((a, b) => b[1] - a[1])[0]?.[0] ?? 'Sin dato';
    for (const r of newRows) {
      if (r[column] === null || r[column] === undefined || String(r[column]).trim() === '') {
        r[column] = top;
        affected++;
      }
    }
  } else if (method === 'category_unknown') {
    for (const r of newRows) {
      if (r[column] === null || r[column] === undefined || String(r[column]).trim() === '') {
        r[column] = 'Sin dato';
        affected++;
      }
    }
  }

  const updated = refreshTableMetadata(table, newRows);
  return {
    table: updated,
    record: {
      id: uid('tr'),
      tableId: table.id,
      timestamp: new Date().toISOString(),
      type: 'missing_values',
      column,
      method,
      parameters: { method },
      affectedRows: affected,
      justification: `Tratamiento de valores faltantes en "${column}" mediante ${method}.`,
      resultSummary: `${affected} registros actualizados.`,
    },
  };
}

export function removeDuplicates(table: DataTable): { table: DataTable; record: TransformationRecord } {
  const seen = new Set<string>();
  const uniqueRows: Record<string, unknown>[] = [];
  for (const r of table.rows) {
    const k = JSON.stringify(r);
    if (!seen.has(k)) {
      seen.add(k);
      uniqueRows.push({ ...r });
    }
  }
  const removed = table.rows.length - uniqueRows.length;
  const updated = refreshTableMetadata(table, uniqueRows);
  return {
    table: updated,
    record: {
      id: uid('tr'),
      tableId: table.id,
      timestamp: new Date().toISOString(),
      type: 'duplicates',
      column: '*',
      method: 'exact_deduplication',
      parameters: {},
      affectedRows: removed,
      justification: 'Eliminación de filas exactamente duplicadas para evitar sesgo de conteo.',
      resultSummary: `${removed} registros duplicados eliminados.`,
    },
  };
}

export function applyScaling(
  table: DataTable,
  column: string,
  method: 'minmax' | 'zscore' | 'log1p',
  createNewColumn = true
): { table: DataTable; record: TransformationRecord } {
  const colMeta = table.columns.find((c) => c.name === column);
  if (!colMeta) throw new Error('Columna no encontrada.');
  if (colMeta.type === 'temporal' || colMeta.type === 'identifier') {
    throw new Error(
      `No se recomienda aplicar ${method} sobre "${column}" porque es una variable ${colMeta.type === 'temporal' ? 'temporal' : 'identificadora'}. Extrae componentes o duración en días si es fecha.`
    );
  }
  const stats = computeNumericStats(table, colMeta);
  if (!stats) throw new Error(`"${column}" no es numérica.`);

  const dec = table.decimalSeparator || '.';
  const targetCol = createNewColumn ? `${column}_${method}` : column;
  let affected = 0;

  if (method === 'minmax' && stats.max === stats.min) {
    throw new Error(`La variable "${column}" es constante (min = max = ${stats.min}); no puede normalizarse sin división por cero.`);
  }
  if (method === 'zscore' && stats.stdDev === 0) {
    throw new Error(`La variable "${column}" tiene desviación estándar 0; no puede estandarizarse.`);
  }

  const newRows = table.rows.map((r) => {
    const copy = { ...r };
    const v = parseNumberSafe(copy[column], dec);
    if (v === null) {
      copy[targetCol] = null;
      return copy;
    }
    affected++;
    if (method === 'minmax') {
      copy[targetCol] = Number(((v - stats.min) / (stats.max - stats.min)).toFixed(6));
    } else if (method === 'zscore') {
      copy[targetCol] = Number(((v - stats.mean) / stats.stdDev).toFixed(6));
    } else {
      if (v < 0) throw new Error(`log1p requiere valores >= 0 en "${column}" (mínimo observado: ${stats.min}).`);
      copy[targetCol] = Number(Math.log1p(v).toFixed(6));
    }
    return copy;
  });

  const headers = table.columns.map((c) => c.name);
  if (!headers.includes(targetCol)) headers.push(targetCol);

  const updated = refreshTableMetadata(table, newRows, headers);
  return {
    table: updated,
    record: {
      id: uid('tr'),
      tableId: table.id,
      timestamp: new Date().toISOString(),
      type: method === 'minmax' ? 'scaling_minmax' : method === 'zscore' ? 'scaling_zscore' : 'log_transform',
      column,
      method,
      parameters: { targetCol, min: stats.min, max: stats.max, mean: stats.mean, stdDev: stats.stdDev },
      affectedRows: affected,
      justification:
        method === 'minmax'
          ? 'Normalización Min-Max [0, 1] explícita.'
          : method === 'zscore'
            ? 'Estandarización Z-score (media 0, desviación 1).'
            : 'Transformación logarítmica ln(1+x) para reducir asimetría positiva.',
      resultSummary: `Columna "${targetCol}" generada sobre ${affected} filas.`,
    },
  };
}

export function applyWinsorization(
  table: DataTable,
  column: string,
  lowerPct = 0.01,
  upperPct = 0.99
): { table: DataTable; record: TransformationRecord } {
  const colMeta = table.columns.find((c) => c.name === column);
  if (colMeta && (colMeta.type === 'temporal' || colMeta.type === 'identifier')) {
    throw new Error(`No debe aplicarse acotamiento de atípicos sobre "${column}" (${colMeta.type}).`);
  }
  const dec = table.decimalSeparator || '.';
  const nums = table.rows
    .map((r) => parseNumberSafe(r[column], dec))
    .filter((n): n is number => n !== null)
    .sort((a, b) => a - b);
  if (nums.length < 5) throw new Error('Insuficientes valores numéricos para Winsorización.');

  const lo = nums[Math.floor((nums.length - 1) * lowerPct)];
  const hi = nums[Math.floor((nums.length - 1) * upperPct)];
  let affected = 0;

  const newRows = table.rows.map((r) => {
    const copy = { ...r };
    const v = parseNumberSafe(copy[column], dec);
    if (v !== null) {
      if (v < lo) {
        copy[column] = lo;
        affected++;
      } else if (v > hi) {
        copy[column] = hi;
        affected++;
      }
    }
    return copy;
  });

  const updated = refreshTableMetadata(table, newRows);
  return {
    table: updated,
    record: {
      id: uid('tr'),
      tableId: table.id,
      timestamp: new Date().toISOString(),
      type: 'outliers',
      column,
      method: 'winsorization',
      parameters: { lowerPct, upperPct, lowerBound: lo, upperBound: hi },
      affectedRows: affected,
      justification: `Acotamiento de valores extremos entre percentiles ${(lowerPct * 100).toFixed(0)}% y ${(upperPct * 100).toFixed(0)}% sin eliminar registros.`,
      resultSummary: `${affected} valores extremos acotados al rango [${lo.toFixed(2)}, ${hi.toFixed(2)}].`,
    },
  };
}

export function applyOneHotEncoding(
  table: DataTable,
  column: string,
  maxCategories = 8
): { table: DataTable; record: TransformationRecord } {
  const counts = new Map<string, number>();
  for (const r of table.rows) {
    const v = r[column];
    if (v !== null && v !== undefined && String(v).trim() !== '') {
      const s = String(v).trim();
      counts.set(s, (counts.get(s) || 0) + 1);
    }
  }
  const topCats = Array.from(counts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, maxCategories)
    .map((e) => e[0]);

  if (topCats.length < 2) throw new Error(`"${column}" tiene menos de 2 categorías para codificar.`);

  const newColNames = topCats.map((cat) => `${column}_${cat.replace(/[^a-zA-Z0-9]+/g, '_')}`);
  const newRows = table.rows.map((r) => {
    const copy = { ...r };
    const val = r[column] !== null && r[column] !== undefined ? String(r[column]).trim() : '';
    topCats.forEach((cat, idx) => {
      copy[newColNames[idx]] = val === cat ? 1 : 0;
    });
    return copy;
  });

  const headers = [...table.columns.map((c) => c.name), ...newColNames.filter((nc) => !table.columns.some((c) => c.name === nc))];
  const updated = refreshTableMetadata(table, newRows, headers);
  return {
    table: updated,
    record: {
      id: uid('tr'),
      tableId: table.id,
      timestamp: new Date().toISOString(),
      type: 'onehot_encode',
      column,
      method: 'one_hot',
      parameters: { categories: topCats },
      affectedRows: table.rows.length,
      justification: `Codificación One-Hot de "${column}" en ${topCats.length} variables binarias.`,
      resultSummary: `Creadas ${newColNames.length} columnas binarias.`,
    },
  };
}

export function applyDerivedFeature(
  table: DataTable,
  newColName: string,
  leftCol: string,
  operator: 'add' | 'sub' | 'mul' | 'div' | 'gt_threshold',
  rightColOrValue: string
): { table: DataTable; record: TransformationRecord } {
  const cleanName = newColName.trim().replace(/\s+/g, '_');
  if (!cleanName) throw new Error('Nombre de nueva variable inválido.');
  const dec = table.decimalSeparator || '.';
  const isRightCol = table.columns.some((c) => c.name === rightColOrValue);
  const constVal = isRightCol ? null : parseNumberSafe(rightColOrValue, dec);
  if (!isRightCol && constVal === null) throw new Error('Operando derecho inválido.');

  let affected = 0;
  const newRows = table.rows.map((r) => {
    const copy = { ...r };
    const a = parseNumberSafe(r[leftCol], dec);
    const b = isRightCol ? parseNumberSafe(r[rightColOrValue], dec) : constVal;
    if (a === null || b === null) {
      copy[cleanName] = null;
      return copy;
    }
    affected++;
    if (operator === 'add') copy[cleanName] = Number((a + b).toFixed(4));
    else if (operator === 'sub') copy[cleanName] = Number((a - b).toFixed(4));
    else if (operator === 'mul') copy[cleanName] = Number((a * b).toFixed(4));
    else if (operator === 'div') copy[cleanName] = b !== 0 ? Number((a / b).toFixed(4)) : null;
    else if (operator === 'gt_threshold') copy[cleanName] = a > b ? 1 : 0;
    return copy;
  });

  const headers = [...table.columns.map((c) => c.name)];
  if (!headers.includes(cleanName)) headers.push(cleanName);
  const updated = refreshTableMetadata(table, newRows, headers);

  return {
    table: updated,
    record: {
      id: uid('tr'),
      tableId: table.id,
      timestamp: new Date().toISOString(),
      type: 'derived_feature',
      column: cleanName,
      method: operator,
      parameters: { leftCol, operator, rightColOrValue },
      affectedRows: affected,
      justification: `Ingeniería de características: "${cleanName}" = ${leftCol} ${operator} ${rightColOrValue}.`,
      resultSummary: `Variable derivada "${cleanName}" calculada en ${affected} registros.`,
    },
  };
}

export function applyDateExtraction(
  table: DataTable,
  dateColumn: string
): { table: DataTable; record: TransformationRecord } {
  const yearCol = `${dateColumn}_anio`;
  const monthCol = `${dateColumn}_mes`;
  const dowCol = `${dateColumn}_dia_semana`;
  let affected = 0;

  const newRows = table.rows.map((r) => {
    const copy = { ...r };
    const d = r[dateColumn] ? new Date(String(r[dateColumn])) : null;
    if (d && !isNaN(d.getTime())) {
      affected++;
      copy[yearCol] = d.getUTCFullYear();
      copy[monthCol] = d.getUTCMonth() + 1;
      copy[dowCol] = d.getUTCDay();
    } else {
      copy[yearCol] = null;
      copy[monthCol] = null;
      copy[dowCol] = null;
    }
    return copy;
  });

  const headers = [...table.columns.map((c) => c.name)];
  for (const c of [yearCol, monthCol, dowCol]) {
    if (!headers.includes(c)) headers.push(c);
  }
  const updated = refreshTableMetadata(table, newRows, headers);
  return {
    table: updated,
    record: {
      id: uid('tr'),
      tableId: table.id,
      timestamp: new Date().toISOString(),
      type: 'date_extract',
      column: dateColumn,
      method: 'year_month_dow',
      parameters: { created: [yearCol, monthCol, dowCol] },
      affectedRows: affected,
      justification: `Extracción de componentes temporales desde "${dateColumn}".`,
      resultSummary: `Columnas ${yearCol}, ${monthCol}, ${dowCol} agregadas.`,
    },
  };
}

export function dropColumnsFromTable(
  table: DataTable,
  columnsToDrop: string[]
): { table: DataTable; record: TransformationRecord } {
  const dropSet = new Set(columnsToDrop);
  const remainingHeaders = table.columns.map((c) => c.name).filter((h) => !dropSet.has(h));
  if (remainingHeaders.length === 0) throw new Error('No puedes eliminar todas las columnas de la tabla.');

  const newRows = table.rows.map((r) => {
    const out: Record<string, unknown> = {};
    for (const h of remainingHeaders) out[h] = r[h];
    return out;
  });

  const updated = refreshTableMetadata(table, newRows, remainingHeaders);
  return {
    table: updated,
    record: {
      id: uid('tr'),
      tableId: table.id,
      timestamp: new Date().toISOString(),
      type: 'drop_column',
      column: columnsToDrop.join(', '),
      method: 'drop',
      parameters: { columnsToDrop },
      affectedRows: table.rows.length,
      justification: `Eliminación autorizada de columnas (${columnsToDrop.join(', ')}).`,
      resultSummary: `${columnsToDrop.length} columna(s) eliminada(s).`,
    },
  };
}

export function anonymizeColumn(
  table: DataTable,
  column: string
): { table: DataTable; record: TransformationRecord } {
  const map = new Map<string, string>();
  let seq = 1;
  const newRows = table.rows.map((r) => {
    const copy = { ...r };
    const v = r[column];
    if (v !== null && v !== undefined && String(v).trim() !== '') {
      const s = String(v);
      let alias = map.get(s);
      if (!alias) {
        alias = `ANON-${String(seq++).padStart(5, '0')}`;
        map.set(s, alias);
      }
      copy[column] = alias;
    }
    return copy;
  });

  const updated = refreshTableMetadata(table, newRows);
  updated.columns = updated.columns.map((c) =>
    c.name === column ? { ...c, isAnonymized: true, isSensitive: true } : c
  );

  return {
    table: updated,
    record: {
      id: uid('tr'),
      tableId: table.id,
      timestamp: new Date().toISOString(),
      type: 'anonymize',
      column,
      method: 'pseudonymization',
      parameters: { uniqueMapped: map.size },
      affectedRows: table.rows.length,
      justification: `Anonimización / seudonimización local de la variable sensible "${column}".`,
      resultSummary: `${map.size} valores distintos seudonimizados.`,
    },
  };
}

export function applyDateDurationFeature(
  table: DataTable,
  startDateCol: string,
  endDateCol: string,
  newColName = 'duracion_dias'
): { table: DataTable; record: TransformationRecord } {
  const cleanName = newColName.trim().replace(/\s+/g, '_') || 'duracion_dias';
  let affected = 0;
  let invalidOrder = 0;

  const newRows = table.rows.map((r) => {
    const copy = { ...r };
    const ds = r[startDateCol] ? new Date(String(r[startDateCol])).getTime() : NaN;
    const de = r[endDateCol] ? new Date(String(r[endDateCol])).getTime() : NaN;
    if (!isNaN(ds) && !isNaN(de)) {
      const days = Math.round((de - ds) / (1000 * 60 * 60 * 24));
      if (days < 0) invalidOrder++;
      copy[cleanName] = days;
      affected++;
    } else {
      copy[cleanName] = null;
    }
    return copy;
  });

  const headers = [...table.columns.map((c) => c.name)];
  if (!headers.includes(cleanName)) headers.push(cleanName);
  const updated = refreshTableMetadata(table, newRows, headers, `Cálculo de duración "${cleanName}"`);
  return {
    table: updated,
    record: {
      id: uid('tr'),
      tableId: table.id,
      timestamp: new Date().toISOString(),
      type: 'date_extract',
      column: cleanName,
      method: 'date_diff_days',
      parameters: { startDateCol, endDateCol, invalidOrder },
      affectedRows: affected,
      justification: `Cálculo de duración en días entre "${startDateCol}" y "${endDateCol}" para modelado cuantitativo.`,
      resultSummary: `Variable "${cleanName}" generada en ${affected} filas${invalidOrder > 0 ? ` (${invalidOrder} casos con fin < inicio)` : ''}.`,
    },
  };
}

export function updateColumnType(
  table: DataTable,
  column: string,
  newType: VariableType
): DataTable {
  const isFactor =
    newType === 'categorical_nominal' ||
    newType === 'categorical_ordinal' ||
    newType === 'binary';
  const next: DataTable = {
    ...table,
    columns: table.columns.map((c) =>
      c.name === column ? { ...c, type: newType, isFactor } : c
    ),
    version: table.version + 1,
    updatedAt: new Date().toISOString(),
  };
  return enrichTableDictionary(next);
}

export function updateColumnMetaFields(
  table: DataTable,
  column: string,
  patch: { type?: VariableType; description?: string; analyticalUtility?: string }
): DataTable {
  const next: DataTable = {
    ...table,
    columns: table.columns.map((c) => {
      if (c.name !== column) return c;
      const nextType = patch.type ?? c.type;
      const isFactor =
        nextType === 'categorical_nominal' ||
        nextType === 'categorical_ordinal' ||
        nextType === 'binary';
      return {
        ...c,
        type: nextType,
        isFactor: patch.type ? isFactor : c.isFactor,
        description: patch.description !== undefined ? patch.description : c.description,
        analyticalUtility: patch.analyticalUtility !== undefined ? patch.analyticalUtility : c.analyticalUtility,
      };
    }),
    version: table.version + 1,
    updatedAt: new Date().toISOString(),
  };
  return enrichTableDictionary(next);
}
