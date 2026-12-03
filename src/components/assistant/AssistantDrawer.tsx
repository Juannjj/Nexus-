import React, { useEffect, useRef, useState } from 'react';
import { Bot, Loader2, Send, Trash2, X } from 'lucide-react';
import { useNexus } from '../../context/NexusContext';
import { uid } from '../../engine/dataEngine';
import { sendAssistantChat } from '../../services/aiService';
import { ChatMessage } from '../../types/nexus';
import { PrimaryButton, StatusNotice } from '../ui/CommonUi';

const SUGGESTED_PROMPTS = [
  '¿Qué modelo de Machine Learning debería utilizar con mis datos actuales?',
  '¿Qué variables son más apropiadas y cuáles debo excluir para evitar Data Leakage?',
  '¿Qué me dice la estructura y calidad de mi base de datos actual?',
  '¿Cuántos clusters debería seleccionar considerando estadística y negocio?',
  '¿Qué estrategias comerciales concretas puedo implementar con estos resultados?',
];

export function AssistantPanel({ embedded = false }: { embedded?: boolean }) {
  const { activeProject, updateActiveProject, settings, activeModule, assistantOpen, setAssistantOpen } = useNexus();
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const endRef = useRef<HTMLDivElement | null>(null);

  const messages: ChatMessage[] = activeProject?.chatHistory ?? [];

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, assistantOpen]);

  const handleSend = async (textOverride?: string) => {
    const content = (textOverride ?? input).trim();
    if (!content || loading) return;
    setError(null);
    if (!textOverride) setInput('');

    const userMsg: ChatMessage = {
      id: uid('msg'),
      role: 'user',
      content,
      timestamp: new Date().toISOString(),
    };

    const nextMessages = [...messages, userMsg];
    if (activeProject) {
      updateActiveProject((prev) => ({
        ...prev,
        chatHistory: [...prev.chatHistory, userMsg],
      }));
    }

    setLoading(true);
    try {
      const reply = await sendAssistantChat(nextMessages, activeProject, settings.mode, activeModule);
      const aiMsg: ChatMessage = {
        id: uid('msg'),
        role: 'assistant',
        content: reply,
        timestamp: new Date().toISOString(),
      };
      if (activeProject) {
        updateActiveProject((prev) => ({
          ...prev,
          chatHistory: [...prev.chatHistory, aiMsg],
        }));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al consultar NEXUS Intelligence.');
    } finally {
      setLoading(false);
    }
  };

  const clearHistory = () => {
    if (!activeProject) return;
    updateActiveProject((prev) => ({ ...prev, chatHistory: [] }));
  };

  return (
    <div
      className={`flex flex-col h-full bg-white dark:bg-[#13151C] ${
        embedded ? 'rounded-2xl border border-[#E4E4E7] dark:border-[#242733] overflow-hidden' : ''
      }`}
    >
      <div className="px-5 py-4 border-b border-[#E4E4E7] dark:border-[#242733] flex items-center justify-between gap-2 shrink-0 bg-[#FAF9F7] dark:bg-[#0D0F14]">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-[#A6192E]/10 dark:bg-[#A6192E]/20 flex items-center justify-center shrink-0">
            <Bot className="w-4 h-4 text-[#A6192E] dark:text-[#E14D63]" />
          </div>
          <div className="min-w-0">
            <div className="text-sm font-semibold text-[#171717] dark:text-[#F4F4F6] truncate">
              NEXUS Intelligence
            </div>
            <div className="text-[11px] text-[#71717A] dark:text-[#A1A1AA] truncate">
              {settings.mode === 'guided' ? 'Modo Guiado · Tutor analítico' : 'Modo Profesional · Consultor BI'}
            </div>
          </div>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          {messages.length > 0 && (
            <button
              type="button"
              onClick={clearHistory}
              title="Limpiar conversación"
              className="p-1.5 rounded-lg text-[#71717A] hover:text-[#171717] dark:hover:text-[#F4F4F6] hover:bg-[#E4E4E7]/50 dark:hover:bg-[#1E212B]"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          )}
          {!embedded && (
            <button
              type="button"
              onClick={() => setAssistantOpen(false)}
              aria-label="Cerrar asistente"
              className="p-1.5 rounded-lg text-[#71717A] hover:text-[#171717] dark:hover:text-[#F4F4F6] hover:bg-[#E4E4E7]/50 dark:hover:bg-[#1E212B]"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-5 space-y-4">
        {!activeProject && (
          <StatusNotice
            variant="info"
            title="Sin proyecto activo"
            message="Crea o selecciona un proyecto en Inicio para que NEXUS Intelligence tenga acceso al contexto empresarial, datos y resultados."
          />
        )}

        {messages.length === 0 && (
          <div className="space-y-4">
            <p className="text-xs text-[#71717A] dark:text-[#A1A1AA] leading-relaxed">
              Consulta sobre metodología CRISP-DM, diccionario de variables, selección de modelos, interpretación de métricas reales o estrategias comerciales. Todas las acciones que modifiquen datos requieren tu confirmación explícita.
            </p>
            <div className="space-y-2">
              <div className="text-xs font-semibold text-[#171717] dark:text-[#F4F4F6]">Consultas sugeridas</div>
              {SUGGESTED_PROMPTS.map((q) => (
                <button
                  key={q}
                  type="button"
                  disabled={!activeProject}
                  onClick={() => handleSend(q)}
                  className="w-full text-left text-xs px-3.5 py-2.5 rounded-xl border border-[#E4E4E7] dark:border-[#242733] bg-[#FAF9F7] dark:bg-[#0D0F14] hover:border-[#A6192E]/50 text-[#171717] dark:text-[#F4F4F6] transition-colors disabled:opacity-40"
                >
                  {q}
                </button>
              ))}
            </div>
          </div>
        )}

        {messages.map((m) => (
          <div key={m.id} className={`flex flex-col ${m.role === 'user' ? 'items-end' : 'items-start'}`}>
            <div className="text-[11px] text-[#71717A] dark:text-[#A1A1AA] mb-1 font-mono tabular-nums">
              {m.role === 'user' ? 'Tú' : 'NEXUS Intelligence'} ·{' '}
              {new Date(m.timestamp).toLocaleTimeString('es-CO', { hour: '2-digit', minute: '2-digit' })}
            </div>
            <div
              className={`max-w-[92%] rounded-2xl px-4 py-3 text-sm whitespace-pre-wrap leading-relaxed ${
                m.role === 'user'
                  ? 'bg-[#A6192E] text-white'
                  : 'bg-[#FAF9F7] dark:bg-[#0D0F14] text-[#171717] dark:text-[#F4F4F6] border border-[#E4E4E7] dark:border-[#242733]'
              }`}
            >
              {m.content}
            </div>
          </div>
        ))}

        {loading && (
          <div className="flex items-center gap-2 text-xs text-[#71717A] dark:text-[#A1A1AA]">
            <Loader2 className="w-3.5 h-3.5 animate-spin text-[#A6192E] dark:text-[#E14D63]" />
            <span>Analizando contexto real del proyecto...</span>
          </div>
        )}
        {error && <StatusNotice variant="error" message={error} />}
        <div ref={endRef} />
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          handleSend();
        }}
        className="p-3.5 border-t border-[#E4E4E7] dark:border-[#242733] bg-[#FAF9F7] dark:bg-[#0D0F14] flex items-center gap-2 shrink-0"
      >
        <input
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          disabled={!activeProject || loading}
          placeholder={activeProject ? 'Escribe tu pregunta analítica o de negocio...' : 'Selecciona un proyecto primero'}
          className="flex-1 px-3.5 py-2 text-sm rounded-xl border border-[#E4E4E7] dark:border-[#2C303F] bg-white dark:bg-[#13151C] text-[#171717] dark:text-[#F4F4F6] focus:outline-none focus:ring-2 focus:ring-[#A6192E]/40"
        />
        <PrimaryButton type="submit" disabled={!activeProject || !input.trim()} loading={loading} className="!px-3.5">
          <Send className="w-4 h-4" />
        </PrimaryButton>
      </form>
    </div>
  );
}

export function AssistantDrawer() {
  const { assistantOpen, setAssistantOpen } = useNexus();
  if (!assistantOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/35 backdrop-blur-xs">
      <div className="flex-1" onClick={() => setAssistantOpen(false)} aria-hidden="true" />
      <aside className="w-full max-w-md h-full border-l border-[#E4E4E7] dark:border-[#242733] shadow-2xl">
        <AssistantPanel />
      </aside>
    </div>
  );
}
