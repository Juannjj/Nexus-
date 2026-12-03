import {
  BusinessContext,
  ColumnMeta,
  DataQualityBreakdown,
  DataQualityFinding,
  DataTable,
  DataTraceability,
  EvidenceClassification,
  EvidenceGateResult,
  EvidenceValidationReport,
  IntervenabilityLevel,
  InterpretationConfidence,
  MlAlgorithmId,
  ModelRun,
  NexusProject,
  VariableBusinessRole,
} from '../types/nexus';

function parseNum(val: unknown, dec: '.' | ',' = '.'): number | null {
  if (val === null || val === undefined) return null;
  if (typeof val === 'number') return Number.isFinite(val) ? val : null;
  const s = String(val).trim();
  if (!s || /^(null|na|n\/a|nan|-)$/i.test(s)) return null;
  let cleaned = s.replace(/[$€£%\s]/g, '');
  cleaned = dec === ',' ? cleaned.replace(/\./g, '').replace(',', '.') : cleaned.replace(/,/g, '');
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}

function isDateTokenCol(colName: string): boolean {
  return /(fecha|date|start|end|inicio|fin|created|updated|birth|nacim|apertura|cierre|ultima|ultimo|timestamp|periodo)/i.test(
    colName
  );
}

export function excelSerialToIsoDate(serial: number): string | null {
  if (!Number.isFinite(serial) || serial < 18000 || serial > 75000) return null;
  // Excel 1900 leap-year bug adjustment: epoch 1899-12-30 UTC
  const utcMs = Date.UTC(1899, 11, 30) + Math.round(serial) * 86400 * 1000;
  const d = new Date(utcMs);
  if (isNaN(d.getTime())) return null;
  const yr = d.getUTCFullYear();
  if (yr < 1950 || yr > 2099) return null;
  return d.toISOString().slice(0, 10);
}

export function isProbableExcelSerialColumn(colName: string, values: unknown[], decimalSep: '.' | ',' = '.'): boolean {
  if (!isDateTokenCol(colName)) return false;
  let numericHits = 0;
  let serialHits = 0;
  for (const v of values.slice(0, 200)) {
    const n = parseNum(v, decimalSep);
    if (n !== null) {
      numericHits++;
      if (Number.isInteger(n) && n >= 25000 && n <= 65000) {
        serialHits++;
      }
    }
  }
  return numericHits >= 3 && serialHits / numericHits >= 0.8;
}

// ============================================================
// 1. Unit of Analysis Detection
// ============================================================

export interface UnitOfAnalysisResult {
  unitOfAnalysis: string;
  entityPlural: string;
  confidence: InterpretationConfidence;
  reason: string;
  domain: 'advertising' | 'financial' | 'retail' | 'gastronomy' | 'health' | 'education' | 'logistics' | 'telecom' | 'general';
}

export function detectUnitOfAnalysis(table: DataTable, business?: Partial<BusinessContext>): UnitOfAnalysisResult {
  const colNames = table.columns.map((c) => c.name.toLowerCase());
  const allText = `${table.name} ${colNames.join(' ')} ${business?.sector || ''} ${business?.description || ''}`.toLowerCase();

  const hasCol = (re: RegExp) => colNames.some((n) => re.test(n));

  // Domain detection first
  const isAds =
    /(campaign|campana|campaña|impression|impres|clicks|clics|roas|ctr|cpa|cpc|cpm|ad_group|pauta|publicit|marketing)/i.test(
      allText
    );
  const isFinancial =
    /(cuenta|credito|prestamo|tarjeta|ahorro|saldo|mora|fintech|cofinfad|billetera|cdt|financ|banc)/i.test(allText);
  const isFood = /(restaur|gastron|plato|menu|mesa|propina|comensal|bebida)/i.test(allText);
  const isHealth = /(paciente|diagnostico|clinica|hospital|cita|medicamento|historia_clinica)/i.test(allText);
  const isEducation = /(estudiante|alumno|curso|matricula|nota|calificacion|asignatura|docente)/i.test(allText);
  const isLogistics = /(envio|guia|ruta|flete|bodega|despacho|entrega|transport|flota)/i.test(allText);
  const isTelecom = /(plan|recarga|gigas|minutos|antena|roaming|telecom|linea_movil)/i.test(allText);
  const isRetail = /(tienda|sucursal|sku|carrito|ecommerce|inventario|retail|factura|ticket)/i.test(allText);

  const domain: UnitOfAnalysisResult['domain'] = isAds
    ? 'advertising'
    : isFinancial
      ? 'financial'
      : isFood
        ? 'gastronomy'
        : isHealth
          ? 'health'
          : isEducation
            ? 'education'
            : isLogistics
              ? 'logistics'
              : isTelecom
                ? 'telecom'
                : isRetail
                  ? 'retail'
                  : 'general';

  // Specific entity detection (order matters: avoid labeling campaigns as customers!)
  if (hasCol(/(campaign_id|id_campana|campana_id|campaign_name|nombre_campana|adset_id|ad_id)/) || (isAds && !hasCol(/(customer_id|id_cliente|cliente_id)/))) {
    return {
      unitOfAnalysis: 'Campaña publicitaria',
      entityPlural: 'campañas publicitarias',
      confidence: hasCol(/(campaign_id|id_campana|campaign_name)/) ? 'high' : 'medium',
      reason: 'Las columnas de identificación y métricas de desempeño (impresiones, clics, gasto, conversiones o ROAS) corresponden a campañas o anuncios.',
      domain: 'advertising',
    };
  }

  if (hasCol(/(transaction_id|id_transaccion|tx_id|order_id|id_pedido|pedido_id|factura_id|invoice_id)/) && !hasCol(/(frecuencia_tx|productos_activos|antiguedad)/)) {
    return {
      unitOfAnalysis: 'Transacción / Pedido',
      entityPlural: 'transacciones',
      confidence: 'high',
      reason: 'Existe identificador propio de transacción u orden como granularidad principal por fila.',
      domain,
    };
  }

  if (hasCol(/(customer_id|id_cliente|cliente_id|client_id|cust_id|user_id|id_usuario|comensal|paciente_id|student_id)/)) {
    return {
      unitOfAnalysis: isHealth ? 'Paciente' : isEducation ? 'Estudiante' : 'Cliente',
      entityPlural: isHealth ? 'pacientes' : isEducation ? 'estudiantes' : 'clientes',
      confidence: 'high',
      reason: `Presencia de identificador de ${isHealth ? 'paciente' : isEducation ? 'estudiante' : 'cliente'} y atributos o métricas consolidadas por persona/entidad.`,
      domain,
    };
  }

  if (hasCol(/(product_id|id_producto|sku|item_id|codigo_producto)/)) {
    return {
      unitOfAnalysis: 'Producto / SKU',
      entityPlural: 'productos',
      confidence: 'high',
      reason: 'Granularidad centrada en identificadores de producto o referencia.',
      domain,
    };
  }

  if (table.provenance?.unitOfAnalysis) {
    return {
      unitOfAnalysis: table.provenance.unitOfAnalysis,
      entityPlural: `${table.provenance.unitOfAnalysis.toLowerCase()}s`,
      confidence: 'medium',
      reason: 'Unidad de análisis heredada de la estructura analítica del proyecto.',
      domain,
    };
  }

  if (table.understanding?.unitOfAnalysis && table.understanding.confirmed) {
    return {
      unitOfAnalysis: table.understanding.unitOfAnalysis,
      entityPlural: `${table.understanding.unitOfAnalysis.toLowerCase()}s`,
      confidence: 'high',
      reason: 'Unidad de análisis confirmada por el usuario.',
      domain,
    };
  }

  return {
    unitOfAnalysis: isFinancial ? 'Cliente / Cuenta financiera' : isFood ? 'Comensal / Pedido' : 'Registro operativo',
    entityPlural: isFinancial ? 'clientes o cuentas' : isFood ? 'comensales o pedidos' : 'registros',
    confidence: 'low',
    reason: 'No se encontró una llave primaria explícita; la unidad se infiere de forma preliminar y requiere confirmación del usuario.',
    domain,
  };
}

// ============================================================
// 2. Semantic Variable Dictionary & Intervenability Classifier
// ============================================================

const FRIENDLY_TOKENS: Record<string, string> = {
  id: 'ID',
  customer: 'Cliente',
  cliente: 'Cliente',
  campaign: 'Campaña',
  campana: 'Campaña',
  start: 'Fecha de inicio',
  end: 'Fecha de fin',
  date: 'Fecha',
  fecha: 'Fecha',
  impressions: 'Impresiones',
  impresiones: 'Impresiones',
  clicks: 'Clics',
  clics: 'Clics',
  conversions: 'Conversiones',
  conversiones: 'Conversiones',
  budget: 'Presupuesto',
  presupuesto: 'Presupuesto',
  spend: 'Gasto / Inversión',
  gasto: 'Gasto',
  revenue: 'Ingresos',
  ingreso: 'Ingreso',
  ingresos: 'Ingresos',
  income: 'Ingreso',
  roas: 'Retorno sobre pauta (ROAS)',
  ctr: 'Tasa de clics (CTR)',
  cpa: 'Costo por adquisición (CPA)',
  cpc: 'Costo por clic (CPC)',
  cpm: 'Costo por mil impresiones (CPM)',
  channel: 'Canal',
  canal: 'Canal',
  type: 'Tipo',
  tipo: 'Tipo',
  edad: 'Edad',
  age: 'Edad',
  gender: 'Género',
  genero: 'Género',
  education: 'Nivel educativo',
  educacion: 'Nivel educativo',
  marital: 'Estado civil',
  city: 'Ciudad',
  ciudad: 'Ciudad',
  segment: 'Segmento',
  segmento: 'Segmento',
  tenure: 'Antigüedad',
  antiguedad: 'Antigüedad',
  churn: 'Abandono / Fuga',
  inactivo: 'Inactividad',
  satisfaction: 'Satisfacción',
  satisfaccion: 'Satisfacción',
  utilization: 'Utilización de cupo',
  utilizacion: 'Utilización',
};

function makeFriendlyName(rawName: string): string {
  const parts = rawName
    .replace(/([a-z])([A-Z])/g, '$1_$2')
    .toLowerCase()
    .split(/[_\s-]+/)
    .filter(Boolean);
  if (parts.length === 1 && FRIENDLY_TOKENS[parts[0]]) return FRIENDLY_TOKENS[parts[0]];
  const mapped = parts.map((p) => FRIENDLY_TOKENS[p] || p.charAt(0).toUpperCase() + p.slice(1));
  return mapped.join(' ');
}

function inferUnitOfMeasure(col: ColumnMeta, unitLabelDomain: string): string {
  const n = col.name.toLowerCase();
  if (col.type === 'identifier') return 'Identificador';
  if (col.type === 'temporal') return 'Fecha (AAAA-MM-DD)';
  if (col.type === 'binary') return 'Binario (0/1 o Sí/No)';
  if (col.type === 'categorical_nominal' || col.type === 'categorical_ordinal') return 'Categoría';
  if (/(^|_)(ctr|tasa|rate|ratio|pct|porcent|share|margen|conversion_rate)($|_)/.test(n)) {
    if (col.max !== undefined && col.max <= 1.05 && col.min !== undefined && col.min >= 0) return 'Proporción (0–1)';
    return 'Porcentaje / Tasa';
  }
  if (/(roas|roi)/.test(n)) return 'Múltiplo (x)';
  if (/(edad|age|anos|años)/.test(n)) return 'Años';
  if (/(meses|months|antiguedad_meses|tenure)/.test(n)) return 'Meses';
  if (/(dias|days|duracion)/.test(n)) return 'Días';
  if (/(satisfaccion|nps|rating|score_1_5)/.test(n)) return 'Puntaje / Escala';
  if (/(budget|presupuesto|spend|gasto|cost|costo|cpa|cpc|cpm|revenue|ingreso|income|monto|amount|precio|price|ticket|saldo|balance|valor|propina)/.test(n)) {
    // Never fabricate COP/USD if not explicit in column name
    if (/cop/.test(n)) return 'Moneda (COP)';
    if (/usd/.test(n)) return 'Moneda (USD)';
    return 'Unidades monetarias';
  }
  if (/(impressions|impresiones|clicks|clics|conversions|conversiones|count|cantidad|qty|frecuencia|freq|visitas|transacciones|productos_activos|tickets)/.test(n)) {
    return 'Conteo / Unidades';
  }
  if (unitLabelDomain && col.type === 'numeric_continuous') return 'Magnitud numérica';
  return col.type === 'numeric_discrete' ? 'Conteo discreto' : 'Escala numérica';
}

export function isNonControllableTrait(colName: string): boolean {
  const n = colName.toLowerCase();
  return /(^|_)(edad|age|genero|gender|sexo|sex|educacion|education|nivel_educativo|estado_civil|marital|nacionalidad|nationality|etnia|raza|estrato|fecha_nacimiento|birth|household_size|dependents|location_country)($|_)/.test(
    n
  );
}

export function detectDerivedFormulaHint(colName: string, allColumns: string[]): string | undefined {
  const n = colName.toLowerCase();
  const colsLower = new Set(allColumns.map((c) => c.toLowerCase()));
  if (n === 'ctr' || n.includes('click_through')) {
    if (colsLower.has('clicks') && colsLower.has('impressions')) return 'Ratio derivado: clicks / impressions';
    if (colsLower.has('clics') && colsLower.has('impresiones')) return 'Ratio derivado: clics / impresiones';
    return 'Métrica derivada (tasa de clics sobre impresiones)';
  }
  if (n === 'cpa' || n.includes('cost_per_acquisition') || n.includes('costo_por_adquisicion')) {
    return 'Ratio derivado: costo o gasto / conversiones';
  }
  if (n === 'cpc' || n.includes('cost_per_click')) {
    return 'Ratio derivado: gasto / clics';
  }
  if (n === 'cpm') {
    return 'Ratio derivado: (gasto / impresiones) × 1000';
  }
  if (n === 'roas' || n === 'roi') {
    return 'Ratio derivado: ingresos atribuibles / inversión';
  }
  if (n.endsWith('_zscore') || n.endsWith('_minmax') || n.endsWith('_log1p')) {
    const base = colName.replace(/(_zscore|_minmax|_log1p)$/i, '');
    return `Transformación matemática de "${base}" (no duplicar con la variable original en modelos)`;
  }
  if (/(conversion_rate|tasa_conversion)/.test(n)) {
    return 'Ratio derivado: conversiones / clics o visitas';
  }
  if (/(ticket_promedio|avg_ticket)/.test(n)) {
    return 'Ratio derivado: monto total / número de transacciones';
  }
  return undefined;
}

export function enrichColumnMeta(
  col: ColumnMeta,
  allColumns: ColumnMeta[],
  unitInfo: UnitOfAnalysisResult,
  business?: Partial<BusinessContext>
): ColumnMeta {
  const n = col.name.toLowerCase();
  const allNames = allColumns.map((c) => c.name);
  const derivedHint = detectDerivedFormulaHint(col.name, allNames);
  const nonControllable = isNonControllableTrait(col.name);

  let businessRole: VariableBusinessRole = 'descriptive';
  if (col.type === 'identifier') businessRole = 'identifier';
  else if (col.type === 'temporal') businessRole = 'temporal_reference';
  else if (col.isSensitive) businessRole = 'sensitive';
  else if (derivedHint) businessRole = 'derived';
  else if (/(churn|abandono|fuga|inactiv|mora|default|conversion_flag|target|label|outcome|aprobado|compra_bin|retencion)/.test(n) || col.type === 'binary') {
    businessRole = 'potential_target';
  } else if (/(revenue|ingresos|monto|venta|sales|conversions|conversiones|roas|cpa|ctr|satisfaccion|ticket|utilidad|margen)/.test(n)) {
    businessRole = 'kpi_indicator';
  } else if (col.type === 'numeric_continuous' || col.type === 'numeric_discrete') {
    businessRole = 'potential_predictor';
  }

  let intervenability: IntervenabilityLevel = 'unknown';
  if (col.type === 'identifier' || col.type === 'temporal' || nonControllable) {
    intervenability = 'non_controllable';
  } else if (
    /(budget|presupuesto|spend|gasto|inversion|channel|canal|campaign_type|tipo_campana|descuento|discount|precio|price|plan|oferta|promocion|segmento_oferta|mensaje)/.test(
      n
    )
  ) {
    intervenability = 'direct';
  } else if (
    /(clicks|clics|impressions|impresiones|conversions|conversiones|revenue|ingresos|uso_digital|indice_digital|productos_activos|frecuencia|satisfaccion|ticket_resolucion|roas|cpa|ctr|antiguedad)/.test(
      n
    )
  ) {
    intervenability = 'indirect';
  } else if (col.type === 'categorical_nominal' || col.type === 'categorical_ordinal') {
    intervenability = /(ciudad|region|pais|zona)/.test(n) ? 'non_controllable' : 'indirect';
  }

  // Compatible models list
  const compatibleModels: string[] = [];
  const restrictions: string[] = [];
  if (col.type === 'identifier') {
    restrictions.push('Excluir de regresiones, árboles y K-Means (identificador único).');
    compatibleModels.push('Apriori (solo como ID de canasta)');
  } else if (col.type === 'temporal') {
    restrictions.push('No escalar ni transformar con log/z-score; usar para partición cronológica, tendencias o derivar duración/antigüedad.');
    compatibleModels.push('EDA Temporal', 'Partición cronológica');
  } else if (col.type === 'text') {
    restrictions.push('Texto libre de alta cardinalidad; no ingresar directamente a modelos tabulares.');
  } else {
    if (col.type === 'numeric_continuous' || col.type === 'numeric_discrete') {
      compatibleModels.push('K-Means', 'Regresión Lineal', 'Predictores (Logística / CART)');
    } else if (col.type === 'binary') {
      compatibleModels.push('Regresión Logística (objetivo/predictor)', 'Árbol CART', 'Apriori (matriz binaria)');
    } else {
      compatibleModels.push('EDA / Cruces', 'Predictores codificados (Múltiple / Logística / CART)');
    }
    if (derivedHint) {
      restrictions.push(`${derivedHint}. Evitar mezclarla simultáneamente con sus variables componentes en el mismo modelo.`);
    }
    if (nonControllable) {
      restrictions.push('Variable descriptiva no controlable: útil para estratificar o explicar contexto, NO usar como palanca operativa directa.');
    }
    if (col.missingPct > 30) {
      restrictions.push(`Alta proporción de nulos (${col.missingPct.toFixed(1)}%); revisar imputación o significado antes de modelar.`);
    }
    if (col.uniqueCount <= 1) {
      restrictions.push('Varianza nula (valor constante): excluir de análisis estadísticos y ML.');
    }
  }

  const friendlyName = col.friendlyName || makeFriendlyName(col.name);
  const unitOfMeasure = col.unitOfMeasure || inferUnitOfMeasure(col, unitInfo.domain);

  let confidence: InterpretationConfidence = 'medium';
  if (col.type === 'identifier' || col.type === 'temporal' || derivedHint || nonControllable) {
    confidence = 'high';
  } else if (FRIENDLY_TOKENS[n] || col.name.split('_').some((tok) => FRIENDLY_TOKENS[tok])) {
    confidence = 'high';
  } else if (col.uniqueCount <= 1 || /^col_?\d+$/i.test(n) || /^var_?\d+$/i.test(n) || n.length <= 3) {
    confidence = 'low';
  }

  const defaultDescription =
    col.description && col.description.trim()
      ? col.description
      : confidence === 'low'
        ? `Requiere validación del usuario: columna "${col.name}" (${col.uniqueCount} valores únicos en ${unitInfo.entityPlural}).`
        : `${friendlyName} observado por ${unitInfo.unitOfAnalysis.toLowerCase()} (${unitOfMeasure.toLowerCase()}).`;

  const defaultUtility =
    col.analyticalUtility && col.analyticalUtility.trim()
      ? col.analyticalUtility
      : restrictions[0] || `Apta para ${compatibleModels.slice(0, 2).join(', ') || 'análisis exploratorio'}${business?.sector ? ` en ${business.sector}` : ''}.`;

  return {
    ...col,
    friendlyName,
    unitOfMeasure,
    businessRole,
    intervenability,
    compatibleModels,
    restrictions,
    interpretationConfidence: col.interpretationConfidence || confidence,
    derivedFormulaHint: derivedHint,
    description: defaultDescription,
    analyticalUtility: defaultUtility,
  };
}

export function enrichTableDictionary(table: DataTable, business?: Partial<BusinessContext>): DataTable {
  const unitInfo = detectUnitOfAnalysis(table, business);
  const columns = table.columns.map((c) => enrichColumnMeta(c, table.columns, unitInfo, business));
  const updated: DataTable = {
    ...table,
    unitOfAnalysis: table.unitOfAnalysis || unitInfo.unitOfAnalysis,
    unitOfAnalysisConfidence: table.unitOfAnalysisConfidence || unitInfo.confidence,
    columns,
  };
  const qualityBreakdown = evaluateDataQuality(updated, business);
  return {
    ...updated,
    qualityScore: qualityBreakdown.overallScore,
    qualityBreakdown,
  };
}

// ============================================================
// 3. Multidimensional Data Quality Evaluation (§6)
// ============================================================

export function evaluateDataQuality(table: DataTable, business?: Partial<BusinessContext>): DataQualityBreakdown {
  const dec = table.decimalSeparator || '.';
  const rows = table.rows;
  const cols = table.columns;
  const nRows = rows.length || 1;
  const findings: DataQualityFinding[] = [];

  // 1. Completeness (0-100)
  const avgMissingPct = cols.length > 0 ? cols.reduce((s, c) => s + c.missingPct, 0) / cols.length : 0;
  const highMissingCols = cols.filter((c) => c.missingPct >= 15);
  for (const c of highMissingCols.slice(0, 4)) {
    findings.push({
      severity: c.missingPct >= 40 ? 'confirmed_error' : 'possible_inconsistency',
      dimension: 'completeness',
      column: c.name,
      count: c.missingCount,
      message: `"${c.name}" tiene ${c.missingPct.toFixed(1)}% de valores faltantes (${c.missingCount} registros).`,
      recommendation: 'Verifica si el vacío significa dato faltante real o "no aplica" (ej. uso de tarjeta en quien no tiene tarjeta) antes de imputar.',
    });
  }
  const completeness = Math.max(0, Math.round(100 - avgMissingPct * 1.4));

  // 2. Uniqueness (0-100)
  const dupPct = rows.length > 0 ? (table.duplicateCount / rows.length) * 100 : 0;
  if (table.duplicateCount > 0) {
    findings.push({
      severity: 'confirmed_error',
      dimension: 'uniqueness',
      count: table.duplicateCount,
      message: `Se detectaron ${table.duplicateCount} filas exactamente duplicadas (${dupPct.toFixed(1)}%).`,
      recommendation: 'Evalúa en Preparación de datos si corresponden a reintentos/duplicados reales para eliminarlos.',
    });
  }
  const idCols = cols.filter((c) => c.type === 'identifier');
  let idDupPenalty = 0;
  for (const idCol of idCols.slice(0, 2)) {
    const nonNull = rows.length - idCol.missingCount;
    if (nonNull > 0 && idCol.uniqueCount < nonNull && /(_id|^id$|campaign_id|customer_id|transaction_id)/i.test(idCol.name)) {
      const repeated = nonNull - idCol.uniqueCount;
      if (repeated > 0 && rows.length > 5 && repeated / nonNull > 0.01) {
        idDupPenalty += Math.min(18, Math.round((repeated / nonNull) * 35));
        findings.push({
          severity: 'review_needed',
          dimension: 'uniqueness',
          column: idCol.name,
          count: repeated,
          message: `El identificador "${idCol.name}" repite valores (${idCol.uniqueCount} únicos en ${nonNull} registros).`,
          recommendation: 'Confirma si cada fila representa un evento múltiple por entidad o si hay registros repetidos.',
        });
      }
    }
  }
  const uniqueness = Math.max(0, Math.round(100 - dupPct * 1.6 - idDupPenalty));

  // 3. Consistency (temporal coherence + funnel coherence + formula coherence)
  let consistencyPenalty = 0;
  // Temporal pairs: start_date vs end_date / fecha_inicio vs fecha_fin
  const temporalCols = cols.filter((c) => c.type === 'temporal');
  const startCol = temporalCols.find((c) => /(start|inicio|apertura|created)/i.test(c.name));
  const endCol = temporalCols.find((c) => /(end|fin|cierre|ultima|ultimo)/i.test(c.name));
  if (startCol && endCol && startCol.name !== endCol.name) {
    let invertedDates = 0;
    for (const r of rows) {
      const ds = r[startCol.name] ? new Date(String(r[startCol.name])).getTime() : NaN;
      const de = r[endCol.name] ? new Date(String(r[endCol.name])).getTime() : NaN;
      if (!isNaN(ds) && !isNaN(de) && de < ds) invertedDates++;
    }
    if (invertedDates > 0) {
      consistencyPenalty += Math.min(30, 8 + Math.round((invertedDates / nRows) * 60));
      findings.push({
        severity: 'confirmed_error',
        dimension: 'consistency',
        column: `${startCol.name} vs ${endCol.name}`,
        count: invertedDates,
        message: `${invertedDates} registro(s) presentan "${endCol.name}" anterior a "${startCol.name}".`,
        recommendation: 'Corrige o filtra fechas invertidas antes de calcular duraciones o cortes temporales.',
      });
    }
  }

  // Funnel consistency: clicks <= impressions, conversions <= clicks
  const colByRegex = (re: RegExp) => cols.find((c) => re.test(c.name.toLowerCase()));
  const impCol = colByRegex(/^(impressions|impresiones)$/);
  const clkCol = colByRegex(/^(clicks|clics)$/);
  const convCol = colByRegex(/^(conversions|conversiones)$/);
  if (impCol && clkCol) {
    let clkGtImp = 0;
    for (const r of rows) {
      const imp = parseNum(r[impCol.name], dec);
      const clk = parseNum(r[clkCol.name], dec);
      if (imp !== null && clk !== null && clk > imp) clkGtImp++;
    }
    if (clkGtImp > 0) {
      consistencyPenalty += Math.min(28, 8 + Math.round((clkGtImp / nRows) * 55));
      findings.push({
        severity: 'confirmed_error',
        dimension: 'consistency',
        column: `${clkCol.name} > ${impCol.name}`,
        count: clkGtImp,
        message: `${clkGtImp} registro(s) tienen más clics (${clkCol.name}) que impresiones (${impCol.name}).`,
        recommendation: 'Inconsistencia de embudo: revisar medición o excluir registros anómalos.',
      });
    }
  }
  if (clkCol && convCol) {
    let convGtClk = 0;
    for (const r of rows) {
      const clk = parseNum(r[clkCol.name], dec);
      const cnv = parseNum(r[convCol.name], dec);
      if (clk !== null && cnv !== null && cnv > clk && clk > 0) convGtClk++;
    }
    if (convGtClk > 0) {
      consistencyPenalty += Math.min(18, 4 + Math.round((convGtClk / nRows) * 35));
      findings.push({
        severity: 'possible_inconsistency',
        dimension: 'consistency',
        column: `${convCol.name} > ${clkCol.name}`,
        count: convGtClk,
        message: `${convGtClk} registro(s) reportan más conversiones que clics (posible atribución view-through o error de carga).`,
        recommendation: 'Verifica si existen conversiones por visualización o errores de registro.',
      });
    }
  }

  // Zero-division / ratio anomalies (e.g. conversions == 0 while CPA > 0, or spend > budget)
  const spendCol = colByRegex(/^(spend|gasto|inversion|costo)$/);
  const budgetCol = colByRegex(/^(budget|presupuesto)$/);
  if (spendCol && budgetCol) {
    let overBudget = 0;
    for (const r of rows) {
      const sp = parseNum(r[spendCol.name], dec);
      const bg = parseNum(r[budgetCol.name], dec);
      if (sp !== null && bg !== null && bg > 0 && sp > bg * 1.05) overBudget++;
    }
    if (overBudget > 0) {
      consistencyPenalty += Math.min(10, Math.round((overBudget / nRows) * 20));
      findings.push({
        severity: 'review_needed',
        dimension: 'consistency',
        column: `${spendCol.name} vs ${budgetCol.name}`,
        count: overBudget,
        message: `${overBudget} campaña(s)/registro(s) superan en >5% su presupuesto asignado.`,
        recommendation: 'Revisar si representa sobre-ejecución operativa real o desajuste de moneda.',
      });
    }
  }

  const consistency = Math.max(0, Math.round(100 - consistencyPenalty));

  // 4. Validity (negative counts/amounts, serialized Excel dates left as numbers, proportion out-of-bounds)
  let validityPenalty = 0;
  for (const c of cols) {
    const n = c.name.toLowerCase();
    if (
      (c.type === 'numeric_continuous' || c.type === 'numeric_discrete') &&
      c.min !== undefined &&
      c.min < 0 &&
      /(impressions|impresiones|clicks|clics|conversions|conversiones|budget|presupuesto|spend|gasto|revenue|ingresos|edad|age|cantidad|qty|productos_activos|frecuencia|roas|ctr|cpa)/i.test(
        n
      )
    ) {
      let negCount = 0;
      for (const r of rows) {
        const v = parseNum(r[c.name], dec);
        if (v !== null && v < 0) negCount++;
      }
      if (negCount > 0) {
        validityPenalty += Math.min(20, 6 + Math.round((negCount / nRows) * 40));
        findings.push({
          severity: 'confirmed_error',
          dimension: 'validity',
          column: c.name,
          count: negCount,
          message: `Valores negativos imposibles (${negCount} casos, mín=${c.min}) en "${c.name}".`,
          recommendation: 'Depura o corrige valores negativos antes de calcular promedios o modelos.',
        });
      }
    }
    if (c.type !== 'temporal' && isDateTokenCol(c.name) && isProbableExcelSerialColumn(c.name, rows.map((r) => r[c.name]), dec)) {
      validityPenalty += 12;
      findings.push({
        severity: 'possible_inconsistency',
        dimension: 'validity',
        column: c.name,
        message: `La columna "${c.name}" contiene números seriales de fecha Excel sin convertir a fecha estándar.`,
        recommendation: 'Convierte a tipo temporal ISO antes de analizar tendencias o duraciones.',
      });
    }
  }
  const validity = Math.max(0, Math.round(100 - validityPenalty));

  // 5. Semantic Coherence & 6. Integrity & 7. Analytical Relevance
  const lowConfCols = cols.filter((c) => c.interpretationConfidence === 'low');
  const constantCols = cols.filter((c) => c.uniqueCount <= 1);
  const unitInfo = detectUnitOfAnalysis(table, business);

  let semanticPenalty = lowConfCols.length * 4;
  if (unitInfo.confidence === 'low') {
    semanticPenalty += 10;
    findings.push({
      severity: 'review_needed',
      dimension: 'semantic_coherence',
      message: `Unidad de análisis inferida de forma preliminar como "${unitInfo.unitOfAnalysis}".`,
      recommendation: 'Confirma qué representa cada fila en Comprensión de Datos para evitar interpretaciones erróneas en segmentos y BI.',
    });
  }
  if (lowConfCols.length > 0) {
    findings.push({
      severity: 'review_needed',
      dimension: 'semantic_coherence',
      column: lowConfCols.map((c) => c.name).slice(0, 3).join(', '),
      message: `${lowConfCols.length} variable(s) tienen nombre ambiguo y requieren validación semántica del usuario.`,
      recommendation: 'Revisa y completa el significado de negocio en el diccionario inteligente.',
    });
  }
  const semanticCoherence = Math.max(20, Math.round(100 - semanticPenalty));

  const idMisclassified = cols.filter((c) => c.type === 'identifier' && /(impres|clic|conver|presup|budget|spend|gasto|revenu|ingreso|venta|roas|cpa|ctr)/i.test(c.name));
  const integrityPenalty = idMisclassified.length * 15 + (table.rowCount < 30 ? 15 : 0);
  if (table.rowCount < 30) {
    findings.push({
      severity: 'review_needed',
      dimension: 'integrity',
      message: `La base actual tiene ${table.rowCount} filas; muestras pequeñas limitan la validez estadística de modelos supervisados.`,
      recommendation: 'Interpreta los resultados como exploratorios.',
    });
  }
  const integrity = Math.max(25, Math.round(100 - integrityPenalty));

  const usablePredictors = cols.filter(
    (c) => c.type !== 'identifier' && c.type !== 'text' && c.type !== 'temporal' && c.uniqueCount > 1 && !c.derivedFormulaHint
  );
  let relevancePenalty = 0;
  if (constantCols.length > 0) {
    relevancePenalty += Math.min(20, constantCols.length * 6);
    findings.push({
      severity: 'review_needed',
      dimension: 'analytical_relevance',
      column: constantCols.map((c) => c.name).join(', '),
      message: `${constantCols.length} columna(s) tiene(n) varianza nula (un solo valor único) y no aportan poder discriminativo.`,
      recommendation: 'Considera excluir columnas constantes en Preparación de datos.',
    });
  }
  if (usablePredictors.length < 2) relevancePenalty += 25;
  const analyticalRelevance = Math.max(20, Math.round(100 - relevancePenalty));

  const overallScore = Math.max(
    0,
    Math.min(
      100,
      Math.round(
        completeness * 0.2 +
          uniqueness * 0.14 +
          consistency * 0.22 +
          validity * 0.16 +
          semanticCoherence * 0.12 +
          integrity * 0.08 +
          analyticalRelevance * 0.08
      )
    )
  );

  const label: DataQualityBreakdown['label'] =
    overallScore >= 90 ? 'Alta' : overallScore >= 75 ? 'Moderada-Alta' : overallScore >= 55 ? 'Moderada' : 'Requiere revisión';

  const methodologyNote =
    'Índice ponderado multidimensional: Consistencia lógica/reglas (22%), Completitud (20%), Validez de dominio y fechas (16%), Unicidad (14%), Coherencia semántica (12%), Integridad estructural (8%) y Relevancia analítica (8%). Un dataset sin nulos puede bajar de 100% si tiene incoherencias de dominio o fechas.';

  return {
    overallScore,
    label,
    methodologyNote,
    dimensions: {
      completeness,
      uniqueness,
      consistency,
      validity,
      semanticCoherence,
      integrity,
      analyticalRelevance,
    },
    findings,
  };
}

// ============================================================
// 4. End-to-End Sample & Row Traceability (§7)
// ============================================================

export interface UnifiedRowTraceability {
  originalFileRows: number;
  importedRows: number;
  sampledApplied: boolean;
  samplingMethod?: string;
  samplingPercentage?: number;
  samplingSeed?: number;
  samplingLimitation?: string;
  removedByTransformations: number;
  postPrepRows: number;
  modelRowsUsed?: number;
  trainRows?: number;
  testRows?: number;
  excludedInModelRows?: number;
  reconciliationSummary: string;
  stages: DataTable['traceability'] extends infer T ? (T extends { stages: infer S } ? S : never) : never;
}

export function buildRowTraceability(
  project: NexusProject,
  table?: DataTable,
  run?: ModelRun
): UnifiedRowTraceability {
  const t = table || project.tables[0];
  if (!t) {
    return {
      originalFileRows: 0,
      importedRows: 0,
      sampledApplied: false,
      removedByTransformations: 0,
      postPrepRows: 0,
      reconciliationSummary: 'Sin base de datos cargada.',
      stages: [],
    };
  }
  const origSnapshotRows = project.tableSnapshots[t.id]?.length;
  const importedRows = t.traceability?.importedRows ?? origSnapshotRows ?? t.rowCount;
  const originalFileRows = t.sampling?.isSampled
    ? t.sampling.populationSize
    : t.traceability?.originalFileRows ?? importedRows;
  const postPrepRows = t.rowCount;
  const removedByTransformations = Math.max(0, importedRows - postPrepRows);

  const modelRowsUsed = run
    ? Number(run.metrics.nObservations ?? run.metrics.totalBaskets ?? ((run.trainSize || 0) + (run.testSize || 0) || postPrepRows))
    : undefined;
  const trainRows = run?.trainSize;
  const testRows = run?.testSize;
  const excludedInModelRows =
    modelRowsUsed !== undefined && modelRowsUsed < postPrepRows ? postPrepRows - modelRowsUsed : 0;

  const parts: string[] = [];
  if (t.sampling?.isSampled) {
    parts.push(
      `Archivo original: ${originalFileRows.toLocaleString('es-CO')} filas → Muestra importada (${t.sampling.percentage}%): ${importedRows.toLocaleString('es-CO')} filas`
    );
  } else {
    parts.push(`Archivo importado: ${originalFileRows.toLocaleString('es-CO')} filas`);
  }
  if (removedByTransformations > 0) {
    parts.push(
      `Tras preparación (-${removedByTransformations.toLocaleString('es-CO')} por limpieza/atípicos/duplicados): ${postPrepRows.toLocaleString('es-CO')} filas`
    );
  } else {
    parts.push(`Base preparada vigente: ${postPrepRows.toLocaleString('es-CO')} filas`);
  }
  if (run && modelRowsUsed !== undefined) {
    const splitNote =
      trainRows && testRows ? ` (${trainRows.toLocaleString('es-CO')} train / ${testRows.toLocaleString('es-CO')} test)` : '';
    const exclNote =
      excludedInModelRows > 0
        ? ` — ${excludedInModelRows.toLocaleString('es-CO')} excluidas por nulos en variables del modelo`
        : '';
    parts.push(`Modelo seleccionado: ${modelRowsUsed.toLocaleString('es-CO')} filas analizadas${splitNote}${exclNote}`);
  }

  return {
    originalFileRows,
    importedRows,
    sampledApplied: Boolean(t.sampling?.isSampled),
    samplingMethod: t.sampling?.method,
    samplingPercentage: t.sampling?.percentage,
    samplingSeed: t.sampling?.seed,
    samplingLimitation: t.sampling?.limitationNote,
    removedByTransformations,
    postPrepRows,
    modelRowsUsed,
    trainRows,
    testRows,
    excludedInModelRows,
    reconciliationSummary: parts.join(' → '),
    stages: t.traceability?.stages || [],
  };
}

// ============================================================
// 5. Correlation Intelligence Classifier (§9)
// ============================================================

export interface CorrelationPairAnalysis {
  a: string;
  b: string;
  r: number;
  category: 'formula_tautology' | 'temporal_colinearity' | 'derived_duplicate' | 'substantive';
  warning?: string;
  businessNote: string;
}

const FORMULA_PAIRS: Array<[RegExp, RegExp, string]> = [
  [/^(cpa|cost_per_acquisition)$/, /^(spend|gasto|inversion|costo|conversions|conversiones)$/, 'Tautología matemática: CPA = gasto / conversiones.'],
  [/^(ctr|click_through_rate)$/, /^(clicks|clics|impressions|impresiones)$/, 'Tautología matemática: CTR = clics / impresiones.'],
  [/^(cpc|cost_per_click)$/, /^(spend|gasto|clicks|clics)$/, 'Tautología matemática: CPC = gasto / clics.'],
  [/^(cpm)$/, /^(spend|gasto|impressions|impresiones)$/, 'Tautología matemática: CPM = (gasto / impresiones) × 1000.'],
  [/^(roas|roi)$/, /^(revenue|ingresos|spend|gasto|inversion)$/, 'Tautología matemática: ROAS = ingresos / inversión.'],
  [/^(ticket_promedio|avg_ticket)$/, /^(monto_total|total_amount|frecuencia_tx|frequency)$/, 'Dependencia aritmética directa con el monto o frecuencia acumulada.'],
];

export function classifyCorrelationPair(a: string, b: string, r: number): CorrelationPairAnalysis {
  const al = a.toLowerCase();
  const bl = b.toLowerCase();

  // Check transformed duplicate
  const stripT = (s: string) => s.replace(/(_zscore|_minmax|_log1p)$/i, '');
  if (stripT(al) === stripT(bl)) {
    return {
      a,
      b,
      r,
      category: 'derived_duplicate',
      warning: 'Transformación redundante de la misma variable base.',
      businessNote: `"${a}" y "${b}" miden exactamente el mismo fenómeno en distinta escala; no aportar nueva relación de negocio.`,
    };
  }

  for (const [re1, re2, msg] of FORMULA_PAIRS) {
    if ((re1.test(al) && re2.test(bl)) || (re2.test(al) && re1.test(bl))) {
      return {
        a,
        b,
        r,
        category: 'formula_tautology',
        warning: msg,
        businessNote: `${msg} Esta correlación refleja una definición contable/fórmula y no un hallazgo causal ni predictor independiente.`,
      };
    }
  }

  if (isDateTokenCol(a) && isDateTokenCol(b)) {
    return {
      a,
      b,
      r,
      category: 'temporal_colinearity',
      warning: 'Colinealidad temporal esperada entre fechas de inicio y fin.',
      businessNote: `"${a}" y "${b}" avanzan juntas en el calendario; conviene convertirlas a duración en días.`,
    };
  }

  const strength = Math.abs(r) >= 0.7 ? 'fuerte' : Math.abs(r) >= 0.4 ? 'moderada' : 'leve';
  return {
    a,
    b,
    r,
    category: 'substantive',
    businessNote: `Asociación lineal/monótona ${strength} (${r >= 0 ? 'directa' : 'inversa'}, r=${r.toFixed(3)}) entre variables sustantivamente distintas. Recuerda: correlación no implica causalidad.`,
  };
}

// ============================================================
// 6. Smart Predictor Screening (Formula & Redundancy Guard)
// ============================================================

export interface PredictorScreeningResult {
  recommended: string[];
  excluded: Array<{ column: string; reason: string }>;
}

export function screenModelPredictors(
  algo: MlAlgorithmId,
  targetCol: string | undefined,
  table: DataTable
): PredictorScreeningResult {
  const excluded: Array<{ column: string; reason: string }> = [];
  const candidates: string[] = [];
  const colNames = new Set(table.columns.map((c) => c.name));

  for (const c of table.columns) {
    if (c.name === targetCol) continue;
    if (c.type === 'identifier') {
      excluded.push({ column: c.name, reason: 'Identificador único (sin valor predictivo generalizable).' });
      continue;
    }
    if (c.type === 'temporal') {
      excluded.push({ column: c.name, reason: 'Fecha pura / serial temporal (usar duración o atributos derivados).' });
      continue;
    }
    if (c.type === 'text') {
      excluded.push({ column: c.name, reason: 'Texto libre de alta cardinalidad.' });
      continue;
    }
    if (c.uniqueCount <= 1) {
      excluded.push({ column: c.name, reason: 'Varianza nula (columna constante).' });
      continue;
    }
    if (c.missingPct >= 45) {
      excluded.push({ column: c.name, reason: `Exceso de valores faltantes (${c.missingPct.toFixed(1)}%).` });
      continue;
    }

    // Avoid pairing raw + transformed duplicate in the same model
    const baseMatch = c.name.match(/^(.+)(_zscore|_minmax|_log1p)$/i);
    if (baseMatch && colNames.has(baseMatch[1])) {
      excluded.push({ column: c.name, reason: `Versión transformada redundante de "${baseMatch[1]}".` });
      continue;
    }

    // Formula-tautology guard relative to targetCol
    if (targetCol) {
      const pair = classifyCorrelationPair(targetCol, c.name, 0);
      if (pair.category === 'formula_tautology') {
        excluded.push({
          column: c.name,
          reason: `Componente matemático directo de "${targetCol}" (${pair.warning}).`,
        });
        continue;
      }
    }

    if (algo === 'kmeans' && c.type !== 'numeric_continuous' && c.type !== 'numeric_discrete') {
      continue;
    }

    candidates.push(c.name);
  }

  return { recommended: candidates, excluded };
}

// ============================================================
// 7. Five-Gate Evidence Validation System (§13)
// ============================================================

export function validateModelEvidence(
  run: ModelRun,
  table: DataTable | undefined,
  business: BusinessContext
): EvidenceValidationReport {
  const unitInfo = table ? detectUnitOfAnalysis(table, business) : {
    unitOfAnalysis: 'Registro',
    entityPlural: 'registros',
    confidence: 'low' as InterpretationConfidence,
    reason: '',
    domain: 'general' as const,
  };
  const colMetaMap = new Map((table?.columns || []).map((c) => [c.name, c]));
  const gates: EvidenceGateResult[] = [];
  const warnings: string[] = [];
  const recommendedNextSteps: string[] = [];
  const controllableLevers: string[] = [];
  const nonControllableFactors: string[] = [];

  if (run.isStale) {
    warnings.push('Este modelo quedó desactualizado tras cambios posteriores en la base de datos.');
  }

  // Classify used variables by intervenability
  const usedCols = new Set<string>();
  const cfgFeatures = (run.config.features as string[]) || [];
  const cfgPreds = (run.config.predictors as string[]) || [];
  const singlePred = run.config.predictorCol ? [String(run.config.predictorCol)] : [];
  [...cfgFeatures, ...cfgPreds, ...singlePred].forEach((c) => usedCols.add(c));
  for (const colName of usedCols) {
    const meta = colMetaMap.get(colName);
    if (isNonControllableTrait(colName) || meta?.intervenability === 'non_controllable') {
      nonControllableFactors.push(colName);
    } else if (meta?.intervenability === 'direct' || meta?.intervenability === 'indirect') {
      controllableLevers.push(colName);
    }
  }

  let classification: EvidenceClassification = 'exploratory';

  // ---------------- LINEAR REGRESSION ----------------
  if (run.algorithm === 'simple_linear' || run.algorithm === 'multiple_linear') {
    const r2Test = Number(run.metrics.r2Test ?? 0);
    const r2Train = Number(run.metrics.r2Train ?? 0);
    const rmseTest = Number(run.metrics.rmseTest ?? 0);
    const baselineRmse = Number(run.details.baselineRmseTest ?? rmseTest);
    const maxVif = Number(run.metrics.maxVif ?? 1);
    const targetCol = String(run.details.targetCol || run.config.targetCol || '');
    const coeffs = (run.details.coefficients as Array<{ term: string; estimate: number; pValue: number }>) || [];
    const sigVars = coeffs.filter((c) => c.term !== '(Intercepto)' && c.pValue < 0.05);

    const beatsBaseline = rmseTest < baselineRmse && r2Test > 0;
    const statLevel: EvidenceGateResult['level'] =
      r2Test >= 0.35 && beatsBaseline ? 'strong' : r2Test >= 0.12 && beatsBaseline ? 'moderate' : r2Test > 0 ? 'weak' : 'failed';

    gates.push({
      gate: 'statistical',
      label: 'Validación estadística',
      passed: r2Test >= 0.12 && beatsBaseline,
      level: statLevel,
      detail:
        r2Test < 0
          ? `R² en prueba negativo (${(r2Test * 100).toFixed(1)}%): el modelo comete MAYOR error (RMSE=${rmseTest.toFixed(2)}) que predecir simplemente el promedio constante (RMSE=${baselineRmse.toFixed(2)}).`
          : r2Test < 0.12
            ? `Capacidad explicativa muy débil (R² prueba = ${(r2Test * 100).toFixed(1)}%). Aunque existan coeficientes con p < 0.05, la señal explicada es marginal.`
            : `Explica ${(r2Test * 100).toFixed(1)}% de la varianza fuera de muestra y supera al predictor promedio base (RMSE ${rmseTest.toFixed(2)} vs ${baselineRmse.toFixed(2)}).`,
    });

    // Check proportion target out-of-bounds
    let propOutOfBounds = false;
    if (/(ctr|tasa|rate|ratio|pct|share|indice)/i.test(targetCol)) {
      const scatter = (run.details.scatterTest as Array<{ predicted: number }>) || [];
      if (scatter.some((p) => p.predicted < 0 || p.predicted > 1.05)) {
        propOutOfBounds = true;
        warnings.push(`La regresión lineal predice valores fuera de [0, 1] para una variable de proporción/tasa ("${targetCol}").`);
      }
    }

    const gap = r2Train - r2Test;
    const methPassed = !run.isStale && gap <= 0.25 && maxVif <= 10 && !propOutOfBounds && (run.testSize || 0) >= 12;
    gates.push({
      gate: 'methodological',
      label: 'Validación metodológica',
      passed: methPassed,
      level: methPassed ? 'strong' : r2Test < 0 || gap > 0.35 ? 'failed' : 'weak',
      detail: propOutOfBounds
        ? 'Uso de regresión lineal sin acotamiento sobre tasa/proporción y/o brecha elevada entre entrenamiento y prueba.'
        : maxVif > 10
          ? `Multicolinealidad elevada (VIF máximo = ${maxVif.toFixed(1)} > 10) que distorsiona coeficientes individuales.`
          : gap > 0.2
            ? `Brecha train-test elevada (${(gap * 100).toFixed(1)} pp) sugiere sobreajuste o cambio de régimen.`
            : 'Supuestos básicos de partición, tamaño muestral y colinealidad bajo control.',
    });

    // Contextual: check formula tautologies
    const formulaTaut = Array.from(usedCols).some((u) => classifyCorrelationPair(targetCol, u, 0).category === 'formula_tautology');
    gates.push({
      gate: 'contextual',
      label: 'Coherencia de negocio',
      passed: !formulaTaut,
      level: formulaTaut ? 'failed' : 'moderate',
      detail: formulaTaut
        ? `Se incluyeron componentes matemáticos directos de "${targetCol}" como predictores (tautología contable).`
        : `Predictores coherentes con la unidad de análisis "${unitInfo.unitOfAnalysis}".`,
    });

    const sigControllable = sigVars.filter((sv) => !isNonControllableTrait(sv.term));
    const sigNonCtrl = sigVars.filter((sv) => isNonControllableTrait(sv.term));
    if (sigNonCtrl.length > 0 && sigControllable.length === 0) {
      warnings.push(`Los únicos factores significativos (${sigNonCtrl.map((x) => x.term).join(', ')}) son atributos demográficos o no controlables; no constituyen palancas operativas directas.`);
    }
    gates.push({
      gate: 'intervention',
      label: 'Capacidad de intervención',
      passed: sigControllable.length > 0 && r2Test >= 0.12,
      level: sigControllable.length > 0 && r2Test >= 0.25 ? 'strong' : sigControllable.length > 0 ? 'moderate' : 'weak',
      detail:
        sigControllable.length > 0
          ? `Factores estadísticamente significativos y gestionables: ${sigControllable.map((c) => c.term).join(', ')}.`
          : 'Sin factores accionables con respaldo predictivo sólido en este modelo.',
    });

    gates.push({
      gate: 'risk',
      label: 'Riesgo de uso',
      passed: r2Test >= 0.1 && !propOutOfBounds,
      level: r2Test < 0 ? 'failed' : r2Test < 0.15 ? 'weak' : 'moderate',
      detail:
        r2Test < 0
          ? 'Riesgo alto: usar este modelo para proyectar o asignar presupuesto empeoraría las decisiones frente al promedio histórico.'
          : 'Correlación lineal no implica causalidad; validar cambios mediante piloto controlado.',
    });

    if (r2Test < 0 || formulaTaut) {
      classification = 'methodologically_questionable';
      recommendedNextSteps.push(
        `Descartar este modelo lineal para decisiones sobre "${targetCol}" mientras R² en prueba sea negativo (${(r2Test * 100).toFixed(1)}%).`,
        'Revisar no linealidad, estacionalidad o falta de predictores explicativos relevantes antes de reintentar.',
        'Evaluar modelos alternativos (ej. segmentación K-Means descriptiva o ingeniería de nuevas variables operativas).'
      );
    } else if (r2Test < 0.12 || sigControllable.length === 0) {
      classification = 'insufficient_evidence';
      recommendedNextSteps.push(
        'Incorporar predictores operativos accionables antes de formular planes comerciales basados en esta regresión.'
      );
    } else if (methPassed && r2Test >= 0.25) {
      classification = 'favorable_pilot';
    } else {
      classification = 'exploratory';
    }
  }

  // ---------------- K-MEANS ----------------
  else if (run.algorithm === 'kmeans') {
    const sil = Number(run.metrics.silhouette ?? 0);
    const stab = Number(run.metrics.stability ?? 0);
    const k = Number(run.metrics.selectedK ?? 0);
    const features = (run.details.features as string[]) || [];
    const clusters = (run.details.clusters as Array<{ cluster: number; size: number; pct: number }>) || [];
    const minPct = clusters.length > 0 ? Math.min(...clusters.map((c) => c.pct)) : 0;

    const allDatesOrIds = features.every((f) => isDateTokenCol(f) || colMetaMap.get(f)?.type === 'identifier');
    const statOk = sil >= 0.2 && stab >= 0.65;

    gates.push({
      gate: 'statistical',
      label: 'Validación estadística',
      passed: statOk,
      level: sil >= 0.4 && stab >= 0.8 ? 'strong' : statOk ? 'moderate' : 'weak',
      detail: `Silueta = ${sil.toFixed(3)} y estabilidad entre semillas = ${(stab * 100).toFixed(1)}% para K=${k}.`,
    });

    gates.push({
      gate: 'methodological',
      label: 'Validación metodológica',
      passed: !run.isStale && !allDatesOrIds && features.length >= 2,
      level: allDatesOrIds ? 'failed' : !run.isStale ? 'strong' : 'weak',
      detail: allDatesOrIds
        ? 'Las variables usadas corresponden únicamente a fechas o identificadores.'
        : `Agrupación sobre ${features.length} variables numéricas escaladas en ${unitInfo.entityPlural}.`,
    });

    const onlyNonCtrl = features.length > 0 && features.every((f) => isNonControllableTrait(f));
    gates.push({
      gate: 'contextual',
      label: 'Coherencia de negocio',
      passed: !allDatesOrIds && !onlyNonCtrl,
      level: onlyNonCtrl ? 'weak' : 'strong',
      detail: onlyNonCtrl
        ? 'Los segmentos solo distinguen rasgos demográficos fijos, no comportamiento económico u operativo.'
        : `Segmentos expresados estrictamente sobre la unidad "${unitInfo.unitOfAnalysis}".`,
    });

    gates.push({
      gate: 'intervention',
      label: 'Capacidad de intervención',
      passed: controllableLevers.length > 0 || (!onlyNonCtrl && statOk),
      level: statOk && !onlyNonCtrl ? 'moderate' : 'weak',
      detail: 'La segmentación es descriptiva: orienta diferenciación de tratamiento o pruebas piloto, sin implicar causalidad.',
    });

    gates.push({
      gate: 'risk',
      label: 'Riesgo de uso',
      passed: minPct >= 2,
      level: minPct < 2 ? 'weak' : 'moderate',
      detail: minPct < 2 ? `Hay un grupo muy pequeño (${minPct}%), posible concentración de casos atípicos.` : 'Tamaños de segmento operables.',
    });

    if (allDatesOrIds) {
      classification = 'methodologically_questionable';
      recommendedNextSteps.push('Reemplazar fechas seriales o IDs por métricas reales de costo, desempeño, frecuencia o uso.');
    } else if (!statOk) {
      classification = 'insufficient_evidence';
      recommendedNextSteps.push(`Separación insuficiente (Silueta=${sil.toFixed(3)}, estabilidad=${(stab * 100).toFixed(1)}%). Ajusta variables o prueba K alternativo.`);
    } else if (sil >= 0.35 && stab >= 0.78 && !onlyNonCtrl) {
      classification = 'favorable_pilot';
    } else {
      classification = 'exploratory';
    }
  }

  // ---------------- LOGISTIC & DECISION TREE ----------------
  else if (run.algorithm === 'logistic' || run.algorithm === 'decision_tree') {
    const balAcc = Number(run.metrics.balancedAccuracy ?? 0.5);
    const auc = Number(run.metrics.rocAuc ?? 0.5);
    const rec = Number(run.metrics.recall ?? 0);
    const prec = Number(run.metrics.precision ?? 0);
    const acc = Number(run.metrics.accuracy ?? 0);
    const cm = (run.details.confusionMatrix as { tp: number; tn: number; fp: number; fn: number }) || { tp: 0, tn: 0, fp: 0, fn: 0 };
    const total = cm.tp + cm.tn + cm.fp + cm.fn || 1;
    const majAcc = Math.max(cm.tp + cm.fn, cm.tn + cm.fp) / total;
    const gap = Number(run.metrics.overfittingGap ?? 0);

    const beatsRandom = balAcc >= 0.58 && auc >= 0.62;
    gates.push({
      gate: 'statistical',
      label: 'Validación estadística',
      passed: beatsRandom,
      level: balAcc >= 0.72 && auc >= 0.75 ? 'strong' : beatsRandom ? 'moderate' : 'weak',
      detail: `Balanced Accuracy = ${(balAcc * 100).toFixed(1)}% (azar=50%), ROC-AUC = ${auc.toFixed(3)}, Recall = ${(rec * 100).toFixed(1)}%, Precision = ${(prec * 100).toFixed(1)}%, Accuracy = ${(acc * 100).toFixed(1)}% vs mayoría = ${(majAcc * 100).toFixed(1)}%.`,
    });

    gates.push({
      gate: 'methodological',
      label: 'Validación metodológica',
      passed: !run.isStale && gap <= 0.18 && total >= 15,
      level: gap > 0.25 ? 'failed' : gap > 0.15 ? 'weak' : 'strong',
      detail: gap > 0.18
        ? `Posible sobreajuste: brecha train-test de ${(gap * 100).toFixed(1)} pp.`
        : 'Partición train/test evaluada sin fuga evidente de métricas.',
    });

    gates.push({
      gate: 'contextual',
      label: 'Coherencia de negocio',
      passed: true,
      level: 'moderate',
      detail: `Clasifica eventos sobre "${unitInfo.unitOfAnalysis}" respecto a "${String(run.details.positiveLabel || 'Positivo')}".`,
    });

    const onlyDemo = usedCols.size > 0 && Array.from(usedCols).every((u) => isNonControllableTrait(u));
    gates.push({
      gate: 'intervention',
      label: 'Capacidad de intervención',
      passed: !onlyDemo && beatsRandom,
      level: onlyDemo ? 'weak' : 'moderate',
      detail: onlyDemo
        ? 'Las variables incluidas son únicamente demográficas/no modificables.'
        : 'Permite priorizar casos con mayor probabilidad esperada mediante acciones piloto controladas.',
    });

    gates.push({
      gate: 'risk',
      label: 'Riesgo de uso',
      passed: rec > 0 && prec > 0,
      level: rec === 0 || prec === 0 ? 'failed' : 'moderate',
      detail: `Balance operativo actual: ${cm.fp} falsas alarmas (FP) y ${cm.fn} eventos omitidos (FN).`,
    });

    if (rec === 0 || gap > 0.3) {
      classification = 'methodologically_questionable';
      recommendedNextSteps.push('Recalibrar umbral o desbalance de clases antes de usar alertas operativas.');
    } else if (!beatsRandom) {
      classification = 'insufficient_evidence';
      recommendedNextSteps.push(`Poder discriminativo cercano al azar (AUC=${auc.toFixed(3)}, Balanced Acc=${(balAcc * 100).toFixed(1)}%).`);
    } else if (balAcc >= 0.7 && auc >= 0.72 && !onlyDemo) {
      classification = 'favorable_pilot';
    } else {
      classification = 'exploratory';
    }
  }

  // ---------------- APRIORI ----------------
  else if (run.algorithm === 'apriori') {
    const rulesCount = Number(run.metrics.rulesCount ?? 0);
    const maxLift = Number(run.metrics.maxLift ?? 0);
    const avgLift = Number(run.metrics.avgLift ?? 0);
    const rules = (run.details.rules as Array<{ count: number; antecedent: string[]; consequent: string[]; isRedundant: boolean }>) || [];
    const nonRed = rules.filter((r) => !r.isRedundant);
    const format = String(run.config.apFormat || run.details.format || 'binary');
    const binCols = (run.config.apBinaryCols as string[]) || [];
    const itemCol = String(run.config.apItemCol || '');

    const allDemographicItems =
      format === 'binary'
        ? binCols.length > 0 && binCols.every((c) => isNonControllableTrait(c))
        : isNonControllableTrait(itemCol);
    const topSupportCount = nonRed[0]?.count ?? rules[0]?.count ?? 0;

    gates.push({
      gate: 'statistical',
      label: 'Validación estadística',
      passed: rulesCount > 0 && maxLift >= 1.15 && topSupportCount >= 5,
      level: rulesCount > 0 && maxLift >= 1.3 && topSupportCount >= 10 ? 'strong' : rulesCount > 0 ? 'moderate' : 'failed',
      detail: `${rulesCount} reglas (${nonRed.length} no redundantes), Lift máximo ${maxLift.toFixed(2)}x, promedio ${avgLift.toFixed(2)}x.`,
    });

    gates.push({
      gate: 'methodological',
      label: 'Validación metodológica',
      passed: !run.isStale && nonRed.length > 0,
      level: nonRed.length > 0 ? 'moderate' : 'failed',
      detail: nonRed.length > 0 ? 'Reglas filtradas por soporte, confianza, lift y redundancia.' : 'Sin reglas únicas no redundantes.',
    });

    gates.push({
      gate: 'contextual',
      label: 'Coherencia de negocio',
      passed: !allDemographicItems,
      level: allDemographicItems ? 'failed' : 'moderate',
      detail: allDemographicItems
        ? 'Las columnas analizadas corresponden a atributos demográficos/fijos, no a productos, servicios o comportamientos combinables comercialmente.'
        : `Co-ocurrencia evaluada sobre "${unitInfo.unitOfAnalysis}".`,
    });

    gates.push({
      gate: 'intervention',
      label: 'Capacidad de intervención',
      passed: !allDemographicItems && nonRed.length > 0 && maxLift >= 1.15,
      level: !allDemographicItems && nonRed.length > 0 ? 'moderate' : 'weak',
      detail: allDemographicItems
        ? 'No aplica para paquetes ni venta cruzada.'
        : 'Mide co-ocurrencia histórica (no causalidad); útil para probar sugerencias o paquetes en piloto.',
    });

    gates.push({
      gate: 'risk',
      label: 'Riesgo de uso',
      passed: topSupportCount >= 5,
      level: topSupportCount < 5 ? 'weak' : 'moderate',
      detail: topSupportCount < 5 ? 'Soporte absoluto muy bajo (< 5 casos); riesgo de sobreinterpretar coincidencias raras.' : 'Volumen de soporte razonable para pruebas piloto.',
    });

    if (allDemographicItems) {
      classification = 'not_pertinent';
      recommendedNextSteps.push('Ejecutar Apriori únicamente sobre columnas de productos, servicios o comportamientos de adopción.');
    } else if (rulesCount === 0 || maxLift < 1.1) {
      classification = 'insufficient_evidence';
      recommendedNextSteps.push('Sin reglas con fuerza superior al azar bajo los umbrales configurados.');
    } else if (nonRed.length > 0 && maxLift >= 1.25 && topSupportCount >= 8) {
      classification = 'favorable_pilot';
    } else {
      classification = 'exploratory';
    }
  }

  const labelMap: Record<EvidenceClassification, string> = {
    favorable_pilot: 'Evidencia favorable para prueba piloto',
    exploratory: 'Evidencia preliminar / exploratoria',
    insufficient_evidence: 'Evidencia estadística insuficiente',
    methodologically_questionable: 'Resultado metodológicamente cuestionable',
    not_pertinent: 'No pertinente para decisiones comerciales',
  };

  const supportsCommercialAction = classification === 'favorable_pilot' || classification === 'exploratory';

  if (recommendedNextSteps.length === 0 && !supportsCommercialAction) {
    recommendedNextSteps.push('Revisar selección de variables, calidad de datos o probar un algoritmo alternativo antes de recomendar acciones comerciales.');
  }

  const failedGates = gates.filter((g) => !g.passed).map((g) => g.label);
  const summary =
    supportsCommercialAction
      ? `${labelMap[classification]}: ${gates.filter((g) => g.passed).length}/5 compuertas aprobadas${failedGates.length > 0 ? ` (observaciones en: ${failedGates.join(', ')})` : ''}.`
      : `${labelMap[classification]}: no respalda estrategias comerciales directas (falla en: ${failedGates.join(', ') || 'capacidad explicativa'}).`;

  return {
    runId: run.id,
    classification,
    classificationLabel: labelMap[classification],
    supportsCommercialAction,
    summary,
    gates,
    warnings,
    recommendedNextSteps,
    controllableLevers,
    nonControllableFactors,
  };
}

export interface ProjectEvidenceSummary {
  reports: EvidenceValidationReport[];
  actionableRuns: ModelRun[];
  rejectedRuns: ModelRun[];
  hasSufficientEvidence: boolean;
  overallVerdict: string;
  methodologicalNextSteps: string[];
}

export function validateProjectEvidence(project: NexusProject): ProjectEvidenceSummary {
  const activeTable = project.tables[0];
  const reports: EvidenceValidationReport[] = [];
  const actionableRuns: ModelRun[] = [];
  const rejectedRuns: ModelRun[] = [];
  const nextStepsSet = new Set<string>();

  for (const run of project.modelRuns) {
    const tbl = project.tables.find((t) => t.id === run.tableId) || activeTable;
    const report = validateModelEvidence(run, tbl, project.business);
    reports.push(report);
    if (report.supportsCommercialAction && !run.isStale) {
      actionableRuns.push(run);
    } else {
      rejectedRuns.push(run);
      report.recommendedNextSteps.forEach((s) => nextStepsSet.add(s));
    }
  }

  const hasSufficientEvidence = actionableRuns.length > 0;
  let overallVerdict = '';
  if (project.modelRuns.length === 0) {
    overallVerdict =
      'Aún no hay modelos estadísticos o de Machine Learning ejecutados. NEXUS no genera estrategias comerciales sin evidencia cuantitativa verificada.';
    nextStepsSet.add('Ejecutar al menos un modelo compatible en el módulo 06 (Machine Learning) según tu objetivo de negocio.');
  } else if (!hasSufficientEvidence) {
    overallVerdict =
      'Los modelos ejecutados actualmente presentan evidencia estadística insuficiente o limitaciones metodológicas; por rigor analítico, no se proponen estrategias comerciales forzadas hasta fortalecer los datos o modelos.';
  } else {
    const favorableCount = reports.filter((r) => r.classification === 'favorable_pilot').length;
    overallVerdict =
      favorableCount > 0
        ? `Evidencia respaldada por ${actionableRuns.length} modelo(s) válido(s) (${favorableCount} apto(s) para piloto controlado).`
        : `Evidencia preliminar en ${actionableRuns.length} modelo(s); las acciones se formulan como hipótesis exploratorias sujetas a validación piloto.`;
  }

  return {
    reports,
    actionableRuns,
    rejectedRuns,
    hasSufficientEvidence,
    overallVerdict,
    methodologicalNextSteps: Array.from(nextStepsSet),
  };
}

// ============================================================
// 8. Preliminary Business Context & Target Suggestions (§3)
// ============================================================

export function derivePreliminaryBusinessContext(
  business: BusinessContext,
  table?: DataTable
): {
  generalObjective: string;
  specificObjectives: string[];
  analyticalHypotheses: string[];
  candidateTargets: string[];
  isConfirmedByUser: boolean;
} {
  const hasUserObjectives = Boolean(business.objectives && business.objectives.some((o) => o.trim().length > 0));
  const unitInfo = table ? detectUnitOfAnalysis(table, business) : null;
  const cols = table?.columns || [];

  const numericCols = cols.filter((c) => (c.type === 'numeric_continuous' || c.type === 'numeric_discrete') && c.uniqueCount > 1);
  const binaryCols = cols.filter((c) => c.type === 'binary' || c.uniqueCount === 2);

  const candidateTargets = [
    ...binaryCols.map((c) => c.name),
    ...numericCols
      .filter((c) => /(revenue|ingresos|conversions|conversiones|roas|cpa|ctr|monto|venta|ticket|saldo|satisfaccion|frecuencia)/i.test(c.name))
      .map((c) => c.name),
  ].slice(0, 5);

  if (hasUserObjectives) {
    return {
      generalObjective:
        business.generalObjective?.trim() ||
        `Analizar los patrones, factores explicativos y perfiles de ${unitInfo?.entityPlural || 'registros'} en ${business.companyName || business.sector} para apoyar decisiones basadas en evidencia.`,
      specificObjectives: business.objectives,
      analyticalHypotheses:
        business.analyticalHypotheses && business.analyticalHypotheses.length > 0
          ? business.analyticalHypotheses
          : [
              unitInfo
                ? `Los indicadores operativos de ${unitInfo.entityPlural} presentan perfiles diferenciables útiles para priorización.`
                : 'Existen relaciones cuantificables entre variables operativas y métricas de resultado.',
            ],
      candidateTargets,
      isConfirmedByUser: business.objectivesStatus !== 'preliminary_suggested' && business.objectivesStatus !== 'data_inferred',
    };
  }

  // Generate preliminary objectives strictly anchored to sector + actual table columns
  const entity = unitInfo?.entityPlural || 'registros';
  const sector = business.sector || 'el negocio';
  const topMetric = candidateTargets[0] || numericCols[0]?.name;
  const secondMetric = candidateTargets[1] || numericCols[1]?.name;

  const specificObjectives: string[] = [];
  if (table) {
    specificObjectives.push(
      `Diagnosticar la calidad multidimensional y distribución estadística de ${table.rowCount.toLocaleString('es-CO')} ${entity} en "${table.name}".`
    );
    if (numericCols.length >= 2) {
      specificObjectives.push(
        `Identificar perfiles o segmentos diferenciados de ${entity} según sus indicadores cuantitativos (${numericCols.slice(0, 3).map((c) => c.name).join(', ')}).`
      );
    }
    if (topMetric) {
      specificObjectives.push(
        `Evaluar qué factores operativos explican o se asocian con variaciones en "${topMetric}"${secondMetric ? ` y "${secondMetric}"` : ''}.`
      );
    }
  } else {
    specificObjectives.push(
      `Caracterizar el comportamiento histórico en ${sector} mediante análisis exploratorio descriptivo.`,
      'Evaluar la viabilidad de segmentación, predicción o asociación una vez cargada la base de datos.'
    );
  }

  return {
    generalObjective: `Establecer una línea base analítica preliminar para ${business.companyName || `proyecto del sector ${sector}`} centrada en ${entity}.`,
    specificObjectives,
    analyticalHypotheses: [
      topMetric
        ? `Hipótesis preliminar: variaciones operativas observables en la base se asocian con diferencias medibles en "${topMetric}".`
        : 'Hipótesis preliminar: existen subgrupos heterogéneos con desempeño diferenciado dentro de la base.',
    ],
    candidateTargets,
    isConfirmedByUser: false,
  };
}
