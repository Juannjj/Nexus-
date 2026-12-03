import React, { useState } from 'react';
import {
  ArrowRight,
  BarChart3,
  Bot,
  CheckCircle2,
  Cpu,
  Database,
  FileDown,
  Layers,
  LineChart,
  Moon,
  Play,
  Sun,
} from 'lucide-react';
import { useNexus } from '../../context/NexusContext';
import { ModuleId, SectorId } from '../../types/nexus';
import { NexusMark } from '../ui/CommonUi';

type PreviewTab = 'clustering' | 'regression' | 'crisp';

const ML_MODELS_SHOWCASE = [
  {
    id: 'kmeans',
    name: 'K-Means Clustering',
    category: 'Segmentación no supervisada',
    description:
      'Agrupa clientes, productos u operaciones por similitud multivariable utilizando escalamiento y evaluación por Codo, Silueta y Gap Statistic.',
    application: 'Segmentación de portafolios, arquetipos comerciales y personalización de ofertas.',
    svg: (
      <svg viewBox="0 0 220 110" className="w-full h-28" aria-hidden="true">
        <line x1="20" y1="92" x2="200" y2="92" stroke="rgba(255,255,255,0.14)" strokeWidth="1" />
        <line x1="20" y1="16" x2="20" y2="92" stroke="rgba(255,255,255,0.14)" strokeWidth="1" />
        {/* Cluster 1 */}
        <circle cx="58" cy="68" r="22" fill="#A6192E" fillOpacity="0.16" stroke="#A6192E" strokeOpacity="0.45" strokeDasharray="3 3" />
        <circle cx="48" cy="72" r="3" fill="#E14D63" />
        <circle cx="56" cy="62" r="3" fill="#E14D63" />
        <circle cx="67" cy="74" r="3" fill="#E14D63" />
        <circle cx="58" cy="68" r="4.5" fill="#FFFFFF" stroke="#A6192E" strokeWidth="2" />
        {/* Cluster 2 */}
        <circle cx="118" cy="38" r="20" fill="#14B8A6" fillOpacity="0.14" stroke="#14B8A6" strokeOpacity="0.45" strokeDasharray="3 3" />
        <circle cx="110" cy="34" r="3" fill="#2DD4BF" />
        <circle cx="124" cy="44" r="3" fill="#2DD4BF" />
        <circle cx="122" cy="30" r="3" fill="#2DD4BF" />
        <circle cx="118" cy="38" r="4.5" fill="#FFFFFF" stroke="#14B8A6" strokeWidth="2" />
        {/* Cluster 3 */}
        <circle cx="172" cy="64" r="21" fill="#60A5FA" fillOpacity="0.14" stroke="#60A5FA" strokeOpacity="0.45" strokeDasharray="3 3" />
        <circle cx="164" cy="58" r="3" fill="#93C5FD" />
        <circle cx="178" cy="70" r="3" fill="#93C5FD" />
        <circle cx="176" cy="56" r="3" fill="#93C5FD" />
        <circle cx="172" cy="64" r="4.5" fill="#FFFFFF" stroke="#60A5FA" strokeWidth="2" />
      </svg>
    ),
  },
  {
    id: 'simple_linear',
    name: 'Regresión lineal simple',
    category: 'Modelamiento bivariado',
    description:
      'Cuantifica la relación lineal directa entre un predictor y una variable continua objetivo con intervalos de confianza y análisis de residuos.',
    application: 'Elasticidad precio-demanda, impacto de frecuencia en gasto y estimación base.',
    svg: (
      <svg viewBox="0 0 220 110" className="w-full h-28" aria-hidden="true">
        <line x1="20" y1="92" x2="200" y2="92" stroke="rgba(255,255,255,0.14)" strokeWidth="1" />
        <line x1="20" y1="16" x2="20" y2="92" stroke="rgba(255,255,255,0.14)" strokeWidth="1" />
        <polygon points="32,86 190,34 190,18 32,72" fill="#A6192E" fillOpacity="0.18" />
        <line x1="32" y1="79" x2="190" y2="26" stroke="#E14D63" strokeWidth="2.2" />
        <circle cx="46" cy="72" r="3" fill="#E4E4E7" />
        <circle cx="68" cy="68" r="3" fill="#E4E4E7" />
        <circle cx="94" cy="53" r="3" fill="#E4E4E7" />
        <circle cx="118" cy="54" r="3" fill="#E4E4E7" />
        <circle cx="144" cy="40" r="3" fill="#E4E4E7" />
        <circle cx="172" cy="31" r="3" fill="#E4E4E7" />
      </svg>
    ),
  },
  {
    id: 'multiple_linear',
    name: 'Regresión lineal múltiple',
    category: 'Predicción continua multivariable',
    description:
      'Estima valores continuos combinando múltiples variables numéricas y categóricas con diagnóstico de multicolinealidad VIF y R² ajustado.',
    application: 'Proyección de ingresos por cliente, planeación de inventario y ticket esperado.',
    svg: (
      <svg viewBox="0 0 220 110" className="w-full h-28" aria-hidden="true">
        <rect x="28" y="22" width="112" height="12" rx="3" fill="#A6192E" fillOpacity="0.85" />
        <rect x="28" y="42" width="84" height="12" rx="3" fill="#E14D63" fillOpacity="0.65" />
        <rect x="28" y="62" width="142" height="12" rx="3" fill="#2DD4BF" fillOpacity="0.7" />
        <rect x="28" y="82" width="60" height="12" rx="3" fill="rgba(255,255,255,0.28)" />
        <line x1="28" y1="16" x2="28" y2="98" stroke="rgba(255,255,255,0.22)" strokeWidth="1" />
        <text x="148" y="31" fontSize="9" fill="rgba(255,255,255,0.65)" fontFamily="JetBrains Mono, monospace">β1</text>
        <text x="120" y="51" fontSize="9" fill="rgba(255,255,255,0.65)" fontFamily="JetBrains Mono, monospace">β2</text>
        <text x="176" y="71" fontSize="9" fill="rgba(255,255,255,0.65)" fontFamily="JetBrains Mono, monospace">β3</text>
      </svg>
    ),
  },
  {
    id: 'logistic',
    name: 'Regresión logística',
    category: 'Clasificación probabilística',
    description:
      'Modela la probabilidad de un evento binario mediante función sigmoide, Odds Ratios, matriz de confusión y curva ROC-AUC.',
    application: 'Riesgo de fuga o inactividad, propensión de compra y aprobación crediticia.',
    svg: (
      <svg viewBox="0 0 220 110" className="w-full h-28" aria-hidden="true">
        <line x1="20" y1="90" x2="200" y2="90" stroke="rgba(255,255,255,0.14)" strokeWidth="1" />
        <line x1="20" y1="54" x2="200" y2="54" stroke="rgba(255,255,255,0.12)" strokeDasharray="4 4" strokeWidth="1" />
        <path
          d="M 26 86 C 84 86, 98 20, 194 20"
          fill="none"
          stroke="#E14D63"
          strokeWidth="2.4"
        />
        <circle cx="48" cy="84" r="3" fill="rgba(255,255,255,0.5)" />
        <circle cx="70" cy="82" r="3" fill="rgba(255,255,255,0.5)" />
        <circle cx="110" cy="54" r="4" fill="#FFFFFF" stroke="#A6192E" strokeWidth="2" />
        <circle cx="152" cy="23" r="3" fill="#2DD4BF" />
        <circle cx="178" cy="21" r="3" fill="#2DD4BF" />
      </svg>
    ),
  },
  {
    id: 'decision_tree',
    name: 'Árboles de decisión',
    category: 'Reglas jerárquicas CART',
    description:
      'Construye reglas interpretables paso a paso con criterio Gini o Entropía, control de profundidad y post-poda validada.',
    application: 'Reglas de priorización comercial, alertas tempranas y diagnóstico transparente.',
    svg: (
      <svg viewBox="0 0 220 110" className="w-full h-28" aria-hidden="true">
        <line x1="110" y1="26" x2="66" y2="54" stroke="rgba(255,255,255,0.28)" strokeWidth="1.5" />
        <line x1="110" y1="26" x2="154" y2="54" stroke="rgba(255,255,255,0.28)" strokeWidth="1.5" />
        <line x1="66" y1="62" x2="44" y2="88" stroke="rgba(255,255,255,0.24)" strokeWidth="1.5" />
        <line x1="66" y1="62" x2="88" y2="88" stroke="rgba(255,255,255,0.24)" strokeWidth="1.5" />
        <line x1="154" y1="62" x2="132" y2="88" stroke="rgba(255,255,255,0.24)" strokeWidth="1.5" />
        <line x1="154" y1="62" x2="176" y2="88" stroke="rgba(255,255,255,0.24)" strokeWidth="1.5" />
        <rect x="88" y="14" width="44" height="16" rx="4" fill="#A6192E" />
        <rect x="46" y="48" width="40" height="16" rx="4" fill="#262934" stroke="rgba(255,255,255,0.25)" />
        <rect x="134" y="48" width="40" height="16" rx="4" fill="#262934" stroke="rgba(255,255,255,0.25)" />
        <circle cx="44" cy="90" r="6" fill="#2DD4BF" />
        <circle cx="88" cy="90" r="6" fill="#E14D63" />
        <circle cx="132" cy="90" r="6" fill="#2DD4BF" />
        <circle cx="176" cy="90" r="6" fill="#93C5FD" />
      </svg>
    ),
  },
  {
    id: 'apriori',
    name: 'Apriori',
    category: 'Reglas de asociación',
    description:
      'Descubre combinaciones frecuentes de productos o servicios evaluando Soporte, Confianza y Lift en canastas reales.',
    application: 'Cross-selling financiero, diseño de combos gastronómicos y arquitectura de retail.',
    svg: (
      <svg viewBox="0 0 220 110" className="w-full h-28" aria-hidden="true">
        <line x1="56" y1="36" x2="112" y2="54" stroke="#E14D63" strokeWidth="2" />
        <line x1="56" y1="78" x2="112" y2="54" stroke="rgba(255,255,255,0.28)" strokeWidth="1.5" />
        <line x1="112" y1="54" x2="170" y2="34" stroke="#2DD4BF" strokeWidth="2" />
        <line x1="112" y1="54" x2="170" y2="76" stroke="rgba(255,255,255,0.25)" strokeWidth="1.5" />
        <circle cx="56" cy="36" r="11" fill="#262934" stroke="#E14D63" strokeWidth="2" />
        <circle cx="56" cy="78" r="11" fill="#262934" stroke="rgba(255,255,255,0.3)" strokeWidth="1.5" />
        <circle cx="112" cy="54" r="14" fill="#A6192E" />
        <circle cx="170" cy="34" r="11" fill="#262934" stroke="#2DD4BF" strokeWidth="2" />
        <circle cx="170" cy="76" r="11" fill="#262934" stroke="rgba(255,255,255,0.3)" strokeWidth="1.5" />
      </svg>
    ),
  },
];

const CRISP_PHASES = [
  {
    num: '01',
    title: 'Comprensión del negocio',
    english: 'Business Understanding',
    summary: 'Alineación entre objetivos estratégicos, viabilidad de datos y reglas operativas.',
    deliverables: ['Problemática y objetivos medibles', 'Evaluación de viabilidad sobre variables reales', 'Reglas empresariales vs estadísticas'],
    module: 'business' as ModuleId,
  },
  {
    num: '02',
    title: 'Comprensión de los datos',
    english: 'Data Understanding',
    summary: 'Carga de una base única con diagnóstico automático, interpretación asistida por IA y diccionario inteligente de variables.',
    deliverables: ['Carga CSV/XLSX/TXT o base sintética adaptativa', 'Diccionario inteligente de variables y calidad', 'Estadística descriptiva, boxplots, correlaciones y KPIs'],
    module: 'data' as ModuleId,
  },
  {
    num: '03',
    title: 'Preparación de los datos',
    english: 'Data Preparation',
    summary: 'Limpieza reproducible, escalamiento explícito e ingeniería de variables sin fuga de información.',
    deliverables: ['Imputación, Winsorización y Min-Max / Z-score', 'Codificación One-Hot y extracción temporal', 'Detector preventivo de Data Leakage'],
    module: 'preparation' as ModuleId,
  },
  {
    num: '04',
    title: 'Modelamiento',
    english: 'Modeling',
    summary: 'Entrenamiento real de seis algoritmos estadísticos y de Machine Learning con particiones reproducibles.',
    deliverables: ['K-Means, Regresiones Lineales y Logística', 'Árboles CART con post-poda en validación', 'Reglas de asociación Apriori'],
    module: 'ml' as ModuleId,
  },
  {
    num: '05',
    title: 'Evaluación',
    english: 'Evaluation',
    summary: 'Comparación metodológicamente compatible, control de modelos desactualizados y cruce entre modelos.',
    deliverables: ['Comparativas por familia de problema', 'Alertas automáticas de versión de tabla', 'Cruce de segmentos con indicadores de resultado'],
    module: 'evaluation' as ModuleId,
  },
  {
    num: '06',
    title: 'Despliegue',
    english: 'Deployment',
    summary: 'Síntesis estratégica de hallazgos, matriz de priorización y exportación ejecutiva y académica.',
    deliverables: ['Planes de acción y KPIs de seguimiento', 'Asistente NEXUS Intelligence contextualizado', 'Informes PDF (18 y 9 secciones), XLSX y CSV'],
    module: 'bi' as ModuleId,
  },
];

const SECTOR_PROFILES: Array<{
  id: SectorId;
  label: string;
  unit: string;
  kpis: string[];
  questions: string[];
  models: string[];
}> = [
  {
    id: 'Financiero',
    label: 'Finanzas',
    unit: 'Cliente / Cuenta',
    kpis: ['Volumen transaccional neto', 'Tasa de inactividad Q4', 'Ticket promedio por canal'],
    questions: [
      '¿Qué perfiles de clientes concentran el mayor valor y riesgo de inactividad?',
      '¿Qué productos financieros suelen coexistir para campañas de cross-selling?',
    ],
    models: ['K-Means Clustering', 'Regresión Logística', 'Apriori'],
  },
  {
    id: 'Gastronomía',
    label: 'Gastronomía',
    unit: 'Comensal / Orden',
    kpis: ['Ticket promedio por mesa', 'Frecuencia de recompra mensual', 'Margen por categoría de plato'],
    questions: [
      '¿Qué entradas, platos y bebidas generan mayor Lift para diseñar combos rentables?',
      '¿Qué diferencias existen entre clientes de salón y domicilio?',
    ],
    models: ['Apriori', 'K-Means Clustering', 'Regresión Lineal Múltiple'],
  },
  {
    id: 'Retail',
    label: 'Retail',
    unit: 'Comprador / Canasta',
    kpis: ['Unidades por factura (UPT)', 'Rotación por categoría', 'Retención trimestral'],
    questions: [
      '¿Qué categorías impulsan la venta cruzada en fin de semana?',
      '¿Qué variables predicen el gasto total por visita?',
    ],
    models: ['Apriori', 'Regresión Lineal Múltiple', 'Árboles de Decisión'],
  },
  {
    id: 'Telecomunicaciones',
    label: 'Telecomunicaciones',
    unit: 'Suscriptor / Línea',
    kpis: ['ARPU mensual', 'Tasa de cancelación (Churn)', 'Uso de datos vs plan'],
    questions: [
      '¿Qué señales tempranas anticipan la baja de un suscriptor?',
      '¿Cómo segmentar usuarios según consumo de voz, datos y soporte?',
    ],
    models: ['Regresión Logística', 'Árboles de Decisión', 'K-Means Clustering'],
  },
  {
    id: 'Salud',
    label: 'Salud',
    unit: 'Paciente / Atención',
    kpis: ['Tasa de reingreso a 30 días', 'Adherencia a controles', 'Tiempo promedio de atención'],
    questions: [
      '¿Qué factores clínicos y operativos se asocian a un mayor riesgo de reingreso?',
      '¿Qué perfiles de pacientes requieren seguimiento preventivo prioritario?',
    ],
    models: ['Regresión Logística', 'Árboles de Decisión', 'K-Means Clustering'],
  },
  {
    id: 'Manufactura',
    label: 'Manufactura',
    unit: 'Lote / Línea de producción',
    kpis: ['Tasa de defectos por lote', 'Rendimiento OEE', 'Variabilidad de ciclo'],
    questions: [
      '¿Qué parámetros operativos explican el incremento de merma o reprocesos?',
      '¿Qué combinaciones de condiciones anticipan fallas de calidad?',
    ],
    models: ['Regresión Lineal Múltiple', 'Árboles de Decisión', 'Regresión Lineal Simple'],
  },
  {
    id: 'Logística',
    label: 'Logística',
    unit: 'Envío / Ruta',
    kpis: ['Entregas a tiempo (OTIF)', 'Costo por kilómetro', 'Tiempo en tránsito'],
    questions: [
      '¿Qué rutas y variables explican los retrasos en última milla?',
      '¿Cómo agrupar zonas de despacho según densidad y complejidad operativa?',
    ],
    models: ['Regresión Logística', 'Regresión Lineal Múltiple', 'K-Means Clustering'],
  },
  {
    id: 'Otro',
    label: 'Otros sectores',
    unit: 'Entidad configurable',
    kpis: ['KPIs personalizados por variable', 'Calidad de datos integral', 'Indicadores de dispersión'],
    questions: [
      '¿Cómo adaptar el esquema analítico a educación, servicios profesionales o energía?',
      '¿Qué variables disponibles permiten construir modelos explicativos sin fuga?',
    ],
    models: ['Los 6 algoritmos disponibles'],
  },
];

export function LandingPage() {
  const { setEnvironment, setActiveModule, setOpenNewProjectModal, createProject, settings, setTheme } = useNexus();
  const [previewTab, setPreviewTab] = useState<PreviewTab>('clustering');
  const [selectedCrispIdx, setSelectedCrispIdx] = useState(0);
  const [selectedSectorIdx, setSelectedSectorIdx] = useState(0);

  const enterWorkspace = (targetModule: ModuleId = 'home', openModal = false) => {
    setActiveModule(targetModule);
    setOpenNewProjectModal(openModal);
    setEnvironment('workspace');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const launchDemoInWorkspace = async (type: 'financial' | 'gastronomy') => {
    await createProject({
      name: type === 'financial' ? 'Caso Financiero COFINFAD (Demo)' : 'Caso Gastronomía Bistró (Demo)',
      description:
        type === 'financial'
          ? 'Caso demostrativo del sector financiero en base única con clientes y métricas transaccionales 2023 para EDA y ML.'
          : 'Caso demostrativo multisectorial en gastronomía en base única para combos Apriori, ticket y segmentación.',
      sector: type === 'financial' ? 'Financiero' : 'Gastronomía',
      withDemoData: type,
    });
    setActiveModule('data');
    setEnvironment('workspace');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const activeCrisp = CRISP_PHASES[selectedCrispIdx];
  const activeSector = SECTOR_PROFILES[selectedSectorIdx];

  return (
    <div className="min-h-screen bg-[#FAF9F7] dark:bg-[#0B0C10] text-[#171717] dark:text-[#F4F4F6]">
      {/* Top Navbar: Strict 3-Zone Contract */}
      <header className="sticky top-0 z-40 border-b border-[#E4E4E7]/90 dark:border-[#222530] bg-[#FAF9F7]/90 dark:bg-[#0B0C10]/90 backdrop-blur-md">
        <div className="max-w-[1240px] mx-auto h-16 px-6 flex items-center justify-between gap-8">
          {/* Zone 1: Single-line Brand Wordmark */}
          <a
            href="#inicio"
            className="inline-flex items-center gap-2.5 text-base font-bold tracking-tight text-[#171717] dark:text-[#F4F4F6] whitespace-nowrap shrink-0"
          >
            <NexusMark className="w-7 h-7" />
            <span>
              NEXUS <span className="text-[#A6192E] dark:text-[#E14D63]">Analytics</span>
            </span>
          </a>

          {/* Zone 2: Concise single-line navigation links */}
          <nav className="hidden md:flex items-center gap-8 text-sm font-medium text-[#52525B] dark:text-[#A1A1AA]">
            <a
              href="#inicio"
              className="hover:text-[#171717] dark:hover:text-[#F4F4F6] transition-colors whitespace-nowrap shrink-0"
            >
              Inicio
            </a>
            <a
              href="#capacidades"
              className="hover:text-[#171717] dark:hover:text-[#F4F4F6] transition-colors whitespace-nowrap shrink-0"
            >
              Capacidades
            </a>
            <a
              href="#metodologia"
              className="hover:text-[#171717] dark:hover:text-[#F4F4F6] transition-colors whitespace-nowrap shrink-0"
            >
              Metodología
            </a>
            <a
              href="#casos-de-uso"
              className="hover:text-[#171717] dark:hover:text-[#F4F4F6] transition-colors whitespace-nowrap shrink-0"
            >
              Casos de uso
            </a>
          </nav>

          {/* Zone 3: 1 Primary CTA */}
          <div className="flex items-center shrink-0">
            <button
              type="button"
              onClick={() => enterWorkspace('home', false)}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs sm:text-sm font-medium text-white bg-[#A6192E] hover:bg-[#781322] rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              Comenzar análisis
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </header>

      {/* Hero Section */}
      <section id="inicio" className="relative overflow-hidden bg-swiss-grid border-b border-[#E4E4E7] dark:border-[#222530]">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-80 bg-gradient-to-b from-[#A6192E]/[0.05] via-transparent to-transparent dark:from-[#A6192E]/[0.12]"
        />
        <div className="relative max-w-[1240px] mx-auto px-6 pt-16 pb-20 lg:pt-22 lg:pb-24">
          <div className="max-w-3xl mx-auto text-center animate-settle">
            <div className="text-xs font-medium text-[#71717A] dark:text-[#A1A1AA] tracking-wide mb-4">
              Analítica empresarial multisectorial · Metodología CRISP-DM
            </div>
            <h1 className="text-[clamp(2.5rem,4.8vw,4.35rem)] font-bold tracking-tight text-[#171717] dark:text-[#F4F4F6] leading-[1.06] text-balance">
              De los datos a las{' '}
              <span className="text-[#A6192E] dark:text-[#E14D63]">decisiones.</span>
            </h1>
            <p className="mt-5 text-base sm:text-lg text-[#52525B] dark:text-[#A1A1AA] leading-relaxed max-w-2xl mx-auto">
              Una plataforma inteligente que integra analítica de datos, Machine Learning e inteligencia artificial para transformar información en estrategias empresariales.
            </p>
            <div className="mt-8 flex flex-wrap items-center justify-center gap-3.5">
              <button
                type="button"
                onClick={() => enterWorkspace('home', false)}
                className="inline-flex items-center gap-2 px-6 py-3 text-sm font-semibold text-white bg-[#A6192E] hover:bg-[#781322] rounded-lg transition-all duration-150 whitespace-nowrap shrink-0"
              >
                Comenzar análisis
                <ArrowRight className="w-4 h-4" />
              </button>
              <a
                href="#casos-de-uso"
                className="inline-flex items-center gap-2 px-6 py-3 text-sm font-semibold text-[#171717] dark:text-[#F4F4F6] bg-white dark:bg-[#15171E] border border-[#E4E4E7] dark:border-[#2C303F] hover:border-[#A6192E]/50 rounded-lg transition-all duration-150 whitespace-nowrap shrink-0"
              >
                <Play className="w-3.5 h-3.5 text-[#A6192E] dark:text-[#E14D63]" />
                Explorar demostración
              </a>
            </div>
          </div>

          {/* Interactive Architectural Product Preview Frame */}
          <div className="mt-14 max-w-5xl mx-auto rounded-2xl border border-[#E4E4E7] dark:border-[#262934] bg-white dark:bg-[#13151C] overflow-hidden shadow-sm">
            {/* Window Top Chrome */}
            <div className="px-4 py-3 border-b border-[#E4E4E7] dark:border-[#242733] bg-[#F5F5F7]/70 dark:bg-[#181B24] flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3 text-xs text-[#71717A] dark:text-[#A1A1AA]">
                <span className="font-semibold text-[#171717] dark:text-[#F4F4F6]">NEXUS Workspace</span>
                <span aria-hidden="true">·</span>
                <span>Vista ilustrativa de interfaz</span>
              </div>
              <div className="flex items-center gap-1 p-1 rounded-lg bg-[#E4E4E7]/70 dark:bg-[#101218]">
                {[
                  { id: 'clustering' as const, label: 'Segmentación K-Means' },
                  { id: 'regression' as const, label: 'Modelo Predictivo' },
                  { id: 'crisp' as const, label: 'Integración CRISP-DM' },
                ].map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setPreviewTab(tab.id)}
                    className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                      previewTab === tab.id
                        ? 'bg-white dark:bg-[#1D202B] text-[#171717] dark:text-[#F4F4F6]'
                        : 'text-[#71717A] dark:text-[#A1A1AA] hover:text-[#171717] dark:hover:text-[#F4F4F6]'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Interactive Mock Canvas (Explicitly labeled illustrative preview) */}
            <div className="grid grid-cols-1 lg:grid-cols-12">
              {/* Left Miniature Sidebar */}
              <div className="hidden lg:flex lg:col-span-3 flex-col justify-between p-4 border-r border-[#E4E4E7] dark:border-[#242733] bg-[#171717] text-white">
                <div className="space-y-1 text-xs">
                  <div className="px-2.5 py-2 rounded-md bg-[#A6192E] font-medium">06. Machine Learning</div>
                  <div className="px-2.5 py-1.5 text-white/70">01. Inicio</div>
                  <div className="px-2.5 py-1.5 text-white/70">02. Negocio</div>
                  <div className="px-2.5 py-1.5 text-white/70">03. Carga y datos</div>
                  <div className="px-2.5 py-1.5 text-white/70">04. Exploratorio</div>
                  <div className="px-2.5 py-1.5 text-white/70">05. Preparación</div>
                  <div className="px-2.5 py-1.5 text-white/70">07. Evaluación</div>
                  <div className="px-2.5 py-1.5 text-white/70">08. Estrategia BI</div>
                </div>
                <div className="pt-4 border-t border-white/10 text-[11px] text-white/60">
                  Visualización ilustrativa · Los cálculos reales operan sobre tu base de datos activa.
                </div>
              </div>

              {/* Right Analytical Preview Canvas */}
              <div className="lg:col-span-9 p-6">
                {previewTab === 'clustering' && (
                  <div className="space-y-5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="text-xs text-[#71717A] dark:text-[#A1A1AA]">
                          Ejemplo ilustrativo · Proyección PCA 2D y centroides
                        </div>
                        <div className="text-base font-semibold">Segmentación multivariable (K=4)</div>
                      </div>
                      <div className="flex items-center gap-4 text-xs font-mono tabular-nums">
                        <span>Silueta: 0.61</span>
                        <span>Estabilidad: 0.94</span>
                      </div>
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-12 gap-5 items-center">
                      <div className="md:col-span-7 rounded-xl border border-[#E4E4E7] dark:border-[#242733] bg-[#FAF9F7] dark:bg-[#0E1016] p-4">
                        <svg viewBox="0 0 360 175" className="w-full h-44" aria-hidden="true">
                          <line x1="32" y1="150" x2="340" y2="150" stroke="currentColor" strokeOpacity="0.14" />
                          <line x1="32" y1="18" x2="32" y2="150" stroke="currentColor" strokeOpacity="0.14" />
                          {/* Cluster A */}
                          <circle cx="96" cy="112" r="34" fill="#A6192E" fillOpacity="0.09" stroke="#A6192E" strokeOpacity="0.35" strokeDasharray="3 3" />
                          <circle cx="82" cy="118" r="3.5" fill="#A6192E" />
                          <circle cx="95" cy="103" r="3.5" fill="#A6192E" />
                          <circle cx="110" cy="120" r="3.5" fill="#A6192E" />
                          <circle cx="88" cy="108" r="3.5" fill="#A6192E" />
                          <circle cx="96" cy="112" r="5" fill="#FFFFFF" stroke="#A6192E" strokeWidth="2.5" />
                          {/* Cluster B */}
                          <circle cx="182" cy="58" r="30" fill="#0F766E" fillOpacity="0.09" stroke="#0F766E" strokeOpacity="0.35" strokeDasharray="3 3" />
                          <circle cx="170" cy="54" r="3.5" fill="#0F766E" />
                          <circle cx="188" cy="65" r="3.5" fill="#0F766E" />
                          <circle cx="192" cy="48" r="3.5" fill="#0F766E" />
                          <circle cx="182" cy="58" r="5" fill="#FFFFFF" stroke="#0F766E" strokeWidth="2.5" />
                          {/* Cluster C */}
                          <circle cx="282" cy="74" r="32" fill="#1D4ED8" fillOpacity="0.09" stroke="#1D4ED8" strokeOpacity="0.35" strokeDasharray="3 3" />
                          <circle cx="268" cy="70" r="3.5" fill="#1D4ED8" />
                          <circle cx="290" cy="84" r="3.5" fill="#1D4ED8" />
                          <circle cx="295" cy="62" r="3.5" fill="#1D4ED8" />
                          <circle cx="282" cy="74" r="5" fill="#FFFFFF" stroke="#1D4ED8" strokeWidth="2.5" />
                          {/* Cluster D */}
                          <circle cx="222" cy="122" r="24" fill="#D97706" fillOpacity="0.09" stroke="#D97706" strokeOpacity="0.35" strokeDasharray="3 3" />
                          <circle cx="215" cy="125" r="3.5" fill="#D97706" />
                          <circle cx="230" cy="116" r="3.5" fill="#D97706" />
                          <circle cx="222" cy="122" r="5" fill="#FFFFFF" stroke="#D97706" strokeWidth="2.5" />
                        </svg>
                      </div>
                      <div className="md:col-span-5 space-y-2.5 text-xs">
                        {[
                          { name: 'Segmento 1 · Alto valor recurrente', share: '28%', color: 'bg-[#A6192E]' },
                          { name: 'Segmento 2 · Crecimiento digital', share: '34%', color: 'bg-[#0F766E]' },
                          { name: 'Segmento 3 · Uso ocasional', share: '22%', color: 'bg-[#1D4ED8]' },
                          { name: 'Segmento 4 · Alerta de inactividad', share: '16%', color: 'bg-[#D97706]' },
                        ].map((seg) => (
                          <div
                            key={seg.name}
                            className="p-2.5 rounded-lg border border-[#E4E4E7] dark:border-[#242733] flex items-center justify-between gap-2"
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <span className={`w-2.5 h-2.5 rounded-xs shrink-0 ${seg.color}`} />
                              <span className="truncate font-medium">{seg.name}</span>
                            </div>
                            <span className="font-mono tabular-nums text-[#71717A]">{seg.share}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                )}

                {previewTab === 'regression' && (
                  <div className="space-y-5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="text-xs text-[#71717A] dark:text-[#A1A1AA]">
                          Ejemplo ilustrativo · Ajuste sobre conjunto de prueba
                        </div>
                        <div className="text-base font-semibold">Evaluación de predicción y residuos</div>
                      </div>
                      <div className="flex items-center gap-4 text-xs font-mono tabular-nums">
                        <span>R² Test: 0.84</span>
                        <span>RMSE: 142.8</span>
                      </div>
                    </div>
                    <div className="rounded-xl border border-[#E4E4E7] dark:border-[#242733] bg-[#FAF9F7] dark:bg-[#0E1016] p-4">
                      <svg viewBox="0 0 560 175" className="w-full h-44" aria-hidden="true">
                        <line x1="36" y1="150" x2="540" y2="150" stroke="currentColor" strokeOpacity="0.14" />
                        <line x1="36" y1="18" x2="36" y2="150" stroke="currentColor" strokeOpacity="0.14" />
                        <polygon points="50,142 520,38 520,16 50,120" fill="#A6192E" fillOpacity="0.12" />
                        <line x1="50" y1="131" x2="520" y2="27" stroke="#A6192E" strokeWidth="2.5" />
                        {[
                          [70, 128], [105, 114], [140, 118], [180, 96], [225, 92],
                          [260, 82], [305, 76], [345, 62], [390, 58], [435, 44], [485, 36],
                        ].map(([x, y], i) => (
                          <circle key={i} cx={x} cy={y} r="4" fill="#171717" className="dark:fill-white" fillOpacity="0.75" />
                        ))}
                      </svg>
                    </div>
                  </div>
                )}

                {previewTab === 'crisp' && (
                  <div className="space-y-5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="text-xs text-[#71717A] dark:text-[#A1A1AA]">
                          Ejemplo ilustrativo · Flujo iterativo integrado
                        </div>
                        <div className="text-base font-semibold">Trazabilidad metodológica CRISP-DM</div>
                      </div>
                      <span className="text-xs font-mono tabular-nums text-[#A6192E] dark:text-[#E14D63]">
                        Sin Data Leakage
                      </span>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                      {CRISP_PHASES.map((p) => (
                        <div
                          key={p.num}
                          className="p-3.5 rounded-xl border border-[#E4E4E7] dark:border-[#242733] bg-[#FAF9F7] dark:bg-[#0E1016]"
                        >
                          <div className="font-mono text-xs text-[#A6192E] dark:text-[#E14D63] font-semibold">
                            {p.num}
                          </div>
                          <div className="text-sm font-semibold mt-1">{p.title}</div>
                          <div className="text-[11px] text-[#71717A] mt-0.5">{p.english}</div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Bento Grid Capabilities Section */}
      <section id="capacidades" className="max-w-[1240px] mx-auto px-6 py-20 lg:py-24">
        <div className="max-w-2xl mb-12">
          <div className="text-xs font-medium text-[#A6192E] dark:text-[#E14D63] mb-2">
            Arquitectura de plataforma
          </div>
          <h2 className="text-3xl sm:text-4xl font-bold tracking-tight text-balance">
            Un solo flujo de datos. Desde la carga cruda hasta la decisión ejecutiva.
          </h2>
          <p className="mt-3 text-base text-[#52525B] dark:text-[#A1A1AA] leading-relaxed">
            Cada módulo comparte contexto empresarial, tablas versionadas, transformaciones y métricas para reutilizar hallazgos entre modelos sin duplicar trabajo.
          </p>
        </div>

        {/* Asymmetric 12-Column Bento Grid */}
        <div className="grid grid-cols-1 md:grid-cols-12 gap-5">
          {/* Card 1: Carga y comprensión (col-span-7) */}
          <div className="md:col-span-7 rounded-2xl border border-[#E4E4E7] dark:border-[#242733] bg-white dark:bg-[#13151C] p-6 flex flex-col justify-between">
            <div className="rounded-xl bg-[#FAF9F7] dark:bg-[#0D0E14] border border-[#E4E4E7] dark:border-[#222530] p-4 mb-6">
              <svg viewBox="0 0 420 120" className="w-full h-28" aria-hidden="true">
                <rect x="14" y="18" width="118" height="84" rx="8" fill="none" stroke="currentColor" strokeOpacity="0.22" />
                <rect x="24" y="28" width="68" height="8" rx="2" fill="#A6192E" />
                <rect x="24" y="46" width="90" height="6" rx="2" fill="currentColor" fillOpacity="0.16" />
                <rect x="24" y="60" width="76" height="6" rx="2" fill="currentColor" fillOpacity="0.16" />
                <rect x="24" y="74" width="84" height="6" rx="2" fill="currentColor" fillOpacity="0.16" />

                <path d="M 132 60 L 198 60" fill="none" stroke="#A6192E" strokeWidth="2" />
                <circle cx="165" cy="60" r="4" fill="#A6192E" />

                <rect x="200" y="16" width="204" height="88" rx="8" fill="none" stroke="#A6192E" strokeOpacity="0.5" />
                <rect x="214" y="30" width="110" height="8" rx="2" fill="#171717" className="dark:fill-white" />
                <rect x="214" y="48" width="172" height="10" rx="2" fill="#A6192E" fillOpacity="0.18" />
                <rect x="214" y="66" width="144" height="10" rx="2" fill="#0F766E" fillOpacity="0.22" />
                <text x="214" y="92" fontSize="9.5" fill="currentColor" fillOpacity="0.6" fontFamily="JetBrains Mono, monospace">
                  Perfilado · IA · Diccionario inteligente
                </text>
              </svg>
            </div>
            <div>
              <div className="flex items-center gap-2 text-xs font-medium text-[#A6192E] dark:text-[#E14D63] mb-1.5">
                <Database className="w-4 h-4" />
                <span>01 · Base única inteligente</span>
              </div>
              <h3 className="text-xl font-semibold tracking-tight">Carga y comprensión de datos</h3>
              <p className="mt-2 text-sm text-[#52525B] dark:text-[#A1A1AA] leading-relaxed">
                Carga directa de CSV, XLSX, XLS o TXT (o generación sintética adaptada al sector) con diagnóstico de calidad, explicación automática de qué contiene tu base y diccionario inteligente de variables.
              </p>
            </div>
          </div>

          {/* Card 2: EDA (col-span-5) */}
          <div className="md:col-span-5 rounded-2xl border border-[#E4E4E7] dark:border-[#242733] bg-white dark:bg-[#13151C] p-6 flex flex-col justify-between">
            <div className="rounded-xl bg-[#FAF9F7] dark:bg-[#0D0E14] border border-[#E4E4E7] dark:border-[#222530] p-4 mb-6">
              <svg viewBox="0 0 280 120" className="w-full h-28" aria-hidden="true">
                {[28, 52, 86, 68, 44, 24, 16].map((h, i) => (
                  <rect
                    key={i}
                    x={22 + i * 34}
                    y={104 - h}
                    width="22"
                    height={h}
                    rx="3"
                    fill={i === 2 ? '#A6192E' : 'currentColor'}
                    fillOpacity={i === 2 ? 0.9 : 0.16}
                  />
                ))}
                <line x1="16" y1="104" x2="264" y2="104" stroke="currentColor" strokeOpacity="0.18" />
              </svg>
            </div>
            <div>
              <div className="flex items-center gap-2 text-xs font-medium text-[#A6192E] dark:text-[#E14D63] mb-1.5">
                <BarChart3 className="w-4 h-4" />
                <span>02 · Diagnóstico estadístico</span>
              </div>
              <h3 className="text-xl font-semibold tracking-tight">Análisis exploratorio</h3>
              <p className="mt-2 text-sm text-[#52525B] dark:text-[#A1A1AA] leading-relaxed">
                Estadística descriptiva completa, reclasificación de variables, correlaciones Pearson y Spearman, tablas cruzadas y KPIs calculados sobre datos reales.
              </p>
            </div>
          </div>

          {/* Card 3: Machine Learning (col-span-5) */}
          <div className="md:col-span-5 rounded-2xl border border-[#E4E4E7] dark:border-[#242733] bg-white dark:bg-[#13151C] p-6 flex flex-col justify-between">
            <div className="rounded-xl bg-[#FAF9F7] dark:bg-[#0D0E14] border border-[#E4E4E7] dark:border-[#222530] p-4 mb-6">
              <svg viewBox="0 0 280 112" className="w-full h-26" aria-hidden="true">
                <circle cx="52" cy="56" r="14" fill="#A6192E" fillOpacity="0.15" stroke="#A6192E" strokeWidth="1.5" />
                <circle cx="140" cy="28" r="12" fill="none" stroke="currentColor" strokeOpacity="0.3" strokeWidth="1.5" />
                <circle cx="140" cy="84" r="12" fill="none" stroke="currentColor" strokeOpacity="0.3" strokeWidth="1.5" />
                <circle cx="228" cy="56" r="14" fill="#0F766E" fillOpacity="0.18" stroke="#0F766E" strokeWidth="1.5" />
                <line x1="66" y1="50" x2="128" y2="30" stroke="currentColor" strokeOpacity="0.25" />
                <line x1="66" y1="62" x2="128" y2="82" stroke="currentColor" strokeOpacity="0.25" />
                <line x1="152" y1="30" x2="214" y2="50" stroke="#A6192E" strokeOpacity="0.65" strokeWidth="1.5" />
                <line x1="152" y1="82" x2="214" y2="62" stroke="#0F766E" strokeOpacity="0.65" strokeWidth="1.5" />
              </svg>
            </div>
            <div>
              <div className="flex items-center gap-2 text-xs font-medium text-[#A6192E] dark:text-[#E14D63] mb-1.5">
                <Cpu className="w-4 h-4" />
                <span>03 · Motores reales</span>
              </div>
              <h3 className="text-xl font-semibold tracking-tight">Machine Learning</h3>
              <p className="mt-2 text-sm text-[#52525B] dark:text-[#A1A1AA] leading-relaxed">
                Seis algoritmos reales con partición entrenamiento/prueba reproducible, calibración sin fuga de datos, simuladores interactivos y comparación compatible.
              </p>
            </div>
          </div>

          {/* Card 4: Inteligencia de Negocios (col-span-7) */}
          <div className="md:col-span-7 rounded-2xl border border-[#E4E4E7] dark:border-[#242733] bg-white dark:bg-[#13151C] p-6 flex flex-col justify-between">
            <div className="rounded-xl bg-[#FAF9F7] dark:bg-[#0D0E14] border border-[#E4E4E7] dark:border-[#222530] p-4 mb-6">
              <svg viewBox="0 0 420 112" className="w-full h-26" aria-hidden="true">
                <path d="M 24 88 C 90 84, 150 62, 220 56 C 285 50, 340 24, 396 18" fill="none" stroke="#A6192E" strokeWidth="2.5" />
                <path d="M 24 88 C 90 84, 150 62, 220 56 C 285 50, 340 24, 396 18 L 396 98 L 24 98 Z" fill="#A6192E" fillOpacity="0.08" />
                <circle cx="220" cy="56" r="4" fill="#A6192E" />
                <circle cx="396" cy="18" r="4" fill="#A6192E" />
                <rect x="260" y="66" width="136" height="26" rx="5" fill="none" stroke="currentColor" strokeOpacity="0.18" />
                <text x="272" y="83" fontSize="9.5" fill="currentColor" fillOpacity="0.7" fontFamily="JetBrains Mono, monospace">
                  Prioridad Alta · KPI
                </text>
              </svg>
            </div>
            <div>
              <div className="flex items-center gap-2 text-xs font-medium text-[#A6192E] dark:text-[#E14D63] mb-1.5">
                <LineChart className="w-4 h-4" />
                <span>04 · Estrategia accionable</span>
              </div>
              <h3 className="text-xl font-semibold tracking-tight">Inteligencia de negocios</h3>
              <p className="mt-2 text-sm text-[#52525B] dark:text-[#A1A1AA] leading-relaxed">
                Traduce segmentos, probabilidades y reglas descubiertas en estrategias de retención, crecimiento y cross-selling priorizadas por esfuerzo e impacto esperado.
              </p>
            </div>
          </div>

          {/* Card 5: Asistente IA (col-span-6) */}
          <div className="md:col-span-6 rounded-2xl border border-[#E4E4E7] dark:border-[#242733] bg-white dark:bg-[#13151C] p-6 flex flex-col justify-between">
            <div className="rounded-xl bg-[#FAF9F7] dark:bg-[#0D0E14] border border-[#E4E4E7] dark:border-[#222530] p-4 mb-6">
              <div className="space-y-2 text-xs">
                <div className="w-3/4 px-3 py-2 rounded-lg bg-white dark:bg-[#15171E] border border-[#E4E4E7] dark:border-[#242733] text-[#52525B] dark:text-[#A1A1AA]">
                  ¿Qué variables excluyo antes de entrenar Regresión Logística?
                </div>
                <div className="ml-auto w-5/6 px-3 py-2 rounded-lg bg-[#A6192E] text-white">
                  Excluye identificadores únicos y variables posteriores al corte temporal para evitar fuga de datos.
                </div>
              </div>
            </div>
            <div>
              <div className="flex items-center gap-2 text-xs font-medium text-[#A6192E] dark:text-[#E14D63] mb-1.5">
                <Bot className="w-4 h-4" />
                <span>05 · NEXUS Intelligence</span>
              </div>
              <h3 className="text-xl font-semibold tracking-tight">Asistente IA</h3>
              <p className="mt-2 text-sm text-[#52525B] dark:text-[#A1A1AA] leading-relaxed">
                Consultor analítico integrado con acceso exclusivo a esquemas, reglas confirmadas y métricas reales del proyecto, sin inventar cifras ni exponer datos crudos.
              </p>
            </div>
          </div>

          {/* Card 6: Generación de informes (col-span-6) */}
          <div className="md:col-span-6 rounded-2xl border border-[#E4E4E7] dark:border-[#242733] bg-white dark:bg-[#13151C] p-6 flex flex-col justify-between">
            <div className="rounded-xl bg-[#FAF9F7] dark:bg-[#0D0E14] border border-[#E4E4E7] dark:border-[#222530] p-4 mb-6 flex items-center justify-between gap-4">
              <div className="space-y-1.5 text-xs">
                <div className="font-semibold text-[#171717] dark:text-[#F4F4F6]">Informe Académico (18 secciones)</div>
                <div className="text-[#71717A]">Informe Ejecutivo (9 secciones)</div>
                <div className="font-mono text-[11px] text-[#A6192E] dark:text-[#E14D63]">PDF · XLSX · CSV · JSON</div>
              </div>
              <svg viewBox="0 0 96 76" className="w-24 h-20 shrink-0" aria-hidden="true">
                <rect x="14" y="8" width="54" height="60" rx="5" fill="none" stroke="currentColor" strokeOpacity="0.25" />
                <rect x="24" y="18" width="34" height="5" rx="2" fill="#A6192E" />
                <rect x="24" y="29" width="28" height="4" rx="2" fill="currentColor" fillOpacity="0.18" />
                <rect x="24" y="39" width="34" height="4" rx="2" fill="currentColor" fillOpacity="0.18" />
                <rect x="24" y="49" width="22" height="4" rx="2" fill="currentColor" fillOpacity="0.18" />
              </svg>
            </div>
            <div>
              <div className="flex items-center gap-2 text-xs font-medium text-[#A6192E] dark:text-[#E14D63] mb-1.5">
                <FileDown className="w-4 h-4" />
                <span>06 · Entregables reproducibles</span>
              </div>
              <h3 className="text-xl font-semibold tracking-tight">Generación de informes</h3>
              <p className="mt-2 text-sm text-[#52525B] dark:text-[#A1A1AA] leading-relaxed">
                Exporta documentos académicos y gerenciales en PDF, libros multihoja de Excel, bases transformadas en CSV y artefactos de cada modelo entrenado.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Strategic Dark Section: Six Real Machine Learning Models */}
      <section className="relative overflow-hidden bg-[#171717] text-white border-y border-[#2A2C36]">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-40 left-1/2 -translate-x-1/2 w-[900px] h-[420px] rounded-full bg-radial from-[#A6192E]/35 via-[#4D0D19]/30 to-transparent blur-3xl"
        />
        <div className="relative max-w-[1240px] mx-auto px-6 py-20 lg:py-24">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-6 mb-12">
            <div className="max-w-2xl">
              <div className="text-xs font-medium text-[#E14D63] mb-2">
                Catálogo estadístico y predictivo
              </div>
              <h2 className="text-3xl sm:text-4xl font-bold tracking-tight text-balance">
                Seis modelos de Machine Learning ejecutados sobre tus propios datos.
              </h2>
            </div>
            <button
              type="button"
              onClick={() => enterWorkspace('ml', false)}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-white/10 hover:bg-white/15 border border-white/15 rounded-lg transition-colors whitespace-nowrap shrink-0 self-start md:self-auto"
            >
              Abrir laboratorio ML
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            {ML_MODELS_SHOWCASE.map((model) => (
              <div
                key={model.id}
                className="rounded-2xl border border-white/10 bg-white/[0.03] hover:bg-white/[0.05] hover:border-[#E14D63]/45 p-5 flex flex-col justify-between transition-all duration-150"
              >
                <div>
                  <div className="rounded-xl bg-[#0F1014] border border-white/10 p-3 mb-4">
                    {model.svg}
                  </div>
                  <div className="text-[11px] text-[#E14D63] font-medium">{model.category}</div>
                  <h3 className="text-lg font-semibold mt-1">{model.name}</h3>
                  <p className="mt-2 text-xs text-white/70 leading-relaxed">{model.description}</p>
                </div>
                <div className="mt-4 pt-3 border-t border-white/10 text-xs text-white/80">
                  <span className="text-white/50 block text-[11px] mb-0.5">Aplicación empresarial</span>
                  {model.application}
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Interactive CRISP-DM Methodology Section */}
      <section id="metodologia" className="max-w-[1240px] mx-auto px-6 py-20 lg:py-24">
        <div className="max-w-2xl mb-12">
          <div className="text-xs font-medium text-[#A6192E] dark:text-[#E14D63] mb-2">
            Rigor académico y operativo
          </div>
          <h2 className="text-3xl sm:text-4xl font-bold tracking-tight text-balance">
            Metodología CRISP-DM en seis fases conectadas e iterativas.
          </h2>
          <p className="mt-3 text-base text-[#52525B] dark:text-[#A1A1AA]">
            Explora cada fase para conocer cómo NEXUS Analytics conecta la estrategia empresarial con la validación estadística.
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
          {/* Interactive 6-Phase Selector List */}
          <div className="lg:col-span-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 gap-2.5">
            {CRISP_PHASES.map((phase, idx) => {
              const active = idx === selectedCrispIdx;
              return (
                <button
                  key={phase.num}
                  type="button"
                  onClick={() => setSelectedCrispIdx(idx)}
                  className={`text-left px-4 py-3.5 rounded-xl border transition-all duration-150 flex items-center justify-between gap-3 ${
                    active
                      ? 'border-[#A6192E] bg-white dark:bg-[#15171E] text-[#171717] dark:text-[#F4F4F6]'
                      : 'border-[#E4E4E7] dark:border-[#242733] bg-transparent hover:bg-white/70 dark:hover:bg-[#13151C] text-[#52525B] dark:text-[#A1A1AA]'
                  }`}
                >
                  <div className="flex items-center gap-3.5 min-w-0">
                    <span
                      className={`font-mono text-xs font-semibold px-2 py-1 rounded-md ${
                        active
                          ? 'bg-[#A6192E] text-white'
                          : 'bg-[#E4E4E7]/70 dark:bg-[#1E212B] text-[#71717A] dark:text-[#A1A1AA]'
                      }`}
                    >
                      {phase.num}
                    </span>
                    <div className="min-w-0">
                      <div className="text-sm font-semibold truncate">{phase.title}</div>
                      <div className="text-[11px] opacity-75 truncate">{phase.english}</div>
                    </div>
                  </div>
                  <ArrowRight className={`w-4 h-4 shrink-0 ${active ? 'text-[#A6192E]' : 'opacity-30'}`} />
                </button>
              );
            })}
          </div>

          {/* Selected Phase Interactive Architectural Detail */}
          <div className="lg:col-span-7 rounded-2xl border border-[#E4E4E7] dark:border-[#242733] bg-white dark:bg-[#13151C] p-6 sm:p-8 flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between gap-4 border-b border-[#E4E4E7] dark:border-[#242733] pb-4 mb-6">
                <div>
                  <div className="text-xs font-mono text-[#A6192E] dark:text-[#E14D63] font-semibold">
                    Fase {activeCrisp.num} · {activeCrisp.english}
                  </div>
                  <h3 className="text-2xl font-bold mt-1">{activeCrisp.title}</h3>
                </div>
                {/* Cyclical Orbital Mini SVG */}
                <svg viewBox="0 0 80 80" className="w-16 h-16 shrink-0" aria-hidden="true">
                  <circle cx="40" cy="40" r="30" fill="none" stroke="currentColor" strokeOpacity="0.14" strokeWidth="2" />
                  {CRISP_PHASES.map((_, i) => {
                    const angle = ((i * 60 - 90) * Math.PI) / 180;
                    const cx = 40 + 30 * Math.cos(angle);
                    const cy = 40 + 30 * Math.sin(angle);
                    const isCurr = i === selectedCrispIdx;
                    return (
                      <circle
                        key={i}
                        cx={cx}
                        cy={cy}
                        r={isCurr ? 5.5 : 3}
                        fill={isCurr ? '#A6192E' : 'currentColor'}
                        fillOpacity={isCurr ? 1 : 0.3}
                      />
                    );
                  })}
                </svg>
              </div>

              <p className="text-base text-[#52525B] dark:text-[#A1A1AA] leading-relaxed">
                {activeCrisp.summary}
              </p>

              <div className="mt-6 space-y-2.5">
                <div className="text-xs font-semibold text-[#171717] dark:text-[#F4F4F6]">
                  Capacidades integradas en esta fase
                </div>
                {activeCrisp.deliverables.map((d) => (
                  <div
                    key={d}
                    className="flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl bg-[#FAF9F7] dark:bg-[#0D0E14] border border-[#E4E4E7] dark:border-[#222530] text-sm"
                  >
                    <CheckCircle2 className="w-4 h-4 text-[#A6192E] dark:text-[#E14D63] shrink-0" />
                    <span>{d}</span>
                  </div>
                ))}
              </div>
            </div>

            <div className="mt-8 pt-4 border-t border-[#E4E4E7] dark:border-[#242733] flex items-center justify-between gap-4 flex-wrap">
              <span className="text-xs text-[#71717A] dark:text-[#A1A1AA]">
                Navega directamente a esta fase en el espacio de trabajo
              </span>
              <button
                type="button"
                onClick={() => enterWorkspace(activeCrisp.module, false)}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#171717] dark:bg-[#A6192E] hover:bg-[#A6192E] dark:hover:bg-[#781322] rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                Explorar módulo {activeCrisp.num}
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* Multisectorial Architecture & Use Cases */}
      <section id="casos-de-uso" className="border-t border-[#E4E4E7] dark:border-[#222530] bg-white dark:bg-[#101218]">
        <div className="max-w-[1240px] mx-auto px-6 py-20 lg:py-24">
          <div className="max-w-2xl mb-10">
            <div className="text-xs font-medium text-[#A6192E] dark:text-[#E14D63] mb-2">
              Arquitectura multisectorial
            </div>
            <h2 className="text-3xl sm:text-4xl font-bold tracking-tight text-balance">
              Adaptable a cualquier industria, estructura de datos y unidad de análisis.
            </h2>
            <p className="mt-3 text-base text-[#52525B] dark:text-[#A1A1AA]">
              NEXUS Analytics no está atado a un solo sector: selecciona una industria para explorar cómo el mismo motor estadístico configura KPIs, preguntas de negocio y modelos.
            </p>
          </div>

          {/* Interactive Sector Selector Buttons */}
          <div className="flex flex-wrap gap-2 mb-8">
            {SECTOR_PROFILES.map((sec, idx) => {
              const active = idx === selectedSectorIdx;
              return (
                <button
                  key={sec.id}
                  type="button"
                  onClick={() => setSelectedSectorIdx(idx)}
                  className={`px-3.5 py-2 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? 'bg-[#A6192E] text-white border-[#A6192E]'
                      : 'bg-[#FAF9F7] dark:bg-[#15171E] text-[#52525B] dark:text-[#A1A1AA] border-[#E4E4E7] dark:border-[#242733] hover:border-[#A6192E]/45'
                  }`}
                >
                  {sec.label}
                </button>
              );
            })}
          </div>

          {/* Active Sector Profile Panel */}
          <div className="rounded-2xl border border-[#E4E4E7] dark:border-[#242733] bg-[#FAF9F7] dark:bg-[#14161D] p-6 sm:p-8 grid grid-cols-1 md:grid-cols-3 gap-6 mb-10">
            <div>
              <div className="text-xs text-[#71717A] dark:text-[#A1A1AA]">Sector configurado</div>
              <div className="text-xl font-bold mt-1">{activeSector.label}</div>
              <div className="mt-3 text-xs text-[#71717A] dark:text-[#A1A1AA]">Unidad de análisis sugerida</div>
              <div className="text-sm font-mono font-semibold text-[#171717] dark:text-[#F4F4F6] mt-0.5">
                {activeSector.unit}
              </div>
              <div className="mt-4 text-xs text-[#71717A] dark:text-[#A1A1AA]">Modelos frecuentes</div>
              <div className="text-xs font-medium mt-1 text-[#A6192E] dark:text-[#E14D63]">
                {activeSector.models.join(' · ')}
              </div>
            </div>

            <div>
              <div className="text-xs font-semibold text-[#171717] dark:text-[#F4F4F6] mb-2.5">
                Indicadores KPI aplicables
              </div>
              <ul className="space-y-2 text-sm text-[#52525B] dark:text-[#A1A1AA]">
                {activeSector.kpis.map((k) => (
                  <li key={k} className="px-3 py-2 rounded-lg bg-white dark:bg-[#101218] border border-[#E4E4E7] dark:border-[#222530] text-xs">
                    {k}
                  </li>
                ))}
              </ul>
            </div>

            <div>
              <div className="text-xs font-semibold text-[#171717] dark:text-[#F4F4F6] mb-2.5">
                Preguntas analíticas de negocio
              </div>
              <ul className="space-y-2 text-xs text-[#52525B] dark:text-[#A1A1AA]">
                {activeSector.questions.map((q) => (
                  <li key={q} className="px-3 py-2.5 rounded-lg bg-white dark:bg-[#101218] border border-[#E4E4E7] dark:border-[#222530] leading-relaxed">
                    {q}
                  </li>
                ))}
              </ul>
            </div>
          </div>

          {/* Interactive Demonstrations Strip (Compact & Explicitly Labeled) */}
          <div className="pt-8 border-t border-[#E4E4E7] dark:border-[#242733]">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 mb-4">
              <div>
                <h3 className="text-base font-semibold">Demostraciones interactivas listas para explorar</h3>
                <p className="text-xs text-[#71717A] dark:text-[#A1A1AA]">
                  Casos precargados con datos sintéticos etiquetados para validar el flujo completo sin subir archivos propios.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="rounded-xl border border-[#E4E4E7] dark:border-[#242733] bg-[#FAF9F7] dark:bg-[#14161D] p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                  <div className="text-xs text-[#71717A] dark:text-[#A1A1AA]">
                    Demostración · Finanzas · Datos sintéticos
                  </div>
                  <div className="text-base font-semibold mt-0.5">Caso Financiero COFINFAD</div>
                  <p className="text-xs text-[#52525B] dark:text-[#A1A1AA] mt-1">
                    Base única consolidada de clientes y métricas 2023 para probar EDA profundo, boxplots y los 6 algoritmos ML.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => launchDemoInWorkspace('financial')}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg border border-[#E4E4E7] dark:border-[#2C303F] bg-white dark:bg-[#1A1D27] hover:border-[#A6192E] transition-colors whitespace-nowrap shrink-0"
                >
                  <Layers className="w-3.5 h-3.5 text-[#A6192E]" />
                  Probar caso
                </button>
              </div>

              <div className="rounded-xl border border-[#E4E4E7] dark:border-[#242733] bg-[#FAF9F7] dark:bg-[#14161D] p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                  <div className="text-xs text-[#71717A] dark:text-[#A1A1AA]">
                    Demostración · Gastronomía · Datos sintéticos
                  </div>
                  <div className="text-base font-semibold mt-0.5">Caso Restaurante Bistró</div>
                  <p className="text-xs text-[#52525B] dark:text-[#A1A1AA] mt-1">
                    Base única de comensales, gasto y consumos por producto para evaluar combos Apriori, ticket promedio y segmentación.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => launchDemoInWorkspace('gastronomy')}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg border border-[#E4E4E7] dark:border-[#2C303F] bg-white dark:bg-[#1A1D27] hover:border-[#A6192E] transition-colors whitespace-nowrap shrink-0"
                >
                  <Layers className="w-3.5 h-3.5 text-[#A6192E]" />
                  Probar caso
                </button>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Closing CTA Section */}
      <section className="relative overflow-hidden bg-[#4D0D19] text-white">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-gradient-to-br from-[#781322]/60 via-[#4D0D19] to-[#171717]"
        />
        <div className="relative max-w-[1240px] mx-auto px-6 py-20 lg:py-24 text-center">
          <h2 className="text-3xl sm:text-4xl lg:text-5xl font-bold tracking-tight max-w-2xl mx-auto text-balance">
            Tu próximo descubrimiento comienza con tus datos.
          </h2>
          <p className="mt-4 text-sm sm:text-base text-white/75 max-w-xl mx-auto">
            Inicia un proyecto desde cero con tus bases reales o explora el entorno analítico en modo guiado o profesional.
          </p>
          <div className="mt-8 flex justify-center">
            <button
              type="button"
              onClick={() => enterWorkspace('home', true)}
              className="inline-flex items-center gap-2 px-6 py-3 text-sm font-semibold text-[#171717] bg-white hover:bg-[#FAF9F7] rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              Crear mi primer proyecto
              <ArrowRight className="w-4 h-4 text-[#A6192E]" />
            </button>
          </div>
        </div>
      </section>

      {/* Quiet Editorial Footer */}
      <footer className="border-t border-[#E4E4E7] dark:border-[#222530] bg-[#FAF9F7] dark:bg-[#0B0C10]">
        <div className="max-w-[1240px] mx-auto px-6 py-8 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-[#71717A] dark:text-[#A1A1AA]">
          <div className="flex items-center gap-2.5">
            <NexusMark className="w-5 h-5" />
            <span className="font-semibold text-[#171717] dark:text-[#F4F4F6]">NEXUS Analytics</span>
            <span aria-hidden="true">·</span>
            <span>Introducción a la Analítica de Datos para la Inteligencia de Negocios</span>
          </div>

          <div className="flex items-center gap-5">
            <a href="#capacidades" className="hover:text-[#171717] dark:hover:text-[#F4F4F6]">
              Capacidades
            </a>
            <a href="#metodologia" className="hover:text-[#171717] dark:hover:text-[#F4F4F6]">
              Metodología
            </a>
            <button
              type="button"
              onClick={() => setTheme(settings.theme === 'light' ? 'dark' : 'light')}
              className="inline-flex items-center gap-1.5 hover:text-[#171717] dark:hover:text-[#F4F4F6]"
            >
              {settings.theme === 'light' ? <Moon className="w-3.5 h-3.5" /> : <Sun className="w-3.5 h-3.5" />}
              <span>{settings.theme === 'light' ? 'Modo oscuro' : 'Modo claro'}</span>
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
}
