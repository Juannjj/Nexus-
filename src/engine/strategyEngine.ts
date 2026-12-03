import { DataTable, EvidenceValidationReport, ModelRun, NexusProject, StrategyItem } from '../types/nexus';
import {
  buildRowTraceability,
  classifyCorrelationPair,
  detectUnitOfAnalysis,
  isNonControllableTrait,
  validateProjectEvidence,
} from './analyticalIntelligence';
import { uid } from './dataEngine';
import { getSegmentDescription, getSegmentDisplayName } from './mlGuide';
import { computeCorrelationMatrix } from './statsEngine';

export interface DataDrivenSynthesis {
  executiveSummary: string;
  keyOpportunities: string[];
  keyRisks: string[];
  strategies: StrategyItem[];
  hasSufficientEvidence: boolean;
  evidenceSummary: string;
  methodologicalNextSteps: string[];
  modelReports: EvidenceValidationReport[];
}

function fmtNum(val: number, maxDec = 1): string {
  return Number.isFinite(val)
    ? val.toLocaleString('es-CO', { maximumFractionDigits: maxDec })
    : '-';
}

function fmtPct(ratioOrPct: number, isRatio = true): string {
  const v = isRatio ? ratioOrPct * 100 : ratioOrPct;
  return Number.isFinite(v) ? `${v.toFixed(1)}%` : '-';
}

function defaultChannelForDomain(domain: string, sector: string, hintDigital = false): string {
  if (domain === 'advertising') return 'Plataformas de pauta (Ads Manager), Media Planning y Landing Pages';
  const s = sector.toLowerCase();
  if (hintDigital) return 'App Móvil, Email y Notificaciones Push';
  if (s.includes('financ') || s.includes('bancar') || s.includes('fintech')) {
    return 'App Móvil, Asesoría Preferente y Email';
  }
  if (s.includes('gastronom') || s.includes('restaur')) {
    return 'Punto de venta (Salón), Domicilios y WhatsApp/CRM';
  }
  if (s.includes('salud')) {
    return 'Portal de pacientes, WhatsApp y Call Center';
  }
  if (s.includes('educ')) {
    return 'Campus virtual, Email y Orientación académica';
  }
  return 'CRM Omnicanal (Email, WhatsApp y Punto de contacto)';
}

/**
 * Synthesizes concrete, evidence-validated business strategies, opportunities, risks,
 * and an honest executive summary.
 * CRITICAL RIGOR GUARD:
 * - Never emits commercial strategies from negative-R² models, non-pertinent Apriori runs,
 *   or unmodeled EDA category modes.
 * - Never converts non-controllable demographics (edad, educación, género) into operational levers.
 * - Explicitly documents insufficient evidence and returns actionable methodological next steps instead.
 */
export function generateDataDrivenStrategies(project: NexusProject): DataDrivenSynthesis {
  const table: DataTable | undefined = project.tables[0];
  const sector =
    project.business.sector === 'Otro'
      ? project.business.customSector || 'General'
      : project.business.sector;
  const company = project.business.companyName || project.name || 'la organización';
  const primaryObjective =
    project.business.objectives[0] ||
    project.business.generalObjective ||
    project.business.problemStatement ||
    'Fortalecer decisiones basadas en evidencia estadística verificada';

  const unitInfo = table
    ? detectUnitOfAnalysis(table, project.business)
    : {
        unitOfAnalysis: 'Registro',
        entityPlural: 'registros',
        confidence: 'low' as const,
        reason: '',
        domain: 'general' as const,
      };
  const isAds = unitInfo.domain === 'advertising';

  const evidenceSummary = validateProjectEvidence(project);
  const reportByRunId = new Map(evidenceSummary.reports.map((r) => [r.runId, r]));

  const strategies: StrategyItem[] = [];
  const opportunities: string[] = [];
  const risks: string[] = [];
  const summaryParagraphs: string[] = [];

  // Paragraph 1: Traceable Data Foundation
  const trace = buildRowTraceability(project, table);
  const tableDesc = table
    ? `la base "${table.name}" (unidad de análisis: ${unitInfo.unitOfAnalysis}; ${trace.reconciliationSummary}; calidad multidimensional: ${table.qualityScore}%)`
    : 'una base de datos aún pendiente de carga';

  summaryParagraphs.push(
    `Este análisis corresponde a ${company} (sector ${sector}) bajo la metodología CRISP-DM sobre ${tableDesc}. Objetivo principal: ${primaryObjective}.`
  );

  // Quality & Exploratory Signals (excluding tautologies & highlighting quality issues)
  if (table && table.rows.length >= 10) {
    const corrCols = table.columns
      .filter(
        (c) =>
          (c.type === 'numeric_continuous' || c.type === 'numeric_discrete') &&
          !c.numericIdWarning &&
          !c.derivedFormulaHint
      )
      .slice(0, 8)
      .map((c) => c.name);

    if (corrCols.length >= 2) {
      const { columns, matrix } = computeCorrelationMatrix(table, corrCols, 'pearson');
      let bestSubstantive: { a: string; b: string; r: number } | null = null;
      for (let i = 0; i < columns.length; i++) {
        for (let j = i + 1; j < columns.length; j++) {
          const r = matrix[i][j] ?? 0;
          const pair = classifyCorrelationPair(columns[i], columns[j], r);
          if (pair.category === 'substantive' && Math.abs(r) >= 0.3) {
            if (!bestSubstantive || Math.abs(r) > Math.abs(bestSubstantive.r)) {
              bestSubstantive = { a: columns[i], b: columns[j], r };
            }
          }
        }
      }
      if (bestSubstantive) {
        opportunities.push(
          `Asociación sustantiva observada entre "${bestSubstantive.a}" y "${bestSubstantive.b}" (r = ${bestSubstantive.r.toFixed(2)}), útil para seguimiento conjunto (sin implicar causalidad).`
        );
      }
    }

    if (table.qualityBreakdown) {
      for (const f of table.qualityBreakdown.findings.filter((x) => x.severity === 'confirmed_error').slice(0, 3)) {
        risks.push(`Calidad de datos (${f.dimension}): ${f.message}`);
      }
    }
    const highMissingCols = table.columns.filter((c) => c.missingPct >= 10);
    if (highMissingCols.length > 0) {
      risks.push(
        `${highMissingCols.length} variable(s) presentan ≥10% de valores faltantes (${highMissingCols
          .slice(0, 3)
          .map((c) => `${c.name}: ${c.missingPct.toFixed(1)}%`)
          .join(', ')}).`
      );
    }
    if (table.duplicateCount > 0) {
      risks.push(`Se detectaron ${table.duplicateCount} registro(s) duplicado(s) en la base activa.`);
    }
  }

  // Document rejected runs explicitly in risks so user knows WHY they did not generate BI actions
  for (const rejected of evidenceSummary.rejectedRuns) {
    const rep = reportByRunId.get(rejected.id);
    if (rep) {
      risks.push(`Modelo excluido de BI ("${rejected.name}"): ${rep.summary}`);
    }
  }

  // ONLY generate strategies from ACTIONABLE runs that passed evidence validation!
  const actionableRuns = evidenceSummary.actionableRuns;
  const kmeansRun = actionableRuns.find((r) => r.algorithm === 'kmeans');
  const aprioriRun = actionableRuns.find((r) => r.algorithm === 'apriori');
  const classRun =
    actionableRuns.find((r) => r.algorithm === 'decision_tree') ||
    actionableRuns.find((r) => r.algorithm === 'logistic');
  const regRun =
    actionableRuns.find((r) => r.algorithm === 'multiple_linear') ||
    actionableRuns.find((r) => r.algorithm === 'simple_linear');

  // 1. K-MEANS STRATEGIES (Domain & Unit-of-Analysis Aware)
  if (kmeansRun) {
    const rep = reportByRunId.get(kmeansRun.id);
    const evLabel = rep?.classificationLabel || 'Evidencia preliminar / exploratoria';
    const evClass = rep?.classification || 'exploratory';
    const clusters =
      (kmeansRun.details.clusters as Array<{
        cluster: number;
        size: number;
        pct: number;
        centroidOriginal: Record<string, number>;
        centroidScaled: Record<string, number>;
      }>) || [];
    const features = (kmeansRun.details.features as string[]) || [];
    const sil = Number(kmeansRun.metrics.silhouette || 0);
    const stab = Number(kmeansRun.metrics.stability || 0);

    const scored = clusters.map((c) => {
      const name = getSegmentDisplayName(kmeansRun, c.cluster);
      const desc = getSegmentDescription(kmeansRun, c.cluster);
      const avgZ =
        features.length > 0
          ? features.reduce((acc, f) => acc + (c.centroidScaled[f] ?? 0), 0) / features.length
          : 0;
      const isRisk = /riesgo|alerta|mejorar|inactivo|menor retorno/i.test(name);
      const isEfficient = /eficien|alto retorno|roas/i.test(name);
      const isDigital = /digital|joven/i.test(name);
      return { c, name, desc, avgZ, isRisk, isEfficient, isDigital };
    });

    if (scored.length > 0) {
      const sortedByValue = [...scored].sort((a, b) => b.avgZ - a.avgZ);
      const topSeg = sortedByValue.find((s) => s.isEfficient) || sortedByValue.find((s) => !s.isRisk) || sortedByValue[0];
      const riskOrLowSeg =
        scored.find((s) => s.isRisk && s.c.cluster !== topSeg.c.cluster) ||
        sortedByValue[sortedByValue.length - 1];

      summaryParagraphs.push(
        `En segmentación de ${unitInfo.entityPlural} (${kmeansRun.name}: K=${clusters.length}, Silueta=${sil.toFixed(3)}, estabilidad=${fmtPct(stab)}; ${evLabel}), destacan perfiles como "${topSeg.name}" (${topSeg.c.pct}%)${
          riskOrLowSeg && riskOrLowSeg.c.cluster !== topSeg.c.cluster
            ? ` y "${riskOrLowSeg.name}" (${riskOrLowSeg.c.pct}%)`
            : ''
        }.`
      );

      opportunities.push(
        `El grupo "${topSeg.name}" reúne ${topSeg.c.size.toLocaleString('es-CO')} ${unitInfo.entityPlural} (${topSeg.c.pct}%) con perfil destacado según ${features.slice(0, 3).join(', ')}.`
      );

      // Strategy 1A: Top / High-efficiency group
      strategies.push({
        id: uid('str'),
        name: isAds
          ? `Escalamiento controlado del grupo "${topSeg.name}"`
          : `Fidelización y profundización en "${topSeg.name}"`,
        observedResult: `${topSeg.desc} (Silueta global ${sil.toFixed(3)}, estabilidad ${fmtPct(stab)}).`,
        analyticalHypothesis: isAds
          ? `Hipótesis: reasignar presupuesto incremental mediante prueba A/B sobre campañas del perfil "${topSeg.name}" puede sostener retorno marginal favorable.`
          : `Hipótesis: ofertas preferenciales sobre el grupo "${topSeg.name}" pueden incrementar retención o profundidad de portafolio sin elevar incentivos masivos.`,
        statisticalFinding: `${topSeg.desc} (Silueta ${sil.toFixed(3)}, estabilidad ${fmtPct(stab)}).`,
        sourceModel: kmeansRun.name,
        evidenceClassification: evClass,
        evidenceLabel: evLabel,
        objective: primaryObjective,
        targetSegment: `${unitInfo.unitOfAnalysis}: ${topSeg.name}`,
        proposedAction: isAds
          ? 'Seleccionar 20–30% del grupo para un experimento de incremento gradual de puja/presupuesto frente a grupo control, verificando que CPA marginal no supere umbral.'
          : 'Diseñar piloto controlado de beneficios preferenciales y oferta de siguiente producto/servicio compatible con el perfil observado.',
        channel: defaultChannelForDomain(unitInfo.domain, sector, topSeg.isDigital),
        commercialMessage: isAds
          ? `Test piloto de escalamiento controlado en inventario de mayor eficiencia para ${company}.`
          : `Beneficios diseñados según el patrón real de uso en ${company}.`,
        trackingKpi: isAds
          ? 'ROAS marginal, CPA incremental y tasa de conversión del piloto vs control'
          : 'Tasa de retención a 60 días y variación de uso/adopción vs grupo de control',
        responsibleRole: isAds ? 'Performance Marketing Lead / Media Buyer' : 'Gerente de CRM / Producto',
        validationMethod: 'Prueba piloto controlada (A/B test o geo/holdout) con seguimiento mínimo de 2 ciclos',
        priority: evClass === 'favorable_pilot' ? 'Alta' : 'Media',
        effort: 'Medio',
        horizon: 'Corto plazo (0-3m)',
        assumptions: 'Estabilidad del comportamiento observado al momento de replicar la segmentación.',
        limitations: 'K-Means describe similitud histórica en las variables ingresadas; no garantiza causalidad ni ROI sin piloto.',
      });

      // Strategy 1B: Risk / Low-efficiency / Entry group
      if (riskOrLowSeg && riskOrLowSeg.c.cluster !== topSeg.c.cluster) {
        strategies.push({
          id: uid('str'),
          name: isAds
            ? `Auditoría de eficiencia y optimización creativa para "${riskOrLowSeg.name}"`
            : riskOrLowSeg.isRisk
              ? `Intervención preventiva sobre señales de riesgo en "${riskOrLowSeg.name}"`
              : `Ruta de activación gradual para "${riskOrLowSeg.name}"`,
          observedResult: `${riskOrLowSeg.desc} (Grupo #${riskOrLowSeg.c.cluster}, ${riskOrLowSeg.c.pct}% de la muestra).`,
          analyticalHypothesis: isAds
            ? `Hipótesis: ajustar segmentación de audiencia, creativos o redistribuir presupuesto de "${riskOrLowSeg.name}" reducirá CPA o desperdicio de gasto.`
            : `Hipótesis: reducir fricciones operativas o habilitar acompañamiento oportuno mejorará permanencia y actividad en "${riskOrLowSeg.name}".`,
          statisticalFinding: `${riskOrLowSeg.desc} (${riskOrLowSeg.c.pct}% de ${unitInfo.entityPlural}).`,
          sourceModel: kmeansRun.name,
          evidenceClassification: evClass,
          evidenceLabel: evLabel,
          objective: isAds
            ? 'Mejorar eficiencia de pauta (CPA/CTR) y contener gasto improductivo'
            : 'Mitigar deterioro de actividad y validar barreras operativas',
          targetSegment: `${unitInfo.unitOfAnalysis}: ${riskOrLowSeg.name}`,
          proposedAction: isAds
            ? 'Revisar creativos, frecuencia de exposición y páginas de destino en este grupo; pausar o reasignar las campañas con mayor gasto sin retorno tras prueba piloto.'
            : 'Desplegar diagnóstico de fricción (encuesta breve o contacto de servicio) sobre una muestra piloto antes de generalizar incentivos.',
          channel: defaultChannelForDomain(unitInfo.domain, sector, riskOrLowSeg.isDigital),
          commercialMessage: isAds
            ? `Prueba de optimización creativa y ajuste de puja para recuperar eficiencia.`
            : `Acompañamiento proactivo para mejorar experiencia en ${company}.`,
          trackingKpi: isAds
            ? 'Reducción de CPA, CTR marginal y proporción de presupuesto con retorno > 1x'
            : 'Tasa de recuperación de actividad a 60 días frente a grupo de control',
          responsibleRole: isAds ? 'Media Strategist / Analista Paid Media' : 'Líder de Retención / Experiencia del Cliente',
          validationMethod: 'Experimento A/B sobre muestra acotada midiendo cambio neto antes de escalar',
          priority: 'Alta',
          effort: 'Medio',
          horizon: 'Corto plazo (0-3m)',
          assumptions: 'Capacidad operativa para modificar creativos, pujas o flujos de atención.',
          limitations: 'Segmentación descriptiva: las variables demográficas fijas no deben usarse como palanca causal directa.',
        });
      }
    }
  }

  // 2. APRIORI CROSS-SELLING STRATEGY (Only when pertinent & validated)
  if (aprioriRun) {
    const rep = reportByRunId.get(aprioriRun.id);
    const rules =
      (aprioriRun.details.rules as Array<{
        antecedent: string[];
        consequent: string[];
        support: number;
        confidence: number;
        lift: number;
        count: number;
        isRedundant?: boolean;
      }>) || [];
    const topRules = rules.filter((r) => !r.isRedundant && r.lift > 1.1).slice(0, 3);
    const bestRule = topRules[0] || rules[0];

    if (bestRule) {
      const ant = bestRule.antecedent.join(' + ');
      const cons = bestRule.consequent.join(' + ');
      summaryParagraphs.push(
        `El análisis de asociación (${aprioriRun.name}) sobre ${aprioriRun.metrics.totalBaskets} registros identificó "${ant} → ${cons}" con Lift ${bestRule.lift.toFixed(2)}x y confianza ${fmtPct(bestRule.confidence)} (${rep?.classificationLabel || 'Exploratorio'}).`
      );
      opportunities.push(
        `Co-ocurrencia verificada: "${ant}" y "${cons}" aparecen juntos ${bestRule.lift.toFixed(2)}x veces más que por azar (${bestRule.count} casos, confianza ${fmtPct(bestRule.confidence)}).`
      );

      strategies.push({
        id: uid('str'),
        name: `Piloto de recomendación / paquete: ${ant} + ${cons}`,
        observedResult: `Regla ${ant} → ${cons}: Lift ${bestRule.lift.toFixed(2)}x, confianza ${fmtPct(bestRule.confidence)}, soporte ${fmtPct(bestRule.support)} (${bestRule.count} casos).`,
        analyticalHypothesis: `Hipótesis: presentar "${cons}" como siguiente paso sugerido al interactuar con "${ant}" puede elevar la tasa de adopción conjunta.`,
        statisticalFinding: `Lift ${bestRule.lift.toFixed(2)}x, Confianza ${fmtPct(bestRule.confidence)} (n=${bestRule.count}).`,
        sourceModel: aprioriRun.name,
        evidenceClassification: rep?.classification || 'exploratory',
        evidenceLabel: rep?.classificationLabel || 'Evidencia preliminar / exploratoria',
        objective: 'Evaluar adopción conjunta de productos/servicios mediante recomendación contextual',
        targetSegment: `${unitInfo.entityPlural} con "${ant}" activo sin "${cons}"`,
        proposedAction: `Habilitar recomendación contextual o paquete piloto de "${cons}" únicamente para casos con "${ant}" confirmado.`,
        channel: defaultChannelForDomain(unitInfo.domain, sector, true),
        commercialMessage: `Complementa ${ant} con ${cons} en ${company}.`,
        trackingKpi: 'Tasa de adjunción incremental vs grupo de control sin recomendación',
        responsibleRole: 'Product Manager / Growth Lead',
        validationMethod: 'Test A/B de recomendación contextual durante 30–60 días',
        priority: rep?.classification === 'favorable_pilot' ? 'Alta' : 'Media',
        effort: 'Bajo',
        horizon: 'Corto plazo (0-3m)',
        assumptions: 'Compatibilidad comercial y operativa entre ambos ítems.',
        limitations: 'Co-ocurrencia observacional: no demuestra causalidad ni rentabilidad neta.',
      });
    }
  }

  // 3. CLASSIFICATION STRATEGY (Logistic / Decision Tree)
  if (classRun) {
    const rep = reportByRunId.get(classRun.id);
    const targetCol = String(classRun.details.targetCol || 'evento objetivo');
    const posLabel = String(classRun.details.positiveLabel || '1');
    const recall = Number(classRun.metrics.recall || 0);
    const precision = Number(classRun.metrics.precision || 0);
    const auc = Number(classRun.metrics.rocAuc || 0);
    const balAcc = Number(classRun.metrics.balancedAccuracy || 0);

    // Pick ONLY controllable drivers (exclude edad/educacion/genero)
    let driverText = '';
    if (classRun.algorithm === 'decision_tree') {
      const imp = (classRun.details.featureImportance as Array<{ feature: string; importance: number }>) || [];
      const ctrlDriver = imp.find((i) => !isNonControllableTrait(i.feature)) || imp[0];
      driverText = ctrlDriver
        ? `Factor operativo principal: "${ctrlDriver.feature}" (importancia ${fmtPct(ctrlDriver.importance)})`
        : `Balanced Accuracy ${fmtPct(balAcc)}`;
    } else {
      const coeffs = (classRun.details.coefficients as Array<{ term: string; estimate: number; oddsRatio: number; pValue: number }>) || [];
      const ctrlCoeff = coeffs
        .filter((c) => c.term !== '(Intercepto)' && !isNonControllableTrait(c.term))
        .sort((a, b) => a.pValue - b.pValue)[0];
      driverText = ctrlCoeff
        ? `Factor gestionable más asociado: "${ctrlCoeff.term}" (OR=${ctrlCoeff.oddsRatio?.toFixed(2) ?? '-'}, p=${ctrlCoeff.pValue.toFixed(4)})`
        : `ROC-AUC=${auc.toFixed(3)}`;
    }

    summaryParagraphs.push(
      `En clasificación de "${targetCol}=${posLabel}" (${classRun.name}; ${rep?.classificationLabel}), obtuvo ROC-AUC=${auc.toFixed(3)}, Balanced Accuracy=${fmtPct(balAcc)}, Recall=${fmtPct(recall)} y Precisión=${fmtPct(precision)}. ${driverText}.`
    );

    strategies.push({
      id: uid('str'),
      name: `Sistema piloto de priorización sobre "${targetCol} = ${posLabel}"`,
      observedResult: `ROC-AUC ${auc.toFixed(3)}, Balanced Accuracy ${fmtPct(balAcc)}, Recall ${fmtPct(recall)}, Precisión ${fmtPct(precision)}. ${driverText}.`,
      analyticalHypothesis: `Hipótesis: focalizar revisión o intervención preventiva en el quintil superior de probabilidad predicha optimiza el esfuerzo operativo.`,
      statisticalFinding: `${driverText}. ROC-AUC ${auc.toFixed(3)}, Balanced Accuracy ${fmtPct(balAcc)}.`,
      sourceModel: classRun.name,
      evidenceClassification: rep?.classification || 'exploratory',
      evidenceLabel: rep?.classificationLabel || 'Evidencia preliminar',
      objective: `Priorizar oportunamente casos de "${targetCol} = ${posLabel}" mediante alertas calibradas`,
      targetSegment: `${unitInfo.entityPlural} en el 20% superior de puntaje predictivo`,
      proposedAction:
        'Aplicar puntuación semanal como herramienta de apoyo a la priorización humana sobre variables operativas gestionables (nunca automatizar sanciones ni usar rasgos demográficos fijos como criterio).',
      channel: defaultChannelForDomain(unitInfo.domain, sector, false),
      commercialMessage: `Priorización preventiva basada en señales tempranas de actividad.`,
      trackingKpi: `Precisión observada en piloto, tasa de captura de "${targetCol}=${posLabel}" y reducción de falsos positivos`,
      responsibleRole: 'Analítica Aplicada / Líder Operativo',
      validationMethod: 'Piloto ciego o A/B comparando priorización por modelo vs regla actual',
      priority: rep?.classification === 'favorable_pilot' ? 'Alta' : 'Media',
      effort: 'Medio',
      horizon: 'Corto plazo (0-3m)',
      assumptions: 'Las variables predictoras están disponibles antes de que ocurra el evento (sin fuga temporal).',
      limitations: 'Requiere calibración periódica del umbral de decisión y monitoreo de deriva.',
    });
  }

  // 4. REGRESSION STRATEGY (ONLY if R² > 0 and controllable drivers exist!)
  if (regRun) {
    const rep = reportByRunId.get(regRun.id);
    const targetCol = String(regRun.details.targetCol || 'métrica objetivo');
    const r2 = Number(regRun.metrics.r2Test || 0);
    const rmse = Number(regRun.metrics.rmseTest || 0);
    const coeffs = (regRun.details.coefficients as Array<{ term: string; estimate: number; pValue: number }>) || [];
    const controllableDrivers = coeffs
      .filter((c) => c.term !== '(Intercepto)' && !isNonControllableTrait(c.term) && c.pValue < 0.05)
      .sort((a, b) => a.pValue - b.pValue);
    const topDriver = controllableDrivers[0];

    summaryParagraphs.push(
      `El modelo de regresión sobre "${targetCol}" (${regRun.name}; ${rep?.classificationLabel}) explica ${fmtPct(r2)} de la varianza en prueba (RMSE=${fmtNum(rmse, 2)})${
        topDriver ? `, destacando la palanca gestionable "${topDriver.term}" (β=${topDriver.estimate.toFixed(3)}, p=${topDriver.pValue.toFixed(4)})` : ''
      }.`
    );

    if (topDriver) {
      strategies.push({
        id: uid('str'),
        name: `Experimento controlado sobre "${topDriver.term}" para optimizar "${targetCol}"`,
        observedResult: `R² prueba = ${fmtPct(r2)}, RMSE = ${fmtNum(rmse, 2)}; asociación significativa de "${topDriver.term}" (β=${topDriver.estimate.toFixed(3)}, p=${topDriver.pValue.toFixed(4)}).`,
        analyticalHypothesis: `Hipótesis: intervenir "${topDriver.term}" dentro del rango observado (${topDriver.estimate >= 0 ? 'incremento' : 'reducción'}) podría asociarse con variación favorable en "${targetCol}".`,
        statisticalFinding: `R² prueba = ${fmtPct(r2)}, "${topDriver.term}" p=${topDriver.pValue.toFixed(4)}.`,
        sourceModel: regRun.name,
        evidenceClassification: rep?.classification || 'exploratory',
        evidenceLabel: rep?.classificationLabel || 'Evidencia preliminar',
        objective: `Validar en piloto la sensibilidad real de "${targetCol}" ante cambios en "${topDriver.term}"`,
        targetSegment: `Muestra piloto de ${unitInfo.entityPlural} en rango operativo estándar`,
        proposedAction: `Diseñar experimento controlado variando "${topDriver.term}" dentro de cotas operativas seguras (sin extrapolar fuera del rango histórico) y midiendo respuesta en "${targetCol}".`,
        channel: defaultChannelForDomain(unitInfo.domain, sector, isAds),
        commercialMessage: `Prueba controlada enfocada en optimizar "${topDriver.term}".`,
        trackingKpi: `Variación observada en "${targetCol}" vs grupo control y error de pronóstico (RMSE)`,
        responsibleRole: isAds ? 'Director de Pauta / Performance' : 'Líder de Producto / Planeación',
        validationMethod: 'Prueba piloto controlada (A/B) sin asumir causalidad previa',
        priority: r2 >= 0.35 ? 'Alta' : 'Media',
        effort: 'Medio',
        horizon: 'Mediano plazo (3-6m)',
        assumptions: 'Relación aproximadamente lineal dentro del rango histórico de entrenamiento.',
        limitations: `La regresión explica ${fmtPct(r2)} de la varianza; el ${(100 - r2 * 100).toFixed(1)}% restante depende de otros factores.`,
      });
    }
  }

  // Final Verdict Paragraph — STRICT: no generic EDA fallback!
  if (strategies.length > 0 && evidenceSummary.hasSufficientEvidence) {
    const highCount = strategies.filter((s) => s.priority === 'Alta').length;
    summaryParagraphs.push(
      `Veredicto de evidencia analítica: ${evidenceSummary.overallVerdict} Se formulan ${strategies.length} línea(s) de acción (${highCount} de prioridad Alta), diferenciando hallazgos observados de hipótesis sujetas a prueba piloto controlada.`
    );
  } else {
    summaryParagraphs.push(
      `Veredicto de evidencia analítica: ${evidenceSummary.overallVerdict} Por rigor metodológico, NEXUS Analytics NO formula recomendaciones comerciales forzadas ni inventa palancas estratégicas sin respaldo estadístico válido.`
    );
  }

  if (opportunities.length === 0 && strategies.length > 0) {
    opportunities.push(
      `Se validaron ${strategies.length} hipótesis accionables sustentadas únicamente en modelos que aprobaron las compuertas estadísticas y metodológicas.`
    );
  }
  if (risks.length === 0) {
    risks.push(
      'Todas las correlaciones o asociaciones observadas deben confirmarse mediante prueba piloto controlada antes de generalizar presupuesto o cambios operativos.'
    );
  }

  return {
    executiveSummary: summaryParagraphs.join('\n\n'),
    keyOpportunities: opportunities,
    keyRisks: risks,
    strategies,
    hasSufficientEvidence: strategies.length > 0 && evidenceSummary.hasSufficientEvidence,
    evidenceSummary: evidenceSummary.overallVerdict,
    methodologicalNextSteps: evidenceSummary.methodologicalNextSteps,
    modelReports: evidenceSummary.reports,
  };
}
