import React from 'react';
import { useNexus } from '../../context/NexusContext';
import { AssistantPanel } from '../assistant/AssistantDrawer';
import { ModuleFlowFooter, SectionHeader } from '../ui/CommonUi';

export function AssistantModule() {
  const { activeProject, settings } = useNexus();
  const activeTable = activeProject?.tables[0];

  return (
    <div className="space-y-6 animate-settle">
      <SectionHeader
        kicker="Copiloto analítico"
        title="09. Asistente inteligente — NEXUS Intelligence"
        subtitle="Científico de datos, tutor académico y consultor BI con acceso al contexto autorizado del proyecto activo."
      />

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-8 h-[640px]">
          <AssistantPanel embedded />
        </div>

        <div className="lg:col-span-4 rounded-2xl border border-[#E4E4E7] dark:border-[#242733] bg-white dark:bg-[#13151C] p-6 space-y-4 text-xs h-fit">
          <div>
            <h2 className="text-sm font-semibold text-[#171717] dark:text-[#F4F4F6]">
              Contexto autorizado compartido
            </h2>
            <p className="text-[#71717A] dark:text-[#A1A1AA] leading-relaxed mt-1.5">
              Para proteger la privacidad y evitar saturación, NEXUS Analytics nunca envía registros crudos completos a Gemini: comparte únicamente el diccionario de variables, estadísticas agregadas, métricas de modelos y reglas confirmadas.
            </p>
          </div>

          {activeProject ? (
            <div className="space-y-2.5 border-t border-[#E4E4E7] dark:border-[#242733] pt-4">
              <div className="flex justify-between gap-2">
                <span className="text-[#71717A]">Proyecto</span>
                <span className="font-semibold text-right text-[#171717] dark:text-[#F4F4F6]">
                  {activeProject.name}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-[#71717A]">Sector</span>
                <span className="text-right">{activeProject.business.sector}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-[#71717A]">Modo activo</span>
                <span className="text-right">
                  {settings.mode === 'guided' ? 'Guiado (didáctico)' : 'Profesional (ejecutivo)'}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-[#71717A]">Base de datos activa</span>
                <span className="font-mono tabular-nums font-semibold truncate max-w-[160px] text-right">
                  {activeTable ? `${activeTable.name} (${activeTable.rowCount} filas)` : 'Sin base'}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-[#71717A]">Modelos ejecutados</span>
                <span className="font-mono tabular-nums font-semibold">{activeProject.modelRuns.length}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-[#71717A]">Reglas confirmadas</span>
                <span className="font-mono tabular-nums font-semibold">
                  {activeProject.business.rules.filter((r) => r.confirmed).length}
                </span>
              </div>
            </div>
          ) : (
            <div className="text-[#71717A] border-t border-[#E4E4E7] dark:border-[#242733] pt-3">
              No hay proyecto activo seleccionado.
            </div>
          )}
        </div>
      </div>

      <ModuleFlowFooter
        stepNumber={9}
        prevModule="bi"
        prevLabel="Inteligencia de negocios"
        nextModule="reports"
        nextLabel="Continuar a Informes y exportación"
        nextHint="Genera documentos PDF, libros Excel o respaldos descargables del proyecto."
      />
    </div>
  );
}
