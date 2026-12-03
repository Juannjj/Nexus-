import React, { useEffect, useState } from 'react';
import {
  ArrowRight,
  BriefcaseBusiness,
  Check,
  ChevronDown,
  ChevronUp,
  Database,
  Edit3,
  Plus,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { useNexus } from '../../context/NexusContext';
import { derivePreliminaryBusinessContext } from '../../engine/analyticalIntelligence';
import {
  NEXUS_ML_MODELS,
  evaluateQuestionsViability,
  normalizeQuestionModels,
  uid,
} from '../../engine/dataEngine';
import { suggestStatisticalRulesFromData } from '../../engine/statsEngine';
import {
  BusinessSuggestionFocus,
  BusinessSuggestionsResponse,
  fetchBusinessSuggestions,
} from '../../services/aiService';
import {
  BusinessAiProposal,
  BusinessQuestion,
  BusinessRule,
  SectorId,
} from '../../types/nexus';
import { EmptyState, GuidedBanner, ModuleFlowFooter, PrimaryButton, SectionHeader, StatusNotice } from '../ui/CommonUi';

const SECTORS: SectorId[] = [
  'Financiero',
  'Bancario',
  'Fintech',
  'Gastronomía',
  'Restaurantes',
  'Retail',
  'Comercio electrónico',
  'Telecomunicaciones',
  'Salud',
  'Educación',
  'Manufactura',
  'Logística',
  'Marketing',
  'Publicidad',
  'Servicios profesionales',
  'Otro',
];

const VIABILITY_LABEL: Record<string, { label: string; cls: string }> = {
  viable: { label: 'Viable', cls: 'text-emerald-700 dark:text-emerald-400' },
  partially_viable: { label: 'Parcialmente viable', cls: 'text-amber-700 dark:text-amber-400' },
  requires_transform: { label: 'Requiere transformación', cls: 'text-blue-700 dark:text-blue-400' },
  requires_extra_data: { label: 'Requiere información adicional', cls: 'text-amber-700 dark:text-amber-400' },
  not_viable: { label: 'No viable', cls: 'text-red-700 dark:text-red-400' },
  pending: { label: 'Pendiente de datos', cls: 'text-[#71717A] dark:text-[#A1A1AA]' },
};

const INPUT_CLS =
  'w-full px-3 py-2 text-sm rounded-lg border border-[#E4E4E7] dark:border-[#2C303F] bg-[#FAF9F7] dark:bg-[#0B0C10] text-[#171717] dark:text-[#F4F4F6] focus:outline-none focus:ring-2 focus:ring-[#A6192E]/35 focus:border-[#A6192E] transition-colors';

function safeOperator(raw?: string): BusinessRule['operator'] {
  if (
    raw === 'gt' ||
    raw === 'gte' ||
    raw === 'lt' ||
    raw === 'lte' ||
    raw === 'between' ||
    raw === 'in_set' ||
    raw === 'not_null' ||
    raw === 'custom'
  ) {
    return raw;
  }
  return 'custom';
}

function buildProposalFromAi(res: BusinessSuggestionsResponse): BusinessAiProposal {
  return {
    generatedAt: new Date().toISOString(),
    productsServices: res.suggestedProductsServices?.trim() || undefined,
    targetAudience: res.suggestedTargetAudience?.trim() || undefined,
    successCriteria: res.suggestedSuccessCriteria?.trim() || undefined,
    constraints: res.suggestedConstraints?.trim() || undefined,
    potentialProblems: Array.isArray(res.potentialProblems) ? res.potentialProblems.filter(Boolean) : [],
    analyticalObjectives: Array.isArray(res.analyticalObjectives)
      ? res.analyticalObjectives.filter(Boolean).map((text) => ({ id: uid('obj'), text }))
      : [],
    businessQuestions: Array.isArray(res.businessQuestions)
      ? res.businessQuestions
          .filter((q) => q?.question?.trim())
          .map((q) => {
            const models = normalizeQuestionModels({
              suggestedModels: q.suggestedModels,
              suggestedModel: q.suggestedModel,
            });
            return {
              id: uid('bq'),
              question: q.question.trim(),
              suggestedModels: models.length > 0 ? models : ['K-Means Clustering'],
              rationale: q.rationale?.trim() || 'Propuesta sugerida por IA sujeta a validación con datos.',
            };
          })
      : [],
    suggestedRules: Array.isArray(res.suggestedRules)
      ? res.suggestedRules
          .filter((r) => r?.name?.trim() && r?.description?.trim())
          .map((r) => ({
            id: uid('sr'),
            name: r.name.trim(),
            ruleType: r.ruleType === 'statistical' ? 'statistical' : 'business',
            description: r.description.trim(),
            column: r.column?.trim() || undefined,
            operator: safeOperator(r.operator),
          }))
      : [],
  };
}

function ModelMultiSelector({
  selected,
  onChange,
  compact = false,
}: {
  selected: string[];
  onChange: (next: string[]) => void;
  compact?: boolean;
}) {
  const toggleModel = (model: string) => {
    if (selected.includes(model)) {
      onChange(selected.filter((m) => m !== model));
    } else {
      onChange([...selected, model]);
    }
  };

  return (
    <div className="flex flex-wrap gap-1.5">
      {NEXUS_ML_MODELS.map((model) => {
        const active = selected.includes(model);
        return (
          <button
            key={model}
            type="button"
            onClick={() => toggleModel(model)}
            aria-pressed={active}
            className={`${
              compact ? 'px-2 py-1 text-[11px]' : 'px-2.5 py-1.5 text-xs'
            } rounded-md border font-medium transition-colors text-left ${
              active
                ? 'border-[#A6192E] bg-[#A6192E]/10 text-[#A6192E] dark:text-[#F47285] dark:bg-[#A6192E]/20'
                : 'border-[#E4E4E7] dark:border-[#2C303F] bg-white dark:bg-[#13151C] text-[#52525B] dark:text-[#A1A1AA] hover:border-[#A1A1AA]'
            }`}
          >
            {model}
          </button>
        );
      })}
    </div>
  );
}

export function BusinessModule() {
  const { activeProject, updateActiveProject, setActiveModule, settings } = useNexus();

  const [aiLoading, setAiLoading] = useState(false);
  const [regenKey, setRegenKey] = useState<string | null>(null);
  const [aiError, setAiError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  // Progressive disclosure toggle for Guided Mode advanced/confirmed sections
  const [guidedAdvancedOpen, setGuidedAdvancedOpen] = useState(false);

  // Inline edit state for AI proposal items
  const [editingDraftKey, setEditingDraftKey] = useState<string | null>(null);
  const [draftEditValue, setDraftEditValue] = useState('');
  const [draftEditSubValue, setDraftEditSubValue] = useState('');
  const [draftEditModels, setDraftEditModels] = useState<string[]>([]);

  // Inline edit state for saved questions
  const [editingQuestionId, setEditingQuestionId] = useState<string | null>(null);
  const [editQuestionText, setEditQuestionText] = useState('');
  const [editQuestionModels, setEditQuestionModels] = useState<string[]>([]);

  // Manual entry controls
  const [newObjective, setNewObjective] = useState('');
  const [newQuestion, setNewQuestion] = useState('');
  const [newQuestionModels, setNewQuestionModels] = useState<string[]>(['K-Means Clustering']);

  const [ruleName, setRuleName] = useState('');
  const [ruleCategory, setRuleCategory] = useState<'business' | 'statistical'>('business');
  const [ruleColumn, setRuleColumn] = useState('');
  const [ruleOperator, setRuleOperator] = useState<BusinessRule['operator']>('gt');
  const [ruleMin, setRuleMin] = useState('');
  const [ruleMax, setRuleMax] = useState('');
  const [ruleDesc, setRuleDesc] = useState('');

  // Inline edit state for saved rules
  const [editingRuleId, setEditingRuleId] = useState<string | null>(null);
  const [editRuleName, setEditRuleName] = useState('');
  const [editRuleDesc, setEditRuleDesc] = useState('');

  const hasSavedAdvancedData = Boolean(
    activeProject &&
      (activeProject.business.objectives.length > 0 ||
        activeProject.business.questions.length > 0 ||
        activeProject.business.rules.length > 0 ||
        activeProject.business.productsServices.trim() ||
        activeProject.business.targetAudience.trim() ||
        activeProject.business.successCriteria.trim() ||
        activeProject.business.constraints.trim())
  );

  // Automatically reveal advanced/confirmed panel in guided mode if tables are loaded and there are pending rules/questions
  useEffect(() => {
    if (activeProject && activeProject.tables.length > 0 && hasSavedAdvancedData) {
      setGuidedAdvancedOpen(true);
    }
  }, [activeProject?.id, activeProject?.tables.length]);

  if (!activeProject) {
    return (
      <EmptyState
        icon={BriefcaseBusiness}
        title="No hay un proyecto activo"
        description="Crea o selecciona un proyecto en Inicio para definir el contexto empresarial y las reglas de negocio."
        actionLabel="Ir a Inicio"
        onAction={() => setActiveModule('home')}
      />
    );
  }

  const b = activeProject.business;
  const proposal = b.aiProposal;
  const isGuided = settings.mode === 'guided';
  const hasLoadedData = activeProject.tables.length > 0;
  const allColumns = Array.from(new Set(activeProject.tables.flatMap((t) => t.columns.map((c) => c.name))));

  const allColsMeta = activeProject.tables.flatMap((t) => t.columns);
  const schemaCounts = {
    numeric: allColsMeta.filter((c) => c.type === 'numeric_continuous' || c.type === 'numeric_discrete').length,
    binary: allColsMeta.filter((c) => c.type === 'binary').length,
    categorical: allColsMeta.filter((c) => c.type === 'categorical_nominal' || c.type === 'categorical_ordinal').length,
    temporal: allColsMeta.filter((c) => c.type === 'temporal').length,
  };

  const updateBusiness = (patch: Partial<typeof b>) => {
    updateActiveProject((prev) => ({
      ...prev,
      business: { ...prev.business, ...patch },
    }));
  };

  const updateProposal = (updater: (curr: BusinessAiProposal) => BusinessAiProposal | undefined) => {
    updateActiveProject((prev) => {
      if (!prev.business.aiProposal) return prev;
      const next = updater(prev.business.aiProposal);
      return {
        ...prev,
        business: {
          ...prev.business,
          aiProposal: next,
        },
      };
    });
  };

  const handleGenerateProposal = async () => {
    if (!b.description.trim() && !b.problemStatement.trim() && activeProject.tables.length === 0) {
      setAiError(
        'Escribe una breve descripción o problemática (o carga primero tu base de datos en el módulo 03) para que la IA proponga objetivos y preguntas contextualizadas.'
      );
      return;
    }
    setAiLoading(true);
    setAiError(null);
    setStatusMessage(null);
    try {
      const res = await fetchBusinessSuggestions(b, settings.mode, {
        focusSection: 'all',
        tables: activeProject.tables,
      });
      const built = buildProposalFromAi(res);
      updateBusiness({
        aiProposal: built,
        generalObjective: b.generalObjective?.trim() ? b.generalObjective : res.generalObjective?.trim() || undefined,
        analyticalHypotheses:
          b.analyticalHypotheses && b.analyticalHypotheses.length > 0
            ? b.analyticalHypotheses
            : Array.isArray(res.analyticalHypotheses)
              ? res.analyticalHypotheses.filter(Boolean)
              : undefined,
        objectivesStatus:
          b.objectives.length > 0 && b.objectivesStatus === 'confirmed'
            ? 'confirmed'
            : 'preliminary_suggested',
      });
      setStatusMessage(
        'Propuesta generada como borrador sin confirmar. Revisa, edita, regenera o acepta individualmente los elementos pertinentes.'
      );
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'Error generando la propuesta de análisis con Gemini.');
    } finally {
      setAiLoading(false);
    }
  };

  const handleRegenerateItem = async (
    key: string,
    focusSection: BusinessSuggestionFocus,
    excludeItems: string[],
    onApply: (res: BusinessSuggestionsResponse) => void
  ) => {
    setRegenKey(key);
    setAiError(null);
    try {
      const res = await fetchBusinessSuggestions(b, settings.mode, {
        focusSection,
        excludeItems: excludeItems.filter(Boolean),
        tables: activeProject.tables,
      });
      onApply(res);
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'No se pudo regenerar la sugerencia.');
    } finally {
      setRegenKey(null);
    }
  };

  const handleRevalidateQuestions = () => {
    const updated = evaluateQuestionsViability(b.questions, activeProject.tables);
    updateBusiness({ questions: updated });
    setStatusMessage(
      hasLoadedData
        ? `Viabilidad de ${updated.length} pregunta(s) y sus modelos asociados actualizada contra ${activeProject.tables.length} tabla(s).`
        : 'Las preguntas quedaron marcadas como pendientes hasta que cargues una base de datos.'
    );
  };

  const handleSuggestStatisticalRules = () => {
    if (!hasLoadedData) return;
    const candidates = suggestStatisticalRulesFromData(activeProject.tables, b.rules);
    if (candidates.length === 0) {
      setStatusMessage(
        'No se detectaron nuevas reglas estadísticas pendientes según los umbrales IQR, asimetría o nulidad actuales.'
      );
      return;
    }
    updateBusiness({ rules: [...b.rules, ...candidates] });
    if (isGuided) setGuidedAdvancedOpen(true);
    setStatusMessage(
      `Se sugirieron ${candidates.length} regla(s) estadística(s) basadas en la distribución real de tus datos. Permanecen SIN CONFIRMAR hasta que las valides.`
    );
  };

  const addQuestion = (qText: string, models: string[]) => {
    if (!qText.trim()) return;
    const normalized = Array.from(new Set(models.filter(Boolean)));
    const item: BusinessQuestion = {
      id: uid('q'),
      question: qText.trim(),
      suggestedModels: normalized.length > 0 ? normalized : undefined,
      suggestedModel: normalized.length > 0 ? normalized.join(' / ') : undefined,
      viability: 'pending',
    };
    const evaluated = evaluateQuestionsViability([item], activeProject.tables)[0];
    updateBusiness({ questions: [...b.questions, evaluated] });
  };

  const updateQuestionModels = (questionId: string, nextModels: string[], nextText?: string) => {
    const updated = b.questions.map((q) => {
      if (q.id !== questionId) return q;
      const cleaned = Array.from(new Set(nextModels.filter(Boolean)));
      return {
        ...q,
        question: nextText !== undefined ? nextText : q.question,
        suggestedModels: cleaned.length > 0 ? cleaned : undefined,
        suggestedModel: cleaned.length > 0 ? cleaned.join(' / ') : undefined,
      };
    });
    const evaluated = evaluateQuestionsViability(updated, activeProject.tables);
    updateBusiness({ questions: evaluated });
  };

  const addRule = (e: React.FormEvent) => {
    e.preventDefault();
    if (!ruleName.trim() || !ruleDesc.trim()) return;
    const rule: BusinessRule = {
      id: uid('rul'),
      name: ruleName.trim(),
      ruleCategory,
      column: ruleColumn || undefined,
      operator: ruleOperator,
      minValue: ruleMin !== '' ? Number(ruleMin) : undefined,
      maxValue: ruleMax !== '' ? Number(ruleMax) : undefined,
      description: ruleDesc.trim(),
      confirmed: true,
      source: 'user',
    };
    updateBusiness({ rules: [...b.rules, rule] });
    setRuleName('');
    setRuleDesc('');
    setRuleMin('');
    setRuleMax('');
  };

  const viableCount = b.questions.filter((q) => q.viability === 'viable').length;
  const confirmedRulesCount = b.rules.filter((r) => r.confirmed).length;
  const unconfirmedRulesCount = b.rules.filter((r) => !r.confirmed).length;

  const startEditDraft = (key: string, val: string, subVal = '', models: string[] = []) => {
    setEditingDraftKey(key);
    setDraftEditValue(val);
    setDraftEditSubValue(subVal);
    setDraftEditModels(models);
  };

  const renderProposalPanel = () => {
    if (!proposal) return null;

    type ScalarCard = {
      key: 'productsServices' | 'targetAudience' | 'successCriteria' | 'constraints';
      focus: BusinessSuggestionFocus;
      title: string;
      value?: string;
      currentConfirmed: string;
    };

    const rawScalarCards: ScalarCard[] = [
      {
        key: 'productsServices',
        focus: 'productsServices',
        title: 'Productos y servicios propuestos',
        value: proposal.productsServices,
        currentConfirmed: b.productsServices,
      },
      {
        key: 'targetAudience',
        focus: 'targetAudience',
        title: 'Público objetivo sugerido',
        value: proposal.targetAudience,
        currentConfirmed: b.targetAudience,
      },
      {
        key: 'successCriteria',
        focus: 'successCriteria',
        title: 'Criterios de éxito analítico',
        value: proposal.successCriteria,
        currentConfirmed: b.successCriteria,
      },
      {
        key: 'constraints',
        focus: 'constraints',
        title: 'Posibles restricciones operativas',
        value: proposal.constraints,
        currentConfirmed: b.constraints,
      },
    ];
    const scalarCards = rawScalarCards.filter((c) => Boolean(c.value && c.value.trim()));

    return (
      <div className="rounded-2xl border border-[#A6192E]/40 bg-white dark:bg-[#13151C] p-6 space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 border-b border-[#E4E4E7] dark:border-[#242733] pb-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wider text-[#A6192E] dark:text-[#E14D63]">
              <ShieldAlert className="w-3.5 h-3.5" />
              Borrador sugerido por Gemini IA · Sin confirmar
            </div>
            <h2 className="text-base font-semibold text-[#171717] dark:text-[#F4F4F6]">
              Propuesta preliminar de análisis ({b.sector === 'Otro' ? b.customSector || 'Otro' : b.sector})
            </h2>
            <p className="text-xs text-[#71717A] dark:text-[#A1A1AA] max-w-3xl leading-relaxed">
              Las inferencias generadas por la IA son hipótesis iniciales y no representan hechos ni reglas confirmadas de tu organización. Acepta, edita, elimina o regenera cada elemento individualmente antes de incorporarlo al proyecto.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <PrimaryButton variant="secondary" onClick={handleGenerateProposal} loading={aiLoading} className="text-xs">
              <RefreshCw className="w-3.5 h-3.5" />
              Regenerar todo
            </PrimaryButton>
            <button
              type="button"
              onClick={() => updateBusiness({ aiProposal: undefined })}
              className="px-2.5 py-2 text-xs font-medium text-[#71717A] hover:text-[#171717] dark:hover:text-[#F4F4F6]"
            >
              Descartar borrador
            </button>
          </div>
        </div>

        {/* Scalar context suggestions */}
        {scalarCards.length > 0 && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {scalarCards.map((card) => {
              const isEditing = editingDraftKey === card.key;
              const isRegenerating = regenKey === card.key;
              return (
                <div
                  key={card.key}
                  className="p-4 rounded-xl border border-[#E4E4E7] dark:border-[#242733] bg-[#FAF9F7] dark:bg-[#0D0F14] flex flex-col justify-between gap-3"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2 mb-1.5">
                      <span className="text-xs font-semibold text-[#171717] dark:text-[#F4F4F6]">{card.title}</span>
                      <span className="text-[11px] font-medium text-amber-700 dark:text-amber-400">
                        Sin confirmar
                      </span>
                    </div>
                    {isEditing ? (
                      <textarea
                        rows={2}
                        value={draftEditValue}
                        onChange={(e) => setDraftEditValue(e.target.value)}
                        className={INPUT_CLS}
                      />
                    ) : (
                      <p className="text-xs leading-relaxed text-[#52525B] dark:text-[#D4D4D8]">{card.value}</p>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#E4E4E7]/70 dark:border-[#242733]">
                    {isEditing ? (
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            updateProposal((curr) => ({ ...curr, [card.key]: draftEditValue.trim() }));
                            setEditingDraftKey(null);
                          }}
                          className="text-xs font-medium text-emerald-700 dark:text-emerald-400 hover:underline"
                        >
                          Guardar edición
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingDraftKey(null)}
                          className="text-xs text-[#71717A] hover:underline"
                        >
                          Cancelar
                        </button>
                      </div>
                    ) : (
                      <div className="flex flex-wrap items-center gap-3">
                        <button
                          type="button"
                          onClick={() => {
                            const val = card.value || '';
                            updateActiveProject((prev) => ({
                              ...prev,
                              business: {
                                ...prev.business,
                                [card.key]: val,
                                aiProposal: prev.business.aiProposal
                                  ? { ...prev.business.aiProposal, [card.key]: undefined }
                                  : undefined,
                              },
                            }));
                            if (isGuided) setGuidedAdvancedOpen(true);
                          }}
                          className="inline-flex items-center gap-1 text-xs font-semibold text-[#A6192E] dark:text-[#E14D63] hover:underline"
                        >
                          <Check className="w-3.5 h-3.5" /> Aceptar
                        </button>
                        <button
                          type="button"
                          onClick={() => startEditDraft(card.key, card.value || '')}
                          className="inline-flex items-center gap-1 text-xs text-[#52525B] dark:text-[#A1A1AA] hover:text-[#171717] dark:hover:text-[#F4F4F6]"
                        >
                          <Edit3 className="w-3 h-3" /> Editar
                        </button>
                        <button
                          type="button"
                          disabled={isRegenerating}
                          onClick={() =>
                            handleRegenerateItem(
                              card.key,
                              card.focus,
                              [card.value || '', card.currentConfirmed],
                              (res) => {
                                const mapVal =
                                  card.key === 'productsServices'
                                    ? res.suggestedProductsServices
                                    : card.key === 'targetAudience'
                                      ? res.suggestedTargetAudience
                                      : card.key === 'successCriteria'
                                        ? res.suggestedSuccessCriteria
                                        : res.suggestedConstraints;
                                if (mapVal?.trim()) {
                                  updateProposal((curr) => ({ ...curr, [card.key]: mapVal.trim() }));
                                }
                              }
                            )
                          }
                          className="inline-flex items-center gap-1 text-xs text-[#52525B] dark:text-[#A1A1AA] hover:text-[#171717] dark:hover:text-[#F4F4F6] disabled:opacity-50"
                        >
                          <RefreshCw className={`w-3 h-3 ${isRegenerating ? 'animate-spin' : ''}`} /> Regenerar
                        </button>
                      </div>
                    )}
                    <button
                      type="button"
                      onClick={() => updateProposal((curr) => ({ ...curr, [card.key]: undefined }))}
                      className="inline-flex items-center gap-1 text-xs text-[#71717A] hover:text-red-600"
                    >
                      <Trash2 className="w-3.5 h-3.5" /> Eliminar
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Objectives */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <div className="text-xs font-semibold text-[#52525B] dark:text-[#A1A1AA]">
                Objetivos analíticos sugeridos ({proposal.analyticalObjectives.length})
              </div>
            </div>
            {proposal.analyticalObjectives.length === 0 ? (
              <div className="p-3 rounded-xl border border-dashed border-[#E4E4E7] dark:border-[#242733] text-xs text-[#71717A]">
                Todos los objetivos sugeridos fueron revisados.
              </div>
            ) : (
              <div className="space-y-2.5">
                {proposal.analyticalObjectives.map((obj) => {
                  const isEditing = editingDraftKey === obj.id;
                  const isRegen = regenKey === obj.id;
                  return (
                    <div
                      key={obj.id}
                      className="p-3.5 rounded-xl border border-[#E4E4E7] dark:border-[#242733] bg-[#FAF9F7] dark:bg-[#0D0F14] space-y-2.5"
                    >
                      {isEditing ? (
                        <textarea
                          rows={2}
                          value={draftEditValue}
                          onChange={(e) => setDraftEditValue(e.target.value)}
                          className={INPUT_CLS}
                        />
                      ) : (
                        <div className="text-xs leading-relaxed text-[#171717] dark:text-[#F4F4F6]">{obj.text}</div>
                      )}
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        {isEditing ? (
                          <div className="flex items-center gap-3">
                            <button
                              type="button"
                              onClick={() => {
                                updateProposal((curr) => ({
                                  ...curr,
                                  analyticalObjectives: curr.analyticalObjectives.map((o) =>
                                    o.id === obj.id ? { ...o, text: draftEditValue.trim() } : o
                                  ),
                                }));
                                setEditingDraftKey(null);
                              }}
                              className="font-medium text-emerald-700 dark:text-emerald-400 hover:underline"
                            >
                              Guardar
                            </button>
                            <button type="button" onClick={() => setEditingDraftKey(null)} className="text-[#71717A]">
                              Cancelar
                            </button>
                          </div>
                        ) : (
                          <div className="flex flex-wrap items-center gap-3">
                            <button
                              type="button"
                              onClick={() => {
                                updateActiveProject((prev) => ({
                                  ...prev,
                                  business: {
                                    ...prev.business,
                                    objectives: prev.business.objectives.includes(obj.text)
                                      ? prev.business.objectives
                                      : [...prev.business.objectives, obj.text],
                                    aiProposal: prev.business.aiProposal
                                      ? {
                                          ...prev.business.aiProposal,
                                          analyticalObjectives: prev.business.aiProposal.analyticalObjectives.filter(
                                            (o) => o.id !== obj.id
                                          ),
                                        }
                                      : undefined,
                                  },
                                }));
                                if (isGuided) setGuidedAdvancedOpen(true);
                              }}
                              className="inline-flex items-center gap-1 font-semibold text-[#A6192E] dark:text-[#E14D63] hover:underline"
                            >
                              <Check className="w-3.5 h-3.5" /> Aceptar
                            </button>
                            <button
                              type="button"
                              onClick={() => startEditDraft(obj.id, obj.text)}
                              className="inline-flex items-center gap-1 text-[#52525B] dark:text-[#A1A1AA] hover:text-[#171717] dark:hover:text-[#F4F4F6]"
                            >
                              <Edit3 className="w-3 h-3" /> Editar
                            </button>
                            <button
                              type="button"
                              disabled={isRegen}
                              onClick={() =>
                                handleRegenerateItem(
                                  obj.id,
                                  'objective',
                                  [...b.objectives, ...proposal.analyticalObjectives.map((o) => o.text)],
                                  (res) => {
                                    const replacement = res.analyticalObjectives?.[0]?.trim();
                                    if (replacement) {
                                      updateProposal((curr) => ({
                                        ...curr,
                                        analyticalObjectives: curr.analyticalObjectives.map((o) =>
                                          o.id === obj.id ? { ...o, text: replacement } : o
                                        ),
                                      }));
                                    }
                                  }
                                )
                              }
                              className="inline-flex items-center gap-1 text-[#52525B] dark:text-[#A1A1AA] hover:text-[#171717] dark:hover:text-[#F4F4F6] disabled:opacity-50"
                            >
                              <RefreshCw className={`w-3 h-3 ${isRegen ? 'animate-spin' : ''}`} /> Regenerar
                            </button>
                          </div>
                        )}
                        <button
                          type="button"
                          onClick={() =>
                            updateProposal((curr) => ({
                              ...curr,
                              analyticalObjectives: curr.analyticalObjectives.filter((o) => o.id !== obj.id),
                            }))
                          }
                          className="text-[#71717A] hover:text-red-600 inline-flex items-center gap-1"
                        >
                          <Trash2 className="w-3.5 h-3.5" /> Eliminar
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Suggested Rules */}
            <div className="pt-3 text-xs font-semibold text-[#52525B] dark:text-[#A1A1AA]">
              Posibles reglas empresariales y estadísticas ({proposal.suggestedRules.length})
            </div>
            {proposal.suggestedRules.length === 0 ? (
              <div className="p-3 rounded-xl border border-dashed border-[#E4E4E7] dark:border-[#242733] text-xs text-[#71717A]">
                No quedan reglas sugeridas en borrador.
              </div>
            ) : (
              <div className="space-y-2.5">
                {proposal.suggestedRules.map((sr) => {
                  const isEditing = editingDraftKey === sr.id;
                  const isRegen = regenKey === sr.id;
                  return (
                    <div
                      key={sr.id}
                      className="p-3.5 rounded-xl border border-[#E4E4E7] dark:border-[#242733] bg-[#FAF9F7] dark:bg-[#0D0F14] space-y-2.5"
                    >
                      {isEditing ? (
                        <div className="space-y-2">
                          <input
                            type="text"
                            value={draftEditValue}
                            onChange={(e) => setDraftEditValue(e.target.value)}
                            className={INPUT_CLS}
                            placeholder="Nombre de la regla"
                          />
                          <textarea
                            rows={2}
                            value={draftEditSubValue}
                            onChange={(e) => setDraftEditSubValue(e.target.value)}
                            className={INPUT_CLS}
                            placeholder="Descripción de la regla"
                          />
                        </div>
                      ) : (
                        <div>
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-semibold text-[#171717] dark:text-[#F4F4F6]">{sr.name}</span>
                            <span className="text-[11px] text-[#71717A]">
                              {sr.ruleType === 'statistical' ? 'Regla estadística' : 'Regla empresarial'}
                            </span>
                          </div>
                          <p className="text-[11px] text-[#52525B] dark:text-[#A1A1AA] mt-1 leading-relaxed">
                            {sr.description}
                          </p>
                        </div>
                      )}

                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        {isEditing ? (
                          <div className="flex items-center gap-3">
                            <button
                              type="button"
                              onClick={() => {
                                updateProposal((curr) => ({
                                  ...curr,
                                  suggestedRules: curr.suggestedRules.map((r) =>
                                    r.id === sr.id
                                      ? {
                                          ...r,
                                          name: draftEditValue.trim() || r.name,
                                          description: draftEditSubValue.trim() || r.description,
                                        }
                                      : r
                                  ),
                                }));
                                setEditingDraftKey(null);
                              }}
                              className="font-medium text-emerald-700 dark:text-emerald-400 hover:underline"
                            >
                              Guardar
                            </button>
                            <button type="button" onClick={() => setEditingDraftKey(null)} className="text-[#71717A]">
                              Cancelar
                            </button>
                          </div>
                        ) : (
                          <div className="flex flex-wrap items-center gap-3">
                            <button
                              type="button"
                              onClick={() => {
                                const newRule: BusinessRule = {
                                  id: uid('rul'),
                                  name: sr.name,
                                  ruleCategory: sr.ruleType === 'statistical' ? 'statistical' : 'business',
                                  column: sr.column,
                                  operator: safeOperator(sr.operator),
                                  description: sr.description,
                                  confirmed: false,
                                  source: 'ai_suggested',
                                };
                                updateActiveProject((prev) => ({
                                  ...prev,
                                  business: {
                                    ...prev.business,
                                    rules: [...prev.business.rules, newRule],
                                    aiProposal: prev.business.aiProposal
                                      ? {
                                          ...prev.business.aiProposal,
                                          suggestedRules: prev.business.aiProposal.suggestedRules.filter(
                                            (r) => r.id !== sr.id
                                          ),
                                        }
                                      : undefined,
                                  },
                                }));
                                if (isGuided) setGuidedAdvancedOpen(true);
                              }}
                              className="inline-flex items-center gap-1 font-semibold text-[#A6192E] dark:text-[#E14D63] hover:underline"
                            >
                              <Check className="w-3.5 h-3.5" /> Aceptar (sin confirmar)
                            </button>
                            <button
                              type="button"
                              onClick={() => startEditDraft(sr.id, sr.name, sr.description)}
                              className="inline-flex items-center gap-1 text-[#52525B] dark:text-[#A1A1AA] hover:text-[#171717] dark:hover:text-[#F4F4F6]"
                            >
                              <Edit3 className="w-3 h-3" /> Editar
                            </button>
                            <button
                              type="button"
                              disabled={isRegen}
                              onClick={() =>
                                handleRegenerateItem(
                                  sr.id,
                                  'rule',
                                  [...b.rules.map((r) => r.name), ...proposal.suggestedRules.map((r) => r.name)],
                                  (res) => {
                                    const nextR = res.suggestedRules?.[0];
                                    if (nextR?.name && nextR?.description) {
                                      updateProposal((curr) => ({
                                        ...curr,
                                        suggestedRules: curr.suggestedRules.map((r) =>
                                          r.id === sr.id
                                            ? {
                                                ...r,
                                                name: nextR.name.trim(),
                                                ruleType: nextR.ruleType === 'statistical' ? 'statistical' : 'business',
                                                description: nextR.description.trim(),
                                                column: nextR.column?.trim() || undefined,
                                                operator: safeOperator(nextR.operator),
                                              }
                                            : r
                                        ),
                                      }));
                                    }
                                  }
                                )
                              }
                              className="inline-flex items-center gap-1 text-[#52525B] dark:text-[#A1A1AA] hover:text-[#171717] dark:hover:text-[#F4F4F6] disabled:opacity-50"
                            >
                              <RefreshCw className={`w-3 h-3 ${isRegen ? 'animate-spin' : ''}`} /> Regenerar
                            </button>
                          </div>
                        )}
                        <button
                          type="button"
                          onClick={() =>
                            updateProposal((curr) => ({
                              ...curr,
                              suggestedRules: curr.suggestedRules.filter((r) => r.id !== sr.id),
                            }))
                          }
                          className="text-[#71717A] hover:text-red-600 inline-flex items-center gap-1"
                        >
                          <Trash2 className="w-3.5 h-3.5" /> Eliminar
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Business Questions + Multi-Model Selection */}
          <div className="space-y-3">
            <div className="text-xs font-semibold text-[#52525B] dark:text-[#A1A1AA]">
              Preguntas de negocio y modelos recomendados ({proposal.businessQuestions.length})
            </div>
            {proposal.businessQuestions.length === 0 ? (
              <div className="p-3 rounded-xl border border-dashed border-[#E4E4E7] dark:border-[#242733] text-xs text-[#71717A]">
                Todas las preguntas sugeridas fueron revisadas.
              </div>
            ) : (
              <div className="space-y-3">
                {proposal.businessQuestions.map((bq) => {
                  const isEditing = editingDraftKey === bq.id;
                  const isRegen = regenKey === bq.id;
                  return (
                    <div
                      key={bq.id}
                      className="p-3.5 rounded-xl border border-[#E4E4E7] dark:border-[#242733] bg-[#FAF9F7] dark:bg-[#0D0F14] space-y-2.5"
                    >
                      {isEditing ? (
                        <div className="space-y-2.5">
                          <textarea
                            rows={2}
                            value={draftEditValue}
                            onChange={(e) => setDraftEditValue(e.target.value)}
                            className={INPUT_CLS}
                          />
                          <div>
                            <div className="text-[11px] font-medium text-[#71717A] mb-1">
                              Modelos asociados (puedes seleccionar uno o varios):
                            </div>
                            <ModelMultiSelector selected={draftEditModels} onChange={setDraftEditModels} compact />
                          </div>
                        </div>
                      ) : (
                        <div>
                          <div className="text-xs font-semibold text-[#171717] dark:text-[#F4F4F6] leading-snug">
                            {bq.question}
                          </div>
                          <div className="mt-1.5 flex flex-wrap gap-1.5">
                            {bq.suggestedModels.map((m) => (
                              <span
                                key={m}
                                className="px-2 py-0.5 text-[11px] font-medium rounded-md border border-[#E4E4E7] dark:border-[#2C303F] bg-white dark:bg-[#13151C] text-[#52525B] dark:text-[#D4D4D8]"
                              >
                                {m}
                              </span>
                            ))}
                          </div>
                          <p className="text-[11px] text-[#71717A] dark:text-[#A1A1AA] mt-1.5 leading-relaxed">
                            {bq.rationale}
                          </p>
                        </div>
                      )}

                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs pt-1 border-t border-[#E4E4E7]/70 dark:border-[#242733]">
                        {isEditing ? (
                          <div className="flex items-center gap-3">
                            <button
                              type="button"
                              onClick={() => {
                                updateProposal((curr) => ({
                                  ...curr,
                                  businessQuestions: curr.businessQuestions.map((q) =>
                                    q.id === bq.id
                                      ? {
                                          ...q,
                                          question: draftEditValue.trim() || q.question,
                                          suggestedModels:
                                            draftEditModels.length > 0 ? draftEditModels : q.suggestedModels,
                                        }
                                      : q
                                  ),
                                }));
                                setEditingDraftKey(null);
                              }}
                              className="font-medium text-emerald-700 dark:text-emerald-400 hover:underline"
                            >
                              Guardar
                            </button>
                            <button type="button" onClick={() => setEditingDraftKey(null)} className="text-[#71717A]">
                              Cancelar
                            </button>
                          </div>
                        ) : (
                          <div className="flex flex-wrap items-center gap-3">
                            <button
                              type="button"
                              onClick={() => {
                                const newQ: BusinessQuestion = {
                                  id: uid('q'),
                                  question: bq.question,
                                  suggestedModels: bq.suggestedModels,
                                  suggestedModel: bq.suggestedModels.join(' / '),
                                  viability: 'pending',
                                };
                                const evaluated = evaluateQuestionsViability([newQ], activeProject.tables)[0];
                                updateActiveProject((prev) => ({
                                  ...prev,
                                  business: {
                                    ...prev.business,
                                    questions: [...prev.business.questions, evaluated],
                                    aiProposal: prev.business.aiProposal
                                      ? {
                                          ...prev.business.aiProposal,
                                          businessQuestions: prev.business.aiProposal.businessQuestions.filter(
                                            (q) => q.id !== bq.id
                                          ),
                                        }
                                      : undefined,
                                  },
                                }));
                                if (isGuided) setGuidedAdvancedOpen(true);
                              }}
                              className="inline-flex items-center gap-1 font-semibold text-[#A6192E] dark:text-[#E14D63] hover:underline"
                            >
                              <Check className="w-3.5 h-3.5" /> Aceptar
                            </button>
                            <button
                              type="button"
                              onClick={() => startEditDraft(bq.id, bq.question, '', bq.suggestedModels)}
                              className="inline-flex items-center gap-1 text-[#52525B] dark:text-[#A1A1AA] hover:text-[#171717] dark:hover:text-[#F4F4F6]"
                            >
                              <Edit3 className="w-3 h-3" /> Editar
                            </button>
                            <button
                              type="button"
                              disabled={isRegen}
                              onClick={() =>
                                handleRegenerateItem(
                                  bq.id,
                                  'question',
                                  [
                                    ...b.questions.map((q) => q.question),
                                    ...proposal.businessQuestions.map((q) => q.question),
                                  ],
                                  (res) => {
                                    const nextQ = res.businessQuestions?.[0];
                                    if (nextQ?.question?.trim()) {
                                      const normalized = normalizeQuestionModels({
                                        suggestedModels: nextQ.suggestedModels,
                                        suggestedModel: nextQ.suggestedModel,
                                      });
                                      updateProposal((curr) => ({
                                        ...curr,
                                        businessQuestions: curr.businessQuestions.map((q) =>
                                          q.id === bq.id
                                            ? {
                                                ...q,
                                                question: nextQ.question.trim(),
                                                suggestedModels:
                                                  normalized.length > 0 ? normalized : ['K-Means Clustering'],
                                                rationale:
                                                  nextQ.rationale?.trim() ||
                                                  'Alternativa sugerida por IA sujeta a validación.',
                                              }
                                            : q
                                        ),
                                      }));
                                    }
                                  }
                                )
                              }
                              className="inline-flex items-center gap-1 text-[#52525B] dark:text-[#A1A1AA] hover:text-[#171717] dark:hover:text-[#F4F4F6] disabled:opacity-50"
                            >
                              <RefreshCw className={`w-3 h-3 ${isRegen ? 'animate-spin' : ''}`} /> Regenerar
                            </button>
                          </div>
                        )}
                        <button
                          type="button"
                          onClick={() =>
                            updateProposal((curr) => ({
                              ...curr,
                              businessQuestions: curr.businessQuestions.filter((q) => q.id !== bq.id),
                            }))
                          }
                          className="text-[#71717A] hover:text-red-600 inline-flex items-center gap-1"
                        >
                          <Trash2 className="w-3.5 h-3.5" /> Eliminar
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    );
  };

  const renderPostDataValidationPanel = () => {
    if (!hasLoadedData) return null;
    const activeTable = activeProject.tables[0];
    const prelim = derivePreliminaryBusinessContext(b, activeTable);

    return (
      <div className="rounded-2xl border border-[#E4E4E7] dark:border-[#242733] bg-white dark:bg-[#13151C] p-6 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
              <Database className="w-3.5 h-3.5" />
              Validación posterior a la carga de datos · Unidad: {activeTable.unitOfAnalysis || 'Registro'}
            </div>
            <h2 className="text-base font-semibold text-[#171717] dark:text-[#F4F4F6]">
              Verificación de preguntas, objetivos y variables disponibles ({activeProject.tables.length} base activa)
            </h2>
            <p className="text-xs text-[#71717A] dark:text-[#A1A1AA]">
              Variables disponibles: {schemaCounts.numeric} numéricas · {schemaCounts.binary} binarias ·{' '}
              {schemaCounts.categorical} categóricas · {schemaCounts.temporal} temporales.
              {prelim.candidateTargets.length > 0 && (
                <> · Posibles objetivos: <span className="font-mono text-[#171717] dark:text-[#F4F4F6]">{prelim.candidateTargets.join(', ')}</span>.</>
              )}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <PrimaryButton variant="secondary" onClick={handleRevalidateQuestions} className="text-xs">
              <RefreshCw className="w-3.5 h-3.5" />
              Validar preguntas y modelos
            </PrimaryButton>
            <PrimaryButton variant="secondary" onClick={handleSuggestStatisticalRules} className="text-xs">
              <Sparkles className="w-3.5 h-3.5" />
              Sugerir reglas estadísticas
            </PrimaryButton>
            <button
              type="button"
              onClick={() => setActiveModule('eda')}
              className="inline-flex items-center gap-1 px-3 py-2 text-xs font-medium text-[#A6192E] dark:text-[#E14D63] hover:underline"
            >
              Volver a EDA <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Preliminary vs User-Confirmed Objectives & Analytical Hypotheses Banner */}
        <div className="rounded-xl border border-[#E4E4E7] dark:border-[#242733] bg-[#FAF9F7] dark:bg-[#0D0F14] p-4 space-y-2.5 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="font-semibold text-[#171717] dark:text-[#F4F4F6]">Objetivo general e hipótesis analíticas</span>
              <span
                className={`px-2 py-0.5 rounded-md text-[10px] font-semibold ${
                  prelim.isConfirmedByUser && b.objectives.length > 0
                    ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400'
                    : 'bg-amber-500/10 text-amber-700 dark:text-amber-400'
                }`}
              >
                {prelim.isConfirmedByUser && b.objectives.length > 0
                  ? 'Confirmado por el usuario'
                  : 'Sugerido preliminarmente (por confirmar)'}
              </span>
            </div>
            {(!prelim.isConfirmedByUser || b.objectives.length === 0) && (
              <button
                type="button"
                onClick={() => {
                  updateBusiness({
                    generalObjective: prelim.generalObjective,
                    objectives: b.objectives.length > 0 ? b.objectives : prelim.specificObjectives,
                    analyticalHypotheses:
                      b.analyticalHypotheses && b.analyticalHypotheses.length > 0
                        ? b.analyticalHypotheses
                        : prelim.analyticalHypotheses,
                    candidateTargetVariables: prelim.candidateTargets,
                    objectivesStatus: 'confirmed',
                  });
                  if (isGuided) setGuidedAdvancedOpen(true);
                  setStatusMessage('Objetivo general, específicos e hipótesis confirmados para el proyecto.');
                }}
                className="inline-flex items-center gap-1 text-xs font-semibold text-[#A6192E] dark:text-[#E14D63] hover:underline"
              >
                <Check className="w-3.5 h-3.5" /> Adoptar y confirmar objetivos preliminares
              </button>
            )}
          </div>
          <p className="text-[#52525B] dark:text-[#D4D4D8] leading-relaxed">
            <strong>Objetivo general:</strong> {prelim.generalObjective}
          </p>
          {prelim.analyticalHypotheses.length > 0 && (
            <div className="text-[11px] text-[#71717A] dark:text-[#A1A1AA]">
              <strong>Hipótesis inicial:</strong> {prelim.analyticalHypotheses[0]}
            </div>
          )}
        </div>

        {unconfirmedRulesCount > 0 && (
          <StatusNotice
            variant="warning"
            message={`Tienes ${unconfirmedRulesCount} regla(s) pendiente(s) de confirmación. Ninguna regla sugerida por los datos o por IA se aplica como definitiva hasta que la confirmes manualmente abajo.`}
          />
        )}
      </div>
    );
  };

  const renderQuestionsCard = () => (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h3 className="text-sm font-semibold text-[#171717] dark:text-[#F4F4F6]">
            Preguntas de negocio y asociación multi-modelo
          </h3>
          <p className="text-xs text-[#71717A] dark:text-[#A1A1AA]">
            Asocia uno o varios modelos analíticos a cada pregunta y valida su viabilidad con tus columnas.
          </p>
        </div>
        <span className="text-xs font-mono tabular-nums text-[#71717A]">{b.questions.length}</span>
      </div>

      <div className="p-3.5 rounded-xl border border-[#E4E4E7] dark:border-[#242733] bg-[#FAF9F7] dark:bg-[#0D0F14] space-y-2.5">
        <input
          type="text"
          value={newQuestion}
          onChange={(e) => setNewQuestion(e.target.value)}
          placeholder="Ej. ¿Qué clientes presentan mayor riesgo de inactividad?"
          className={INPUT_CLS}
        />
        <div>
          <div className="text-[11px] font-medium text-[#71717A] dark:text-[#A1A1AA] mb-1.5">
            Modelos asociados ({newQuestionModels.length} seleccionado(s)):
          </div>
          <ModelMultiSelector selected={newQuestionModels} onChange={setNewQuestionModels} compact />
        </div>
        <div className="flex justify-end">
          <PrimaryButton
            variant="secondary"
            onClick={() => {
              addQuestion(newQuestion, newQuestionModels);
              setNewQuestion('');
            }}
            className="text-xs"
          >
            <Plus className="w-3.5 h-3.5" />
            Agregar pregunta
          </PrimaryButton>
        </div>
      </div>

      <div className="space-y-2.5 max-h-96 overflow-y-auto pr-1">
        {b.questions.map((q) => {
          const vInfo = VIABILITY_LABEL[q.viability] || VIABILITY_LABEL.pending;
          const qModels = normalizeQuestionModels(q);
          const isEditing = editingQuestionId === q.id;

          return (
            <div
              key={q.id}
              className="p-3.5 rounded-xl border border-[#E4E4E7] dark:border-[#242733] bg-[#FAF9F7] dark:bg-[#0D0F14] space-y-2"
            >
              {isEditing ? (
                <div className="space-y-2.5">
                  <input
                    type="text"
                    value={editQuestionText}
                    onChange={(e) => setEditQuestionText(e.target.value)}
                    className={INPUT_CLS}
                  />
                  <ModelMultiSelector selected={editQuestionModels} onChange={setEditQuestionModels} compact />
                  <div className="flex items-center gap-3 text-xs">
                    <button
                      type="button"
                      onClick={() => {
                        updateQuestionModels(q.id, editQuestionModels, editQuestionText.trim() || q.question);
                        setEditingQuestionId(null);
                      }}
                      className="font-semibold text-emerald-700 dark:text-emerald-400 hover:underline"
                    >
                      Guardar cambios
                    </button>
                    <button type="button" onClick={() => setEditingQuestionId(null)} className="text-[#71717A]">
                      Cancelar
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  <div className="flex items-start justify-between gap-2">
                    <div className="font-medium text-xs text-[#171717] dark:text-[#F4F4F6] leading-snug">
                      {q.question}
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingQuestionId(q.id);
                          setEditQuestionText(q.question);
                          setEditQuestionModels(qModels);
                        }}
                        className="text-[#71717A] hover:text-[#171717] dark:hover:text-[#F4F4F6] p-0.5"
                        title="Editar pregunta y modelos"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          updateBusiness({ questions: b.questions.filter((item) => item.id !== q.id) })
                        }
                        className="text-[#71717A] hover:text-red-600 p-0.5"
                        title="Eliminar pregunta"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                    {qModels.length > 0 ? (
                      qModels.map((m) => {
                        const perModel = q.modelViability?.find((mv) => mv.model === m);
                        const mvStyle = perModel ? VIABILITY_LABEL[perModel.status] : null;
                        return (
                          <span
                            key={m}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-[#E4E4E7] dark:border-[#2C303F] bg-white dark:bg-[#13151C] text-[#52525B] dark:text-[#D4D4D8]"
                          >
                            <span>{m}</span>
                            {hasLoadedData && mvStyle && (
                              <span className={`font-semibold ${mvStyle.cls}`}>· {mvStyle.label}</span>
                            )}
                          </span>
                        );
                      })
                    ) : (
                      <span className="text-[#71717A]">Sin modelos asignados</span>
                    )}
                    <span className={`ml-1 font-semibold ${vInfo.cls}`}>({vInfo.label})</span>
                  </div>

                  {q.viabilityReason && (
                    <div className="text-[11px] text-[#71717A] dark:text-[#A1A1AA] leading-relaxed">
                      {q.viabilityReason}
                    </div>
                  )}
                </>
              )}
            </div>
          );
        })}
        {b.questions.length === 0 && (
          <div className="text-xs text-[#71717A] py-3">
            Registra las preguntas que los modelos analíticos deberán responder o acéptalas desde una propuesta IA.
          </div>
        )}
      </div>
    </div>
  );

  const renderRulesManager = () => (
    <div className="rounded-2xl border border-[#E4E4E7] dark:border-[#242733] bg-white dark:bg-[#13151C] p-6 space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#E4E4E7] dark:border-[#242733] pb-3">
        <div>
          <h2 className="text-base font-semibold text-[#171717] dark:text-[#F4F4F6]">
            Gestor de reglas empresariales y estadísticas
          </h2>
          <p className="text-xs text-[#71717A] dark:text-[#A1A1AA] mt-0.5">
            Las reglas sugeridas por IA o perfilado de datos quedan sin confirmar hasta tu validación explícita.
          </p>
        </div>
        {hasLoadedData && (
          <PrimaryButton variant="secondary" onClick={handleSuggestStatisticalRules} className="text-xs shrink-0">
            <Sparkles className="w-3.5 h-3.5" />
            Detectar reglas desde datos
          </PrimaryButton>
        )}
      </div>

      <form
        onSubmit={addRule}
        className="grid grid-cols-1 md:grid-cols-6 gap-3 items-end p-4 rounded-xl bg-[#FAF9F7] dark:bg-[#0D0F14] border border-[#E4E4E7] dark:border-[#242733]"
      >
        <div className="md:col-span-2">
          <label className="block text-xs font-medium text-[#52525B] dark:text-[#A1A1AA] mb-1">
            Nombre de la regla *
          </label>
          <input
            type="text"
            required
            value={ruleName}
            onChange={(e) => setRuleName(e.target.value)}
            placeholder="Ej. Monto transaccional positivo"
            className="w-full px-3 py-2 text-xs rounded-lg border border-[#E4E4E7] dark:border-[#2C303F] bg-white dark:bg-[#13151C]"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-[#52525B] dark:text-[#A1A1AA] mb-1">Categoría</label>
          <select
            value={ruleCategory}
            onChange={(e) => setRuleCategory(e.target.value as 'business' | 'statistical')}
            className="w-full px-3 py-2 text-xs rounded-lg border border-[#E4E4E7] dark:border-[#2C303F] bg-white dark:bg-[#13151C]"
          >
            <option value="business">Regla empresarial</option>
            <option value="statistical">Regla estadística</option>
          </select>
        </div>
        <div>
          <label className="block text-xs font-medium text-[#52525B] dark:text-[#A1A1AA] mb-1">
            Variable (opcional)
          </label>
          <select
            value={ruleColumn}
            onChange={(e) => setRuleColumn(e.target.value)}
            className="w-full px-3 py-2 text-xs rounded-lg border border-[#E4E4E7] dark:border-[#2C303F] bg-white dark:bg-[#13151C]"
          >
            <option value="">General / Sin columna</option>
            {allColumns.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="block text-xs font-medium text-[#52525B] dark:text-[#A1A1AA] mb-1">Operador</label>
          <select
            value={ruleOperator}
            onChange={(e) => setRuleOperator(e.target.value as BusinessRule['operator'])}
            className="w-full px-3 py-2 text-xs rounded-lg border border-[#E4E4E7] dark:border-[#2C303F] bg-white dark:bg-[#13151C]"
          >
            <option value="gt">&gt; Mayor que</option>
            <option value="gte">&gt;= Mayor o igual</option>
            <option value="lt">&lt; Menor que</option>
            <option value="lte">&lt;= Menor o igual</option>
            <option value="between">Rango [Min, Max]</option>
            <option value="not_null">No nulo</option>
            <option value="custom">Criterio operativo</option>
          </select>
        </div>
        <div className="flex gap-1.5">
          {ruleOperator !== 'custom' && ruleOperator !== 'not_null' && (
            <input
              type="number"
              value={ruleMin}
              onChange={(e) => setRuleMin(e.target.value)}
              placeholder="Mín"
              className="w-full px-2.5 py-2 text-xs rounded-lg border border-[#E4E4E7] dark:border-[#2C303F] bg-white dark:bg-[#13151C] font-mono tabular-nums"
            />
          )}
          {ruleOperator === 'between' && (
            <input
              type="number"
              value={ruleMax}
              onChange={(e) => setRuleMax(e.target.value)}
              placeholder="Máx"
              className="w-full px-2.5 py-2 text-xs rounded-lg border border-[#E4E4E7] dark:border-[#2C303F] bg-white dark:bg-[#13151C] font-mono tabular-nums"
            />
          )}
        </div>
        <div className="md:col-span-5">
          <input
            type="text"
            required
            value={ruleDesc}
            onChange={(e) => setRuleDesc(e.target.value)}
            placeholder="Descripción y criterio de validación (ej. Un inventario no puede ser negativo; cliente inactivo tras 90 días sin compra)..."
            className="w-full px-3 py-2 text-xs rounded-lg border border-[#E4E4E7] dark:border-[#2C303F] bg-white dark:bg-[#13151C]"
          />
        </div>
        <PrimaryButton type="submit" variant="secondary" className="text-xs">
          <Plus className="w-3.5 h-3.5" />
          Agregar regla
        </PrimaryButton>
      </form>

      <div className="overflow-x-auto">
        <table className="w-full text-sm text-left">
          <thead>
            <tr className="border-b border-[#E4E4E7] dark:border-[#242733] text-[11px] font-medium text-[#71717A] dark:text-[#A1A1AA]">
              <th className="py-2.5 pr-3">Regla</th>
              <th className="py-2.5 px-3">Tipo / Origen</th>
              <th className="py-2.5 px-3">Variable / Criterio</th>
              <th className="py-2.5 px-3">Estado</th>
              <th className="py-2.5 pl-3 text-right">Acciones</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#E4E4E7] dark:divide-[#242733]">
            {b.rules.map((r) => {
              const isEditing = editingRuleId === r.id;
              const originLabel =
                r.source === 'data_profiled'
                  ? 'Perfilado real de datos'
                  : r.source === 'ai_suggested'
                    ? 'Sugerencia IA'
                    : 'Manual';

              return (
                <tr key={r.id} className="hover:bg-[#FAF9F7] dark:hover:bg-[#181B24]/60 transition-colors">
                  <td className="py-3 pr-3">
                    {isEditing ? (
                      <div className="space-y-1.5 max-w-md">
                        <input
                          type="text"
                          value={editRuleName}
                          onChange={(e) => setEditRuleName(e.target.value)}
                          className="w-full px-2.5 py-1.5 text-xs rounded-md border border-[#E4E4E7] dark:border-[#2C303F] bg-white dark:bg-[#0B0C10]"
                        />
                        <textarea
                          rows={2}
                          value={editRuleDesc}
                          onChange={(e) => setEditRuleDesc(e.target.value)}
                          className="w-full px-2.5 py-1.5 text-xs rounded-md border border-[#E4E4E7] dark:border-[#2C303F] bg-white dark:bg-[#0B0C10]"
                        />
                      </div>
                    ) : (
                      <>
                        <div className="font-medium text-xs text-[#171717] dark:text-[#F4F4F6]">{r.name}</div>
                        <div className="text-[11px] text-[#71717A] dark:text-[#A1A1AA] mt-0.5">{r.description}</div>
                      </>
                    )}
                  </td>
                  <td className="py-3 px-3 text-xs text-[#52525B] dark:text-[#A1A1AA] whitespace-nowrap">
                    <div>{r.ruleCategory === 'statistical' ? 'Regla estadística' : 'Regla empresarial'}</div>
                    <div className="text-[11px] text-[#71717A]">{originLabel}</div>
                  </td>
                  <td className="py-3 px-3 text-xs font-mono tabular-nums text-[#52525B] dark:text-[#A1A1AA]">
                    {r.column
                      ? `${r.column} (${r.operator}${r.minValue !== undefined ? ` ${r.minValue}` : ''}${
                          r.maxValue !== undefined ? `..${r.maxValue}` : ''
                        })`
                      : 'Operativa'}
                  </td>
                  <td className="py-3 px-3 text-xs whitespace-nowrap">
                    {r.confirmed ? (
                      <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 font-medium">
                        <Check className="w-3.5 h-3.5" /> Confirmada
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() =>
                          updateBusiness({
                            rules: b.rules.map((x) => (x.id === r.id ? { ...x, confirmed: true } : x)),
                          })
                        }
                        className="inline-flex items-center gap-1 text-[#A6192E] dark:text-[#E14D63] font-semibold hover:underline"
                      >
                        <Check className="w-3.5 h-3.5" /> Confirmar regla
                      </button>
                    )}
                  </td>
                  <td className="py-3 pl-3 text-right whitespace-nowrap">
                    {isEditing ? (
                      <div className="inline-flex items-center gap-2 text-xs">
                        <button
                          type="button"
                          onClick={() => {
                            updateBusiness({
                              rules: b.rules.map((x) =>
                                x.id === r.id
                                  ? {
                                      ...x,
                                      name: editRuleName.trim() || x.name,
                                      description: editRuleDesc.trim() || x.description,
                                    }
                                  : x
                              ),
                            });
                            setEditingRuleId(null);
                          }}
                          className="font-semibold text-emerald-700 dark:text-emerald-400 hover:underline"
                        >
                          Guardar
                        </button>
                        <button type="button" onClick={() => setEditingRuleId(null)} className="text-[#71717A]">
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ) : (
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingRuleId(r.id);
                            setEditRuleName(r.name);
                            setEditRuleDesc(r.description);
                          }}
                          className="text-[#71717A] hover:text-[#171717] dark:hover:text-[#F4F4F6] p-1"
                          title="Editar regla"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => updateBusiness({ rules: b.rules.filter((x) => x.id !== r.id) })}
                          className="text-[#71717A] hover:text-red-600 p-1"
                          title="Eliminar regla"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    )}
                  </td>
                </tr>
              );
            })}
            {b.rules.length === 0 && (
              <tr>
                <td colSpan={5} className="py-6 text-xs text-[#71717A] text-center">
                  No hay reglas definidas todavía. Agrégalas manualmente, genéralas con Gemini IA o detéctalas desde tus datos.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );

  return (
    <div className={`${isGuided ? 'space-y-6' : 'space-y-4'} animate-settle`}>
      <SectionHeader
        kicker={`Fase 1 · CRISP-DM · ${isGuided ? 'Modo Guiado' : 'Modo Profesional'}`}
        title="02. Comprensión del negocio"
        subtitle={
          isGuided
            ? 'Inicia con lo esencial del negocio, genera una propuesta preliminar con Gemini IA y confirma únicamente lo que se ajuste a tu realidad.'
            : 'Workspace técnico completo para definir objetivos, restricciones, preguntas multi-modelo, viabilidad frente a variables y reglas estadísticas o empresariales.'
        }
        actions={
          <>
            {hasLoadedData && (
              <PrimaryButton variant="secondary" onClick={handleRevalidateQuestions}>
                <RefreshCw className="w-4 h-4" />
                Validar viabilidad con datos
              </PrimaryButton>
            )}
            <PrimaryButton onClick={handleGenerateProposal} loading={aiLoading}>
              <Sparkles className="w-4 h-4" />
              Generar propuesta de análisis
            </PrimaryButton>
          </>
        }
      />

      {isGuided && (
        <GuidedBanner
          title="Divulgación progresiva: empieza simple y avanza sin bloqueos"
          description="Completa únicamente el nombre y sector si lo deseas; la descripción y problemática son opcionales y cuentan con ejemplos guía. También puedes cargar primero tu base de datos en el módulo 03 y volver para que Gemini proponga objetivos desde tus columnas reales."
        />
      )}

      {aiError && <StatusNotice variant="error" message={aiError} />}
      {statusMessage && <StatusNotice variant="info" message={statusMessage} />}

      {/* Summary KPI bar */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-xl border border-[#E4E4E7] dark:border-[#242733] bg-white dark:bg-[#13151C] px-4 py-3">
          <div className="text-[11px] font-medium text-[#71717A] dark:text-[#A1A1AA]">Sector económico</div>
          <div className="mt-1 text-sm font-semibold text-[#171717] dark:text-[#F4F4F6] truncate">
            {b.sector === 'Otro' ? b.customSector || 'Otro' : b.sector}
          </div>
        </div>
        <div className="rounded-xl border border-[#E4E4E7] dark:border-[#242733] bg-white dark:bg-[#13151C] px-4 py-3">
          <div className="text-[11px] font-medium text-[#71717A] dark:text-[#A1A1AA]">Objetivos analíticos</div>
          <div className="mt-1 text-lg font-bold font-mono tabular-nums text-[#171717] dark:text-[#F4F4F6]">
            {b.objectives.length}
          </div>
        </div>
        <div className="rounded-xl border border-[#E4E4E7] dark:border-[#242733] bg-white dark:bg-[#13151C] px-4 py-3">
          <div className="text-[11px] font-medium text-[#71717A] dark:text-[#A1A1AA]">Preguntas viables</div>
          <div className="mt-1 text-lg font-bold font-mono tabular-nums text-[#171717] dark:text-[#F4F4F6]">
            {viableCount} <span className="text-xs font-normal text-[#71717A]">/ {b.questions.length}</span>
          </div>
        </div>
        <div className="rounded-xl border border-[#E4E4E7] dark:border-[#242733] bg-white dark:bg-[#13151C] px-4 py-3">
          <div className="text-[11px] font-medium text-[#71717A] dark:text-[#A1A1AA]">Reglas confirmadas</div>
          <div className="mt-1 text-lg font-bold font-mono tabular-nums text-[#171717] dark:text-[#F4F4F6]">
            {confirmedRulesCount}{' '}
            <span className="text-xs font-normal text-[#71717A]">
              / {b.rules.length}
              {unconfirmedRulesCount > 0 ? ` (${unconfirmedRulesCount} pend.)` : ''}
            </span>
          </div>
        </div>
      </div>

      {/* Post-data validation banner (shown in both modes once datasets exist) */}
      {renderPostDataValidationPanel()}

      {isGuided ? (
        <>
          {/* GUIDED STEP 1: Essential 4 fields only */}
          <div className="rounded-2xl border border-[#E4E4E7] dark:border-[#242733] bg-white dark:bg-[#13151C] p-6 space-y-5">
            <div className="border-b border-[#E4E4E7] dark:border-[#242733] pb-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-semibold text-[#171717] dark:text-[#F4F4F6]">
                  Contexto esencial del proyecto
                </h2>
                <p className="text-xs text-[#71717A] dark:text-[#A1A1AA] mt-0.5">
                  Paso inicial simplificado. No necesitas completar campos técnicos avanzados para explorar tus datos.
                </p>
              </div>
              <span className="text-[11px] font-medium text-[#71717A] dark:text-[#A1A1AA]">4 campos esenciales</span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-[#52525B] dark:text-[#A1A1AA] mb-1">
                  Nombre del proyecto o empresa
                </label>
                <input
                  type="text"
                  value={b.companyName}
                  onChange={(e) => updateBusiness({ companyName: e.target.value })}
                  placeholder="Ej. Café Andino S.A.S."
                  className={INPUT_CLS}
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[#52525B] dark:text-[#A1A1AA] mb-1">
                  Sector económico
                </label>
                <select
                  value={b.sector}
                  onChange={(e) => updateBusiness({ sector: e.target.value as SectorId })}
                  className={INPUT_CLS}
                >
                  {SECTORS.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
                {b.sector === 'Otro' && (
                  <input
                    type="text"
                    value={b.customSector || ''}
                    onChange={(e) => updateBusiness({ customSector: e.target.value })}
                    placeholder="Especifica el sector..."
                    className={`${INPUT_CLS} mt-2`}
                  />
                )}
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-[#52525B] dark:text-[#A1A1AA] mb-1">
                Descripción del negocio <span className="text-[#71717A] font-normal">(opcional)</span>
              </label>
              <textarea
                rows={2}
                value={b.description}
                onChange={(e) => updateBusiness({ description: e.target.value })}
                placeholder="Ej. Comercio minorista multicanal con ventas en tienda física y tienda online..."
                className={INPUT_CLS}
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#52525B] dark:text-[#A1A1AA] mb-1">
                Problemática o necesidad principal <span className="text-[#71717A] font-normal">(opcional)</span>
              </label>
              <textarea
                rows={3}
                value={b.problemStatement}
                onChange={(e) => updateBusiness({ problemStatement: e.target.value })}
                placeholder="Ej. Queremos entender qué clientes tienen mayor riesgo de no recomprar y cómo agruparlos según su gasto..."
                className={INPUT_CLS}
              />
            </div>

            <div className="pt-2 border-t border-[#E4E4E7] dark:border-[#242733] flex flex-wrap items-center justify-between gap-3">
              <PrimaryButton onClick={handleGenerateProposal} loading={aiLoading}>
                <Sparkles className="w-4 h-4" />
                Generar propuesta de análisis
              </PrimaryButton>
              <PrimaryButton variant="secondary" onClick={() => setActiveModule('data')}>
                Continuar a Carga y comprensión de datos
                <ArrowRight className="w-4 h-4" />
              </PrimaryButton>
            </div>
          </div>

          {/* GUIDED STEP 2: AI Proposal Review Studio (Unconfirmed Draft) */}
          {renderProposalPanel()}

          {/* GUIDED STEP 3: Progressive Disclosure Advanced & Confirmed Definitions */}
          <div className="rounded-2xl border border-[#E4E4E7] dark:border-[#242733] bg-white dark:bg-[#13151C] overflow-hidden">
            <button
              type="button"
              onClick={() => setGuidedAdvancedOpen((o) => !o)}
              className="w-full px-6 py-4 flex items-center justify-between gap-4 text-left hover:bg-[#FAF9F7] dark:hover:bg-[#181B24]/60 transition-colors"
            >
              <div>
                <div className="text-sm font-semibold text-[#171717] dark:text-[#F4F4F6]">
                  Opciones avanzadas y definiciones confirmadas (opcional)
                </div>
                <div className="text-xs text-[#71717A] dark:text-[#A1A1AA] mt-0.5">
                  {b.objectives.length} objetivo(s) · {b.questions.length} pregunta(s) · {b.rules.length} regla(s) · Público objetivo, criterios de éxito y restricciones
                </div>
              </div>
              <span className="inline-flex items-center gap-1 text-xs font-medium text-[#A6192E] dark:text-[#E14D63] shrink-0">
                {guidedAdvancedOpen ? (
                  <>
                    Ocultar <ChevronUp className="w-4 h-4" />
                  </>
                ) : (
                  <>
                    Expandir <ChevronDown className="w-4 h-4" />
                  </>
                )}
              </span>
            </button>

            {guidedAdvancedOpen && (
              <div className="p-6 pt-2 border-t border-[#E4E4E7] dark:border-[#242733] space-y-6">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-[#52525B] dark:text-[#A1A1AA] mb-1">
                      Productos y servicios
                    </label>
                    <input
                      type="text"
                      value={b.productsServices}
                      onChange={(e) => updateBusiness({ productsServices: e.target.value })}
                      placeholder="Ej. Cuentas de ahorro, tarjetas de crédito..."
                      className={INPUT_CLS}
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#52525B] dark:text-[#A1A1AA] mb-1">
                      Público objetivo
                    </label>
                    <input
                      type="text"
                      value={b.targetAudience}
                      onChange={(e) => updateBusiness({ targetAudience: e.target.value })}
                      placeholder="Ej. Clientes minoristas entre 25 y 55 años"
                      className={INPUT_CLS}
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#52525B] dark:text-[#A1A1AA] mb-1">
                      Criterios de éxito
                    </label>
                    <input
                      type="text"
                      value={b.successCriteria}
                      onChange={(e) => updateBusiness({ successCriteria: e.target.value })}
                      placeholder="Ej. Identificar 4 segmentos accionables y variables clave"
                      className={INPUT_CLS}
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#52525B] dark:text-[#A1A1AA] mb-1">
                      Restricciones operativas y analíticas
                    </label>
                    <input
                      type="text"
                      value={b.constraints}
                      onChange={(e) => updateBusiness({ constraints: e.target.value })}
                      placeholder="Ej. Máximo 4 segmentos comerciales; sin fuga temporal"
                      className={INPUT_CLS}
                    />
                  </div>
                </div>

                {/* Objectives */}
                <div className="space-y-2.5 border-t border-[#E4E4E7] dark:border-[#242733] pt-5">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-semibold text-[#171717] dark:text-[#F4F4F6]">Objetivos del proyecto</h3>
                    <span className="text-xs font-mono tabular-nums text-[#71717A]">{b.objectives.length}</span>
                  </div>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={newObjective}
                      onChange={(e) => setNewObjective(e.target.value)}
                      placeholder="Agregar objetivo analítico manualmente..."
                      className={INPUT_CLS}
                    />
                    <PrimaryButton
                      variant="secondary"
                      onClick={() => {
                        if (!newObjective.trim()) return;
                        updateBusiness({
                          objectives: [...b.objectives, newObjective.trim()],
                          objectivesStatus: 'confirmed',
                        });
                        setNewObjective('');
                      }}
                      className="!px-3"
                    >
                      <Plus className="w-4 h-4" />
                    </PrimaryButton>
                  </div>
                  <ul className="space-y-1.5">
                    {b.objectives.map((obj, idx) => (
                      <li
                        key={idx}
                        className="flex items-center justify-between gap-2 text-xs px-3 py-2 rounded-lg border border-[#E4E4E7] dark:border-[#242733] bg-[#FAF9F7] dark:bg-[#0D0F14]"
                      >
                        <span className="text-[#171717] dark:text-[#F4F4F6]">{obj}</span>
                        <button
                          type="button"
                          onClick={() => updateBusiness({ objectives: b.objectives.filter((_, i) => i !== idx) })}
                          className="text-[#71717A] hover:text-red-600 shrink-0"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>

                {/* Questions */}
                <div className="border-t border-[#E4E4E7] dark:border-[#242733] pt-5">
                  {renderQuestionsCard()}
                </div>

                {/* Rules */}
                <div className="border-t border-[#E4E4E7] dark:border-[#242733] pt-5">
                  {renderRulesManager()}
                </div>
              </div>
            )}
          </div>
        </>
      ) : (
        <>
          {/* PROFESSIONAL MODE: Optional Gemini Draft Review + Full 12-Col Split + Full Rules Manager */}
          {renderProposalPanel()}

          <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
            <div className="xl:col-span-7 rounded-2xl border border-[#E4E4E7] dark:border-[#242733] bg-white dark:bg-[#13151C] p-6 space-y-4">
              <div className="border-b border-[#E4E4E7] dark:border-[#242733] pb-3">
                <h2 className="text-base font-semibold text-[#171717] dark:text-[#F4F4F6]">
                  Perfil organizacional, alcance y restricciones
                </h2>
                <p className="text-xs text-[#71717A] dark:text-[#A1A1AA] mt-0.5">
                  Contexto compartido utilizado por comprensión de datos, EDA, modelado y estrategias BI.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-medium text-[#52525B] dark:text-[#A1A1AA] mb-1">
                    Nombre de la empresa o proyecto
                  </label>
                  <input
                    type="text"
                    value={b.companyName}
                    onChange={(e) => updateBusiness({ companyName: e.target.value })}
                    className={INPUT_CLS}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#52525B] dark:text-[#A1A1AA] mb-1">
                    Sector económico
                  </label>
                  <select
                    value={b.sector}
                    onChange={(e) => updateBusiness({ sector: e.target.value as SectorId })}
                    className={INPUT_CLS}
                  >
                    {SECTORS.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                  {b.sector === 'Otro' && (
                    <input
                      type="text"
                      value={b.customSector || ''}
                      onChange={(e) => updateBusiness({ customSector: e.target.value })}
                      placeholder="Especifica el sector..."
                      className={`${INPUT_CLS} mt-2`}
                    />
                  )}
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-[#52525B] dark:text-[#A1A1AA] mb-1">
                  Descripción del negocio
                </label>
                <textarea
                  rows={2}
                  value={b.description}
                  onChange={(e) => updateBusiness({ description: e.target.value })}
                  className={INPUT_CLS}
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[#52525B] dark:text-[#A1A1AA] mb-1">
                  Productos y servicios
                </label>
                <input
                  type="text"
                  value={b.productsServices}
                  onChange={(e) => updateBusiness({ productsServices: e.target.value })}
                  placeholder="Ej. Cuentas de ahorro, tarjetas de crédito, créditos de consumo..."
                  className={INPUT_CLS}
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[#52525B] dark:text-[#A1A1AA] mb-1">
                  Problemática principal
                </label>
                <textarea
                  rows={3}
                  value={b.problemStatement}
                  onChange={(e) => updateBusiness({ problemStatement: e.target.value })}
                  placeholder="Describe el problema empresarial que se busca resolver con analítica..."
                  className={INPUT_CLS}
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-medium text-[#52525B] dark:text-[#A1A1AA] mb-1">
                    Público objetivo
                  </label>
                  <input
                    type="text"
                    value={b.targetAudience}
                    onChange={(e) => updateBusiness({ targetAudience: e.target.value })}
                    className={INPUT_CLS}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#52525B] dark:text-[#A1A1AA] mb-1">
                    Criterios de éxito
                  </label>
                  <input
                    type="text"
                    value={b.successCriteria}
                    onChange={(e) => updateBusiness({ successCriteria: e.target.value })}
                    placeholder="Ej. ROC-AUC >= 0.75 y 4 segmentos accionables"
                    className={INPUT_CLS}
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-[#52525B] dark:text-[#A1A1AA] mb-1">
                  Restricciones operativas y analíticas
                </label>
                <input
                  type="text"
                  value={b.constraints}
                  onChange={(e) => updateBusiness({ constraints: e.target.value })}
                  placeholder="Ej. Capacidad máxima de 4 segmentos; prohibido usar variables futuras..."
                  className={INPUT_CLS}
                />
              </div>
            </div>

            {/* Objectives & Business Questions (Professional Mode) */}
            <div className="xl:col-span-5 rounded-2xl border border-[#E4E4E7] dark:border-[#242733] bg-white dark:bg-[#13151C] p-6 space-y-5">
              <div>
                <div className="flex items-center justify-between mb-2.5">
                  <h2 className="text-base font-semibold text-[#171717] dark:text-[#F4F4F6]">
                    Objetivos del proyecto
                  </h2>
                  <span className="text-xs font-mono tabular-nums text-[#71717A]">{b.objectives.length}</span>
                </div>
                <div className="flex gap-2 mb-3">
                  <input
                    type="text"
                    value={newObjective}
                    onChange={(e) => setNewObjective(e.target.value)}
                    placeholder="Agregar objetivo analítico..."
                    className={INPUT_CLS}
                  />
                  <PrimaryButton
                    variant="secondary"
                    onClick={() => {
                      if (!newObjective.trim()) return;
                      updateBusiness({
                        objectives: [...b.objectives, newObjective.trim()],
                        objectivesStatus: 'confirmed',
                      });
                      setNewObjective('');
                    }}
                    className="!px-3"
                  >
                    <Plus className="w-4 h-4" />
                  </PrimaryButton>
                </div>
                <ul className="space-y-1.5 max-h-44 overflow-y-auto pr-1">
                  {b.objectives.map((obj, idx) => (
                    <li
                      key={idx}
                      className="flex items-center justify-between gap-2 text-xs px-3 py-2 rounded-lg border border-[#E4E4E7] dark:border-[#242733] bg-[#FAF9F7] dark:bg-[#0D0F14]"
                    >
                      <span className="text-[#171717] dark:text-[#F4F4F6]">{obj}</span>
                      <button
                        type="button"
                        onClick={() => updateBusiness({ objectives: b.objectives.filter((_, i) => i !== idx) })}
                        className="text-[#71717A] hover:text-red-600 shrink-0"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </li>
                  ))}
                  {b.objectives.length === 0 && (
                    <li className="text-xs text-[#71717A] py-2">Sin objetivos definidos aún.</li>
                  )}
                </ul>
              </div>

              <div className="border-t border-[#E4E4E7] dark:border-[#242733] pt-5">
                {renderQuestionsCard()}
              </div>
            </div>
          </div>

          {renderRulesManager()}
        </>
      )}

      <ModuleFlowFooter
        stepNumber={2}
        prevModule="home"
        prevLabel="Inicio"
        nextModule="data"
        nextLabel="Continuar a Carga y comprensión de datos"
        nextHint="Los campos opcionales no bloquean el avance; puedes completar objetivos después de cargar tu base."
      />
    </div>
  );
}
