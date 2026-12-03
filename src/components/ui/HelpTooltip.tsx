import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { HelpCircle, X } from 'lucide-react';

export type HelpConceptKey =
  | 'variable_types'
  | 'mean_median'
  | 'variance'
  | 'std_dev'
  | 'quartiles_iqr'
  | 'outliers'
  | 'histogram'
  | 'boxplot'
  | 'correlation'
  | 'dependent_var'
  | 'independent_var'
  | 'train_test'
  | 'accuracy'
  | 'precision'
  | 'recall'
  | 'f1_score'
  | 'confusion_matrix'
  | 'r2'
  | 'mae'
  | 'rmse'
  | 'silhouette'
  | 'centroids'
  | 'tree_pruning'
  | 'support'
  | 'confidence'
  | 'lift'
  | 'cv'
  | 'skewness_kurtosis'
  | 'data_leakage'
  | 'winsorization'
  | 'scaling';

export interface HelpConceptEntry {
  title: string;
  whatIs: string;
  whatFor: string;
  howToInterpret: string;
  whyImportant: string;
  example: string;
}

export const HELP_CONCEPTS: Record<HelpConceptKey, HelpConceptEntry> = {
  variable_types: {
    title: 'Tipos de variables',
    whatIs: 'Clasificación estadística de cada columna según la naturaleza de sus valores (numérica continua/discreta, categórica nominal/ordinal, binaria, temporal, identificador o texto).',
    whatFor: 'Determina qué gráficos, estadísticas y algoritmos de Machine Learning pueden aplicarse correctamente sobre cada columna.',
    howToInterpret: 'Identificadores y códigos numéricos (como IDs o CIIU) NO deben promediarse ni usarse como predictores cuantitativos; las variables continuas sí admiten promedios y regresiones.',
    whyImportant: 'Un tipo mal asignado produce correlaciones falsas o modelos sin sentido (por ejemplo, promediar números de documento).',
    example: 'En comercio, "precio_total" es numérica continua, "metodo_pago" es categórica nominal y "id_cliente" es identificador.',
  },
  mean_median: {
    title: 'Media y mediana',
    whatIs: 'Medidas de tendencia central: la media es el promedio aritmético; la mediana es el valor exacto que divide los datos ordenados en dos mitades iguales (50% abajo, 50% arriba).',
    whatFor: 'Resumir el valor típico o representativo de una variable numérica.',
    howToInterpret: 'Si la media y la mediana son similares, la distribución es equilibrada. Si la media es mucho mayor que la mediana, existen valores muy altos que arrastran el promedio.',
    whyImportant: 'En datos empresariales (como ventas o ingresos), la mediana suele representar mejor al cliente típico cuando hay unos pocos compradores gigantes.',
    example: 'Si 9 clientes gastan $50 y 1 gasta $5.000, la media es $545 pero la mediana es $50.',
  },
  variance: {
    title: 'Varianza',
    whatIs: 'Promedio de las desviaciones respecto a la media elevadas al cuadrado. Mide qué tan dispersos están los datos en unidades al cuadrado.',
    whatFor: 'Cuantificar formalmente la variabilidad total dentro de una variable numérica.',
    howToInterpret: 'Varianza cercana a 0 indica valores muy parecidos entre sí; valores altos indican gran heterogeneidad entre observaciones.',
    whyImportant: 'Es la base matemática de la desviación estándar, la regresión y el análisis de componentes.',
    example: 'Una tienda con ventas diarias casi idénticas tiene baja varianza; una con picos de quincena y días vacíos tiene alta varianza.',
  },
  std_dev: {
    title: 'Desviación estándar',
    whatIs: 'Raíz cuadrada de la varianza; expresa qué tanto se alejan en promedio los datos respecto a la media, en las mismas unidades originales.',
    whatFor: 'Entender el margen habitual de variación alrededor del promedio.',
    howToInterpret: 'En distribuciones aproximadamente simétricas, cerca del 68% de los registros caen dentro de ±1 desviación estándar de la media.',
    whyImportant: 'Permite detectar si un comportamiento es normal o inusual frente a la dispersión habitual del negocio.',
    example: 'Si el ticket promedio es $100 con desviación estándar de $20, la mayoría de compras oscilan entre $80 y $120.',
  },
  quartiles_iqr: {
    title: 'Cuartiles y rango intercuartílico (IQR)',
    whatIs: 'Q1 (25%), Q2/Mediana (50%) y Q3 (75%) dividen los datos ordenados en cuatro cuartos iguales. El IQR es Q3 − Q1 y contiene el 50% central de los datos.',
    whatFor: 'Describir la posición y dispersión de los datos sin verse afectado por valores extremos.',
    howToInterpret: 'Un IQR estrecho significa que la mitad central de los casos es muy homogénea; un IQR amplio muestra diversidad en el núcleo del negocio.',
    whyImportant: 'Sirve como base del diagrama de caja (boxplot) y de la regla estándar para identificar valores atípicos.',
    example: 'Si Q1 = 2 visitas y Q3 = 6 visitas, el 50% central de los clientes visita entre 2 y 6 veces (IQR = 4).',
  },
  outliers: {
    title: 'Valores atípicos (Outliers)',
    whatIs: 'Observaciones que se alejan drásticamente del resto de los registros (por ejemplo, fuera de Q1 − 1.5×IQR o Q3 + 1.5×IQR, o con |Z| > 3).',
    whatFor: 'Identificar errores de captura, fraudes, eventos excepcionales o clientes de altísimo valor.',
    howToInterpret: 'No todo outlier es un error: puede ser un cliente VIP o un mes de temporada alta. Siempre revisa su significado antes de transformarlo.',
    whyImportant: 'Los valores atípicos distorsionan la media y las regresiones lineales, pero nunca deben eliminarse automáticamente sin criterio de negocio.',
    example: 'Una compra corporativa de $40 millones en una tienda donde el promedio es $80 mil aparecerá marcada como valor atípico.',
  },
  histogram: {
    title: 'Histograma',
    whatIs: 'Gráfico de barras contiguas que agrupa una variable numérica en intervalos (bins) para mostrar cuántos registros caen en cada rango.',
    whatFor: 'Visualizar la forma de la distribución: dónde se concentran los datos, si hay varios picos o colas largas.',
    howToInterpret: 'Barras altas indican zonas frecuentes. Una cola estirada hacia la derecha indica asimetría positiva (pocos valores muy altos).',
    whyImportant: 'Ayuda a decidir si conviene aplicar transformaciones (como logaritmo) o segmentar antes de modelar.',
    example: 'El histograma de edades permite ver si tu base se concentra entre 25–35 años o tiene dos grupos distintos.',
  },
  boxplot: {
    title: 'Gráfico de caja y bigotes (Boxplot)',
    whatIs: 'Visualización compacta que muestra Q1, mediana (Q2), Q3, bigotes (límites habituales según el multiplicador IQR) y puntos atípicos individuales.',
    whatFor: 'Detectar asimetrías, valores atípicos y comparar la distribución de una variable numérica entre categorías.',
    howToInterpret: 'La caja contiene el 50% central; la línea interior es la mediana. Puntos más allá de los bigotes son candidatos a valores atípicos.',
    whyImportant: 'Resume en un solo vistazo centro, dispersión, sesgo y anomalías sin ocultar los extremos.',
    example: 'Comparar boxplots de gasto mensual por ciudad muestra rápidamente qué sede tiene clientes con mayor gasto y dispersión.',
  },
  correlation: {
    title: 'Correlación (Pearson y Spearman)',
    whatIs: 'Medida entre −1 y +1 de la fuerza y dirección con la que dos variables numéricas cambian juntas. Pearson mide relación lineal; Spearman mide relación monótona por rangos.',
    whatFor: 'Descubrir variables asociadas entre sí y evitar redundancias graves (multicolinealidad) en regresiones.',
    howToInterpret: '+1 indica relación positiva perfecta (suben juntas); −1 relación negativa perfecta (una sube, otra baja); 0 ausencia de relación lineal. OJO: 0 no descarta relaciones no lineales, y correlación NO implica causalidad.',
    whyImportant: 'Guía la selección de predictores y revela patrones clave entre comportamiento e indicadores económicos.',
    example: 'Frecuencia de visitas y gasto total suelen tener correlación positiva alta, pero eso no prueba cuál causa la otra por sí solo.',
  },
  dependent_var: {
    title: 'Variable dependiente (Objetivo / Y)',
    whatIs: 'La variable que el modelo busca predecir, estimar o clasificar (por ejemplo: monto de compra o si un cliente abandona).',
    whatFor: 'Define el propósito de los modelos supervisados (Regresión y Clasificación).',
    howToInterpret: 'Debe existir históricamente en la base para entrenar el modelo y coincidir con la pregunta de negocio.',
    whyImportant: 'Elegir una variable objetivo incorrecta o futura respecto a los predictores invalida todo el modelo.',
    example: 'Si quieres anticipar deserción, la variable dependiente será "inactivo_q4" (1 = sí, 0 = no).',
  },
  independent_var: {
    title: 'Variables independientes (Predictoras / X)',
    whatIs: 'Las características o señales conocidas de antemano que el modelo utiliza para explicar o predecir la variable objetivo.',
    whatFor: 'Aportan la información explicativa en regresiones, árboles de decisión y modelos clasificadores.',
    howToInterpret: 'Cada coeficiente o importancia indica cuánto aporta esa variable manteniendo las demás constantes o dentro de las reglas del árbol.',
    whyImportant: 'Excluir identificadores y variables posteriores al evento evita fuga de datos (Data Leakage).',
    example: 'Antigüedad, ingreso y número de productos activos sirven como variables independientes para predecir retención.',
  },
  train_test: {
    title: 'Entrenamiento y prueba (Train / Test Split)',
    whatIs: 'División de la base en un conjunto para que el modelo aprenda patrones (entrenamiento, ej. 80%) y otro oculto para evaluarlo (prueba, ej. 20%).',
    whatFor: 'Medir si el modelo generaliza bien a datos nuevos que no memorizó.',
    howToInterpret: 'Un desempeño excelente en entrenamiento pero pobre en prueba indica sobreajuste (overfitting).',
    whyImportant: 'Sin conjunto de prueba independiente es imposible confiar en que el modelo funcionará en la operación real.',
    example: 'Entrenar con el 80% de clientes históricos y comprobar las predicciones sobre el 20% restante.',
  },
  accuracy: {
    title: 'Accuracy (Exactitud)',
    whatIs: 'Proporción total de predicciones correctas sobre el total de casos evaluados en clasificación.',
    whatFor: 'Dar una medida global rápida de acierto cuando las clases están balanceadas.',
    howToInterpret: 'Va de 0% a 100%. Cuidado: si el 95% de los clientes no abandona, predecir siempre "no abandona" da 95% de accuracy sin detectar ningún caso positivo.',
    whyImportant: 'Debe complementarse siempre con Precision, Recall y F1-Score cuando las clases son desbalanceadas.',
    example: '85% de accuracy significa que 85 de cada 100 predicciones coincidieron con la realidad.',
  },
  precision: {
    title: 'Precision (Precisión)',
    whatIs: 'De todos los casos que el modelo predijo como positivos (ej. riesgo de fuga), qué porcentaje lo era realmente.',
    whatFor: 'Controlar el costo de las falsas alarmas (falsos positivos).',
    howToInterpret: 'Alta precisión indica que cuando el modelo emite una alerta, rara vez se equivoca.',
    whyImportant: 'Clave cuando contactar o intervenir a un cliente tiene costo alto y no quieres desperdiciar presupuesto.',
    example: 'Precision de 0.80 significa que 8 de cada 10 clientes marcados en riesgo sí estaban inactivos.',
  },
  recall: {
    title: 'Recall (Sensibilidad)',
    whatIs: 'De todos los casos positivos reales que existían en los datos, qué porcentaje logró detectar el modelo.',
    whatFor: 'Minimizar casos críticos que pasan desapercibidos (falsos negativos).',
    howToInterpret: 'Alto recall indica que el modelo captura a casi toda la población objetivo.',
    whyImportant: 'Fundamental en fraude, deserción o riesgo médico, donde dejar escapar un caso real es muy costoso.',
    example: 'Recall de 0.75 significa que el modelo detectó 3 de cada 4 clientes que realmente desertaron.',
  },
  f1_score: {
    title: 'F1-Score',
    whatIs: 'Media armónica entre Precision y Recall (va de 0 a 1). Solo es alta cuando ambas métricas son buenas simultáneamente.',
    whatFor: 'Comparar modelos de clasificación con una sola métrica equilibrada, especialmente con clases desbalanceadas.',
    howToInterpret: 'Valores cercanos a 1 muestran excelente equilibrio entre no dar falsas alarmas y no perder casos reales.',
    whyImportant: 'Evita el engaño del Accuracy alto en eventos poco frecuentes.',
    example: 'Si Precision = 0.80 y Recall = 0.70, el F1-Score es 0.747.',
  },
  confusion_matrix: {
    title: 'Matriz de confusión',
    whatIs: 'Tabla 2×2 que cruza la clase real frente a la predicha: Verdaderos Positivos (VP), Falsos Positivos (FP), Verdaderos Negativos (VN) y Falsos Negativos (FN).',
    whatFor: 'Ver exactamente en qué tipo de error se equivoca el modelo clasificador.',
    howToInterpret: 'La diagonal principal (VP y VN) son aciertos; fuera de la diagonal están los errores (falsas alarmas vs omisiones).',
    whyImportant: 'Permite traducir errores estadísticos en impacto operativo real.',
    example: 'Ver cuántos clientes fieles fueron clasificados erróneamente como en riesgo y viceversa.',
  },
  r2: {
    title: 'R² (Coeficiente de determinación)',
    whatIs: 'Porcentaje de la variabilidad de la variable objetivo que logran explicar las variables predictoras del modelo (0 a 1, o negativo en prueba si predice peor que el promedio).',
    whatFor: 'Evaluar la capacidad explicativa global de un modelo de regresión.',
    howToInterpret: 'Un R² de 0.72 en prueba indica que el modelo explica el 72% de la variación del fenómeno en datos no vistos.',
    whyImportant: 'Permite comparar si agregar más variables realmente mejora la predicción (R² ajustado) o solo añade ruido.',
    example: 'En ciencias sociales o consumo, un R² entre 0.40 y 0.75 suele considerarse informativo dependiendo del ruido.',
  },
  mae: {
    title: 'MAE (Error Absoluto Medio)',
    whatIs: 'Promedio del error absoluto entre el valor real y el valor predicho por la regresión, en las mismas unidades de la variable objetivo.',
    whatFor: 'Medir cuánto se equivoca el modelo en promedio sin penalizar exageradamente casos extremos.',
    howToInterpret: 'Mientras más cercano a 0, mejor. Se lee directamente en dinero, unidades, días, etc.',
    whyImportant: 'Es la métrica más intuitiva para presentar la precisión de un pronóstico a directivos.',
    example: 'Un MAE de $18.000 significa que las predicciones de gasto fallan, en promedio, por ±$18.000.',
  },
  rmse: {
    title: 'RMSE (Raíz del Error Cuadrático Medio)',
    whatIs: 'Raíz cuadrada del promedio de los errores al cuadrado; también se expresa en las unidades originales de la variable objetivo.',
    whatFor: 'Evaluar la precisión penalizando con mayor fuerza los errores grandes.',
    howToInterpret: 'Si RMSE es mucho mayor que MAE, el modelo comete algunos errores puntuales muy grandes.',
    whyImportant: 'Útil cuando los errores severos generan riesgos financieros o logísticos desproporcionados.',
    example: 'MAE = $15.000 y RMSE = $42.000 revela errores grandes en unos pocos clientes extremos.',
  },
  silhouette: {
    title: 'Índice Silhouette',
    whatIs: 'Métrica entre −1 y +1 que mide qué tan cerca está cada registro de su propio cluster frente al cluster vecino más cercano.',
    whatFor: 'Evaluar la cohesión interna y separación externa de los segmentos generados por K-Means.',
    howToInterpret: '> 0.50 indica estructura sólida; 0.25–0.50 estructura moderada útil para negocio; cerca de 0 indica clusters solapados; < 0 sugiere mala asignación.',
    whyImportant: 'Ayuda a elegir un número de clusters K estadísticamente defendible, equilibrándolo con la capacidad operativa.',
    example: 'Si K=3 tiene Silhouette 0.48 y K=7 baja a 0.21, 3 segmentos están mejor definidos.',
  },
  centroids: {
    title: 'Centroides',
    whatIs: 'El punto promedio (perfil típico) de todas las variables dentro de cada cluster o segmento descubierto por K-Means.',
    whatFor: 'Describir e interpretar la personalidad real de cada grupo de clientes.',
    howToInterpret: 'Se comparan los centroides en escala original entre clusters para identificar quién gasta más, quién visita menos o quién es más digital.',
    whyImportant: 'Sin interpretar los centroides, un cluster sería solo un número sin utilidad comercial.',
    example: 'Cluster 1: edad media 29, gasto $420k, índice digital 0.85 → segmento joven omnicanal.',
  },
  tree_pruning: {
    title: 'Poda de árboles (Profundidad máxima y hojas mínimas)',
    whatIs: 'Control del tamaño del árbol de decisión limitando su profundidad (maxDepth) o el mínimo de registros por hoja para evitar ramas excesivas.',
    whatFor: 'Evitar que el árbol memorice ruido del entrenamiento (overfitting) y mantener reglas comprensibles.',
    howToInterpret: 'Un árbol muy profundo acierta casi el 100% en train pero cae en test; un árbol podado generaliza mejor y produce reglas claras.',
    whyImportant: 'Garantiza equilibrio entre precisión predictiva y reglas de negocio explicables.',
    example: 'Limitar a profundidad 4 produce máximo 16 reglas claras que el equipo comercial puede auditar.',
  },
  support: {
    title: 'Support (Soporte — Apriori)',
    whatIs: 'Frecuencia con la que un producto o combinación de productos aparece respecto al total de transacciones o clientes.',
    whatFor: 'Filtrar combinaciones demasiado raras que no tendrían volumen comercial relevante.',
    howToInterpret: 'Support = 0.15 significa que el conjunto aparece en el 15% del total de canastas.',
    whyImportant: 'Una regla con Lift altísimo pero Support de 0.1% casi no moverá ventas agregadas.',
    example: 'Si 90 de 300 pedidos llevan café y croissant juntos, su Support es 30%.',
  },
  confidence: {
    title: 'Confidence (Confianza — Apriori)',
    whatIs: 'Probabilidad condicional de encontrar el producto B dado que ya se llevó el producto A: P(B | A).',
    whatFor: 'Medir qué tan confiable es recomendar B cuando el cliente elige A.',
    howToInterpret: 'Confidence = 0.72 indica que el 72% de quienes adquieren A también adquieren B.',
    whyImportant: 'Permite diseñar recomendaciones de venta cruzada con alta tasa de acierto.',
    example: '70% de quienes compran hamburguesa también piden limonada.',
  },
  lift: {
    title: 'Lift (Elevación — Apriori)',
    whatIs: 'Cuánto aumenta la probabilidad de comprar B al comprar A frente a la popularidad base de B por separado.',
    whatFor: 'Distinguir asociaciones genuinas de simples coincidencias por alta popularidad.',
    howToInterpret: 'Lift > 1 indica asociación positiva real; Lift = 1 independencia (azar); Lift < 1 productos sustitutos o que rara vez van juntos.',
    whyImportant: 'Evita recomendar productos que todo el mundo compra de todas formas sin relación real.',
    example: 'Lift = 2.4 significa que quien compra A tiene 2.4 veces más probabilidad de llevar B que un cliente promedio.',
  },
  cv: {
    title: 'Coeficiente de variación (CV%)',
    whatIs: 'Relación porcentual entre la desviación estándar y la media (DE / |media| × 100). Permite comparar dispersión entre variables con distintas escalas.',
    whatFor: 'Saber si la variabilidad de una variable es baja, moderada o muy alta respecto a su propio promedio.',
    howToInterpret: '< 15% baja dispersión; 15%–35% moderada; > 35% alta heterogeneidad. Solo es válido cuando la media es distinta de cero y la escala tiene cero absoluto.',
    whyImportant: 'Indica cuándo el promedio por sí solo es engañoso y conviene segmentar.',
    example: 'Un CV de 85% en gasto muestra clientes con consumos extremadamente desiguales.',
  },
  skewness_kurtosis: {
    title: 'Asimetría (Skewness) y Curtosis',
    whatIs: 'La asimetría mide hacia qué lado se estira la cola de los datos; la curtosis en exceso indica si hay concentración extrema o colas pesadas frente a una normal.',
    whatFor: 'Diagnosticar qué tan alejada está una variable de la simetría.',
    howToInterpret: 'Asimetría ≈ 0 es simétrica; > +1 cola larga derecha; < −1 cola larga izquierda. Curtosis alta alerta sobre concentración o valores extremos frecuentes.',
    whyImportant: 'Orienta el uso de mediana/IQR en lugar de media o de transformaciones logarítmicas.',
    example: 'Los ingresos casi siempre tienen asimetría positiva porque pocos ganan muchísimo más que la mayoría.',
  },
  data_leakage: {
    title: 'Fuga de datos (Data Leakage)',
    whatIs: 'Incluir en el entrenamiento información que pertenece al futuro, al resultado mismo o estadísticas calculadas usando todo el dataset (incluido Test).',
    whatFor: 'Prevenir modelos artificialmente perfectos en pruebas que fracasan en producción.',
    howToInterpret: 'Si una métrica da 99.9% sospechoso o usas una variable calculada después del evento objetivo, hay leakage.',
    whyImportant: 'NEXUS ajusta escaladores y codificadores únicamente sobre el bloque Train y alerta sobre variables sospechosas.',
    example: 'Usar "fecha_cancelacion" para predecir si un cliente cancelará sería fuga directa de datos.',
  },
  winsorization: {
    title: 'Winsorización',
    whatIs: 'Técnica que recorta los valores extremos por encima/debajo de los límites estadísticos (ej. Q1 − 1.5×IQR y Q3 + 1.5×IQR) sin eliminar filas.',
    whatFor: 'Reducir el impacto de valores extremos en regresiones o K-Means conservando el tamaño muestral.',
    howToInterpret: 'Mantiene todas las observaciones pero limita la influencia extrema de los picos.',
    whyImportant: 'Alternativa más conservadora que borrar registros completos.',
    example: 'Limitar un gasto aislado de $50M al umbral superior observado de $4.2M antes de ajustar una regresión.',
  },
  scaling: {
    title: 'Estandarización (Z-Score) y Normalización (Min-Max)',
    whatIs: 'Transformaciones que ponen variables con distintas unidades en la misma escala (Z-Score: media 0, DE 1; Min-Max: rango 0 a 1).',
    whatFor: 'Evitar que variables con números grandes (ej. ingresos en millones) dominen a variables pequeñas (ej. edad o frecuencia) en algoritmos por distancia.',
    howToInterpret: 'No cambia el orden relativo ni la forma básica, solo alinea las escalas de comparación.',
    whyImportant: 'Esencial para K-Means Clustering y útil para comparar coeficientes en regresión.',
    example: 'Sin escalar, $1.000.000 de ingreso pesaría miles de veces más que 3 productos activos en K-Means.',
  },
};

export function HelpTooltip({
  conceptKey,
  customExample,
  sector,
  label,
}: {
  conceptKey: HelpConceptKey;
  customExample?: string;
  sector?: string;
  label?: string;
}) {
  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState<{ top: number; left: number } | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);

  const entry = HELP_CONCEPTS[conceptKey];

  const computePosition = () => {
    const btn = triggerRef.current;
    if (!btn) return;
    const rect = btn.getBoundingClientRect();
    const width = Math.min(340, window.innerWidth - 24);
    let left = rect.left + rect.width / 2 - width / 2;
    left = Math.max(12, Math.min(left, window.innerWidth - width - 12));
    const spaceBelow = window.innerHeight - rect.bottom;
    const top = spaceBelow > 290 ? rect.bottom + 8 : Math.max(12, rect.top - 290);
    setCoords({ top, left });
  };

  useEffect(() => {
    if (!open) return;
    computePosition();
    const handleDocClick = (e: MouseEvent) => {
      if (
        popoverRef.current &&
        !popoverRef.current.contains(e.target as Node) &&
        triggerRef.current &&
        !triggerRef.current.contains(e.target as Node)
      ) {
        setOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    const handleScroll = () => computePosition();
    document.addEventListener('mousedown', handleDocClick);
    document.addEventListener('keydown', handleEsc);
    window.addEventListener('scroll', handleScroll, true);
    window.addEventListener('resize', handleScroll);
    return () => {
      document.removeEventListener('mousedown', handleDocClick);
      document.removeEventListener('keydown', handleEsc);
      window.removeEventListener('scroll', handleScroll, true);
      window.removeEventListener('resize', handleScroll);
    };
  }, [open]);

  if (!entry) return null;

  return (
    <span className="inline-flex items-center align-middle">
      <button
        ref={triggerRef}
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setOpen((v) => !v);
        }}
        onMouseEnter={() => {
          if (window.matchMedia('(hover: hover)').matches) {
            computePosition();
            setOpen(true);
          }
        }}
        onFocus={() => {
          computePosition();
          setOpen(true);
        }}
        aria-label={`Ayuda sobre ${entry.title}`}
        title={`¿Qué es ${entry.title}?`}
        className="inline-flex items-center justify-center w-4 h-4 rounded-full text-[#71717A] dark:text-[#A1A1AA] hover:text-[#A6192E] dark:hover:text-[#E14D63] hover:bg-[#A6192E]/10 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#A6192E]"
      >
        <HelpCircle className="w-3.5 h-3.5" />
        {label && <span className="sr-only">{label}</span>}
      </button>

      {open &&
        coords &&
        createPortal(
          <div
            ref={popoverRef}
            role="dialog"
            aria-label={entry.title}
            onMouseLeave={() => {
              if (window.matchMedia('(hover: hover)').matches) {
                setOpen(false);
              }
            }}
            style={{ top: coords.top, left: coords.left, width: Math.min(340, window.innerWidth - 24) }}
            className="fixed z-[90] rounded-xl border border-[#E4E4E7] dark:border-[#2C303F] bg-white dark:bg-[#161922] shadow-xl p-4 text-xs space-y-2.5 text-left"
          >
            <div className="flex items-start justify-between gap-2 border-b border-[#E4E4E7] dark:border-[#262934] pb-2">
              <div>
                <div className="font-semibold text-[#171717] dark:text-[#F4F4F6]">{entry.title}</div>
                {sector && (
                  <div className="text-[10px] text-[#A6192E] dark:text-[#E14D63]">Contexto: {sector}</div>
                )}
              </div>
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Cerrar ayuda"
                className="p-0.5 rounded text-[#71717A] hover:text-[#171717] dark:hover:text-white"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="space-y-1.5 text-[11px] leading-relaxed text-[#52525B] dark:text-[#D4D4D8]">
              <div>
                <span className="font-semibold text-[#171717] dark:text-[#F4F4F6]">Qué es: </span>
                {entry.whatIs}
              </div>
              <div>
                <span className="font-semibold text-[#171717] dark:text-[#F4F4F6]">Para qué sirve: </span>
                {entry.whatFor}
              </div>
              <div>
                <span className="font-semibold text-[#171717] dark:text-[#F4F4F6]">Cómo interpretarlo: </span>
                {entry.howToInterpret}
              </div>
              <div>
                <span className="font-semibold text-[#171717] dark:text-[#F4F4F6]">Por qué importa: </span>
                {entry.whyImportant}
              </div>
              <div className="rounded-lg bg-[#FAF9F7] dark:bg-[#0D0F14] border border-[#E4E4E7] dark:border-[#242733] px-2.5 py-1.5">
                <span className="font-semibold text-[#A6192E] dark:text-[#E14D63]">Ejemplo: </span>
                {customExample || entry.example}
              </div>
            </div>
          </div>,
          document.body
        )}
    </span>
  );
}
