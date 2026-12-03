import { BusinessContext, DataTable, SectorId } from '../types/nexus';
import { buildDataTable, mulberry32 } from './dataEngine';

export interface SyntheticBlueprintInput {
  tableName?: string;
  entityLabel?: string;
  regions?: string[];
  segments?: string[];
  channels?: string[];
  products?: string[];
  primaryMetricLabel?: string;
  secondaryMetricLabel?: string;
  binaryOutcomeLabel?: string;
  suggestedDescription?: string;
  suggestedProblem?: string;
}

export interface SyntheticConfig {
  sector: SectorId | string;
  rowCount: number;
  numTables?: 1 | 2; // Always generates 1 cohesive database per project
  missingRate: number; // 0 to 0.2
  noiseLevel: number; // 0.05 to 0.5
  seed: number;
  startDate: string;
  endDate: string;
  companyName?: string;
  description?: string;
  problemStatement?: string;
  blueprint?: SyntheticBlueprintInput;
}

function randomDateBetween(rng: () => number, startStr: string, endStr: string): string {
  const start = new Date(startStr).getTime();
  const end = new Date(endStr).getTime();
  const ts = start + rng() * Math.max(1, end - start);
  return new Date(ts).toISOString().slice(0, 10);
}

function maybeNull<T>(val: T, rng: () => number, missingRate: number): T | null {
  return rng() < missingRate ? null : val;
}

function cleanSlug(val: string, fallback: string): string {
  const s = val
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return s || fallback;
}

/**
 * Generates ONE cohesive, analysis-ready synthetic database adapted to the sector
 * and optional business context, supporting EDA, K-Means, Regressions, Classification,
 * Decision Trees, and Apriori co-occurrence rules in a single unified table.
 */
export function generateSyntheticDataset(config: SyntheticConfig): {
  tables: DataTable[];
  suggestedBusiness?: Partial<BusinessContext>;
} {
  const rng = mulberry32(config.seed);
  const nRows = Math.max(60, Math.min(config.rowCount, 5000));
  const sectorLower = config.sector.toLowerCase();

  // 1. Financial / Banking / Fintech single cohesive analytical dataset
  if (sectorLower.includes('financ') || sectorLower.includes('bancar') || sectorLower.includes('fintech')) {
    const segments = ['Masivo', 'Preferente', 'Pyme', 'Digital Joven'];
    const cities = ['Bogotá', 'Medellín', 'Cali', 'Barranquilla', 'Bucaramanga'];
    const channels = ['App Móvil', 'Web', 'Sucursal', 'Corresponsal'];

    const rows: Record<string, unknown>[] = [];
    for (let i = 1; i <= nRows; i++) {
      const custId = `CLI-${String(i).padStart(5, '0')}`;
      const tier = rng();
      const seg = tier < 0.44 ? segments[0] : tier < 0.72 ? segments[3] : tier < 0.9 ? segments[1] : segments[2];
      const age = seg === 'Digital Joven' ? Math.round(19 + rng() * 14) : Math.round(26 + rng() * 42);
      const tenureMonths = Math.round(3 + rng() * 108);
      const baseIncome =
        seg === 'Preferente'
          ? 7500000 + rng() * 8500000
          : seg === 'Pyme'
            ? 9000000 + rng() * 11500000
            : seg === 'Digital Joven'
              ? 2200000 + rng() * 2800000
              : 2600000 + rng() * 3400000;
      const income = Math.round(baseIncome * (1 + (rng() - 0.5) * config.noiseLevel));
      const digitalScore = Number((seg === 'Digital Joven' ? 0.68 + rng() * 0.31 : 0.22 + rng() * 0.72).toFixed(2));

      const hasCard = rng() < (seg === 'Preferente' ? 0.86 : 0.48) ? 1 : 0;
      const hasWallet = rng() < Math.min(0.92, digitalScore * 0.85) ? 1 : 0;
      const hasInsurance = rng() < (hasCard ? 0.62 : 0.16) ? 1 : 0;
      const hasCdt = rng() < (seg === 'Preferente' || income > 8000000 ? 0.58 : 0.14) ? 1 : 0;
      const hasLoan = rng() < (seg === 'Pyme' ? 0.65 : 0.25) ? 1 : 0;
      const activeProducts = 1 + hasCard + hasWallet + hasInsurance + hasCdt + hasLoan;

      const propensity = Math.max(
        0.08,
        Math.min(0.95, 0.2 + digitalScore * 0.34 + (tenureMonths / 115) * 0.24 + (activeProducts / 6) * 0.22)
      );
      const freqQ1Q3 = Math.max(2, Math.round(3 + propensity * 24 + (rng() - 0.5) * 6));
      const avgTicket = Math.round(income * (0.035 + rng() * 0.045) * (1 + (rng() - 0.5) * config.noiseLevel));
      const totalAmtQ1Q3 = Math.round(freqQ1Q3 * avgTicket * (1 + (rng() - 0.5) * config.noiseLevel * 0.6));
      const inactiveQ4 = rng() < 1 - propensity ? 1 : 0;
      const lastTxDate = inactiveQ4
        ? randomDateBetween(rng, config.startDate, '2023-09-30')
        : randomDateBetween(rng, '2023-10-01', config.endDate);

      rows.push({
        customer_id: custId,
        edad: maybeNull(age, rng, config.missingRate),
        ciudad: maybeNull(cities[Math.floor(rng() * cities.length)], rng, config.missingRate),
        segmento_comercial: seg,
        antiguedad_meses: tenureMonths,
        ingreso_mensual: maybeNull(income, rng, config.missingRate),
        productos_activos: activeProducts,
        indice_digital: digitalScore,
        frecuencia_tx_q1_q3: freqQ1Q3,
        ticket_promedio: avgTicket,
        monto_total_q1_q3: maybeNull(totalAmtQ1Q3, rng, config.missingRate * 0.6),
        fecha_ultima_tx: lastTxDate,
        canal_preferido: digitalScore > 0.62 ? (rng() < 0.74 ? 'App Móvil' : 'Web') : channels[Math.floor(rng() * channels.length)],
        tiene_tarjeta_credito: hasCard,
        tiene_billetera_movil: hasWallet,
        tiene_seguro: hasInsurance,
        tiene_cdt_digital: hasCdt,
        tiene_credito_libre: hasLoan,
        inactivo_q4: inactiveQ4,
      });
    }

    const table = buildDataTable({
      name: 'clientes_financiero_sintetico',
      sourceType: 'synthetic',
      rawRows: rows,
      headers: Object.keys(rows[0]),
      isSynthetic: true,
      syntheticNote: `Base única sintética financiera generada con semilla ${config.seed} (${nRows} clientes).`,
    });

    table.columns = table.columns.map((c) => {
      const meanings: Record<string, [string, string]> = {
        customer_id: ['Identificador único del cliente', 'Identificador único (excluir de modelos)'],
        edad: ['Edad del cliente en años', 'Variable predictora demográfica'],
        ciudad: ['Ciudad principal de residencia o radicación', 'Variable categórica para agrupar'],
        segmento_comercial: ['Segmento comercial asignado', 'Variable categórica de comparación'],
        antiguedad_meses: ['Meses de permanencia en la entidad', 'Predictor numérico de lealtad'],
        ingreso_mensual: ['Ingreso mensual reportado del cliente', 'Predictor o variable objetivo económica'],
        productos_activos: ['Cantidad de productos financieros activos', 'Predictor cuantitativo discreto'],
        indice_digital: ['Nivel de adopción de canales digitales (0 a 1)', 'Predictor continuo de uso digital'],
        frecuencia_tx_q1_q3: ['Número de transacciones entre Q1 y Q3', 'Predictor de intensidad operativa'],
        ticket_promedio: ['Valor promedio por transacción', 'Variable cuantitativa de gasto unitario'],
        monto_total_q1_q3: ['Monto acumulado transado en Q1–Q3', 'Variable objetivo o predictora de volumen'],
        fecha_ultima_tx: ['Fecha de la última transacción registrada', 'Variable temporal para tendencias'],
        canal_preferido: ['Canal más utilizado por el cliente', 'Variable categórica de canal'],
        tiene_tarjeta_credito: ['Indicador binario de tenencia de tarjeta (1=Sí, 0=No)', 'Apta para Apriori y clasificación'],
        tiene_billetera_movil: ['Indicador binario de uso de billetera móvil (1=Sí, 0=No)', 'Apta para Apriori y clasificación'],
        tiene_seguro: ['Indicador binario de póliza de seguro (1=Sí, 0=No)', 'Apta para Apriori y venta cruzada'],
        tiene_cdt_digital: ['Indicador binario de CDT digital (1=Sí, 0=No)', 'Apta para Apriori y segmentación'],
        tiene_credito_libre: ['Indicador binario de crédito de libre inversión', 'Apta para Apriori y riesgo'],
        inactivo_q4: ['Indicador de inactividad temporal en Q4 (1=Inactivo, 0=Activo)', 'Variable objetivo binaria recomendada'],
      };
      const hit = meanings[c.name];
      return hit ? { ...c, description: hit[0], analyticalUtility: hit[1] } : c;
    });

    return {
      tables: [table],
      suggestedBusiness: {
        companyName: config.companyName || 'COFINFAD (Caso Sintético Demostrativo)',
        sector: 'Financiero',
        description:
          config.description ||
          'Entidad financiera enfocada en ahorro, crédito, pagos digitales y seguros para personas naturales y pymes.',
        productsServices: 'Cuenta de Ahorros, Tarjeta de Crédito, Billetera Móvil, CDT Digital, Crédito Libre, Seguro de Vida.',
        problemStatement:
          config.problemStatement ||
          'Comprender los perfiles transaccionales de clientes, proyectar volumen transaccional, detectar riesgo de inactividad temporal en Q4 y descubrir oportunidades de venta cruzada.',
        objectives: [
          'Segmentar los clientes según comportamiento transaccional y adopción digital.',
          'Explicar las variables asociadas al volumen transaccional y ticket promedio.',
          'Anticipar clientes con probabilidad de inactividad temporal en Q4.',
          'Identificar combinaciones de productos financieros para venta cruzada.',
        ],
      },
    };
  }

  // 2. Gastronomy / Restaurants single cohesive analytical dataset
  if (sectorLower.includes('gastron') || sectorLower.includes('restaur')) {
    const zones = ['Zona G', 'Usaquén', 'Chapinero', 'Parque 93'];
    const channels = ['Salón', 'Domicilio App', 'Recoger en tienda'];
    const rows: Record<string, unknown>[] = [];

    for (let i = 1; i <= nRows; i++) {
      const cid = `COM-${String(i).padStart(4, '0')}`;
      const visitsPerMonth = Math.max(1, Math.round(1 + rng() * 11));
      const isMember = rng() < 0.48 ? 1 : 0;
      const age = Math.round(20 + rng() * 39);
      const satisfaction = Number(Math.min(5, 3.1 + isMember * 0.35 + rng() * 1.65).toFixed(1));

      const orderedBurger = rng() < 0.45 ? 1 : 0;
      const orderedCraftBeer = rng() < (orderedBurger ? 0.72 : 0.22) ? 1 : 0;
      const orderedBowl = rng() < (!orderedBurger ? 0.56 : 0.18) ? 1 : 0;
      const orderedLemonade = rng() < (orderedBowl ? 0.7 : 0.35) ? 1 : 0;
      const orderedPasta = rng() < 0.34 ? 1 : 0;
      const orderedDessert = rng() < (orderedPasta || orderedBurger ? 0.48 : 0.22) ? 1 : 0;
      const orderedCoffee = rng() < (orderedDessert ? 0.68 : 0.32) ? 1 : 0;

      const avgTicket = Math.round(
        (28000 + orderedBurger * 16000 + orderedPasta * 21000 + orderedCraftBeer * 14000 + orderedDessert * 11000 + rng() * 18000) *
          (1 + (rng() - 0.5) * config.noiseLevel)
      );
      const monthlySpend = Math.round(visitsPerMonth * avgTicket * (1 + (rng() - 0.5) * config.noiseLevel * 0.5));
      const avgTip = Math.round(avgTicket * (0.06 + (satisfaction - 3) * 0.025));
      const recurrent = rng() < Math.min(0.93, 0.22 + (visitsPerMonth / 12) * 0.45 + isMember * 0.25) ? 1 : 0;

      rows.push({
        id_cliente: cid,
        zona: maybeNull(zones[Math.floor(rng() * zones.length)], rng, config.missingRate),
        canal_habitual: channels[Math.floor(rng() * channels.length)],
        programa_fidelidad: isMember,
        edad_aprox: maybeNull(age, rng, config.missingRate),
        visitas_mensuales_prom: visitsPerMonth,
        ticket_promedio: avgTicket,
        gasto_mensual_prom: maybeNull(monthlySpend, rng, config.missingRate * 0.6),
        propina_promedio: Math.max(0, avgTip),
        satisfaccion_1_5: satisfaction,
        fecha_ultima_visita: randomDateBetween(rng, config.startDate, config.endDate),
        pidio_hamburguesa: orderedBurger,
        pidio_cerveza_artesanal: orderedCraftBeer,
        pidio_bowl_proteina: orderedBowl,
        pidio_limonada_hierbabuena: orderedLemonade,
        pidio_pasta_trufa: orderedPasta,
        pidio_postre: orderedDessert,
        pidio_cafe_especialidad: orderedCoffee,
        cliente_recurrente: recurrent,
      });
    }

    const table = buildDataTable({
      name: 'clientes_restaurante_sintetico',
      sourceType: 'synthetic',
      rawRows: rows,
      headers: Object.keys(rows[0]),
      isSynthetic: true,
      syntheticNote: `Base única sintética gastronómica generada con semilla ${config.seed} (${nRows} comensales).`,
    });

    table.columns = table.columns.map((c) => {
      const meanings: Record<string, [string, string]> = {
        id_cliente: ['Identificador único del comensal', 'Identificador único (excluir de modelos)'],
        zona: ['Sede o zona gastronómica habitual', 'Variable categórica de ubicación'],
        canal_habitual: ['Canal preferido (Salón, Domicilio App, Recoger)', 'Variable categórica de canal'],
        programa_fidelidad: ['Pertenencia al club de fidelidad (1=Sí, 0=No)', 'Variable binaria predictora o filtro'],
        edad_aprox: ['Edad aproximada del comensal', 'Predictor demográfico'],
        visitas_mensuales_prom: ['Frecuencia promedio de visitas por mes', 'Predictor cuantitativo discreto'],
        ticket_promedio: ['Valor promedio consumido por visita', 'Variable cuantitativa continua'],
        gasto_mensual_prom: ['Gasto mensual acumulado estimado', 'Variable objetivo o predictora de valor'],
        propina_promedio: ['Propina promedio dejada por visita', 'Variable cuantitativa de servicio'],
        satisfaccion_1_5: ['Calificación de experiencia (1 a 5)', 'Indicador cuantitativo de experiencia'],
        fecha_ultima_visita: ['Fecha de la visita más reciente', 'Variable temporal de actividad'],
        cliente_recurrente: ['Indica si el comensal es recurrente (1=Sí, 0=No)', 'Variable objetivo binaria recomendada'],
      };
      if (meanings[c.name]) {
        return { ...c, description: meanings[c.name][0], analyticalUtility: meanings[c.name][1] };
      }
      if (c.name.startsWith('pidio_')) {
        const dish = c.name.replace('pidio_', '').replace(/_/g, ' ');
        return {
          ...c,
          description: `Indica si el cliente suele pedir ${dish} (1=Sí, 0=No)`,
          analyticalUtility: 'Columna binaria apta para combos (Apriori)',
        };
      }
      return c;
    });

    return {
      tables: [table],
      suggestedBusiness: {
        companyName: config.companyName || 'Bistró Urbano (Caso Sintético Gastronomía)',
        sector: 'Gastronomía',
        description:
          config.description ||
          'Cadena de restaurantes casuales con operación en salón, domicilios y programa de fidelización.',
        productsServices: 'Hamburguesa Artesanal, Bowl Proteína, Pasta Trufa, Cerveza Artesanal, Limonada, Café y Postres.',
        problemStatement:
          config.problemStatement ||
          'Incrementar el ticket promedio mediante combos estratégicos, segmentar comensales y predecir la recurrencia mensual.',
        objectives: [
          'Identificar combinaciones frecuentes de platos y bebidas mediante Apriori.',
          'Segmentar comensales por frecuencia, ticket y canal.',
          'Predecir el gasto mensual y factores asociados a la recurrencia.',
        ],
      },
    };
  }

  // 3. Marketing / Publicidad campaigns dataset
  if (sectorLower.includes('market') || sectorLower.includes('public')) {
    const channels = ['Search Ads', 'Social Ads', 'Video / Display', 'Email / CRM', 'Influencers'];
    const campaignTypes = ['Conversión', 'Tráfico', 'Reconocimiento', 'Retargeting'];
    const rows: Record<string, unknown>[] = [];

    for (let i = 1; i <= nRows; i++) {
      const campId = `CMP-${String(i).padStart(4, '0')}`;
      const channel = channels[Math.floor(rng() * channels.length)];
      const campType = campaignTypes[Math.floor(rng() * campaignTypes.length)];
      const startIso = randomDateBetween(rng, config.startDate, '2024-10-15');
      const durationDays = Math.round(7 + rng() * 45);
      const endIso = new Date(new Date(startIso).getTime() + durationDays * 86400 * 1000).toISOString().slice(0, 10);

      const budget = Math.round(1500 + rng() * 18500);
      const spend = Math.round(budget * (0.72 + rng() * 0.28));
      const baseCpm = channel === 'Video / Display' ? 7 : channel === 'Search Ads' ? 16 : 11;
      const impressions = Math.max(500, Math.round((spend / baseCpm) * 1000 * (0.85 + rng() * 0.3)));
      const trueCtr = Math.max(0.004, Math.min(0.09, (channel === 'Search Ads' ? 0.038 : channel === 'Email / CRM' ? 0.044 : 0.017) + (rng() - 0.5) * 0.012));
      const clicks = Math.max(10, Math.round(impressions * trueCtr));
      const cvr = Math.max(0.01, Math.min(0.22, (campType === 'Retargeting' ? 0.11 : campType === 'Conversión' ? 0.075 : 0.032) + (rng() - 0.5) * 0.025));
      const conversions = Math.max(1, Math.round(clicks * cvr));
      const avgOrderVal = 45 + rng() * 95;
      const revenue = Number((conversions * avgOrderVal * (1 + (rng() - 0.5) * config.noiseLevel)).toFixed(2));
      const ctr = Number((clicks / impressions).toFixed(4));
      const cpa = Number((spend / conversions).toFixed(2));
      const roas = Number((revenue / spend).toFixed(2));
      const rentable = roas >= 2.2 ? 1 : 0;

      rows.push({
        campaign_id: campId,
        start_date: startIso,
        end_date: endIso,
        channel,
        campaign_type: campType,
        budget: maybeNull(budget, rng, config.missingRate * 0.5),
        spend,
        impressions,
        clicks,
        conversions,
        revenue,
        ctr,
        cpa,
        roas,
        campana_rentable: rentable,
      });
    }

    const table = buildDataTable({
      name: 'campanas_publicidad_sintetico',
      sourceType: 'synthetic',
      rawRows: rows,
      headers: Object.keys(rows[0]),
      isSynthetic: true,
      syntheticNote: `Base única sintética de campañas publicitarias generada con semilla ${config.seed} (${nRows} campañas).`,
    });

    return {
      tables: [table],
      suggestedBusiness: {
        companyName: config.companyName || 'Agencia MediaPulse (Caso Sintético Publicidad)',
        sector: 'Publicidad',
        description:
          config.description ||
          'Operación de pauta digital multicanal orientada a adquisición, conversión y retorno sobre inversión publicitaria.',
        productsServices: 'Campañas Search Ads, Social Ads, Video/Display, Email CRM y Retargeting.',
        problemStatement:
          config.problemStatement ||
          'Optimizar la asignación de presupuesto entre canales y tipos de campaña, reducir el CPA y maximizar el ROAS global.',
        objectives: [
          'Evaluar la eficiencia comparada (ROAS, CPA y CTR ponderados) por canal y tipo de campaña.',
          'Segmentar las campañas según inversión, alcance y desempeño de conversión.',
          'Identificar los factores operativos asociados a campañas rentables (ROAS >= 2.2x).',
        ],
      },
    };
  }

  // 4. Smart Multi-Sector & Context-Adapted Single-Table Generator (uses optional AI blueprint if provided)
  const bp = config.blueprint;
  const defaultCats = sectorLower.includes('telecom')
    ? ['Plan Básico', 'Plan Ilimitado', 'Fibra Hogar', 'Pack Roaming']
    : sectorLower.includes('salud')
      ? ['Consulta General', 'Laboratorio', 'Imagenología', 'Telemedicina']
      : sectorLower.includes('educ')
        ? ['Pregrado', 'Posgrado', 'Educación Continua', 'Curso Corto']
        : sectorLower.includes('logist')
          ? ['Última Milla', 'Carga Express', 'Almacenaje', 'Cross-Docking']
          : ['Línea Core', 'Línea Premium', 'Accesorios', 'Servicio Postventa'];

  const regions = bp?.regions && bp.regions.length >= 2 ? bp.regions : ['Norte', 'Centro', 'Sur', 'Occidente'];
  const segments = bp?.segments && bp.segments.length >= 2 ? bp.segments : defaultCats;
  const channels = bp?.channels && bp.channels.length >= 2 ? bp.channels : ['Digital', 'Presencial', 'Mixto'];
  const productSlugs =
    bp?.products && bp.products.length >= 4
      ? bp.products.slice(0, 5).map((p, idx) => `adopto_${cleanSlug(p, `producto_${idx + 1}`)}`)
      : ['adopto_servicio_base', 'adopto_plan_plus', 'adopto_soporte_prioritario', 'adopto_app_movil', 'adopto_paquete_anual'];

  const primaryMetricCol = cleanSlug(bp?.primaryMetricLabel || '', 'valor_total_periodo');
  const secondaryMetricCol = cleanSlug(bp?.secondaryMetricLabel || '', 'frecuencia_mensual');
  const binaryOutcomeCol = cleanSlug(bp?.binaryOutcomeLabel || '', 'retencion_activa');
  const tableName = cleanSlug(bp?.tableName || '', `base_${cleanSlug(config.sector, 'general')}_sintetico`);

  const rows: Record<string, unknown>[] = [];
  for (let i = 1; i <= nRows; i++) {
    const eid = `REG-${String(i).padStart(5, '0')}`;
    const tenure = Math.round(2 + rng() * 72);
    const freq = Math.max(1, Math.round(1 + rng() * 18));
    const segIdx = Math.floor(rng() * segments.length);
    const unitVal = Math.round((80 + segIdx * 45 + rng() * 340) * (1 + (rng() - 0.5) * config.noiseLevel));
    const totalVal = Math.round(freq * unitVal * (1 + (rng() - 0.5) * config.noiseLevel * 0.7));
    const satisfaction = Number(Math.min(5, 2.5 + (tenure / 75) * 0.8 + rng() * 1.7).toFixed(2));
    const digitalIdx = Number(Math.min(1, 0.2 + (freq / 20) * 0.4 + rng() * 0.45).toFixed(2));

    const p0 = rng() < 0.78 ? 1 : 0;
    const p1 = rng() < (p0 ? 0.62 : 0.2) ? 1 : 0;
    const p2 = rng() < (p1 ? 0.58 : 0.18) ? 1 : 0;
    const p3 = rng() < (digitalIdx > 0.55 ? 0.72 : 0.28) ? 1 : 0;
    const p4 = rng() < (tenure > 24 ? 0.55 : 0.16) ? 1 : 0;

    const retained = rng() < Math.min(0.93, 0.26 + (tenure / 80) * 0.34 + (freq / 20) * 0.24 + p1 * 0.12) ? 1 : 0;

    const row: Record<string, unknown> = {
      registro_id: eid,
      region: maybeNull(regions[Math.floor(rng() * regions.length)], rng, config.missingRate),
      segmento_categoria: segments[segIdx],
      canal_principal: channels[Math.floor(rng() * channels.length)],
      antiguedad_meses: maybeNull(tenure, rng, config.missingRate),
      [secondaryMetricCol]: freq,
      valor_unitario_prom: maybeNull(unitVal, rng, config.missingRate),
      [primaryMetricCol]: totalVal,
      indice_adopcion_digital: digitalIdx,
      score_satisfaccion: satisfaction,
      fecha_registro: randomDateBetween(rng, config.startDate, config.endDate),
      [productSlugs[0]]: p0,
      [productSlugs[1]]: p1,
      [productSlugs[2]]: p2,
      [productSlugs[3]]: p3,
      [productSlugs[4]]: p4,
      [binaryOutcomeCol]: retained,
    };
    rows.push(row);
  }

  const baseTable = buildDataTable({
    name: tableName,
    sourceType: 'synthetic',
    rawRows: rows,
    headers: Object.keys(rows[0]),
    isSynthetic: true,
    syntheticNote: `Base única sintética (${config.sector}) generada con semilla ${config.seed} (${nRows} registros).`,
  });

  baseTable.columns = baseTable.columns.map((c) => {
    const fixedMeanings: Record<string, [string, string]> = {
      registro_id: [`Identificador único de ${bp?.entityLabel || 'registro'}`, 'Identificador único (excluir de modelos)'],
      region: ['Región o zona geográfica de operación', 'Variable categórica para segmentación y comparativos'],
      segmento_categoria: ['Categoría o línea principal de servicio/producto', 'Variable categórica de negocio para agrupación'],
      canal_principal: ['Canal principal de interacción o transacción', 'Variable categórica descriptiva y predictora'],
      antiguedad_meses: ['Antigüedad acumulada en meses', 'Predictor numérico continuo clave en retención y clustering'],
      valor_unitario_prom: ['Valor unitario promedio por evento o compra', 'Variable numérica continua de ticket/precio'],
      indice_adopcion_digital: ['Índice de adopción o interacción digital (0 a 1)', 'Predictor continuo de comportamiento digital'],
      score_satisfaccion: ['Puntaje de satisfacción percibida (1 a 5)', 'Indicador cuantitativo de experiencia'],
      fecha_registro: ['Fecha de registro o última actividad observada', 'Variable temporal para análisis de tendencias'],
    };
    if (fixedMeanings[c.name]) {
      return { ...c, description: fixedMeanings[c.name][0], analyticalUtility: fixedMeanings[c.name][1] };
    }
    if (c.name === binaryOutcomeCol) {
      return { ...c, description: `Indicador binario de resultado (${binaryOutcomeCol.replace(/_/g, ' ')})`, analyticalUtility: 'Variable objetivo binaria recomendada para clasificación' };
    }
    if (c.name === primaryMetricCol) {
      return { ...c, description: `Métrica principal de valor (${primaryMetricCol.replace(/_/g, ' ')})`, analyticalUtility: 'Variable numérica continua recomendada para regresión' };
    }
    if (c.name === secondaryMetricCol) {
      return { ...c, description: `Indicador de frecuencia o volumen (${secondaryMetricCol.replace(/_/g, ' ')})`, analyticalUtility: 'Variable numérica discreta útil como predictor o en clustering' };
    }
    if (c.name.startsWith('adopto_')) {
      const prodLabel = c.name.replace('adopto_', '').replace(/_/g, ' ');
      return { ...c, description: `Indica adopción o compra de ${prodLabel} (1=Sí, 0=No)`, analyticalUtility: 'Columna binaria apta para reglas de asociación (Apriori)' };
    }
    return c;
  });

  return {
    tables: [baseTable],
    suggestedBusiness: {
      companyName: config.companyName || `Proyecto Ejemplo — ${config.sector}`,
      sector: config.sector as SectorId,
      description:
        config.description ||
        bp?.suggestedDescription ||
        `Operación de ejemplo en el sector ${config.sector} estructurada en una base única para análisis exploratorio, segmentación y modelos predictivos.`,
      problemStatement:
        config.problemStatement ||
        bp?.suggestedProblem ||
        `Comprender los factores que impulsan ${primaryMetricCol.replace(/_/g, ' ')}, segmentar los registros y anticipar ${binaryOutcomeCol.replace(/_/g, ' ')}.`,
      objectives: [
        `Describir el comportamiento de ${primaryMetricCol.replace(/_/g, ' ')} y ${secondaryMetricCol.replace(/_/g, ' ')}.`,
        'Identificar segmentos diferenciados mediante clustering.',
        `Predecir ${binaryOutcomeCol.replace(/_/g, ' ')} y detectar oportunidades de adopción conjunta.`,
      ],
    },
  };
}
