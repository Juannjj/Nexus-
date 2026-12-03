import "dotenv/config";
import express, { Request, Response } from "express";
import path from "path";
import { fileURLToPath } from "url";
import { GoogleGenAI, ThinkingLevel, Type } from "@google/genai";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const MODEL_PRIMARY = "gemini-4-hydrogen";
const MODEL_FALLBACK = "gemini-3.1-flash-lite";
const MODEL_CHAIN = [MODEL_PRIMARY, MODEL_FALLBACK] as const;

function getAiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === "MY_GEMINI_API_KEY" || apiKey.trim() === "") {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        "User-Agent": "aistudio-build",
      },
    },
  });
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isTransientGeminiError(err: unknown): boolean {
  const msg = (err instanceof Error ? err.message : String(err)).toLowerCase();
  return (
    msg.includes("503") ||
    msg.includes("unavailable") ||
    msg.includes("high demand") ||
    msg.includes("overloaded") ||
    msg.includes("temporarily") ||
    msg.includes("500") ||
    msg.includes("502") ||
    msg.includes("504") ||
    msg.includes("etimedout") ||
    msg.includes("econnreset") ||
    msg.includes("fetch failed")
  );
}

function isRateLimitError(err: unknown): boolean {
  const msg = (err instanceof Error ? err.message : String(err)).toLowerCase();
  return msg.includes("429") || msg.includes("resource_exhausted");
}

async function generateWithResilience(
  ai: GoogleGenAI,
  request: Omit<Parameters<GoogleGenAI["models"]["generateContent"]>[0], "model">
) {
  let lastError: unknown;

  for (let mIdx = 0; mIdx < MODEL_CHAIN.length; mIdx++) {
    const model = MODEL_CHAIN[mIdx];
    const maxAttempts = 2;

    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      try {
        const mergedConfig =
          model === MODEL_PRIMARY
            ? {
                ...(request.config ?? {}),
                thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
              }
            : request.config;

        return await ai.models.generateContent({
          ...request,
          config: mergedConfig,
          model,
        });
      } catch (err) {
        lastError = err;
        const transient = isTransientGeminiError(err);
        const rateLimit = isRateLimitError(err);

        if (!transient && !rateLimit) {
          throw err;
        }

        const isLastAttemptOnModel = attempt === maxAttempts - 1;
        const isLastModel = mIdx === MODEL_CHAIN.length - 1;

        if (isLastAttemptOnModel && isLastModel) {
          throw err;
        }

        const delayMs = rateLimit ? 900 : 500 * (attempt + 1);
        console.warn(
          `[NEXUS Gemini] ${model} intento ${attempt + 1} falló (${transient ? "503/transitorio" : "429"}). Reintentando${isLastAttemptOnModel ? ` con respaldo ${MODEL_CHAIN[mIdx + 1]}` : ""} en ${delayMs}ms...`
        );
        await sleep(delayMs);
      }
    }
  }

  throw lastError;
}

function handleGeminiError(res: Response, err: unknown) {
  const message = err instanceof Error ? err.message : String(err);
  console.error("[NEXUS Gemini Error]:", message);
  if (message.includes("PERMISSION_DENIED") || message.includes("API_KEY_INVALID") || message.includes("403")) {
    return res.status(403).json({
      error: "Clave API inválida o sin permisos. Verifica tu clave en Configuración > Secretos (Settings > Secrets).",
      code: "API_KEY_ERROR",
    });
  }
  if (message.includes("RESOURCE_EXHAUSTED") || message.includes("429")) {
    return res.status(429).json({
      error: "Se alcanzó temporalmente el límite de consultas a Gemini IA. Espera unos segundos e inténtalo de nuevo.",
      code: "QUOTA_EXCEEDED",
    });
  }
  if (isTransientGeminiError(err)) {
    return res.status(503).json({
      error:
        "Gemini IA está experimentando alta demanda temporal en sus servidores. Reintenta en unos segundos; todos tus análisis estadísticos y modelos locales siguen disponibles.",
      code: "SERVICE_UNAVAILABLE",
    });
  }
  return res.status(500).json({
    error: "No fue posible completar la consulta a Gemini IA en este momento. Intenta nuevamente en unos segundos.",
    code: "GEMINI_ERROR",
  });
}

async function createServer() {
  const app = express();
  app.use(express.json({ limit: "8mb" }));

  // Health endpoint (never exposes secrets)
  app.get("/api/health", (_req: Request, res: Response) => {
    const ai = getAiClient();
    res.json({
      status: "ok",
      aiConfigured: ai !== null,
      model: MODEL_PRIMARY,
      fallbackModel: MODEL_FALLBACK,
    });
  });

  // 1. Business Understanding AI Proposal & Single-Item Regeneration
  app.post("/api/gemini/business-suggestions", async (req: Request, res: Response) => {
    const ai = getAiClient();
    if (!ai) {
      return res.status(503).json({
        error: "GEMINI_API_KEY no configurada en el entorno del servidor. Configúrala en Settings > Secrets.",
        code: "MISSING_API_KEY",
      });
    }

    try {
      const {
        companyName,
        sector,
        description,
        productsServices,
        problemStatement,
        mode,
        focusSection,
        excludeItems,
        dataProfileSummary,
      } = req.body ?? {};
      if (!sector || typeof sector !== "string") {
        return res.status(400).json({ error: "El sector es obligatorio." });
      }

      const section = typeof focusSection === "string" && focusSection.trim() ? focusSection.trim() : "all";
      const exclusionsText =
        Array.isArray(excludeItems) && excludeItems.length > 0
          ? `\nElementos actuales a evitar repetir (genera una alternativa distinta y complementaria):\n- ${excludeItems
              .slice(0, 12)
              .map((x) => String(x).slice(0, 220))
              .join("\n- ")}`
          : "";

      const schemaText =
        Array.isArray(dataProfileSummary) && dataProfileSummary.length > 0
          ? `\nEstructura real de datos cargados (únicamente metadatos, sin inventar cifras fuera de este resumen):\n${JSON.stringify(
              dataProfileSummary
            ).slice(0, 2800)}`
          : "";

      const focusInstruction =
        section === "all"
          ? "Genera una propuesta preliminar integral cubriendo todos los campos del esquema JSON."
          : `Regenera ÚNICAMENTE una alternativa nueva y mejorada para la sección "${section}" (puedes dejar vacíos los demás arreglos o campos no solicitados, enfocándote en entregar 1 propuesta sólida para "${section}").`;

      const hasContextText = Boolean(String(description || "").trim() || String(problemStatement || "").trim());
      const prompt = `Eres un consultor sénior de Business Intelligence y científico de datos en NEXUS Analytics.
Contexto del negocio proporcionado por el usuario:
- Empresa o proyecto: ${String(companyName || "No especificada").slice(0, 120)}
- Sector: ${String(sector).slice(0, 100)}
- Descripción: ${String(description || "No proporcionada todavía (opcional)").slice(0, 900)}
- Productos/Servicios actuales: ${String(productsServices || "Por sugerir").slice(0, 400)}
- Problemática inicial: ${String(problemStatement || "No proporcionada todavía (opcional)").slice(0, 600)}
- Modo de usuario: ${mode === "professional" ? "Profesional" : "Guiado (claro, estructurado y pedagógico)"}
${schemaText}
${exclusionsText}
${
  !hasContextText && schemaText
    ? "\nNOTA IMPORTANTE: El usuario no redactó una problemática detallada aún, pero ya cargó una base de datos. Analiza las columnas reales del resumen y sugiere objetivos analíticos, preguntas de negocio, variables objetivo y reglas pertinentes para esas columnas y su sector."
    : ""
}

Objetivo de esta solicitud:
${focusInstruction}

Reglas estrictas:
1. Presenta todo como PROPUESTA PRELIMINAR SUJETA A VALIDACIÓN HUMANA, nunca como hechos confirmados ni métricas históricas de la empresa.
2. NO inventes cifras históricas, ingresos ficticios ni porcentajes inventados del negocio.
3. Redacta un objetivo general claro ('generalObjective'), objetivos específicos ('analyticalObjectives') e hipótesis analíticas falsables ('analyticalHypotheses') coherentes con las variables reales si existen.
4. En cada pregunta de negocio, recomienda uno o más modelos EXCLUSIVAMENTE entre estos nombres exactos:
   - K-Means Clustering
   - Regresión Lineal Simple
   - Regresión Lineal Múltiple
   - Regresión Logística
   - Árboles de Decisión
   - Apriori
5. En suggestedRules diferencia claramente 'business' (criterio operativo/comercial) de 'statistical' (criterio cuantitativo/distribución). Si hay columnas reales en el resumen de datos, referencia nombres de columnas existentes cuando aplique.
6. Responde completamente en español profesional.`;

      const response = await generateWithResilience(ai, {
        contents: prompt,
        config: {
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              generalObjective: { type: Type.STRING },
              suggestedProductsServices: { type: Type.STRING },
              suggestedTargetAudience: { type: Type.STRING },
              suggestedSuccessCriteria: { type: Type.STRING },
              suggestedConstraints: { type: Type.STRING },
              potentialProblems: { type: Type.ARRAY, items: { type: Type.STRING } },
              analyticalObjectives: { type: Type.ARRAY, items: { type: Type.STRING } },
              analyticalHypotheses: { type: Type.ARRAY, items: { type: Type.STRING } },
              businessQuestions: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    question: { type: Type.STRING },
                    suggestedModel: { type: Type.STRING },
                    suggestedModels: { type: Type.ARRAY, items: { type: Type.STRING } },
                    rationale: { type: Type.STRING },
                  },
                },
              },
              recommendedKpis: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    name: { type: Type.STRING },
                    formulaDescription: { type: Type.STRING },
                    businessValue: { type: Type.STRING },
                  },
                },
              },
              relevantVariables: { type: Type.ARRAY, items: { type: Type.STRING } },
              suggestedRules: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    name: { type: Type.STRING },
                    ruleType: { type: Type.STRING, description: "'business' o 'statistical'" },
                    description: { type: Type.STRING },
                    column: { type: Type.STRING },
                    operator: { type: Type.STRING, description: "'gt', 'gte', 'lt', 'lte', 'between', 'not_null' o 'custom'" },
                  },
                },
              },
              businessApplications: { type: Type.ARRAY, items: { type: Type.STRING } },
            },
          },
        },
      });

      const parsed = JSON.parse((response.text ?? "{}").trim());
      return res.json(parsed);
    } catch (err) {
      return handleGeminiError(res, err);
    }
  });

  // 2. Automatic Dataset Understanding & Intelligent Variable Dictionary (schema + samples only)
  app.post("/api/gemini/understand-dataset", async (req: Request, res: Response) => {
    const ai = getAiClient();
    if (!ai) {
      return res.status(503).json({
        error: "GEMINI_API_KEY no configurada en el entorno del servidor.",
        code: "MISSING_API_KEY",
      });
    }

    try {
      const { tableSummary, businessContext, mode } = req.body ?? {};
      if (!tableSummary || !Array.isArray(tableSummary.columns)) {
        return res.status(400).json({ error: "Se requiere el resumen de columnas de la base de datos." });
      }

      const prompt = `Eres un arquitecto de datos, estadístico aplicado y consultor de Business Intelligence en NEXUS Analytics.
Analiza la estructura y muestras de la ÚNICA base de datos activa del proyecto y explícasela al usuario de forma clara, comprensible y honesta.

Contexto del negocio (puede ser parcial u opcional):
${JSON.stringify(businessContext ?? {}).slice(0, 1200)}

Resumen real de la base de datos (solo esquema, métricas de perfilado y primeras muestras):
${JSON.stringify(tableSummary).slice(0, 6500)}

Modo de usuario: ${mode === "professional" ? "Profesional" : "Guiado (lenguaje claro y didáctico para usuarios sin formación técnica previa)"}

Reglas estrictas:
1. Basa TODAS tus inferencias únicamente en los nombres de columnas, tipos detectados, rangos min/max, conteos de nulos/únicos, hallazgos de calidad multidimensional y muestras reales proporcionadas.
2. Respeta y precisa la unidad de análisis real ('unitOfAnalysis'): por ejemplo, si las filas tienen campaign_id, impresiones, clics o ROAS, la unidad es "Campaña publicitaria" (NO "Cliente"); si tienen customer_id y productos financieros, es "Cliente".
3. NO inventes cifras, ingresos, monedas (COP/USD si no constan explícitamente) ni conclusiones que no estén en el esquema o muestras.
4. Si el significado de alguna columna o la unidad de análisis es ambigua (ej. códigos numéricos, abreviaturas, hallazgos de inconsistencia de embudo o fechas invertidas en 'qualityBreakdown'), indícalo explícitamente en 'uncertainAspects' o 'characteristics'.
5. Para cada columna en 'columnDictionary', sugiere:
   - inferredMeaning: descripción clara en español de qué representa probablemente esa variable según la unidad de análisis real.
   - analyticalUtility: para qué sirve analíticamente (distinguiendo si es métrica derivada por fórmula como CTR/CPA/ROAS, atributo demográfico no controlable como edad/educación, identificador o fecha).
   - suggestedType: uno de exactamente: 'numeric_continuous', 'numeric_discrete', 'categorical_nominal', 'categorical_ordinal', 'binary', 'temporal', 'identifier', 'text'. Nunca clasifiques un código numérico o ID como variable cuantitativa continua, ni una métrica publicitaria/financiera como ID.
6. Responde completamente en español.`;

      const response = await generateWithResilience(ai, {
        contents: prompt,
        config: {
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              summary: { type: Type.STRING },
              rowRepresents: { type: Type.STRING },
              unitOfAnalysis: { type: Type.STRING },
              characteristics: { type: Type.ARRAY, items: { type: Type.STRING } },
              answerableQuestions: { type: Type.ARRAY, items: { type: Type.STRING } },
              opportunities: { type: Type.ARRAY, items: { type: Type.STRING } },
              uncertainAspects: { type: Type.ARRAY, items: { type: Type.STRING } },
              columnDictionary: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    columnName: { type: Type.STRING },
                    inferredMeaning: { type: Type.STRING },
                    analyticalUtility: { type: Type.STRING },
                    suggestedType: { type: Type.STRING },
                  },
                },
              },
            },
          },
        },
      });

      return res.json(JSON.parse((response.text ?? "{}").trim()));
    } catch (err) {
      return handleGeminiError(res, err);
    }
  });

  // 2b. Optional Smart Context Blueprint for Single-Table Synthetic Dataset
  app.post("/api/gemini/synthetic-blueprint", async (req: Request, res: Response) => {
    const ai = getAiClient();
    if (!ai) {
      return res.status(503).json({ error: "GEMINI_API_KEY no configurada.", code: "MISSING_API_KEY" });
    }

    try {
      const { sector, companyName, description, problemStatement } = req.body ?? {};
      const prompt = `Eres un diseñador de escenarios analíticos de NEXUS Analytics.
Genera una personalización léxica realista (en español) para construir UNA única base de datos sintética coherente del sector "${String(sector || "Otro").slice(0, 80)}".
Contexto proporcionado (puede estar vacío):
- Empresa: ${String(companyName || "Empresa ejemplo").slice(0, 120)}
- Descripción: ${String(description || "").slice(0, 600)}
- Problemática: ${String(problemStatement || "").slice(0, 500)}

Devuelve nombres realistas para:
- tableName (snake_case corto, sin espacios, ej. clientes_retail_sintetico)
- entityLabel (ej. Cliente, Paciente, Estudiante, Pedido)
- regions (4 zonas/ciudades o sedes reales de ejemplo)
- segments (3 niveles o categorías de segmento)
- channels (3 canales de atención o venta)
- products (5 nombres cortos de productos/servicios en snake_case para columnas binarias de adopción/canasta, sin tildes ni espacios)
- primaryMetricLabel (nombre corto snake_case de métrica económica o de volumen, ej. gasto_mensual)
- secondaryMetricLabel (nombre corto snake_case de métrica de frecuencia o actividad, ej. frecuencia_mensual)
- binaryOutcomeLabel (nombre corto snake_case del evento objetivo binario, ej. recompra_o_retencion)
- suggestedDescription y suggestedProblem (breves, en español, aclarando contexto ejemplo).`;

      const response = await generateWithResilience(ai, {
        contents: prompt,
        config: {
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              tableName: { type: Type.STRING },
              entityLabel: { type: Type.STRING },
              regions: { type: Type.ARRAY, items: { type: Type.STRING } },
              segments: { type: Type.ARRAY, items: { type: Type.STRING } },
              channels: { type: Type.ARRAY, items: { type: Type.STRING } },
              products: { type: Type.ARRAY, items: { type: Type.STRING } },
              primaryMetricLabel: { type: Type.STRING },
              secondaryMetricLabel: { type: Type.STRING },
              binaryOutcomeLabel: { type: Type.STRING },
              suggestedDescription: { type: Type.STRING },
              suggestedProblem: { type: Type.STRING },
            },
          },
        },
      });

      return res.json(JSON.parse((response.text ?? "{}").trim()));
    } catch (err) {
      return handleGeminiError(res, err);
    }
  });

  // 3. EDA Interpretation (receives aggregated stats only)
  app.post("/api/gemini/interpret-eda", async (req: Request, res: Response) => {
    const ai = getAiClient();
    if (!ai) {
      return res.status(503).json({ error: "GEMINI_API_KEY no configurada.", code: "MISSING_API_KEY" });
    }

    try {
      const { businessContext, statsSummary, correlations, ruleViolations, mode, unitOfAnalysis } = req.body ?? {};
      const prompt = `Eres un científico de datos y estadístico aplicado. Analiza ÚNICAMENTE las estadísticas descriptivas reales proporcionadas.
Reglas estrictas:
- Diferencia explícitamente un HALLAZGO OBSERVADO (hecho respaldado por los números) de una HIPÓTESIS EMPRESARIAL (conjetura que requiere validación).
- Nunca interpretes correlación como causalidad.
- NO celebres tautologías matemáticas (ej. CTR con clics/impresiones, CPA con gasto/conversiones, ROAS con ingresos/gasto o variables _zscore/_minmax con su original) como descubrimientos de negocio.
- No inventes métricas que no aparezcan en el resumen y respeta la unidad de análisis: ${String(unitOfAnalysis || "Registro individual")}.
- Modo: ${mode === "professional" ? "Profesional ejecutivo" : "Guiado pedagógico"}

Contexto: ${JSON.stringify(businessContext ?? {}).slice(0, 1000)}
Estadísticas reales: ${JSON.stringify(statsSummary ?? []).slice(0, 4000)}
Correlaciones destacadas: ${JSON.stringify(correlations ?? []).slice(0, 1800)}
Alertas de reglas de negocio: ${JSON.stringify(ruleViolations ?? []).slice(0, 1000)}`;

      const response = await generateWithResilience(ai, {
        contents: prompt,
        config: {
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              findings: { type: Type.ARRAY, items: { type: Type.STRING }, description: "Hallazgos estrictamente observados en los datos" },
              patterns: { type: Type.ARRAY, items: { type: Type.STRING } },
              anomalies: { type: Type.ARRAY, items: { type: Type.STRING } },
              hypotheses: { type: Type.ARRAY, items: { type: Type.STRING }, description: "Hipótesis empresariales a validar" },
              opportunities: { type: Type.ARRAY, items: { type: Type.STRING } },
              risks: { type: Type.ARRAY, items: { type: Type.STRING } },
              additionalQuestions: { type: Type.ARRAY, items: { type: Type.STRING } },
              preliminaryRecommendations: { type: Type.ARRAY, items: { type: Type.STRING } },
            },
          },
        },
      });

      return res.json(JSON.parse((response.text ?? "{}").trim()));
    } catch (err) {
      return handleGeminiError(res, err);
    }
  });

  // 4. ML Model Interpretation & Cluster Personification (real computed results only)
  app.post("/api/gemini/interpret-model", async (req: Request, res: Response) => {
    const ai = getAiClient();
    if (!ai) {
      return res.status(503).json({ error: "GEMINI_API_KEY no configurada.", code: "MISSING_API_KEY" });
    }

    try {
      const { modelType, businessContext, modelResults, mode, unitOfAnalysis, evidenceValidation } = req.body ?? {};
      const prompt = `Eres un ingeniero de Machine Learning y consultor de Estrategia Analítica en NEXUS Analytics.
Interpreta los resultados REALES calculados por el motor estadístico para el modelo: ${String(modelType)}.
Unidad de análisis real: ${String(unitOfAnalysis || modelResults?.unitOfAnalysis || "Registro analítico")}.
Validación de evidencia de 5 compuertas: ${JSON.stringify(evidenceValidation ?? modelResults?.evidenceValidation ?? {}).slice(0, 1800)}

Reglas estrictas:
- Cita únicamente las métricas, coeficientes, centroides, reglas o importancias presentes en el JSON proporcionado.
- Nunca inventes porcentajes de ingresos, ROI ni impacto financiero no calculado.
- No confundas asociación o correlación con causalidad.
- RIGOR CRÍTICO: Si 'evidenceValidation.supportsCommercialAction' es false, o si en regresión R² de prueba es negativo (< 0), o si Apriori fue marcado 'not_pertinent' (ej. ítems demográficos), explica HONESTAMENTE por qué el modelo NO es apto para decisiones comerciales, deja 'strategicActions' como arreglo vacío [] y no fuerces recomendaciones comerciales optimistas.
- Distingue factores gestionables/operativos de rasgos no controlables (ej. edad, educación, género, estado_civil): NUNCA sugieras modificar atributos demográficos como acción operativa.
- Si es K-Means, construye fichas de personificación de cada segmento fieles a la unidad de análisis "${String(unitOfAnalysis || "Registro")}" (por ejemplo, si son Campañas publicitarias, nómbralas como perfiles de campaña, NO como clientes) y sustentadas en centroides originales y tamaños reales.
- Modo: ${mode === "professional" ? "Profesional" : "Guiado (incluye explicación didáctica)"}

Contexto empresarial: ${JSON.stringify(businessContext ?? {}).slice(0, 1000)}
Resultados reales del modelo: ${JSON.stringify(modelResults ?? {}).slice(0, 6000)}`;

      const response = await generateWithResilience(ai, {
        contents: prompt,
        config: {
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              statisticalInterpretation: { type: Type.STRING },
              businessInterpretation: { type: Type.STRING },
              limitations: { type: Type.ARRAY, items: { type: Type.STRING } },
              segmentPersonas: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    clusterIndex: { type: Type.INTEGER },
                    commercialName: { type: Type.STRING },
                    description: { type: Type.STRING },
                    keyCharacteristics: { type: Type.ARRAY, items: { type: Type.STRING } },
                    potentialNeeds: { type: Type.ARRAY, items: { type: Type.STRING } },
                    commercialOpportunities: { type: Type.ARRAY, items: { type: Type.STRING } },
                    recommendedChannels: { type: Type.ARRAY, items: { type: Type.STRING } },
                    communicationMessage: { type: Type.STRING },
                  },
                },
              },
              strategicActions: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    title: { type: Type.STRING },
                    targetAudience: { type: Type.STRING },
                    action: { type: Type.STRING },
                    channel: { type: Type.STRING },
                    kpi: { type: Type.STRING },
                    priority: { type: Type.STRING },
                  },
                },
              },
            },
          },
        },
      });

      return res.json(JSON.parse((response.text ?? "{}").trim()));
    } catch (err) {
      return handleGeminiError(res, err);
    }
  });

  // 5. Business Intelligence & Strategy Matrix Synthesis
  app.post("/api/gemini/strategies", async (req: Request, res: Response) => {
    const ai = getAiClient();
    if (!ai) {
      return res.status(503).json({ error: "GEMINI_API_KEY no configurada.", code: "MISSING_API_KEY" });
    }

    try {
      const { businessContext, kpis, modelsSummary, edaFindings, unitOfAnalysis, traceabilitySummary, evidenceOverview } = req.body ?? {};
      const actionableModels = Array.isArray(modelsSummary)
        ? modelsSummary.filter((m: { supportsCommercialAction?: boolean; isStale?: boolean }) => m.supportsCommercialAction !== false && !m.isStale)
        : [];
      const prompt = `Eres un director de Business Intelligence y Científico de Datos Sénior.
Sintetiza únicamente los resultados reales y metodológicamente válidos del proyecto para formular estrategias accionables.
Unidad de análisis: ${String(unitOfAnalysis || "Registro analítico")}.
Trazabilidad de muestra: ${String(traceabilitySummary || "No especificada")}.
Resumen de compuertas de evidencia: ${JSON.stringify(evidenceOverview ?? {}).slice(0, 1200)}

Reglas estrictas:
- SOLAMENTE genera estrategias a partir de modelos que aprobaron la validación de evidencia ('supportsCommercialAction: true' y no desactualizados). Modelos válidos disponibles: ${actionableModels.length}.
- Si hay 0 modelos válidos disponibles, DEBES devolver 'strategies: []' (arreglo vacío) y redactar un 'executiveSummary' y 'keyRisks' honestos explicando por qué la evidencia actual es insuficiente o metodológicamente cuestionable, sin inventar recomendaciones comerciales.
- Cada estrategia debe diferenciar claramente 'observedResult' (dato real observado), 'analyticalHypothesis' (conjetura a validar en piloto A/B), 'responsibleRole' y 'validationMethod'.
- NUNCA propongas intervenir rasgos demográficos no controlables (edad, educación, género, estado civil) como palanca operativa.
- Diferencia impacto esperado cualitativo (mediante piloto controlado) de impacto financiero calculado; NO inventes porcentajes de ROI o dólares si no constan en los datos.

Contexto: ${JSON.stringify(businessContext ?? {}).slice(0, 1000)}
KPIs: ${JSON.stringify(kpis ?? []).slice(0, 1500)}
Hallazgos EDA: ${JSON.stringify(edaFindings ?? []).slice(0, 1500)}
Resumen completo de modelos ejecutados (incluye estado de validación): ${JSON.stringify(modelsSummary ?? []).slice(0, 4500)}`;

      const response = await generateWithResilience(ai, {
        contents: prompt,
        config: {
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              executiveSummary: { type: Type.STRING },
              keyRisks: { type: Type.ARRAY, items: { type: Type.STRING } },
              keyOpportunities: { type: Type.ARRAY, items: { type: Type.STRING } },
              strategies: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    name: { type: Type.STRING },
                    statisticalFinding: { type: Type.STRING },
                    observedResult: { type: Type.STRING },
                    analyticalHypothesis: { type: Type.STRING },
                    sourceModel: { type: Type.STRING },
                    objective: { type: Type.STRING },
                    targetSegment: { type: Type.STRING },
                    proposedAction: { type: Type.STRING },
                    channel: { type: Type.STRING },
                    commercialMessage: { type: Type.STRING },
                    trackingKpi: { type: Type.STRING },
                    responsibleRole: { type: Type.STRING },
                    validationMethod: { type: Type.STRING },
                    priority: { type: Type.STRING, description: "'Alta', 'Media' o 'Baja'" },
                    effort: { type: Type.STRING, description: "'Bajo', 'Medio' o 'Alto'" },
                    horizon: { type: Type.STRING, description: "'Corto plazo (0-3m)', 'Mediano plazo (3-6m)' o 'Largo plazo (6-12m)'" },
                    assumptions: { type: Type.STRING },
                    limitations: { type: Type.STRING },
                  },
                },
              },
            },
          },
        },
      });

      return res.json(JSON.parse((response.text ?? "{}").trim()));
    } catch (err) {
      return handleGeminiError(res, err);
    }
  });

  // 6. NEXUS Intelligence Conversational Assistant
  app.post("/api/gemini/chat", async (req: Request, res: Response) => {
    const ai = getAiClient();
    if (!ai) {
      return res.status(503).json({ error: "GEMINI_API_KEY no configurada.", code: "MISSING_API_KEY" });
    }

    try {
      const { messages, projectContext, mode, activeModule } = req.body ?? {};
      if (!Array.isArray(messages) || messages.length === 0) {
        return res.status(400).json({ error: "Se requiere al menos un mensaje." });
      }

      const systemInstruction = `Eres NEXUS Intelligence, el asistente experto de NEXUS Analytics (científico de datos, tutor académico de la Universidad del Rosario y consultor de Business Intelligence).
Modo actual del usuario: ${mode === "professional" ? "Modo Profesional (directo, técnico, enfocado en hallazgos, rigor estadístico y decisiones)" : "Modo Guiado (pedagógico, explica conceptos paso a paso y justifica métodos)"}.
Módulo activo en pantalla: ${String(activeModule || "inicio")}.

Contexto autorizado del proyecto activo (NO inventes métricas fuera de este contexto; si falta información, dilo claramente):
${JSON.stringify(projectContext ?? {}).slice(0, 7500)}

Reglas de comportamiento:
1. Fundamenta todas tus respuestas en los datos y resultados reales de la base de datos activa proporcionada arriba.
2. El proyecto trabaja con una única base de datos activa. Ayuda al usuario a comprender su estructura, diccionario de variables, calidad, hallazgos estadísticos y modelos de Machine Learning.
3. Si sugieres acciones que modifiquen datos, eliminen registros, ejecuten transformaciones, cambien reglas o entrenen modelos, indica explícitamente que requiere confirmación del usuario antes de ejecutarse.
4. No confundas correlación con causalidad ni inactividad temporal con abandono definitivo.
5. Responde en español claro, estructurado y sin rellenos innecesarios.`;

      const latestUserMessage = String(messages[messages.length - 1]?.content ?? "");
      const historyText = messages
        .slice(0, -1)
        .slice(-8)
        .map((m: { role: string; content: string }) => `${m.role === "user" ? "Usuario" : "NEXUS Intelligence"}: ${String(m.content).slice(0, 1200)}`)
        .join("\n");

      const fullPrompt = historyText
        ? `Historial reciente de la conversación:\n${historyText}\n\nNueva consulta del usuario:\n${latestUserMessage}`
        : latestUserMessage;

      const response = await generateWithResilience(ai, {
        contents: fullPrompt,
        config: {
          systemInstruction,
        },
      });

      return res.json({
        reply: response.text ?? "No se pudo generar una respuesta en este momento.",
      });
    } catch (err) {
      return handleGeminiError(res, err);
    }
  });

  // Vite dev middleware or production static build
  if (process.env.NODE_ENV !== "production") {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, "dist");
    app.use(express.static(distPath));
    app.get("*", (_req: Request, res: Response) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`NEXUS Analytics server running at http://0.0.0.0:${PORT}`);
  });
}

createServer().catch((err) => {
  console.error("Failed to start NEXUS Analytics server:", err);
  process.exit(1);
});
