import {
  BusinessContext,
  BusinessQuestion,
  ColumnMeta,
  DataTable,
  EvidenceValidationReport,
  MlAlgorithmId,
  ModelRun,
  SplitConfig,
} from '../types/nexus';
import {
  detectUnitOfAnalysis,
  isNonControllableTrait,
  screenModelPredictors,
  validateModelEvidence,
} from './analyticalIntelligence';
import { detectDataLeakage } from './prepEngine';

export type BusinessGoalId =
  | 'segment'
  | 'predict_numeric'
  | 'predict_event'
  | 'decision_rules'
  | 'cross_sell';

export interface BusinessGoalSpec {
  id: BusinessGoalId;
  title: string;
  subtitle: string;
  businessOutcome: string;
  algorithms: MlAlgorithmId[];
  whyModelsFit: Record<MlAlgorithmId, string>;
}

export const ALGORITHM_META: Record<
  MlAlgorithmId,
  {
    id: MlAlgorithmId;
    shortTitle: string;
    title: string;
    category: 'No supervisado' | 'Supervisado';
    family: 'clustering' | 'regression' | 'classification' | 'association';
    plainSummary: string;
    objective: string;
    variables: string;
    limitations: string;
    metrics: string;
    useCases: string;
  }
> = {
  kmeans: {
    id: 'kmeans',
    shortTitle: 'K-Means',
    title: 'K-Means Clustering',
    category: 'No supervisado',
    family: 'clustering',
    plainSummary: 'Agrupa automáticamente registros similares en segmentos claros sin necesidad de etiquetas previas.',
    objective: 'Agrupar entidades en K segmentos homogéneos según distancia en variables numéricas.',
    variables: '2 o más variables numéricas continuas escaladas (sin identificadores).',
    limitations: 'Sensible a escalas distintas y valores extremos; asume grupos relativamente compactos.',
    metrics: 'Inercia, Método del Codo, Coeficiente de Silueta, Gap Statistic y Estabilidad.',
    useCases: 'Segmentación de clientes, personalización de ofertas y diseño de portafolio.',
  },
  simple_linear: {
    id: 'simple_linear',
    shortTitle: 'Lineal Simple',
    title: 'Regresión Lineal Simple',
    category: 'Supervisado',
    family: 'regression',
    plainSummary: 'Mide y proyecta cómo cambia un indicador numérico cuando varía un único factor clave.',
    objective: 'Cuantificar la relación lineal entre una variable numérica dependiente y un predictor.',
    variables: '1 variable dependiente numérica + 1 variable independiente numérica.',
    limitations: 'No captura relaciones no lineales ni demuestra causalidad por sí sola.',
    metrics: 'R², MAE, MSE, RMSE, p-valor e intervalo de confianza al 95%.',
    useCases: 'Relación entre frecuencia de uso, antigüedad o inversión y el gasto o ingreso.',
  },
  multiple_linear: {
    id: 'multiple_linear',
    shortTitle: 'Lineal Múltiple',
    title: 'Regresión Lineal Múltiple',
    category: 'Supervisado',
    family: 'regression',
    plainSummary: 'Predice un monto o volumen numérico combinando varios factores simultáneamente y aislando el peso de cada uno.',
    objective: 'Predecir una variable numérica a partir de múltiples predictores controlando multicolinealidad.',
    variables: '1 dependiente numérica + 2 o más predictores numéricos o categóricos.',
    limitations: 'Sensible a colinealidad (VIF > 10), dispersión desigual y valores atípicos extremos.',
    metrics: 'R², R² ajustado, MAE, MSE, RMSE, VIF y p-valores por variable.',
    useCases: 'Proyecciones de ticket promedio, demanda, presupuesto y evaluación de escenarios.',
  },
  logistic: {
    id: 'logistic',
    shortTitle: 'Logística',
    title: 'Regresión Logística',
    category: 'Supervisado',
    family: 'classification',
    plainSummary: 'Calcula la probabilidad (0% a 100%) de que ocurra un evento concreto para priorizar acciones preventivas o comerciales.',
    objective: 'Estimar probabilidad de pertenencia a una clase binaria mediante función sigmoide.',
    variables: '1 objetivo binario (sí/no, evento/no evento) + predictores numéricos o categóricos.',
    limitations: 'Asume relación lineal sobre el log-odds; requiere revisar desbalance entre clases.',
    metrics: 'Accuracy, Precision, Recall, Specificity, F1, Balanced Accuracy, ROC-AUC y Odds Ratios.',
    useCases: 'Riesgo de inactividad, propensión de compra, aprobación o retención.',
  },
  decision_tree: {
    id: 'decision_tree',
    shortTitle: 'Árbol CART',
    title: 'Árboles de Decisión (CART)',
    category: 'Supervisado',
    family: 'classification',
    plainSummary: 'Descubre reglas paso a paso ("Si X > valor y Y = categoría, entonces...") fáciles de auditar y aplicar por el equipo.',
    objective: 'Clasificar observaciones mediante reglas jerárquicas interpretables con pre y post-poda.',
    variables: '1 objetivo binario + predictores numéricos o categóricos.',
    limitations: 'Propenso a sobreajuste si crece sin límite de profundidad ni validación de poda.',
    metrics: 'Accuracy, Precision, Recall, F1, ROC-AUC, Importancia Gini y Reglas extraídas.',
    useCases: 'Reglas de priorización comercial, criterios operativos y retención explicable.',
  },
  apriori: {
    id: 'apriori',
    shortTitle: 'Apriori',
    title: 'Reglas de Asociación (Apriori)',
    category: 'No supervisado',
    family: 'association',
    plainSummary: 'Identifica qué productos, servicios o comportamientos aparecen juntos con frecuencia para diseñar combos y venta cruzada.',
    objective: 'Descubrir ítems o productos que coexisten frecuentemente en canastas transaccionales.',
    variables: 'ID de transacción/canasta + columna de producto/ítem, o columnas binarias (0/1).',
    limitations: 'Mide co-ocurrencia histórica, no causalidad ni predicción individualizada.',
    metrics: 'Soporte, Confianza, Lift, Frecuencia y Convicción.',
    useCases: 'Cross-selling, paquetes promocionales, menús y recomendación en punto de venta.',
  },
};

export const BUSINESS_GOALS: BusinessGoalSpec[] = [
  {
    id: 'segment',
    title: 'Conocer y segmentar a mis clientes',
    subtitle: 'Agrupa perfiles con comportamientos parecidos para personalizar campañas y atención.',
    businessOutcome: 'Perfiles de clientes accionables, tamaños reales de cada grupo y oportunidades diferenciadas.',
    algorithms: ['kmeans'],
    whyModelsFit: {
      kmeans: 'Agrupa automáticamente por similitud numérica (monto, frecuencia, recencia, etc.) sin requerir etiquetas previas.',
      simple_linear: '',
      multiple_linear: '',
      logistic: '',
      decision_tree: '',
      apriori: '',
    },
  },
  {
    id: 'predict_numeric',
    title: 'Predecir ventas, ingresos u otros valores numéricos',
    subtitle: 'Estima cifras futuras o valores esperados y simula escenarios según cambios operativos.',
    businessOutcome: 'Ecuación predictiva interpretable, error esperado en unidades reales y simulador de escenarios.',
    algorithms: ['multiple_linear', 'simple_linear'],
    whyModelsFit: {
      multiple_linear: 'Combina varios factores (precio, frecuencia, canal, segmento) para explicar y proyectar con mayor contexto.',
      simple_linear: 'Ideal cuando quieres aislar el impacto directo de una sola variable clave sobre el resultado.',
      kmeans: '',
      logistic: '',
      decision_tree: '',
      apriori: '',
    },
  },
  {
    id: 'predict_event',
    title: 'Anticipar comportamientos o eventos',
    subtitle: 'Identifica qué clientes o casos tienen mayor probabilidad de compra, abandono, mora o respuesta.',
    businessOutcome: 'Puntajes de riesgo o propensión, balance de aciertos vs alertas falsas y umbrales calibrables.',
    algorithms: ['logistic', 'decision_tree'],
    whyModelsFit: {
      logistic: 'Entrega una probabilidad continua (0% a 100%) y cuantifica cuánto multiplica el riesgo cada variable (Odds Ratio).',
      decision_tree: 'Genera rutas de decisión binarias fáciles de leer sin requerir transformaciones matemáticas complejas.',
      kmeans: '',
      simple_linear: '',
      multiple_linear: '',
      apriori: '',
    },
  },
  {
    id: 'decision_rules',
    title: 'Identificar factores y reglas de decisión',
    subtitle: 'Comprende qué variables pesan más y obtén criterios explícitos para priorizar acciones.',
    businessOutcome: 'Ranking real de importancia de variables y reglas transparentes aplicables en CRM o procesos.',
    algorithms: ['decision_tree', 'multiple_linear', 'logistic'],
    whyModelsFit: {
      decision_tree: 'Extrae reglas explícitas tipo "SI condición A Y condición B → resultado" con cobertura y probabilidad.',
      multiple_linear: 'Mide cuánto cambia una meta numérica por cada unidad adicional de cada factor manteniendo los demás fijos.',
      logistic: 'Identifica qué factores aumentan o reducen estadísticamente la probabilidad de un evento (p-valor y Odds Ratio).',
      kmeans: '',
      simple_linear: '',
      apriori: '',
    },
  },
  {
    id: 'cross_sell',
    title: 'Descubrir asociaciones y oportunidades de venta cruzada',
    subtitle: 'Encuentra combinaciones frecuentes de productos o servicios para armar paquetes y recomendaciones.',
    businessOutcome: 'Reglas "Si lleva A → suele llevar B" ordenadas por fuerza real de asociación (Lift).',
    algorithms: ['apriori'],
    whyModelsFit: {
      apriori: 'Analiza todas las canastas o transacciones y filtra las asociaciones reales por encima del azar.',
      kmeans: '',
      simple_linear: '',
      multiple_linear: '',
      logistic: '',
      decision_tree: '',
    },
  },
];

export function getSectorExample(algo: MlAlgorithmId, sector: string): string {
  const s = sector.toLowerCase();
  const isFinance = s.includes('financ') || s.includes('banca') || s.includes('fintech');
  const isFood = s.includes('gastron') || s.includes('restaur');
  const isRetail = s.includes('retail') || s.includes('comercio') || s.includes('ecommerce');
  const isHealth = s.includes('salud');
  const isTelecom = s.includes('telecom');

  if (algo === 'kmeans') {
    if (isFinance) return 'Ejemplo en tu sector: separar clientes en "Uso frecuente y saldo alto", "Ahorradores digitales de bajo movimiento" y "Clientes en riesgo de inactividad".';
    if (isFood) return 'Ejemplo en tu sector: agrupar comensales según ticket promedio, frecuencia de visita y consumo de bebidas o postres.';
    if (isRetail) return 'Ejemplo en tu sector: segmentar compradores por frecuencia de compra, ticket promedio y diversidad de categorías.';
    return `Ejemplo en ${sector}: identificar de 3 a 5 perfiles de clientes o cuentas con comportamientos numéricos claramente diferenciados.`;
  }
  if (algo === 'simple_linear' || algo === 'multiple_linear') {
    if (isFinance) return 'Ejemplo en tu sector: proyectar el monto mensual transado según antigüedad, número de operaciones y canal digital.';
    if (isFood) return 'Ejemplo en tu sector: estimar la facturación de mesa o pedido según número de comensales, franja horaria y promociones.';
    if (isRetail) return 'Ejemplo en tu sector: estimar el gasto mensual a partir de frecuencia de visitas, descuentos aplicados y antigüedad.';
    return `Ejemplo en ${sector}: estimar cuánto cambia una métrica clave de ingresos o volumen al variar uno o varios indicadores operativos.`;
  }
  if (algo === 'logistic') {
    if (isFinance) return 'Ejemplo en tu sector: calcular la probabilidad de inactividad temporal de una cuenta o de adopción de un segundo producto.';
    if (isFood) return 'Ejemplo en tu sector: estimar la probabilidad de recompra en 30 días o de suscripción a un plan de fidelidad.';
    if (isTelecom) return 'Ejemplo en tu sector: anticipar la probabilidad de cancelación (churn) para priorizar retención proactiva.';
    if (isHealth) return 'Ejemplo en tu sector: estimar probabilidad de inasistencia a cita o necesidad de seguimiento prioritario.';
    return `Ejemplo en ${sector}: priorizar qué registros tienen mayor probabilidad de que ocurra el evento analizado.`;
  }
  if (algo === 'decision_tree') {
    if (isFinance) return 'Ejemplo en tu sector: generar reglas claras como "Si operaciones/mes <= 2 Y antigüedad < 6 meses → Alta prioridad de activación".';
    if (isRetail) return 'Ejemplo en tu sector: definir criterios automáticos para identificar compradores recurrentes vs esporádicos.';
    return `Ejemplo en ${sector}: traducir los datos en un árbol visual de decisiones auditable por gerencia y operación.`;
  }
  // apriori
  if (isFinance) return 'Ejemplo en tu sector: descubrir que quienes usan cuenta de nómina y pagos QR tienen alta afinidad con tarjeta o fondo de ahorro.';
  if (isFood) return 'Ejemplo en tu sector: detectar qué plato fuerte suele acompañarse con cierta bebida o postre para diseñar combos rentables.';
  if (isRetail) return 'Ejemplo en tu sector: identificar productos que se compran en la misma factura para ubicar ofertas y cross-selling.';
  return `Ejemplo en ${sector}: encontrar combinaciones de ítems o servicios que aparecen juntas más veces de lo esperado por azar.`;
}

export function normalizeModelLabelToId(label: string): MlAlgorithmId | null {
  const l = label.toLowerCase();
  if (l.includes('k-means') || l.includes('kmeans') || l.includes('cluster') || l.includes('segment')) return 'kmeans';
  if (l.includes('lineal simple') || l.includes('simple_linear')) return 'simple_linear';
  if (l.includes('lineal múltiple') || l.includes('lineal multiple') || l.includes('multiple_linear')) return 'multiple_linear';
  if (l.includes('logística') || l.includes('logistica') || l.includes('logistic')) return 'logistic';
  if (l.includes('árbol') || l.includes('arbol') || l.includes('cart') || l.includes('decision_tree')) return 'decision_tree';
  if (l.includes('apriori') || l.includes('asociaci')) return 'apriori';
  return null;
}

export function mapQuestionsToGoals(business: BusinessContext): {
  matchedGoals: Array<{ goalId: BusinessGoalId; questions: BusinessQuestion[] }>;
  unmatchedQuestions: BusinessQuestion[];
  suggestedAlgorithmsFromModule2: MlAlgorithmId[];
} {
  const goalMap = new Map<BusinessGoalId, BusinessQuestion[]>();
  const unmatched: BusinessQuestion[] = [];
  const algSet = new Set<MlAlgorithmId>();

  for (const q of business.questions || []) {
    const models = [
      ...(q.suggestedModels || []),
      ...(q.suggestedModel ? [q.suggestedModel] : []),
    ];
    const mappedAlgos = models
      .map(normalizeModelLabelToId)
      .filter((x): x is MlAlgorithmId => x !== null);

    mappedAlgos.forEach((a) => algSet.add(a));

    let matchedGoal: BusinessGoalId | null = null;
    if (mappedAlgos.includes('kmeans')) matchedGoal = 'segment';
    else if (mappedAlgos.includes('apriori')) matchedGoal = 'cross_sell';
    else if (mappedAlgos.includes('multiple_linear') || mappedAlgos.includes('simple_linear')) matchedGoal = 'predict_numeric';
    else if (mappedAlgos.includes('logistic')) matchedGoal = 'predict_event';
    else if (mappedAlgos.includes('decision_tree')) matchedGoal = 'decision_rules';
    else {
      const txt = q.question.toLowerCase();
      if (txt.includes('segment') || txt.includes('perfil') || txt.includes('grupo')) matchedGoal = 'segment';
      else if (txt.includes('combo') || txt.includes('cruzada') || txt.includes('asoci') || txt.includes('junto')) matchedGoal = 'cross_sell';
      else if (txt.includes('regla') || txt.includes('factor') || txt.includes('explic')) matchedGoal = 'decision_rules';
      else if (txt.includes('probabilidad') || txt.includes('riesgo') || txt.includes('abandono') || txt.includes('fuga')) matchedGoal = 'predict_event';
      else if (txt.includes('predecir') || txt.includes('venta') || txt.includes('ingreso') || txt.includes('monto') || txt.includes('ticket')) matchedGoal = 'predict_numeric';
    }

    if (matchedGoal) {
      const list = goalMap.get(matchedGoal) || [];
      list.push(q);
      goalMap.set(matchedGoal, list);
    } else {
      unmatched.push(q);
    }
  }

  return {
    matchedGoals: Array.from(goalMap.entries()).map(([goalId, questions]) => ({ goalId, questions })),
    unmatchedQuestions: unmatched,
    suggestedAlgorithmsFromModule2: Array.from(algSet),
  };
}

export function checkAlgorithmCompatibility(
  algo: MlAlgorithmId,
  table: DataTable
): { compatible: boolean; reason: string; requirementsSummary: string } {
  const numericCols = table.columns.filter(
    (c) => (c.type === 'numeric_continuous' || c.type === 'numeric_discrete') && c.uniqueCount > 1
  );
  const binaryCols = table.columns.filter((c) => c.type === 'binary' || c.uniqueCount === 2);
  const catCols = table.columns.filter((c) => c.type === 'categorical_nominal' || c.type === 'categorical_ordinal');
  const usablePredictors = table.columns.filter(
    (c) => c.type !== 'identifier' && c.type !== 'text' && c.type !== 'temporal' && c.uniqueCount > 1
  );

  if (algo === 'kmeans') {
    if (table.rowCount < 12) {
      return {
        compatible: false,
        reason: `La tabla "${table.name}" tiene ${table.rowCount} filas; K-Means necesita al menos 12 registros.`,
        requirementsSummary: 'Mín. 12 filas y 2 variables numéricas no constantes',
      };
    }
    if (numericCols.length < 2) {
      return {
        compatible: false,
        reason: `Solo hay ${numericCols.length} variable(s) numérica(s) útil(es). Se necesitan al menos 2 variables numéricas continuas o discretas.`,
        requirementsSummary: 'Mín. 2 variables numéricas con variación',
      };
    }
    return {
      compatible: true,
      reason: `Compatible: ${numericCols.length} variables numéricas listas para agrupar ${table.rowCount} registros.`,
      requirementsSummary: `${numericCols.length} variables numéricas disponibles`,
    };
  }

  if (algo === 'simple_linear') {
    if (table.rowCount < 10) {
      return {
        compatible: false,
        reason: `Se requieren al menos 10 registros completos (tienes ${table.rowCount}).`,
        requirementsSummary: 'Mín. 10 filas y 2 variables numéricas',
      };
    }
    if (numericCols.length < 2) {
      return {
        compatible: false,
        reason: `Necesitas al menos 2 variables numéricas (1 objetivo + 1 predictor). Detectadas: ${numericCols.length}.`,
        requirementsSummary: 'Mín. 2 variables numéricas',
      };
    }
    return {
      compatible: true,
      reason: `Compatible: ${numericCols.length} variables numéricas para modelar relación lineal.`,
      requirementsSummary: `${numericCols.length} variables numéricas disponibles`,
    };
  }

  if (algo === 'multiple_linear') {
    if (table.rowCount < 15) {
      return {
        compatible: false,
        reason: `Se requieren al menos 15 registros para estimar múltiples coeficientes (tienes ${table.rowCount}).`,
        requirementsSummary: 'Mín. 15 filas, 1 objetivo numérico y 2 predictores',
      };
    }
    if (numericCols.length < 1 || usablePredictors.length < 3) {
      return {
        compatible: false,
        reason: 'Se requiere 1 variable numérica objetivo y al menos 2 variables predictoras adicionales.',
        requirementsSummary: '1 numérico + >=2 predictores',
      };
    }
    return {
      compatible: true,
      reason: `Compatible: ${numericCols.length} posibles objetivos numéricos y ${usablePredictors.length} variables explicativas.`,
      requirementsSummary: `${numericCols.length} objetivos · ${usablePredictors.length} predictores`,
    };
  }

  if (algo === 'logistic' || algo === 'decision_tree') {
    if (table.rowCount < 20) {
      return {
        compatible: false,
        reason: `Se requieren al menos 20 registros para entrenar y probar el clasificador (tienes ${table.rowCount}).`,
        requirementsSummary: 'Mín. 20 filas y 1 variable binaria objetivo',
      };
    }
    if (binaryCols.length < 1) {
      return {
        compatible: false,
        reason: 'No hay ninguna variable objetivo binaria (2 clases). Puedes binarizar o crear una variable en Preparación de datos.',
        requirementsSummary: 'Requiere 1 variable objetivo binaria (2 valores)',
      };
    }
    if (usablePredictors.length < 2) {
      return {
        compatible: false,
        reason: 'Faltan variables predictoras distintas a la variable objetivo.',
        requirementsSummary: 'Requiere al menos 1 predictor distinto al objetivo',
      };
    }
    return {
      compatible: true,
      reason: `Compatible: ${binaryCols.length} variable(s) binaria(s) objetivo y ${usablePredictors.length - 1} predictores potenciales.`,
      requirementsSummary: `${binaryCols.length} objetivo(s) binario(s)`,
    };
  }

  // apriori
  if (table.rowCount < 5) {
    return {
      compatible: false,
      reason: 'Se requieren al menos 5 registros o transacciones.',
      requirementsSummary: 'Mín. 5 transacciones',
    };
  }
  const hasLong = catCols.length >= 1 && table.columns.length >= 2;
  const hasBinary = binaryCols.length >= 2;
  if (!hasLong && !hasBinary) {
    return {
      compatible: false,
      reason: 'Apriori requiere una columna categórica de producto/ítem + identificador de canasta, o al menos 2 columnas binarias.',
      requirementsSummary: 'Formato largo (ID + ítem) o >=2 columnas binarias',
    };
  }
  return {
    compatible: true,
    reason: hasLong
      ? `Compatible en formato transaccional (${catCols.length} columnas de ítem) ${hasBinary ? `o matriz binaria (${binaryCols.length} ítems)` : ''}.`
      : `Compatible en matriz binaria (${binaryCols.length} ítems binarios).`,
    requirementsSummary: hasLong ? 'Formato transaccional disponible' : 'Matriz binaria disponible',
  };
}

export interface VariableRecommendation {
  targetCol: string;
  positiveLabel: string;
  singlePred: string;
  multiPreds: string[];
  kmFeatures: string[];
  splitMethod: SplitConfig['method'];
  splitDateCol: string;
  apFormat: 'long' | 'binary';
  apGroupCol: string;
  apItemCol: string;
  apBinaryCols: string[];
  reasons: Array<{ field: string; value: string; reason: string }>;
  leakageNotes: string[];
}

function scoreTargetCandidate(col: ColumnMeta, kind: 'numeric' | 'binary', business: BusinessContext): number {
  let score = 0;
  const name = col.name.toLowerCase();
  const qText = `${business.problemStatement} ${(business.questions || []).map((q) => q.question).join(' ')}`.toLowerCase();

  // Bonus if explicitly mentioned in business questions or targetVariable
  if ((business.questions || []).some((q) => q.targetVariable === col.name)) score += 60;
  if (qText.includes(name) || qText.includes(name.replace(/_/g, ' '))) score += 35;

  // Missingness penalty
  score -= col.missingPct * 0.8;

  // Penalize scaled/transformed derivatives as default targets unless explicitly requested
  if (/(_zscore|_minmax|_log1p)$/i.test(name)) score -= 35;

  if (kind === 'numeric') {
    if (col.type === 'numeric_continuous') score += 18;
    const targetKeywords = ['venta', 'ingreso', 'revenue', 'monto', 'ticket', 'gasto', 'total', 'valor', 'precio', 'margen', 'utilidad', 'consumo', 'saldo', 'conversions', 'conversiones', 'roas', 'cpa', 'ctr'];
    if (targetKeywords.some((kw) => name.includes(kw))) score += 25;
    if (name.includes('id') || name.includes('codigo') || name.includes('edad') || name.includes('anio') || isNonControllableTrait(col.name)) score -= 18;
  } else {
    const binKeywords = ['churn', 'abandono', 'fuga', 'inactiv', 'riesgo', 'mora', 'compra', 'recompra', 'conversion', 'aprob', 'evento', 'activo', 'rentable', 'target', 'clase'];
    if (binKeywords.some((kw) => name.includes(kw))) score += 28;
    if (col.type === 'binary') score += 10;
  }
  return score;
}

export function recommendModelConfig(
  algo: MlAlgorithmId,
  table: DataTable,
  business: BusinessContext
): VariableRecommendation {
  const numericCols = table.columns.filter(
    (c) => (c.type === 'numeric_continuous' || c.type === 'numeric_discrete') && c.uniqueCount > 1
  );
  const binaryCols = table.columns.filter((c) => c.type === 'binary' || c.uniqueCount === 2);
  const catCols = table.columns.filter((c) => c.type === 'categorical_nominal' || c.type === 'categorical_ordinal');
  const temporalCols = table.columns.filter((c) => c.type === 'temporal');

  const reasons: Array<{ field: string; value: string; reason: string }> = [];
  const leakageNotes: string[] = [];

  // Default K-Means features: screen out IDs, temporal, constants, and transformed duplicates; prefer behavioral/economic metrics over fixed demographics
  const kmScreening = screenModelPredictors('kmeans', undefined, table);
  const kmAllowedSet = new Set(kmScreening.recommended);
  const sortedKm = numericCols
    .filter((c) => kmAllowedSet.has(c.name))
    .sort((a, b) => {
      const scoreKm = (c: ColumnMeta) =>
        (c.type === 'numeric_continuous' ? 12 : 4) -
        c.missingPct * 0.5 -
        (isNonControllableTrait(c.name) ? 8 : 0) -
        (c.derivedFormulaHint ? 4 : 0);
      return scoreKm(b) - scoreKm(a);
    });
  const kmFeatures = sortedKm.slice(0, Math.min(4, sortedKm.length)).map((c) => c.name);
  if (algo === 'kmeans') {
    kmScreening.excluded.forEach((e) => leakageNotes.push(`${e.column}: ${e.reason}`));
  }

  // Target column recommendation
  let targetCol = '';
  if (algo === 'simple_linear' || algo === 'multiple_linear') {
    const sorted = [...numericCols].sort(
      (a, b) => scoreTargetCandidate(b, 'numeric', business) - scoreTargetCandidate(a, 'numeric', business)
    );
    targetCol = sorted[0]?.name || '';
  } else if (algo === 'logistic' || algo === 'decision_tree') {
    const sorted = [...binaryCols].sort(
      (a, b) => scoreTargetCandidate(b, 'binary', business) - scoreTargetCandidate(a, 'binary', business)
    );
    targetCol = sorted[0]?.name || '';
  }

  // Positive label: detect event-like or minority class on targetCol
  let positiveLabel = '';
  if (targetCol && (algo === 'logistic' || algo === 'decision_tree')) {
    const counts = new Map<string, number>();
    for (const r of table.rows) {
      const v = r[targetCol];
      if (v !== null && v !== undefined && String(v).trim() !== '') {
        const s = String(v).trim();
        counts.set(s, (counts.get(s) || 0) + 1);
      }
    }
    const entries = Array.from(counts.entries()).sort((a, b) => a[1] - b[1]);
    const positiveHint = entries.find(([val]) => {
      const vl = val.toLowerCase();
      return ['1', 'si', 'sí', 'yes', 'true', 'alto', 'riesgo', 'churn', 'inactivo', 'rentable'].some((k) => vl === k || vl.includes(k));
    });
    positiveLabel = positiveHint?.[0] || entries[0]?.[0] || '';
  }

  // Predictors filtering via analyticalIntelligence screening + leakage detection
  const predScreening = screenModelPredictors(algo, targetCol || undefined, table);
  const allowedPredSet = new Set(predScreening.recommended);
  if (algo !== 'kmeans' && algo !== 'apriori') {
    predScreening.excluded.forEach((e) => leakageNotes.push(`${e.column}: ${e.reason}`));
  }

  const rawCandidatePreds = table.columns.filter((c) => allowedPredSet.has(c.name));
  const leakageAlerts = detectDataLeakage(
    table,
    targetCol || undefined,
    rawCandidatePreds.map((c) => c.name)
  );
  const leakyNames = new Set(leakageAlerts.map((l) => l.column));
  if (algo !== 'kmeans' && algo !== 'apriori') {
    leakageAlerts.forEach((l) => leakageNotes.push(`${l.column}: ${l.reason}`));
  }

  const cleanCandidates = rawCandidatePreds.filter((c) => !leakyNames.has(c.name));
  const fallbackCandidates = cleanCandidates.length > 0 ? cleanCandidates : rawCandidatePreds;

  const numericPreds = fallbackCandidates.filter(
    (c) => c.type === 'numeric_continuous' || c.type === 'numeric_discrete'
  );
  const singlePred = numericPreds[0]?.name || fallbackCandidates[0]?.name || '';
  const multiPreds = (algo === 'multiple_linear' || algo === 'logistic' || algo === 'decision_tree')
    ? fallbackCandidates.slice(0, Math.min(6, fallbackCandidates.length)).map((c) => c.name)
    : [];

  // Split recommendation
  const splitDateCol = temporalCols[0]?.name || '';
  let splitMethod: SplitConfig['method'] = 'random';
  if (algo === 'logistic' || algo === 'decision_tree') splitMethod = 'stratified';
  else if (temporalCols.length > 0 && /proyecc|futur|tiempo|mes|trimestr/i.test(business.problemStatement)) {
    splitMethod = 'chronological';
  }

  // Apriori recommendation (avoid demographic traits as market-basket items)
  const idLike = table.columns.filter((c) => c.type === 'identifier' || /id|ticket|factura|orden|pedido|cliente|canasta|transac/i.test(c.name));
  const nonDemoCats = catCols.filter((c) => !isNonControllableTrait(c.name));
  const itemLike =
    nonDemoCats.find((c) => /prod|item|arti|plato|serv|categ|sku|canal|channel|tipo|type|nombre/i.test(c.name)) ||
    nonDemoCats[0] ||
    catCols[0];
  const nonDemoBinary = binaryCols.filter((c) => !isNonControllableTrait(c.name));
  const apFormat: 'long' | 'binary' = itemLike && (idLike[0] || table.columns[0]) ? 'long' : 'binary';
  const apGroupCol = idLike[0]?.name || table.columns.find((c) => c.name !== itemLike?.name)?.name || '';
  const apItemCol = itemLike?.name || '';
  const apBinaryCols = (nonDemoBinary.length >= 2 ? nonDemoBinary : binaryCols).slice(0, 12).map((c) => c.name);
  if (algo === 'apriori' && nonDemoBinary.length < 2 && !nonDemoCats.length) {
    leakageNotes.push(
      'Pertinencia comercial: no se identificaron columnas de productos o servicios combinables; evita interpretar atributos demográficos fijos como paquetes de venta cruzada.'
    );
  }

  // Build plain-language reasons
  if (algo === 'kmeans' && kmFeatures.length > 0) {
    reasons.push({
      field: 'Variables de segmentación',
      value: kmFeatures.join(', '),
      reason: `Son variables numéricas con variación real y sin redundancias de escala ni fechas seriales, ideales para segmentar ${table.rowCount} registros.`,
    });
  } else if (algo === 'apriori') {
    if (apFormat === 'long') {
      reasons.push({
        field: 'Llave de canasta e ítem',
        value: `${apGroupCol} → ${apItemCol}`,
        reason: `"${apGroupCol}" agrupa cada registro o evento en una canasta, y "${apItemCol}" contiene los elementos analizados conjuntamente.`,
      });
    } else {
      reasons.push({
        field: 'Columnas binarias de productos/adopción',
        value: apBinaryCols.slice(0, 5).join(', ') + (apBinaryCols.length > 5 ? '...' : ''),
        reason: 'Cada columna binaria (0/1 o Sí/No) representa la presencia de un producto o servicio en cada fila.',
      });
    }
  } else {
    if (targetCol) {
      reasons.push({
        field: 'Variable objetivo (lo que queremos explicar o predecir)',
        value: targetCol,
        reason: algo.includes('linear')
          ? `Es una variable numérica clave alineada con el análisis cuantitativo en ${business.sector}.`
          : `Es una variable binaria (2 estados) que representa el evento a anticipar; seleccionamos "${positiveLabel}" como evento de interés.`,
      });
    }
    if (algo === 'simple_linear' && singlePred) {
      reasons.push({
        field: 'Factor explicativo (X)',
        value: singlePred,
        reason: 'Es la variable numérica independiente válida sin colinealidad contable directa con el objetivo.',
      });
    } else if (multiPreds.length > 0) {
      reasons.push({
        field: 'Variables explicativas recomendadas',
        value: multiPreds.join(', '),
        reason: 'Se incluyeron variables válidas excluyendo identificadores, fechas puras, versiones transformadas duplicadas y componentes directos de fórmula.',
      });
    }
    reasons.push({
      field: 'Estrategia de validación',
      value:
        splitMethod === 'stratified'
          ? 'División estratificada (70% entrenamiento / 30% prueba)'
          : splitMethod === 'chronological'
            ? `División cronológica por ${splitDateCol} (70% / 30%)`
            : 'División aleatoria reproducible (70% entrenamiento / 30% prueba)',
      reason:
        splitMethod === 'stratified'
          ? 'Mantiene exactamente la misma proporción de casos positivos y negativos en entrenamiento y prueba.'
          : splitMethod === 'chronological'
            ? 'Entrena con el pasado y evalúa sobre registros más recientes, reflejando uso real.'
            : 'Separa un 30% de datos que el modelo nunca ve al entrenar para medir desempeño real sin sesgo.',
    });
  }

  return {
    targetCol,
    positiveLabel,
    singlePred,
    multiPreds,
    kmFeatures,
    splitMethod,
    splitDateCol,
    apFormat,
    apGroupCol,
    apItemCol,
    apBinaryCols,
    reasons,
    leakageNotes,
  };
}

export interface GuidedStepInfo {
  step: 1 | 2 | 3 | 4 | 5;
  label: string;
  whatWeAreDoing: string;
  whyNeeded: string;
  userDecision: string;
  nextStep: string;
}

export function getGuidedStepInfo(step: 1 | 2 | 3 | 4 | 5, algo: MlAlgorithmId, sector: string): GuidedStepInfo {
  const meta = ALGORITHM_META[algo];
  if (step === 1) {
    return {
      step: 1,
      label: 'Comprender el modelo',
      whatWeAreDoing: `Revisamos qué descubre ${meta.title} y cómo responde a tu objetivo en ${sector}.`,
      whyNeeded: 'Elegir un algoritmo sabiendo qué problema resuelve evita interpretar correlaciones o grupos de forma equivocada.',
      userDecision: 'Confirma que este enfoque responde a la pregunta de negocio que quieres resolver.',
      nextStep: 'Seleccionar las variables que alimentarán el modelo.',
    };
  }
  if (step === 2) {
    return {
      step: 2,
      label: 'Seleccionar las variables',
      whatWeAreDoing: 'Definimos qué indicador queremos explicar o segmentar y qué factores entran al análisis.',
      whyNeeded: 'Incluir códigos de cliente o datos que solo existen después del evento infla artificialmente los resultados (Data Leakage).',
      userDecision: 'Acepta las variables recomendadas por el diagnóstico automático o ajusta manualmente las que quieras incluir.',
      nextStep: 'Revisar cómo se validará el modelo (Configuración del análisis).',
    };
  }
  if (step === 3) {
    return {
      step: 3,
      label: 'Configurar el análisis',
      whatWeAreDoing: 'Preparamos el criterio de evaluación sin exigir parámetros técnicos complejos.',
      whyNeeded:
        algo === 'kmeans' || algo === 'apriori'
          ? 'Estandarizar escalas o fijar soporte mínimo evita que una variable grande o un ítem raro distorsione los hallazgos.'
          : 'Separar entrenamiento (70%) y prueba (30%) garantiza que evaluemos el modelo con datos que no memorizó.',
      userDecision: 'Puedes continuar directamente con la configuración recomendada o abrir "Configuración avanzada" si deseas ajustar detalles.',
      nextStep: 'Ejecutar el cálculo estadístico real.',
    };
  }
  if (step === 4) {
    return {
      step: 4,
      label: 'Ejecutar el modelo',
      whatWeAreDoing: `Confirmamos la configuración seleccionada antes de procesar los datos con ${meta.shortTitle}.`,
      whyNeeded: 'Garantiza trazabilidad exacta sobre qué tabla, versión y variables producen los resultados.',
      userDecision: 'Haz clic en "Ejecutar modelo" para calcular métricas, gráficos y patrones reales.',
      nextStep: 'Interpretar los resultados en lenguaje empresarial y técnico.',
    };
  }
  return {
    step: 5,
    label: 'Interpretar los resultados',
    whatWeAreDoing: 'Presentamos los hallazgos en tres niveles: resumen ejecutivo, comprensión visual y detalle estadístico.',
    whyNeeded: 'Permite tomar decisiones de negocio claras sin perder el rigor matemático ni ocultar limitaciones.',
    userDecision: 'Explora los resultados, consulta a Gemini IA si tienes dudas y compara o continúa hacia Evaluación / BI.',
    nextStep: 'Comparar modelos compatibles o avanzar a Inteligencia de Negocios.',
  };
}

export interface MetricCardSpec {
  key: string;
  friendlyName: string;
  technicalName: string;
  valueFormatted: string;
  plainExplanation: string;
  businessInterpretation: string;
  baselineComparison: string;
  limitations: string;
  improvementTip: string;
}

export interface ModelAnalysisReport {
  headline: string;
  executiveConclusions: string[];
  executiveKpis: Array<{ label: string; value: string; hint: string }>;
  metricsCatalog: MetricCardSpec[];
  evidenceValidation?: EvidenceValidationReport;
  fourQuestions: {
    howWell: { summary: string; points: string[] };
    whenBest: { summary: string; points: string[] };
    limitationsAndErrors: { summary: string; points: string[] };
    howToUseAndImprove: { summary: string; points: string[] };
  };
}

function fmtPct(v: unknown): string {
  const n = Number(v);
  return Number.isFinite(n) ? `${(n * 100).toFixed(1)}%` : '-';
}

function fmtNum(v: unknown, decimals = 3): string {
  const n = Number(v);
  if (!Number.isFinite(n)) return '-';
  return n.toLocaleString('es-CO', { maximumFractionDigits: decimals });
}

interface ClusterLike {
  cluster: number;
  autoName?: string;
  autoDescription?: string;
  size: number;
  pct: number;
  withinDispersion?: number;
  centroidOriginal: Record<string, number>;
  centroidScaled: Record<string, number>;
}

export function getSegmentDisplayName(run: ModelRun, clusterIndex: number): string {
  const custom = run.customSegmentNames?.[clusterIndex]?.trim();
  if (custom) return custom;

  const aiPersona = run.aiInterpretation?.segmentPersonas?.find(
    (p) => p.clusterIndex === clusterIndex
  )?.commercialName?.trim();
  if (aiPersona) return aiPersona;

  const clusters = (run.details?.clusters as ClusterLike[]) || [];
  const clusterObj = clusters.find((c) => c.cluster === clusterIndex);
  if (clusterObj?.autoName) return clusterObj.autoName;

  const unitLabel = String(run.config?.unitOfAnalysis || '').toLowerCase();
  const isCampaign = /campa|pauta|anuncio/.test(unitLabel) || /campa|marketing/i.test(run.tableName || '');
  const entityWord = isCampaign ? 'Campañas' : 'Perfiles';

  const features = (run.details?.features as string[]) || [];
  if (clusterObj && features.length > 0) {
    const dimMap: Record<string, number[]> = {};
    for (const f of features) {
      const s = f.toLowerCase();
      const z = clusterObj.centroidScaled?.[f] ?? 0;
      const dim = /mora|riesg|risk|atras|default|reclam|queja|cancel|churn|aband|deuda/.test(s)
        ? 'risk'
        : /ingres|incom|revenue|gast|spend|mont|vent|sale|factur|ticket|sald|valor|valu|compr|propin|budget|presup/.test(s)
          ? 'monetary'
          : /roas|roi|ctr|efici/.test(s)
            ? 'efficiency'
            : /frecu|freq|visit|transac|orden|pedid|uso|product|volum|conver/.test(s)
              ? 'frequency'
              : /antig|tenur|meses|perman|fidel|lealt|recurr/.test(s)
                ? 'loyalty'
                : /digit|app|web|onlin|movil|domicilio/.test(s)
                  ? 'digital'
                  : /satisf|nps|calif|experi/.test(s)
                    ? 'satisfaction'
                    : /edad|\bage\b/.test(s)
                      ? 'age'
                      : 'other';
      dimMap[dim] = [...(dimMap[dim] || []), z];
    }
    const avg = (k: string) => {
      const arr = dimMap[k];
      return arr && arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : null;
    };
    const risk = avg('risk');
    const mon = avg('monetary');
    const eff = avg('efficiency');
    const freq = avg('frequency');
    const loy = avg('loyalty');
    const dig = avg('digital');
    const sat = avg('satisfaction');
    const age = avg('age');
    const maxAbs = Math.max(...features.map((f) => Math.abs(clusterObj.centroidScaled?.[f] ?? 0)), 0);

    if (isCampaign) {
      if (eff !== null && eff >= 0.35 && mon !== null && mon <= -0.1) return 'Campañas de alta eficiencia y bajo costo';
      if (mon !== null && mon >= 0.35 && eff !== null && eff <= -0.2) return 'Campañas de alto gasto y menor retorno';
      if (mon !== null && mon >= 0.35) return 'Campañas de alta inversión y volumen';
      if (eff !== null && eff >= 0.35) return 'Campañas con desempeño eficiente';
      if (mon !== null && mon <= -0.28) return 'Campañas de presupuesto moderado';
    }
    if (risk !== null && risk >= 0.35) return 'Perfil con alerta de riesgo';
    if (mon !== null && mon >= 0.32 && ((freq !== null && freq >= 0.2) || (loy !== null && loy >= 0.25))) {
      return `${entityWord} de alto valor y actividad`;
    }
    if (mon !== null && mon >= 0.32) return `${entityWord} de mayor volumen económico`;
    if (dig !== null && dig >= 0.32) return 'Perfil principalmente digital';
    if (sat !== null && sat <= -0.35) return 'Grupo con experiencia por mejorar';
    if (freq !== null && freq >= 0.32) return `${entityWord} de alta frecuencia/conversión`;
    if (loy !== null && loy >= 0.32) return 'Grupo tradicional consolidado';
    if (age !== null && age <= -0.42) return 'Segmento más joven';
    if (mon !== null && mon <= -0.28) return 'Base masiva de volumen moderado';
    if (maxAbs < 0.25) return 'Perfil estándar equilibrado';
    return `Perfil diferenciado · Grupo ${clusterIndex}`;
  }

  return `Perfil · Grupo ${clusterIndex}`;
}

export function getSegmentDescription(run: ModelRun, clusterIndex: number): string {
  const aiPersona = run.aiInterpretation?.segmentPersonas?.find((p) => p.clusterIndex === clusterIndex);
  if (aiPersona?.description) return aiPersona.description;

  const clusters = (run.details?.clusters as ClusterLike[]) || [];
  const clusterObj = clusters.find((c) => c.cluster === clusterIndex);
  if (clusterObj?.autoDescription) return clusterObj.autoDescription;

  const features = (run.details?.features as string[]) || [];
  if (clusterObj && features.length > 0) {
    const top = features
      .map((f) => ({ f, z: clusterObj.centroidScaled?.[f] ?? 0, orig: clusterObj.centroidOriginal?.[f] ?? 0 }))
      .sort((a, b) => Math.abs(b.z) - Math.abs(a.z))
      .slice(0, 2);
    return `Agrupa ${clusterObj.size} registros (${clusterObj.pct}%) con ${top
      .map((t) => `${t.f.replace(/_/g, ' ')} ${t.z >= 0 ? 'sobre el promedio' : 'bajo el promedio'} (${fmtNum(t.orig, 1)})`)
      .join(' y ')}.`;
  }

  return 'Grupo identificado por similitud en las variables numéricas analizadas.';
}

export function analyzeModelRun(
  run: ModelRun,
  business: BusinessContext,
  table?: DataTable
): ModelAnalysisReport {
  const sector = business.sector || 'tu sector';
  const m = run.metrics;
  const d = run.details;
  const evidence = run.evidenceValidation || validateModelEvidence(run, table, business);
  const unitInfo = table ? detectUnitOfAnalysis(table, business) : null;
  const unitLabel = String(run.config?.unitOfAnalysis || unitInfo?.entityPlural || 'registros');

  if (run.algorithm === 'kmeans') {
    const k = Number(m.selectedK || 0);
    const sil = Number(m.silhouette || 0);
    const stab = Number(m.stability || 0);
    const gap = Number(m.gapStatistic || 0);
    const inertia = Number(m.inertia || 0);
    const clusters = (d.clusters as ClusterLike[]) || [];
    const features = (d.features as string[]) || [];
    const bestSilK = Number(d.bestSilK || k);
    const bestGapK = Number(d.bestGapK || k);
    const largest = [...clusters].sort((a, b) => b.size - a.size)[0];
    const smallest = [...clusters].sort((a, b) => a.size - b.size)[0];

    const largestName = largest ? getSegmentDisplayName(run, largest.cluster) : 'Segmento 1';
    const smallestName = smallest ? getSegmentDisplayName(run, smallest.cluster) : `Segmento ${k}`;

    const diffBullets = clusters.map((c) => {
      const segName = getSegmentDisplayName(run, c.cluster);
      const topTraits = features
        .map((f) => ({ f, z: c.centroidScaled[f] ?? 0, orig: c.centroidOriginal[f] }))
        .sort((a, b) => Math.abs(b.z) - Math.abs(a.z))
        .slice(0, 2)
        .map((t) => `${t.f} (${t.z >= 0 ? 'sobre promedio' : 'bajo promedio'}: ${fmtNum(t.orig, 1)})`)
        .join(' · ');
      return `${segName} (${c.pct}%, n=${c.size}): ${topTraits}`;
    });

    const metricsCatalog: MetricCardSpec[] = [
      {
        key: 'silhouette',
        friendlyName: 'Separación entre segmentos',
        technicalName: 'Coeficiente de Silueta',
        valueFormatted: fmtNum(sil, 3),
        plainExplanation: 'Mide qué tan parecidos son los registros dentro de su propio grupo frente a los del grupo vecino (-1 a +1).',
        businessInterpretation: `Con K=${k} en ${sector}, los perfiles muestran separación ${sil >= 0.45 ? 'clara' : sil >= 0.25 ? 'moderada' : 'con zonas de traslape'} (${fmtNum(sil, 3)}).`,
        baselineComparison: `Máxima silueta observada en el rango evaluado corresponde a K=${bestSilK}; Gap Statistic sugiere K=${bestGapK}.`,
        limitations: 'Favorece grupos compactos y esféricos; valores moderados pueden seguir siendo útiles si los centroides son diferenciables comercialmente.',
        improvementTip: 'Prueba excluir variables redundantes o muy sesgadas (aplica log o Winsorización en Preparación) y compara K vecinos.',
      },
      {
        key: 'stability',
        friendlyName: 'Consistencia de la segmentación',
        technicalName: 'Estabilidad entre reinicios',
        valueFormatted: fmtPct(stab),
        plainExplanation: String(
          d.stabilityMethodology ||
            'Porcentaje de pares de registros que quedan juntos en el mismo segmento al reiniciar el algoritmo desde otro punto de partida (acuerdo por pares de Rand).'
        ),
        businessInterpretation: `Una estabilidad de ${fmtPct(stab)} indica qué tan repetible es esta segmentación al volver a ejecutar con distintas semillas iniciales.`,
        baselineComparison: `Un agrupamiento puramente azaroso tendría acuerdo bajo; cercano a 100% indica partición determinista estable (${d.minInterClusterDist ? `distancia mínima entre centroides: ${fmtNum(d.minInterClusterDist, 2)} σ` : 'centroides diferenciados'}).`,
        limitations: 'Se estima comparando asignaciones por pares frente a reinicios independientes sobre las mismas variables.',
        improvementTip: 'Si la estabilidad es baja, reduce K o elimina variables con valores extremos sin escalar.',
      },
      {
        key: 'inertia',
        friendlyName: 'Compacidad interna',
        technicalName: 'Inercia intra-cluster (WCSS)',
        valueFormatted: fmtNum(inertia, 1),
        plainExplanation: 'Suma de distancias cuadradas desde cada registro hasta el centro de su grupo (menor significa grupos más apretados).',
        businessInterpretation: 'Ayuda a detectar en la curva del Codo en qué punto agregar otro segmento ya aporta poca mejora.',
        baselineComparison: 'Siempre disminuye cuando aumenta K; debe interpretarse observando el quiebre de la curva, no de forma aislada.',
        limitations: 'Depende del número de variables y de la escala utilizada.',
        improvementTip: 'Evalúa si agregar 1 segmento más reduce significativamente la dispersión y justifica operación comercial.',
      },
      {
        key: 'gapStatistic',
        friendlyName: 'Estructura real frente al azar',
        technicalName: 'Gap Statistic',
        valueFormatted: fmtNum(gap, 3),
        plainExplanation: 'Compara la compacidad de tus grupos contra datos distribuidos uniformemente al azar.',
        businessInterpretation: `Gap positivo confirma que los datos tienen estructura agrupable (máximo observado en K=${bestGapK}).`,
        baselineComparison: 'Referencia cero = distribución uniforme sin grupos reales.',
        limitations: 'Sensible al rango de valores extremos de las variables.',
        improvementTip: 'Contrasta la recomendación del Gap con el número de segmentos que tu equipo comercial puede operar.',
      },
    ];

    return {
      headline:
        evidence.classification === 'methodologically_questionable'
          ? `Advertencia metodológica en K-Means (${k} grupos): ${evidence.summary}`
          : `Se identificaron ${k} grupos diferenciados de ${unitLabel} sobre ${m.nObservations} registros usando ${features.length} variables.`,
      executiveConclusions: [
        `El grupo más grande es "${largestName}" con ${largest?.pct ?? 0}% de la base (${largest?.size ?? 0} ${unitLabel}), mientras el más específico es "${smallestName}" (${smallest?.pct ?? 0}%).`,
        `La separación promedio entre grupos (Silueta) es ${fmtNum(sil, 3)} y su consistencia entre reinicios es ${fmtPct(stab)}.`,
        `Veredicto de evidencia analítica: ${evidence.classificationLabel}. Estadísticamente, la mayor separación se observó en K=${bestSilK} (Silueta) y K=${bestGapK} (Gap Statistic).`,
      ],
      executiveKpis: [
        { label: 'Segmentos definidos (K)', value: String(k), hint: `Silueta sugiere K=${bestSilK}` },
        { label: 'Separación entre grupos', value: fmtNum(sil, 3), hint: 'Silueta (-1 a +1)' },
        { label: 'Consistencia (Estabilidad)', value: fmtPct(stab), hint: 'Acuerdo entre corridas' },
        { label: 'Registros segmentados', value: String(m.nObservations), hint: `${features.length} variables` },
      ],
      metricsCatalog,
      evidenceValidation: evidence,
      fourQuestions: {
        howWell: {
          summary: `La segmentación en ${k} grupos de ${unitLabel} logra una consistencia de ${fmtPct(stab)} y una Silueta de ${fmtNum(sil, 3)} respecto a los otros valores de K evaluados.`,
          points: [
            `Silueta actual: ${fmtNum(sil, 3)} (mejor valor del rango en K=${bestSilK}).`,
            `Consistencia entre corridas independientes: ${fmtPct(stab)}.`,
            `Gap Statistic frente a distribución uniforme aleatoria: ${fmtNum(gap, 3)}.`,
          ],
        },
        whenBest: {
          summary: 'Funciona mejor cuando las acciones diferenciadas aprovechan los rasgos distintivos reales de cada grupo:',
          points: diffBullets,
        },
        limitationsAndErrors: {
          summary: 'K-Means asigna cada registro a un único grupo y describe similitud numérica, nunca causalidad.',
          points: [
            smallest && smallest.pct < 8 ? `"${smallestName}" concentra solo ${smallest.pct}% de los casos; verifica si representa outliers extremos.` : 'Revisa en la proyección PCA 2D si hay registros en la frontera entre dos grupos.',
            ...evidence.warnings,
            run.isStale ? 'Advertencia: la tabla de origen fue modificada después de esta corrida; conviene re-ejecutar.' : 'Vigente con la versión actual de la tabla.',
          ],
        },
        howToUseAndImprove: {
          summary: 'Personaliza el nombre de cada segmento, guárdalos en tu tabla y diseña pilotos diferenciados por perfil.',
          points: [
            'Asigna nombres propios a cada grupo y usa "Guardar clusters en tabla" para reutilizarlos en otros modelos.',
            ...(evidence.recommendedNextSteps.length > 0 ? evidence.recommendedNextSteps : []),
            `Si notas traslape (Silueta = ${fmtNum(sil, 3)}), prueba transformar variables muy sesgadas en Preparación de datos o probar K=${bestSilK}.`,
          ],
        },
      },
    };
  }

  if (run.algorithm === 'simple_linear' || run.algorithm === 'multiple_linear') {
    const r2Test = Number(m.r2Test ?? 0);
    const r2Train = Number(m.r2Train ?? 0);
    const rmse = Number(m.rmseTest ?? 0);
    const mae = Number(m.maeTest ?? 0);
    const gap = r2Train - r2Test;
    const targetCol = String(d.targetCol || 'Objetivo');
    const baselineRmse =
      typeof d.baselineRmseTest === 'number'
        ? d.baselineRmseTest
        : r2Test < 0.999
          ? rmse / Math.sqrt(Math.max(1e-6, 1 - r2Test))
          : rmse;
    const rmseReductionPct = baselineRmse > 0 ? ((baselineRmse - rmse) / baselineRmse) * 100 : 0;
    const isNegativeR2 = r2Test < 0;
    const isWeakR2 = r2Test >= 0 && r2Test < 0.12;
    const coeffs = (d.coefficients as Array<{ term: string; estimate: number; pValue: number }>) || [];
    const sigVars = coeffs.filter((c) => c.term !== '(Intercepto)' && c.pValue < 0.05);
    const sigNonCtrl = sigVars.filter((c) => isNonControllableTrait(c.term));
    const sigCtrl = sigVars.filter((c) => !isNonControllableTrait(c.term));
    const vif = (d.vif as Array<{ feature: string; vif: number }>) || [];
    const highVif = vif.filter((v) => v.vif > 10);

    const metricsCatalog: MetricCardSpec[] = [
      {
        key: 'r2Test',
        friendlyName: 'Variación explicada en datos nuevos',
        technicalName: 'R² (Prueba)',
        valueFormatted: fmtPct(r2Test),
        plainExplanation: `Proporción de los cambios reales en "${targetCol}" que el modelo logra explicar en registros no vistos al entrenar.`,
        businessInterpretation: isNegativeR2
          ? `ATENCIÓN: R² negativo (${fmtPct(r2Test)}) significa que el modelo comete MAYOR error en prueba que predecir siempre el promedio histórico. NO debe usarse para proyecciones ni decisiones en ${sector}.`
          : isWeakR2
            ? `Capacidad explicativa baja (${fmtPct(r2Test)}) para "${targetCol}"; los predictores actuales capturan solo una fracción marginal de la variación.`
            : `En ${sector}, el modelo explica ${fmtPct(r2Test)} de la variabilidad de ${targetCol}; el restante ${fmtPct(1 - r2Test)} responde a factores no medidos o variación aleatoria.`,
        baselineComparison: isNegativeR2
          ? `Un predictor base que siempre estima el promedio tiene R² = 0%. Tu modelo queda ${Math.abs(r2Test * 100).toFixed(1)} puntos porcentuales POR DEBAJO del referente base.`
          : `Un predictor base que siempre estima el promedio tiene R² = 0%. Tu modelo supera ese referente en ${(r2Test * 100).toFixed(1)} puntos porcentuales.`,
        limitations: 'Un R² alto no prueba causalidad, y valores negativos/cercanos a cero invalidan el uso predictivo del modelo.',
        improvementTip: isNegativeR2
          ? 'Descarta este conjunto de predictores o revisa relaciones no lineales, datos faltantes, atípicos o variables operativas faltantes.'
          : 'Agrega predictores relevantes o revisa relaciones no lineales en EDA.',
      },
      {
        key: 'rmseTest',
        friendlyName: 'Error típico de predicción',
        technicalName: 'RMSE (Prueba)',
        valueFormatted: fmtNum(rmse, 2),
        plainExplanation: `Desviación típica entre la predicción y el valor real de "${targetCol}" en sus mismas unidades (penaliza errores grandes).`,
        businessInterpretation: isNegativeR2
          ? `El error típico (±${fmtNum(rmse, 2)}) supera al error del promedio histórico (±${fmtNum(baselineRmse, 2)}); el modelo añade ruido en vez de precisión.`
          : `Al presupuestar o estimar ${targetCol}, considera un margen de error típico alrededor de ±${fmtNum(rmse, 2)}.`,
        baselineComparison:
          rmseReductionPct >= 0
            ? `Predecir siempre el promedio de entrenamiento tendría RMSE ≈ ${fmtNum(baselineRmse, 2)} (reducción del error de ${rmseReductionPct.toFixed(1)}%).`
            : `Predecir siempre el promedio tendría RMSE ≈ ${fmtNum(baselineRmse, 2)}; el modelo empeora el error en ${Math.abs(rmseReductionPct).toFixed(1)}%.`,
        limitations: 'Muy sensible a pocos valores atípicos extremos.',
        improvementTip: 'Si RMSE supera mucho a MAE, revisa outliers en los residuos o aplica transformación logarítmica.',
      },
      {
        key: 'maeTest',
        friendlyName: 'Desviación promedio absoluta',
        technicalName: 'MAE (Prueba)',
        valueFormatted: fmtNum(mae, 2),
        plainExplanation: 'Promedio simple de cuánto se equivoca cada predicción (sin importar si fue por encima o por debajo).',
        businessInterpretation: `En promedio, las estimaciones individuales de ${targetCol} se desvían en ${fmtNum(mae, 2)} unidades.`,
        baselineComparison: `Frente a RMSE (${fmtNum(rmse, 2)}), la brecha indica qué tanto pesan errores extremos puntuales.`,
        limitations: 'No distingue si los errores grandes se concentran en montos altos o bajos.',
        improvementTip: 'Úsalo junto con el gráfico Observado vs Predicho para revisar rangos específicos.',
      },
    ];

    if (run.algorithm === 'multiple_linear') {
      metricsCatalog.push({
        key: 'maxVif',
        friendlyName: 'Redundancia entre variables',
        technicalName: 'VIF Máximo',
        valueFormatted: fmtNum(m.maxVif, 2),
        plainExplanation: 'Detecta si dos o más variables predictoras aportan casi la misma información repetida.',
        businessInterpretation:
          Number(m.maxVif) > 10
            ? 'Existe colinealidad elevada: los coeficientes individuales pueden volverse inestables al interpretarlos por separado.'
            : 'La redundancia entre predictores está controlada; puedes leer el peso individual de cada factor con mayor confianza.',
        baselineComparison: 'VIF = 1 indica independencia total entre predictores; > 10 señala redundancia fuerte.',
        limitations: 'Afecta la estabilidad de los signos/magnitudes individuales, aunque a veces la predicción conjunta siga funcionando.',
        improvementTip: 'Retira una de las variables altamente correlacionadas si buscas explicar el efecto aislado de cada factor.',
      });
    }

    const headline = isNegativeR2
      ? `Capacidad predictiva insuficiente en prueba (R² = ${fmtPct(r2Test)}): este modelo empeora las predicciones frente al promedio simple de "${targetCol}" y no debe usarse para decisiones.`
      : isWeakR2
        ? `Señal predictiva débil en prueba (R² = ${fmtPct(r2Test)}) sobre "${targetCol}"; las estimaciones deben tratarse como meramente exploratorias.`
        : `El modelo explica ${fmtPct(r2Test)} de la variación de "${targetCol}" en datos de prueba, reduciendo el error típico en ${rmseReductionPct.toFixed(1)}% frente al promedio.`;

    return {
      headline,
      executiveConclusions: [
        isNegativeR2
          ? `Error RMSE en prueba (${fmtNum(rmse, 2)}) es MAYOR que predecir siempre el promedio histórico (${fmtNum(baselineRmse, 2)}); el modelo no generaliza.`
          : `Error promedio absoluto (MAE) en prueba: ${fmtNum(mae, 2)} y error típico (RMSE): ${fmtNum(rmse, 2)} (vs ${fmtNum(baselineRmse, 2)} usando solo el promedio).`,
        sigCtrl.length > 0
          ? `Factores gestionables con evidencia estadística (p < 0.05): ${sigCtrl.map((c) => c.term).join(', ')}.`
          : sigNonCtrl.length > 0
            ? `Únicamente variables no controlables (${sigNonCtrl.map((c) => c.term).join(', ')}) mostraron p < 0.05; no deben usarse como palancas operativas.`
            : 'Ningún predictor individual alcanzó p < 0.05 en esta muestra; interpreta con cautela.',
        `Veredicto de evidencia analítica: ${evidence.classificationLabel}. ${
          gap > 0.12
            ? `Brecha train-test elevada (${fmtPct(r2Train)} vs ${fmtPct(r2Test)}, ${(gap * 100).toFixed(1)} pp) sugiere sobreajuste o cambio estructural.`
            : `Diferencia entrenamiento vs prueba: ${(gap * 100).toFixed(1)} pp.`
        }`,
      ],
      executiveKpis: [
        { label: 'Variación explicada (R²)', value: fmtPct(r2Test), hint: isNegativeR2 ? 'Peor que el promedio' : `Train: ${fmtPct(r2Train)}` },
        { label: 'Error típico (RMSE)', value: fmtNum(rmse, 2), hint: `Base promedio: ${fmtNum(baselineRmse, 2)}` },
        { label: 'Error medio (MAE)', value: fmtNum(mae, 2), hint: `Unidades de ${targetCol}` },
        {
          label: run.algorithm === 'multiple_linear' ? 'Factores p < 0.05' : 'Pendiente (β₁)',
          value: run.algorithm === 'multiple_linear' ? `${sigVars.length}/${Math.max(1, coeffs.length - 1)}` : fmtNum(m.slope, 3),
          hint: run.algorithm === 'multiple_linear' ? `VIF máx: ${fmtNum(m.maxVif, 1)}` : 'Cambio por unidad de X',
        },
      ],
      metricsCatalog,
      evidenceValidation: evidence,
      fourQuestions: {
        howWell: {
          summary: isNegativeR2
            ? `No generaliza: frente al promedio histórico (RMSE=${fmtNum(baselineRmse, 2)}), el modelo aumenta el error típico a ${fmtNum(rmse, 2)} (R² prueba = ${fmtPct(r2Test)}).`
            : `Frente a predecir simplemente el promedio histórico (RMSE=${fmtNum(baselineRmse, 2)}), este modelo reduce el error típico a ${fmtNum(rmse, 2)} (${rmseReductionPct.toFixed(1)}% menos error) y explica ${fmtPct(r2Test)} de la variación en prueba.`,
          points: [
            `R² prueba: ${fmtPct(r2Test)} vs R² entrenamiento: ${fmtPct(r2Train)}.`,
            `MAE prueba: ${fmtNum(mae, 2)} unidades de ${targetCol}.`,
            `Muestra real evaluada: ${run.trainSize} entrenamiento / ${run.testSize} prueba.`,
          ],
        },
        whenBest: {
          summary: isNegativeR2
            ? 'Bajo su configuración actual, NO se recomienda utilizar este modelo para proyecciones operativas.'
            : 'Entrega estimaciones más estables dentro del rango de datos observado durante el entrenamiento.',
          points: isNegativeR2
            ? [
                'Requiere reformular variables explicativas o recolectar señales con mayor relación real antes de simular escenarios.',
                ...evidence.recommendedNextSteps,
              ]
            : [
                ...(run.algorithm === 'simple_linear'
                  ? [`Rango confiable para ${String(d.predictorCol)}: [${fmtNum(d.xMinTrain, 1)}, ${fmtNum(d.xMaxTrain, 1)}].`]
                  : ['Evita simular combinaciones extremas de variables que nunca ocurrieron juntas en el historial.']),
                ...(sigVars.length > 0
                  ? sigVars.slice(0, 3).map((c) => `"${c.term}" aporta señal estadística significativa (β=${fmtNum(c.estimate, 3)}, p=${c.pValue}).`)
                  : ['Requiere validar qué predictores mantienen estabilidad fuera de esta muestra.']),
              ],
        },
        limitationsAndErrors: {
          summary: 'Asume relación lineal promedio y nunca demuestra por sí solo relación de causa y efecto.',
          points: [
            ...evidence.warnings,
            highVif.length > 0
              ? `Multicolinealidad alta (VIF > 10) detectada en: ${highVif.map((v) => `${v.feature} (${v.vif})`).join(', ')}.`
              : 'Sin multicolinealidad severa detectada entre predictores.',
            rmse > mae * 1.45
              ? `El RMSE (${fmtNum(rmse, 2)}) es bastante mayor al MAE (${fmtNum(mae, 2)}), lo que sugiere errores grandes en casos atípicos.`
              : 'Distribución de residuos relativamente balanceada sin anomalías extremas evidentes en la brecha RMSE/MAE.',
            gap > 0.12
              ? 'Brecha notable entre entrenamiento y prueba; reduce predictores o revisa outliers.'
              : 'Generalización coherente entre entrenamiento y prueba.',
          ],
        },
        howToUseAndImprove: {
          summary: isNegativeR2
            ? 'No uses estos coeficientes para asignar presupuesto; sigue los pasos metodológicos recomendados.'
            : 'Usa el simulador de escenarios dentro del rango observado y valida en piloto.',
          points: isNegativeR2
            ? evidence.recommendedNextSteps
            : [
                highVif.length > 0 ? 'Elimina uno de los predictores redundantes con VIF > 10.' : 'Evalúa sumar otra variable relevante si R² aún deja mucha variación sin explicar.',
                'Compara Regresión Lineal Simple vs Múltiple sobre la misma variable objetivo y partición en Evaluación.',
                'Documenta los intervalos de confianza (IC 95%) cuando comuniques estimaciones a gerencia.',
              ],
        },
      },
    };
  }

  if (run.algorithm === 'logistic' || run.algorithm === 'decision_tree') {
    const cm = (d.confusionMatrix as { tp: number; tn: number; fp: number; fn: number }) || { tp: 0, tn: 0, fp: 0, fn: 0 };
    const totalTest = cm.tp + cm.tn + cm.fp + cm.fn || 1;
    const actualPos = cm.tp + cm.fn;
    const actualNeg = cm.tn + cm.fp;
    const majorityAcc = Math.max(actualPos, actualNeg) / totalTest;
    const majorityLabel = actualPos >= actualNeg ? String(d.positiveLabel || 'Positivo') : String(d.negativeLabel || 'Negativo');
    const acc = Number(m.accuracy ?? 0);
    const prec = Number(m.precision ?? 0);
    const rec = Number(m.recall ?? 0);
    const spec = Number(m.specificity ?? 0);
    const f1 = Number(m.f1 ?? 0);
    const balAcc = Number(m.balancedAccuracy ?? 0);
    const auc = Number(m.rocAuc ?? 0.5);
    const posPct = actualPos / totalTest;
    const imbalanced = posPct < 0.25 || posPct > 0.75;
    const liftOverMajority = acc - majorityAcc;

    const metricsCatalog: MetricCardSpec[] = [
      {
        key: 'balancedAccuracy',
        friendlyName: 'Desempeño equilibrado entre ambas clases',
        technicalName: 'Balanced Accuracy',
        valueFormatted: fmtPct(balAcc),
        plainExplanation: 'Promedio entre la capacidad de detectar los casos del evento (Recall) y la de reconocer los no-evento (Specificity).',
        businessInterpretation: imbalanced
          ? `Con clases desbalanceadas (${(posPct * 100).toFixed(1)}% positivos), esta métrica es más honesta que el Accuracy simple.`
          : `Muestra un equilibrio real del ${fmtPct(balAcc)} entre detectar el evento y evitar falsas alarmas.`,
        baselineComparison: 'Un clasificador aleatorio o que siempre predice la clase mayoritaria obtiene exactamente 50.0% en Balanced Accuracy.',
        limitations: 'Da igual peso a falsos positivos y falsos negativos; en negocio sus costos suelen ser distintos.',
        improvementTip: 'Ajusta el umbral de probabilidad (Logística) o revisa qué error cuesta más en tu operación.',
      },
      {
        key: 'recall',
        friendlyName: 'Cobertura de casos reales del evento',
        technicalName: 'Recall / Sensibilidad',
        valueFormatted: fmtPct(rec),
        plainExplanation: `De cada 100 casos reales de "${String(d.positiveLabel)}", ¿cuántos logró capturar el modelo?`,
        businessInterpretation: `Detecta ${cm.tp} de ${actualPos} eventos reales, dejando escapar ${cm.fn} (Falsos Negativos).`,
        baselineComparison: 'Predecir siempre "negativo" da 0% de Recall; predecir todo "positivo" da 100% a costa de saturar con falsas alarmas.',
        limitations: 'Subir demasiado el Recall bajando el umbral suele aumentar los Falsos Positivos.',
        improvementTip: 'Prioriza esta métrica si perder un evento real (ej. fuga o fraude) es mucho más costoso que contactar un cliente de más.',
      },
      {
        key: 'precision',
        friendlyName: 'Confiabilidad de cada alerta emitida',
        technicalName: 'Precision',
        valueFormatted: fmtPct(prec),
        plainExplanation: `Cuando el modelo predice "${String(d.positiveLabel)}", ¿qué porcentaje acierta realmente?`,
        businessInterpretation: `De ${cm.tp + cm.fp} alertas emitidas, ${cm.tp} fueron reales y ${cm.fp} fueron falsas alarmas (Falsos Positivos).`,
        baselineComparison: `La prevalencia natural en prueba es ${(posPct * 100).toFixed(1)}%; una Precision de ${fmtPct(prec)} mejora ${posPct > 0 ? (prec / posPct).toFixed(2) : '-'}x sobre elegir al azar.`,
        limitations: 'Puede parecer alta si el modelo casi nunca se atreve a predecir el evento.',
        improvementTip: 'Priorízala cuando el equipo comercial o el presupuesto por contacto es limitado.',
      },
      {
        key: 'rocAuc',
        friendlyName: 'Capacidad de ordenar por probabilidad',
        technicalName: 'ROC-AUC',
        valueFormatted: fmtNum(auc, 3),
        plainExplanation: 'Probabilidad de que el modelo asigne mayor puntaje a un caso positivo real que a un caso negativo al azar.',
        businessInterpretation: `Indica qué tan bien ordena el modelo de mayor a menor riesgo/propensión en ${sector}.`,
        baselineComparison: '0.500 equivale a lanzar una moneda al azar; 1.000 representa ordenamiento perfecto.',
        limitations: 'Resume todos los umbrales posibles; en uso diario el resultado depende del umbral operativo elegido.',
        improvementTip: 'Úsalo para comparar capacidad discriminativa pura entre Regresión Logística y Árbol CART.',
      },
      {
        key: 'accuracy',
        friendlyName: 'Acierto global frente a la clase mayoritaria',
        technicalName: 'Accuracy',
        valueFormatted: fmtPct(acc),
        plainExplanation: 'Porcentaje total de aciertos sobre todos los casos evaluados en prueba.',
        businessInterpretation: `${cm.tp + cm.tn} aciertos de ${totalTest} registros.`,
        baselineComparison: `Un modelo trivial que siempre responde "${majorityLabel}" ya acertaría ${fmtPct(majorityAcc)} (${liftOverMajority >= 0 ? '+' : ''}${(liftOverMajority * 100).toFixed(1)} pp de diferencia real).`,
        limitations: imbalanced ? 'CUIDADO: con desbalance fuerte, un Accuracy alto puede ocultar que el modelo ignora el evento.' : 'No diferencia entre falsos positivos y falsos negativos.',
        improvementTip: 'Evalúa Accuracy siempre junto a Balanced Accuracy, F1 y la matriz de confusión.',
      },
      {
        key: 'f1',
        friendlyName: 'Equilibrio entre acierto de alertas y cobertura',
        technicalName: 'F1-Score',
        valueFormatted: fmtNum(f1, 3),
        plainExplanation: 'Media armónica entre Precision y Recall: exige buen balance en ambos.',
        businessInterpretation: `Resume en un solo número la efectividad práctica sobre la clase "${String(d.positiveLabel)}".`,
        baselineComparison: 'Un modelo que siempre predice la clase mayoritaria negativa tendría F1 = 0.000.',
        limitations: 'No considera los Verdaderos Negativos (TN).',
        improvementTip: run.algorithm === 'logistic' ? 'Activa la calibración de umbral F1 en entrenamiento o ajústalo manualmente.' : 'Ajusta profundidad máxima y post-poda para equilibrar generalización.',
      },
    ];

    const topRules =
      run.algorithm === 'decision_tree'
        ? ((d.extractedRules as Array<{ conditions: string[]; predictedLabel: string; probability: number; samples: number }>) || []).slice(0, 3)
        : [];
    const topCoeffs =
      run.algorithm === 'logistic'
        ? ((d.coefficients as Array<{ term: string; oddsRatio: number | null; pValue: number }>) || [])
            .filter((c) => c.term !== '(Intercepto)')
            .sort((a, b) => a.pValue - b.pValue)
            .slice(0, 3)
        : [];

    return {
      headline: `Alcanza ${fmtPct(balAcc)} de desempeño equilibrado y ${fmtNum(auc, 3)} de ROC-AUC, frente a un referente base de ${(majorityAcc * 100).toFixed(1)}% (clase mayoritaria).`,
      executiveConclusions: [
        `De ${actualPos} eventos reales de "${String(d.positiveLabel)}" en prueba, detectó ${cm.tp} (${fmtPct(rec)} de cobertura) con ${fmtPct(prec)} de precisión en alertas.`,
        `Frente a predecir siempre "${majorityLabel}" (${fmtPct(majorityAcc)} de acierto sin modelo y 50% de Balanced Accuracy), el modelo aporta ${fmtPct(balAcc)} de Balanced Accuracy y ${fmtNum(auc, 3)} ROC-AUC.`,
        run.algorithm === 'decision_tree' && topRules.length > 0
          ? `Regla principal observada: ${topRules[0].conditions.join(' Y ')} → ${topRules[0].predictedLabel} (${(topRules[0].probability * 100).toFixed(1)}%, n=${topRules[0].samples}).`
          : topCoeffs.length > 0
            ? `Variables con mayor señal estadística: ${topCoeffs.map((c) => `${c.term} (OR=${c.oddsRatio}, p=${c.pValue})`).join(' · ')}.`
            : 'Revisa los factores más relevantes en el detalle del modelo.',
      ],
      executiveKpis: [
        { label: 'Desempeño equilibrado', value: fmtPct(balAcc), hint: 'Ref. azar: 50.0%' },
        { label: 'Cobertura del evento (Recall)', value: fmtPct(rec), hint: `${cm.tp}/${actualPos} reales` },
        { label: 'Precisión en alertas', value: fmtPct(prec), hint: `${cm.fp} falsas alarmas` },
        { label: 'Ordenamiento (ROC-AUC)', value: fmtNum(auc, 3), hint: 'Ref. azar: 0.500' },
      ],
      metricsCatalog,
      evidenceValidation: evidence,
      fourQuestions: {
        howWell: {
          summary: `Frente a la línea base trivial (acierto ${fmtPct(majorityAcc)} eligiendo "${majorityLabel}", Balanced Accuracy 50% y ROC-AUC 0.500), logra ${fmtPct(acc)} de acierto global, ${fmtPct(balAcc)} equilibrado y ${fmtNum(auc, 3)} ROC-AUC.`,
          points: [
            `Aciertos totales: ${cm.tp + cm.tn} de ${totalTest} casos en prueba (${fmtPct(acc)}).`,
            `F1-Score: ${fmtNum(f1, 3)} · Especificidad: ${fmtPct(spec)}.`,
            run.algorithm === 'decision_tree'
              ? `Brecha entrenamiento-prueba (overfittingGap): ${fmtPct(m.overfittingGap)}.`
              : `Umbral de decisión aplicado: ${m.threshold}.`,
          ],
        },
        whenBest: {
          summary:
            run.algorithm === 'decision_tree'
              ? 'Destaca cuando aplicas las hojas o reglas con mayor pureza y volumen de casos.'
              : 'Funciona mejor para ordenar casos de mayor a menor probabilidad y priorizar recursos limitados.',
          points:
            run.algorithm === 'decision_tree'
              ? topRules.map((r) => `Regla (${r.samples} casos, ${(r.probability * 100).toFixed(1)}%): ${r.conditions.join(' Y ')} → ${r.predictedLabel}.`)
              : topCoeffs.map((c) => `${c.term}: Odds Ratio = ${c.oddsRatio ?? '-'} (p = ${c.pValue}).`),
        },
        limitationsAndErrors: {
          summary: `Comete ${cm.fn} Falsos Negativos (casos reales omitidos) y ${cm.fp} Falsos Positivos (alertas sin evento).`,
          points: [
            `Costo de Falsos Negativos (${cm.fn}): eventos reales de "${String(d.positiveLabel)}" que no recibirán intervención preventiva.`,
            `Costo de Falsos Positivos (${cm.fp}): recursos o contactos dirigidos a casos que no iban a presentar el evento.`,
            imbalanced
              ? `Desbalance presente (${(posPct * 100).toFixed(1)}% positivos): nunca juzgues el modelo solo por Accuracy.`
              : 'Distribución relativamente balanceada en prueba.',
          ],
        },
        howToUseAndImprove: {
          summary: 'Alinea el modelo al costo real de equivocarse en tu negocio y compáralo con el algoritmo alternativo.',
          points: [
            run.algorithm === 'logistic'
              ? 'Si perder casos reales (FN) es crítico, reduce el umbral (ej. 0.35); si el presupuesto comercial es escaso, súbelo (ej. 0.65).'
              : 'Si el árbol muestra brecha alta entre entrenamiento y prueba, activa post-poda o reduce la profundidad máxima.',
            'En Evaluación de Modelos, compara Logística vs Árbol CART bajo exactamente la misma partición.',
            'Agrega segmentos K-Means como variable predictora si sospechas comportamientos no lineales por perfil.',
          ],
        },
      },
    };
  }

  // APRIORI
  const totalBaskets = Number(m.totalBaskets ?? 0);
  const rulesCount = Number(m.rulesCount ?? 0);
  const avgLift = Number(m.avgLift ?? 0);
  const maxLift = Number(m.maxLift ?? 0);
  const rules = (d.rules as Array<{ id: string; antecedent: string[]; consequent: string[]; support: number; confidence: number; lift: number; conviction: number; count: number; isRedundant: boolean }>) || [];
  const nonRedundant = rules.filter((r) => !r.isRedundant);
  const topRules = (nonRedundant.length > 0 ? nonRedundant : rules).slice(0, 3);

  const metricsCatalog: MetricCardSpec[] = [
    {
      key: 'maxLift',
      friendlyName: 'Fuerza máxima de asociación real',
      technicalName: 'Lift máximo',
      valueFormatted: `${fmtNum(maxLift, 2)}x`,
      plainExplanation: 'Indica cuántas veces es más probable llevar el producto B cuando ya se lleva A frente a comprarlo de forma independiente.',
      businessInterpretation:
        topRules[0]
          ? `La regla líder (${topRules[0].antecedent.join(' + ')} → ${topRules[0].consequent.join(' + ')}) multiplica por ${topRules[0].lift}x la probabilidad habitual.`
          : 'Un Lift mayor a 1 indica relación positiva real entre productos.',
      baselineComparison: 'Lift = 1.00x es la línea base de total independencia (coincidencia puramente aleatoria).',
      limitations: 'Un Lift altísimo en productos muy raros puede tener pocos casos reales (revisar siempre Soporte y Frecuencia).',
      improvementTip: 'Prioriza reglas no redundantes que combinen Lift > 1.2 con suficiente Soporte comercial.',
    },
    {
      key: 'avgLift',
      friendlyName: 'Fuerza promedio del conjunto de reglas',
      technicalName: 'Lift promedio',
      valueFormatted: `${fmtNum(avgLift, 2)}x`,
      plainExplanation: 'Promedio de qué tan por encima del azar están las reglas descubiertas.',
      businessInterpretation: `En promedio las reglas elevan ${fmtNum(avgLift, 2)}x la co-ocurrencia frente al azar.`,
      baselineComparison: 'Referencia base = 1.00x (independencia estadística).',
      limitations: 'No implica que comprar A cause la compra de B; puede reflejar hábitos conjuntos.',
      improvementTip: 'Ajusta el Lift mínimo para filtrar solo asociaciones comercialmente relevantes.',
    },
    {
      key: 'rulesCount',
      friendlyName: 'Reglas accionables encontradas',
      technicalName: 'Reglas totales / no redundantes',
      valueFormatted: `${rulesCount} (${nonRedundant.length} únicas)`,
      plainExplanation: 'Cantidad de combinaciones que cumplen los filtros mínimos de frecuencia, certeza y fuerza.',
      businessInterpretation: `Tienes ${nonRedundant.length} reglas limpias (sin duplicaciones redundantes) para diseñar combos o recomendaciones.`,
      baselineComparison: `Evaluado sobre ${totalBaskets} canastas reales.`,
      limitations: 'Si hay 0 reglas, los umbrales están muy estrictos; si hay cientos, conviene subir soporte o confianza.',
      improvementTip: 'Filtra ítems obvios o universales si opacan asociaciones más valiosas.',
    },
  ];

  const aprioriNotPertinent = evidence.classification === 'not_pertinent';

  return {
    headline: aprioriNotPertinent
      ? `Advertencia de pertinencia: las reglas Apriori encontradas corresponden a atributos demográficos/fijos y NO representan combinaciones de productos o servicios.`
      : `Se descubrieron ${rulesCount} reglas (${nonRedundant.length} no redundantes) en ${totalBaskets} canastas, con Lift máximo de ${fmtNum(maxLift, 2)}x sobre el azar.`,
    executiveConclusions:
      aprioriNotPertinent
        ? [
            'Las columnas analizadas (atributos demográficos o fijos) no constituyen ítems combinables comercialmente.',
            'Para venta cruzada real, ejecuta Apriori únicamente sobre columnas de productos, servicios, canales o eventos de consumo.',
          ]
        : topRules.length > 0
          ? [
              `Regla más fuerte: si se observa "${topRules[0].antecedent.join(' + ')}", en el ${(topRules[0].confidence * 100).toFixed(1)}% de casos también aparece "${topRules[0].consequent.join(' + ')}" (Lift ${topRules[0].lift}x, ${topRules[0].count} canastas).`,
              `De ${rulesCount} reglas, ${nonRedundant.length} aportan información única no redundante.`,
              `Veredicto de evidencia analítica: ${evidence.classificationLabel}. Todas las reglas listadas superan el azar (Lift > 1.0).`,
            ]
          : ['No se encontraron reglas con los umbrales actuales. Reduce soporte mínimo o confianza mínima para descubrir asociaciones.'],
    executiveKpis: [
      { label: 'Canastas analizadas', value: String(totalBaskets), hint: 'Transacciones válidas' },
      { label: 'Reglas descubiertas', value: String(rulesCount), hint: `${nonRedundant.length} no redundantes` },
      { label: 'Lift máximo', value: `${fmtNum(maxLift, 2)}x`, hint: 'Ref. azar: 1.00x' },
      { label: 'Lift promedio', value: `${fmtNum(avgLift, 2)}x`, hint: 'Sobre todas las reglas' },
    ],
    metricsCatalog,
    evidenceValidation: evidence,
    fourQuestions: {
      howWell: {
        summary: `Sobre ${totalBaskets} canastas, se validaron ${rulesCount} reglas que superan la independencia aleatoria (Lift promedio ${fmtNum(avgLift, 2)}x frente a base 1.00x).`,
        points: [
          `Reglas únicas (no redundantes): ${nonRedundant.length} de ${rulesCount}.`,
          `Lift máximo alcanzado: ${fmtNum(maxLift, 2)}x.`,
        ],
      },
      whenBest: {
        summary: 'Funciona mejor cuando las reglas combinan Lift elevado con soporte suficiente para sostener volumen comercial.',
        points: topRules.map(
          (r) => `"${r.antecedent.join(' + ')}" → "${r.consequent.join(' + ')}" · Confianza ${(r.confidence * 100).toFixed(1)}% · Soporte ${(r.support * 100).toFixed(1)}% · Lift ${r.lift}x (n=${r.count}).`
        ),
      },
      limitationsAndErrors: {
        summary: 'Apriori detecta co-ocurrencia histórica; no demuestra causalidad ni personaliza por cliente individual.',
        points: [
          'Ítems muy frecuentes en toda la base pueden generar reglas con alta Confianza pero Lift cercano a 1.0.',
          'Ítems rarísimos pueden exhibir Lift alto sobre muy pocas transacciones (revisar n y Soporte).',
        ],
      },
      howToUseAndImprove: {
        summary: 'Lleva las mejores reglas no redundantes a paquetes promocionales, menús o recomendaciones en checkout.',
        points: [
          'Filtra reglas redundantes para concentrarte en combinaciones simples y de alto impacto.',
          'Cruza Apriori por segmento (usando el cluster guardado desde K-Means) para descubrir combos por perfil de cliente.',
        ],
      },
    },
  };
}

export type ErrorCostPreference = 'balanced' | 'avoid_fn' | 'avoid_fp' | 'interpretability';

export interface ComparableGroup {
  groupId: string;
  title: string;
  family: 'clustering' | 'regression' | 'classification' | 'association';
  runs: ModelRun[];
  conditionChecks: {
    sameTable: boolean;
    sameVersion: boolean;
    sameTarget: boolean;
    sameSplit: boolean;
    warnings: string[];
  };
  recommendedRunId: string;
  recommendationReason: string;
}

export function buildComparableGroups(
  runs: ModelRun[],
  preference: ErrorCostPreference
): ComparableGroup[] {
  const groupsMap = new Map<string, { title: string; family: ComparableGroup['family']; runs: ModelRun[] }>();

  for (const r of runs) {
    const meta = ALGORITHM_META[r.algorithm];
    const target = String(r.config.targetCol || 'sin_target');
    const key =
      meta.family === 'regression' || meta.family === 'classification'
        ? `${meta.family}::${r.tableId}::${target}`
        : `${meta.family}::${r.tableId}`;
    const label =
      meta.family === 'classification'
        ? `Clasificación sobre "${target}" (${r.tableName})`
        : meta.family === 'regression'
          ? `Predicción numérica sobre "${target}" (${r.tableName})`
          : meta.family === 'clustering'
            ? `Segmentación K-Means (${r.tableName})`
            : `Reglas de Asociación Apriori (${r.tableName})`;

    const existing = groupsMap.get(key);
    if (existing) existing.runs.push(r);
    else groupsMap.set(key, { title: label, family: meta.family, runs: [r] });
  }

  const out: ComparableGroup[] = [];
  for (const [groupId, g] of groupsMap.entries()) {
    const versions = new Set(g.runs.map((r) => r.tableVersionAtRun));
    const splits = new Set(
      g.runs.map((r) =>
        r.splitConfig ? `${r.splitConfig.method}|${r.splitConfig.trainRatio}|${r.splitConfig.seed}` : 'none'
      )
    );
    const posLabels = new Set(g.runs.map((r) => String(r.config.positiveLabel || '')));
    const warnings: string[] = [];
    if (versions.size > 1) {
      warnings.push('Algunas corridas se ejecutaron sobre versiones distintas de la tabla (v' + Array.from(versions).join(', v') + '). Re-ejecuta sobre la versión actual para comparar exactamente.');
    }
    if ((g.family === 'regression' || g.family === 'classification') && splits.size > 1) {
      warnings.push('Las corridas usaron distinta estrategia de partición o semilla (train/test). Usa el mismo método y semilla para una comparación justa.');
    }
    if (g.family === 'classification' && posLabels.size > 1) {
      warnings.push('Las corridas tienen distinta clase positiva seleccionada; alinéalas antes de comparar métricas.');
    }
    if (g.runs.some((r) => r.isStale)) {
      warnings.push('Hay modelos marcados como desactualizados tras transformaciones recientes en los datos.');
    }

    // Filter out non-actionable models from winner selection when at least one actionable model exists
    const actionableInGroup = g.runs.filter(
      (r) => !r.isStale && (r.evidenceValidation ? r.evidenceValidation.supportsCommercialAction : validateModelEvidence(r, undefined, { sector: 'General', companyName: '', description: '', productsServices: '', contextDetail: '', problemStatement: '', objectives: [], targetAudience: '', constraints: '', successCriteria: '', questions: [], rules: [] }).supportsCommercialAction)
    );
    const pool = actionableInGroup.length > 0 ? actionableInGroup : g.runs;

    // Recommend winner considering business objective & error cost preference
    const sorted = [...pool].sort((a, b) => {
      if (g.family === 'classification') {
        if (preference === 'avoid_fn') {
          return Number(b.metrics.recall || 0) - Number(a.metrics.recall || 0) || Number(b.metrics.balancedAccuracy || 0) - Number(a.metrics.balancedAccuracy || 0);
        }
        if (preference === 'avoid_fp') {
          return Number(b.metrics.precision || 0) - Number(a.metrics.precision || 0) || Number(b.metrics.rocAuc || 0) - Number(a.metrics.rocAuc || 0);
        }
        if (preference === 'interpretability') {
          const scoreA = (a.algorithm === 'decision_tree' ? 0.05 : 0) + Number(a.metrics.balancedAccuracy || 0);
          const scoreB = (b.algorithm === 'decision_tree' ? 0.05 : 0) + Number(b.metrics.balancedAccuracy || 0);
          return scoreB - scoreA;
        }
        return (
          Number(b.metrics.balancedAccuracy || 0) + Number(b.metrics.rocAuc || 0) * 0.5 -
          (Number(a.metrics.balancedAccuracy || 0) + Number(a.metrics.rocAuc || 0) * 0.5)
        );
      }
      if (g.family === 'regression') {
        if (preference === 'interpretability') {
          const scoreA = Number(a.metrics.r2Test || 0) + (a.algorithm === 'simple_linear' ? 0.03 : 0);
          const scoreB = Number(b.metrics.r2Test || 0) + (b.algorithm === 'simple_linear' ? 0.03 : 0);
          return scoreB - scoreA;
        }
        return Number(a.metrics.rmseTest || 9e9) - Number(b.metrics.rmseTest || 9e9);
      }
      if (g.family === 'clustering') {
        return (
          Number(b.metrics.silhouette || 0) * 0.7 + Number(b.metrics.stability || 0) * 0.3 -
          (Number(a.metrics.silhouette || 0) * 0.7 + Number(a.metrics.stability || 0) * 0.3)
        );
      }
      return Number(b.metrics.maxLift || 0) - Number(a.metrics.maxLift || 0);
    });

    const winner = sorted[0];
    let reason = '';
    if (actionableInGroup.length === 0) {
      reason = `Ningún modelo de este grupo superó la validación de evidencia estadística y metodológica para decisiones comerciales ("${winner.name}" se muestra solo como referencia diagnóstica).`;
    } else if (g.family === 'classification') {
      if (preference === 'avoid_fn') {
        reason = `Priorizando no omitir eventos reales (menor Falsos Negativos), "${winner.name}" ofrece la mejor cobertura (${fmtPct(winner.metrics.recall)}) con Balanced Accuracy de ${fmtPct(winner.metrics.balancedAccuracy)}.`;
      } else if (preference === 'avoid_fp') {
        reason = `Priorizando evitar falsas alarmas (menor Falsos Positivos), "${winner.name}" alcanza mayor Precision (${fmtPct(winner.metrics.precision)}) y ROC-AUC de ${fmtNum(winner.metrics.rocAuc, 3)}.`;
      } else if (preference === 'interpretability') {
        reason = `Priorizando reglas transparentes y auditables, "${winner.name}" combina claridad operativa con ${fmtPct(winner.metrics.balancedAccuracy)} de desempeño equilibrado.`;
      } else {
        reason = `Bajo balance integral entre clases, "${winner.name}" lidera con ${fmtPct(winner.metrics.balancedAccuracy)} de Balanced Accuracy y ${fmtNum(winner.metrics.rocAuc, 3)} ROC-AUC.`;
      }
    } else if (g.family === 'regression') {
      reason = `"${winner.name}" logra el menor error típico fuera de muestra (RMSE=${fmtNum(winner.metrics.rmseTest, 2)}, R²=${fmtPct(winner.metrics.r2Test)}).`;
    } else if (g.family === 'clustering') {
      reason = `"${winner.name}" combina la mejor relación entre separación (Silueta ${fmtNum(winner.metrics.silhouette, 3)}) y consistencia (${fmtPct(winner.metrics.stability)}).`;
    } else {
      reason = `"${winner.name}" presenta las asociaciones más fuertes (${winner.metrics.rulesCount} reglas, Lift máximo ${fmtNum(winner.metrics.maxLift, 2)}x).`;
    }

    out.push({
      groupId,
      title: g.title,
      family: g.family,
      runs: g.runs,
      conditionChecks: {
        sameTable: true,
        sameVersion: versions.size <= 1,
        sameTarget: true,
        sameSplit: splits.size <= 1,
        warnings,
      },
      recommendedRunId: winner.id,
      recommendationReason: reason,
    });
  }

  return out;
}
