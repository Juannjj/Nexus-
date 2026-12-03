import React from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Circle,
  Clock,
} from 'lucide-react';
import { useNexus } from '../../context/NexusContext';
import { CrispDmPhaseId, ModuleId } from '../../types/nexus';

const PHASES: Array<{
  id: CrispDmPhaseId;
  num: string;
  label: string;
  english: string;
  targetModule: ModuleId;
}> = [
  { id: 'business_understanding', num: '01', label: 'Comprensión del negocio', english: 'Business Understanding', targetModule: 'business' },
  { id: 'data_understanding', num: '02', label: 'Comprensión de los datos', english: 'Data Understanding', targetModule: 'data' },
  { id: 'data_preparation', num: '03', label: 'Preparación de los datos', english: 'Data Preparation', targetModule: 'preparation' },
  { id: 'modeling', num: '04', label: 'Modelamiento', english: 'Modeling', targetModule: 'ml' },
  { id: 'evaluation', num: '05', label: 'Evaluación', english: 'Evaluation', targetModule: 'evaluation' },
  { id: 'deployment', num: '06', label: 'Despliegue y aplicación', english: 'Deployment', targetModule: 'bi' },
];

export function CrispDmMap() {
  const { activeProject, setActiveModule } = useNexus();
  if (!activeProject) return null;

  const completedCount = Object.values(activeProject.crispDm).filter((p) => p.status === 'completed').length;

  return (
    <div className="rounded-2xl border border-[#E4E4E7] dark:border-[#242733] bg-white dark:bg-[#13151C] p-5">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 mb-4">
        <div>
          <h2 className="text-sm font-semibold text-[#171717] dark:text-[#F4F4F6]">
            Flujo iterativo CRISP-DM
          </h2>
          <p className="text-xs text-[#71717A] dark:text-[#A1A1AA]">
            Selecciona cualquier fase para avanzar o regresar iterativamente y ajustar decisiones.
          </p>
        </div>
        <span className="text-xs font-mono tabular-nums text-[#71717A] dark:text-[#A1A1AA]">
          {completedCount} / 6 fases completadas
        </span>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-3">
        {PHASES.map((phase, idx) => {
          const st = activeProject.crispDm[phase.id];
          const StatusIcon =
            st.status === 'completed'
              ? CheckCircle2
              : st.status === 'warning'
                ? AlertTriangle
                : st.status === 'active'
                  ? Clock
                  : Circle;

          const statusColor =
            st.status === 'completed'
              ? 'text-emerald-600 dark:text-emerald-400'
              : st.status === 'warning'
                ? 'text-amber-600 dark:text-amber-400'
                : st.status === 'active'
                  ? 'text-[#A6192E] dark:text-[#E14D63]'
                  : 'text-[#A1A1AA]';

          return (
            <button
              key={phase.id}
              type="button"
              onClick={() => setActiveModule(phase.targetModule)}
              className={`group text-left rounded-xl border p-3.5 transition-all duration-150 flex flex-col justify-between min-h-[122px] ${
                st.status === 'warning'
                  ? 'border-amber-300 dark:border-amber-700/70 bg-amber-50/40 dark:bg-amber-950/20'
                  : st.status === 'active'
                    ? 'border-[#A6192E]/50 bg-[#A6192E]/[0.03] dark:bg-[#A6192E]/10'
                    : 'border-[#E4E4E7] dark:border-[#242733] hover:border-[#A6192E]/45 bg-[#FAF9F7] dark:bg-[#181B24]'
              }`}
            >
              <div>
                <div className="flex items-center justify-between gap-2 mb-2">
                  <span className="text-[11px] font-mono tabular-nums text-[#71717A] dark:text-[#A1A1AA]">
                    {phase.num}
                  </span>
                  <StatusIcon className={`w-4 h-4 ${statusColor}`} />
                </div>
                <div className="text-[13px] font-semibold text-[#171717] dark:text-[#F4F4F6] leading-snug">
                  {phase.label}
                </div>
                <div className="text-[11px] text-[#71717A] dark:text-[#A1A1AA] mt-0.5">
                  {phase.english}
                </div>
              </div>

              <div className="mt-3 pt-2 border-t border-[#E4E4E7]/80 dark:border-[#242733] flex items-center justify-between gap-1 text-[11px]">
                <span className="truncate text-[#52525B] dark:text-[#A1A1AA]">
                  {st.alerts[0] || st.decisions[0] || (idx === 0 ? 'Definir contexto' : 'Pendiente')}
                </span>
                <ArrowRight className="w-3 h-3 shrink-0 opacity-0 group-hover:opacity-100 text-[#A6192E] transition-opacity" />
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}
