import React, { useState } from 'react';
import { Loader2, Sparkles, X } from 'lucide-react';
import { askContextualMlAssistant } from '../../services/aiService';
import { ExperienceMode, MlAlgorithmId, ModelRun, ModuleId, NexusProject } from '../../types/nexus';
import { StatusNotice } from '../ui/CommonUi';

const CONTEXTUAL_PROMPTS: Array<{ id: string; label: string; requiresRun?: boolean }> = [
  { id: 'explain_result', label: 'Explícame este resultado', requiresRun: true },
  { id: 'why_variable', label: '¿Por qué se recomienda esta variable?' },
  { id: 'what_metric', label: '¿Qué significa esta métrica?' },
  { id: 'how_improve', label: '¿Cómo puedo mejorar mi modelo?', requiresRun: true },
  { id: 'how_apply', label: '¿Cómo aplico estos resultados a mi negocio?', requiresRun: true },
];

export function ContextualMlAiBar({
  project,
  mode,
  activeModule,
  algorithmId,
  selectedRun,
  comparisonRuns,
  recommendationSummary,
  metricFocus,
}: {
  project: NexusProject;
  mode: ExperienceMode;
  activeModule: ModuleId;
  algorithmId?: MlAlgorithmId;
  selectedRun?: ModelRun | null;
  comparisonRuns?: ModelRun[];
  recommendationSummary?: {
    target?: string;
    predictors?: string[];
    reasons?: string[];
  };
  metricFocus?: string;
}) {
  const [activePrompt, setActivePrompt] = useState<string | null>(null);
  const [answer, setAnswer] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleAsk = async (promptLabel: string) => {
    setActivePrompt(promptLabel);
    setLoading(true);
    setError(null);
    try {
      const reply = await askContextualMlAssistant({
        question: promptLabel,
        project,
        mode,
        activeModule,
        algorithmId,
        selectedRun,
        comparisonRuns,
        recommendationSummary,
        metricFocus,
      });
      setAnswer(reply);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No fue posible consultar el asistente de IA.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="rounded-2xl border border-[#E4E4E7] dark:border-[#242733] bg-[#FAF9F7] dark:bg-[#13151C] p-4 sm:p-5 space-y-3">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
        <div className="flex items-center gap-2">
          <Sparkles className="w-4 h-4 text-[#A6192E] dark:text-[#E14D63] shrink-0" />
          <div className="text-xs font-semibold text-[#171717] dark:text-[#F4F4F6]">
            Asistente de IA contextual
          </div>
          <span className="text-[11px] text-[#71717A] dark:text-[#A1A1AA]">
            · Interpreta métricas y recomendaciones reales con Gemini
          </span>
        </div>
        {answer && (
          <button
            type="button"
            onClick={() => {
              setAnswer(null);
              setActivePrompt(null);
              setError(null);
            }}
            className="inline-flex items-center gap-1 text-[11px] text-[#71717A] hover:text-[#171717] dark:hover:text-[#F4F4F6] self-start sm:self-auto"
          >
            <X className="w-3.5 h-3.5" />
            Ocultar respuesta
          </button>
        )}
      </div>

      <div className="flex flex-wrap gap-2">
        {CONTEXTUAL_PROMPTS.map((p) => {
          const disabled = loading || (p.requiresRun && !selectedRun);
          const isActive = activePrompt === p.label;
          return (
            <button
              key={p.id}
              type="button"
              disabled={disabled}
              onClick={() => handleAsk(p.label)}
              title={
                p.requiresRun && !selectedRun
                  ? 'Ejecuta o selecciona un modelo primero para usar esta consulta'
                  : p.label
              }
              className={`px-3 py-1.5 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                isActive
                  ? 'border-[#A6192E] bg-[#A6192E] text-white'
                  : 'border-[#E4E4E7] dark:border-[#2E3240] bg-white dark:bg-[#0D0F14] text-[#171717] dark:text-[#F4F4F6] hover:border-[#A6192E]/60'
              } disabled:opacity-40 disabled:cursor-not-allowed`}
            >
              {p.label}
            </button>
          );
        })}
      </div>

      {loading && (
        <div className="flex items-center gap-2 text-xs text-[#71717A] dark:text-[#A1A1AA] pt-1">
          <Loader2 className="w-3.5 h-3.5 animate-spin text-[#A6192E] dark:text-[#E14D63]" />
          <span>Analizando tus datos y resultados reales para responder &ldquo;{activePrompt}&rdquo;...</span>
        </div>
      )}

      {error && <StatusNotice variant="error" message={error} />}

      {!loading && answer && (
        <div className="rounded-xl border border-[#E4E4E7] dark:border-[#242733] bg-white dark:bg-[#0D0F14] p-4 text-xs sm:text-[13px] leading-relaxed text-[#171717] dark:text-[#F4F4F6] whitespace-pre-wrap">
          <div className="text-[11px] font-semibold text-[#A6192E] dark:text-[#E14D63] mb-1.5">
            {activePrompt}
          </div>
          {answer}
        </div>
      )}
    </div>
  );
}
