import React, { useMemo } from 'react';
import { FileDown, FileSpreadsheet, FileText } from 'lucide-react';
import { useNexus } from '../../context/NexusContext';
import { buildRowTraceability, validateProjectEvidence } from '../../engine/analyticalIntelligence';
import {
  exportModelArtifactCsv,
  exportProjectJson,
  exportStatsToExcel,
  exportTableToCsv,
  generatePdfReport,
} from '../../engine/exportEngine';
import { EmptyState, GuidedBanner, ModuleFlowFooter, PrimaryButton, SectionHeader } from '../ui/CommonUi';

export function ReportsModule() {
  const { activeProject, setActiveModule, settings } = useNexus();

  const targetTable = activeProject?.tables[0] || null;

  const traceability = useMemo(
    () => (activeProject ? buildRowTraceability(activeProject, targetTable || undefined) : null),
    [activeProject, targetTable]
  );

  const projectEvidence = useMemo(
    () => (activeProject ? validateProjectEvidence(activeProject) : null),
    [activeProject]
  );

  if (!activeProject) {
    return (
      <EmptyState
        icon={FileDown}
        title="Sin proyecto activo"
        description="Crea o selecciona un proyecto para exportar la base procesada, resultados de modelos o generar informes PDF."
        actionLabel="Ir a Inicio"
        onAction={() => setActiveModule('home')}
      />
    );
  }

  const compact = settings.mode === 'professional';

  return (
    <div className={`${compact ? 'space-y-4' : 'space-y-6'} animate-settle`}>
      <SectionHeader
        kicker="Entrega y trazabilidad"
        title="10. Informes y exportación"
        subtitle="Genera informes académicos (20 secciones) y ejecutivos en PDF, libros de Excel con diccionario y estadísticas, base procesada en CSV y artefactos de modelos."
      />

      <GuidedBanner
        title="Trazabilidad y reproducibilidad en la entrega final"
        description="El Informe Académico de 20 secciones documenta la metodología CRISP-DM completa: trazabilidad muestral, calidad multidimensional en 7 dimensiones, diccionario inteligente íntegro sin recortes, estadística descriptiva ampliada, validación de 5 compuertas y limitaciones. El Informe Ejecutivo prioriza KPIs, riesgos, oportunidades y plan de acción."
      />

      {traceability && projectEvidence && (
        <div className="rounded-2xl border border-[#E4E4E7] dark:border-[#242733] bg-white dark:bg-[#13151C] p-4 grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
          <div>
            <div className="font-semibold text-[#171717] dark:text-[#F4F4F6]">Trazabilidad incluida en el informe</div>
            <p className="text-[#52525B] dark:text-[#A1A1AA] mt-0.5 leading-relaxed">
              {traceability.reconciliationSummary} · {targetTable ? `${targetTable.columns.length} variables íntegras en anexos` : 'Sin base activa'}
            </p>
          </div>
          <div>
            <div className="font-semibold text-[#171717] dark:text-[#F4F4F6]">Estado de evidencia analítica</div>
            <p className="text-[#52525B] dark:text-[#A1A1AA] mt-0.5 leading-relaxed">
              {projectEvidence.overallVerdict}
            </p>
          </div>
        </div>
      )}

      {/* PDF Reports */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <div className="rounded-2xl border border-[#E4E4E7] dark:border-[#242733] bg-white dark:bg-[#13151C] p-6 flex flex-col justify-between space-y-5">
          <div>
            <div className="text-[11px] font-medium text-[#A6192E] dark:text-[#E14D63] mb-1">
              Documento visual completo · 20 secciones CRISP-DM
            </div>
            <h2 className="text-base font-semibold text-[#171717] dark:text-[#F4F4F6]">
              Informe académico integral con gráficos (PDF)
            </h2>
            <p className="mt-2 text-xs text-[#71717A] dark:text-[#A1A1AA] leading-relaxed">
              Incluye las 20 secciones CRISP-DM numeradas: ficha del proyecto, trazabilidad de muestra, calidad en 7 dimensiones, correlaciones sustantivas vs tautológicas, modelado con gráficos vectoriales solo para técnicas ejecutadas, matriz de 5 compuertas, veredicto honesto de estrategias y anexos técnicos completos sin truncamiento.
            </p>
          </div>
          <PrimaryButton onClick={() => generatePdfReport(activeProject, 'academic')}>
            <FileText className="w-4 h-4" />
            Descargar Informe Académico (PDF)
          </PrimaryButton>
        </div>

        <div className="rounded-2xl border border-[#E4E4E7] dark:border-[#242733] bg-white dark:bg-[#13151C] p-6 flex flex-col justify-between space-y-5">
          <div>
            <div className="text-[11px] font-medium text-[#71717A] dark:text-[#A1A1AA] mb-1">
              Documento gerencial visual · 9 secciones
            </div>
            <h2 className="text-base font-semibold text-[#171717] dark:text-[#F4F4F6]">
              Informe ejecutivo de decisiones con gráficos (PDF)
            </h2>
            <p className="mt-2 text-xs text-[#71717A] dark:text-[#A1A1AA] leading-relaxed">
              Incluye tarjetas de métricas clave, resumen ejecutivo multipárrafo, gráficos de hallazgos exploratorios y segmentos descubiertos, desempeño predictivo visual, oportunidades, riesgos, matriz de prioridades y plan de acción listo para aplicar.
            </p>
          </div>
          <PrimaryButton variant="secondary" onClick={() => generatePdfReport(activeProject, 'executive')}>
            <FileText className="w-4 h-4 text-[#A6192E] dark:text-[#E14D63]" />
            Descargar Informe Ejecutivo (PDF)
          </PrimaryButton>
        </div>
      </div>

      {/* Datasets, Excel & Project Backup */}
      <div className="rounded-2xl border border-[#E4E4E7] dark:border-[#242733] bg-white dark:bg-[#13151C] p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-[#171717] dark:text-[#F4F4F6]">
              Exportación de base activa, estadísticas y configuración
            </h2>
            <p className="text-xs text-[#71717A] dark:text-[#A1A1AA] mt-0.5">
              Descarga la base procesada, libros multipestaña en Excel o respaldo íntegro del proyecto.
            </p>
          </div>
          {targetTable && (
            <div className="px-3 py-1.5 text-xs font-mono rounded-lg border border-[#E4E4E7] dark:border-[#2C303F] bg-[#FAF9F7] dark:bg-[#0B0C10]">
              {targetTable.name} (v{targetTable.version} · {targetTable.rowCount} filas)
            </div>
          )}
        </div>

        <div className="flex flex-wrap gap-3 pt-1">
          <PrimaryButton
            variant="secondary"
            disabled={!targetTable}
            onClick={() => targetTable && exportTableToCsv(targetTable)}
          >
            <FileDown className="w-4 h-4" />
            Exportar base procesada (CSV)
          </PrimaryButton>
          <PrimaryButton
            variant="secondary"
            disabled={!targetTable}
            onClick={() => targetTable && exportStatsToExcel(activeProject, targetTable)}
          >
            <FileSpreadsheet className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
            Exportar diccionario, estadísticas, KPIs y modelos (Excel)
          </PrimaryButton>
          <PrimaryButton variant="secondary" onClick={() => exportProjectJson(activeProject)}>
            <FileDown className="w-4 h-4" />
            Exportar configuración completa (JSON)
          </PrimaryButton>
        </div>
      </div>

      {/* ML Artifacts */}
      {activeProject.modelRuns.length > 0 && (
        <div className="rounded-2xl border border-[#E4E4E7] dark:border-[#242733] bg-white dark:bg-[#13151C] p-6 space-y-4">
          <h2 className="text-base font-semibold text-[#171717] dark:text-[#F4F4F6]">
            Artefactos individuales de Machine Learning
          </h2>
          <div className="divide-y divide-[#E4E4E7] dark:divide-[#242733]">
            {activeProject.modelRuns.map((run) => {
              const tbl = activeProject.tables[0];
              return (
                <div key={run.id} className="py-3.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 text-sm">
                  <div>
                    <div className="font-medium text-[#171717] dark:text-[#F4F4F6]">{run.name}</div>
                    <div className="text-xs text-[#71717A] font-mono">
                      {run.algorithm} · {run.tableName}
                    </div>
                  </div>
                  <PrimaryButton
                    variant="secondary"
                    onClick={() => exportModelArtifactCsv(run, tbl)}
                    className="!py-1.5 !px-3 text-xs"
                  >
                    <FileDown className="w-3.5 h-3.5" />
                    {run.algorithm === 'kmeans'
                      ? 'Descargar centroides / asignaciones (CSV)'
                      : run.algorithm === 'apriori'
                        ? 'Descargar reglas (CSV)'
                        : 'Descargar métricas (CSV)'}
                  </PrimaryButton>
                </div>
              );
            })}
          </div>
        </div>
      )}

      <ModuleFlowFooter
        stepNumber={10}
        prevModule="assistant"
        prevLabel="Asistente inteligente"
        nextHint="Has completado el flujo analítico de NEXUS Analytics."
      />
    </div>
  );
}
