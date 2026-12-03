import React, { useRef, useState } from 'react';
import {
  ArrowRight,
  BarChart3,
  Briefcase,
  Cpu,
  Database,
  FileDown,
  FileUp,
  FolderOpen,
  Layers,
  LineChart,
  Plus,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { useNexus } from '../../context/NexusContext';
import { exportProjectJson } from '../../engine/exportEngine';
import { ModuleId, SectorId } from '../../types/nexus';
import { CrispDmMap } from '../layout/CrispDmMap';
import { GuidedBanner, ModuleFlowFooter, PrimaryButton, SectionHeader, StatusNotice } from '../ui/CommonUi';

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

const QUICK_ACCESS_MODULES: Array<{
  id: ModuleId;
  num: string;
  title: string;
  desc: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'business', num: '02', title: 'Negocio y reglas', desc: 'Objetivos y viabilidad', icon: Briefcase },
  { id: 'data', num: '03', title: 'Carga y comprensión', desc: 'Base única y diccionario', icon: Database },
  { id: 'eda', num: '04', title: 'Exploratorio (EDA)', desc: 'Correlaciones y KPIs', icon: BarChart3 },
  { id: 'ml', num: '06', title: 'Machine Learning', desc: '6 modelos reales', icon: Cpu },
  { id: 'bi', num: '08', title: 'Inteligencia BI', desc: 'Estrategias y acción', icon: LineChart },
  { id: 'reports', num: '10', title: 'Informes PDF/XLSX', desc: 'Entrega trazable', icon: FileDown },
];

export function HomeModule() {
  const {
    projects,
    activeProject,
    createProject,
    selectProject,
    deleteProject,
    importProjectJson,
    setActiveModule,
    settings,
    openNewProjectModal,
    setOpenNewProjectModal,
  } = useNexus();

  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [sector, setSector] = useState<SectorId>('Financiero');
  const [customSector, setCustomSector] = useState('');
  const [companyName, setCompanyName] = useState('');
  const [demoChoice, setDemoChoice] = useState<'financial' | 'gastronomy' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const importInputRef = useRef<HTMLInputElement | null>(null);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setError('El nombre del proyecto es obligatorio.');
      return;
    }
    setError(null);
    await createProject({
      name: name.trim(),
      description: description.trim(),
      sector,
      customSector: sector === 'Otro' ? customSector.trim() : undefined,
      companyName: companyName.trim(),
      withDemoData: demoChoice,
    });
    setOpenNewProjectModal(false);
    setName('');
    setDescription('');
    setCompanyName('');
    setDemoChoice(null);
    setActiveModule(demoChoice ? 'data' : 'business');
  };

  const handleLaunchDemo = async (type: 'financial' | 'gastronomy') => {
    await createProject({
      name: type === 'financial' ? 'Caso Financiero COFINFAD (Demo)' : 'Caso Gastronomía Bistró (Demo)',
      description:
        type === 'financial'
          ? 'Base única sintética del sector financiero con perfiles y comportamiento transaccional 2023.'
          : 'Base única sintética en gastronomía con comensales, consumos y productos para combos y segmentación.',
      sector: type === 'financial' ? 'Financiero' : 'Gastronomía',
      withDemoData: type,
    });
    setActiveModule('data');
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const txt = await file.text();
      await importProjectJson(txt);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo importar el archivo.');
    }
    e.target.value = '';
  };

  const activeTable = activeProject?.tables[0] ?? null;
  const totalRows = activeTable ? activeTable.rowCount : 0;
  const totalCols = activeTable ? activeTable.columns.length : 0;
  const avgQuality = activeTable ? Math.round(activeTable.qualityScore) : null;

  return (
    <div className="space-y-6">
      <SectionHeader
        kicker="NEXUS Workspace"
        title="Bienvenido al centro analítico"
        subtitle="Gestiona proyectos, inicia análisis con datos propios o casos demostrativos y monitorea el avance metodológico CRISP-DM."
        actions={
          <>
            <input
              ref={importInputRef}
              type="file"
              accept=".json"
              onChange={handleImportFile}
              className="hidden"
            />
            <PrimaryButton variant="secondary" onClick={() => importInputRef.current?.click()}>
              <FileUp className="w-4 h-4" />
              Importar proyecto
            </PrimaryButton>
            <PrimaryButton onClick={() => setOpenNewProjectModal(true)}>
              <Plus className="w-4 h-4" />
              Crear proyecto
            </PrimaryButton>
          </>
        }
      />

      {error && <StatusNotice variant="error" message={error} />}

      <GuidedBanner
        title="Bienvenido al flujo metodológico CRISP-DM"
        description={
          settings.mode === 'guided'
            ? 'Estás en Modo Guiado: cada módulo te explicará qué hace, qué supuestos estadísticos exige y cómo interpretar resultados antes de tomar decisiones empresariales. Puedes cambiar a Modo Profesional en la barra superior en cualquier momento sin perder tu progreso.'
            : ''
        }
        items={[
          'Define tu negocio, objetivos y reglas en Comprensión del negocio.',
          'Carga tu base de datos (o genera una base sintética) y revisa el diccionario inteligente.',
          'Ejecuta análisis exploratorio, preparación sin Data Leakage y modelos ML.',
          'Evalúa, reutiliza resultados entre modelos y exporta informes PDF/Excel.',
        ]}
      />

      {/* Row 1: Balanced 12-Col Split — Active Project Overview (7) + Quick Module Access (5) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        <div className="lg:col-span-7 rounded-2xl border border-[#E4E4E7] dark:border-[#242733] bg-white dark:bg-[#13151C] p-6 flex flex-col justify-between">
          {activeProject ? (
            <>
              <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3 mb-5">
                <div>
                  <div className="text-xs text-[#71717A] dark:text-[#A1A1AA]">
                    Proyecto activo · {activeProject.business.sector} · Actualizado{' '}
                    {new Date(activeProject.updatedAt).toLocaleDateString('es-CO')}
                  </div>
                  <h2 className="text-lg font-bold text-[#171717] dark:text-[#F4F4F6] mt-0.5">
                    {activeProject.name}
                  </h2>
                </div>
                <div className="flex items-center gap-2 shrink-0 flex-wrap">
                  <PrimaryButton
                    variant="secondary"
                    onClick={() => exportProjectJson(activeProject)}
                    className="!py-1.5 !px-3 text-xs"
                  >
                    Respaldar JSON
                  </PrimaryButton>
                  <PrimaryButton
                    onClick={() => setActiveModule(activeProject.tables.length === 0 ? 'data' : 'eda')}
                    className="!py-1.5 !px-3 text-xs"
                  >
                    Continuar flujo
                    <ArrowRight className="w-3.5 h-3.5" />
                  </PrimaryButton>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pt-4 border-t border-[#E4E4E7] dark:border-[#242733]">
                <div>
                  <div className="text-xs text-[#71717A] dark:text-[#A1A1AA]">Base activa</div>
                  <div className="text-sm font-bold truncate mt-1.5" title={activeTable?.name || 'Sin base'}>
                    {activeTable ? activeTable.name : 'Pendiente'}
                  </div>
                </div>
                <div>
                  <div className="text-xs text-[#71717A] dark:text-[#A1A1AA]">Registros</div>
                  <div className="text-2xl font-bold font-mono tabular-nums mt-1">
                    {totalRows.toLocaleString('es-CO')}
                  </div>
                </div>
                <div>
                  <div className="text-xs text-[#71717A] dark:text-[#A1A1AA]">Variables</div>
                  <div className="text-2xl font-bold font-mono tabular-nums mt-1">{totalCols}</div>
                </div>
                <div>
                  <div className="text-xs text-[#71717A] dark:text-[#A1A1AA]">Calidad</div>
                  <div className="text-2xl font-bold font-mono tabular-nums mt-1">
                    {avgQuality !== null ? `${avgQuality}%` : 'Sin datos'}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 mt-4 pt-4 border-t border-[#E4E4E7]/70 dark:border-[#242733] text-xs">
                <div>
                  <span className="text-[#71717A] block">Transformaciones</span>
                  <span className="font-mono tabular-nums font-semibold text-sm">
                    {activeProject.transformations.length}
                  </span>
                </div>
                <div>
                  <span className="text-[#71717A] block">Modelos ML</span>
                  <span className="font-mono tabular-nums font-semibold text-sm">{activeProject.modelRuns.length}</span>
                </div>
                <div>
                  <span className="text-[#71717A] block">Preguntas</span>
                  <span className="font-mono tabular-nums font-semibold text-sm">{activeProject.business.questions.length}</span>
                </div>
                <div>
                  <span className="text-[#71717A] block">Estrategias</span>
                  <span className="font-mono tabular-nums font-semibold text-sm">{activeProject.strategies.length}</span>
                </div>
              </div>
            </>
          ) : (
            <div className="py-6 flex flex-col justify-between h-full">
              <div>
                <div className="text-xs font-medium text-[#A6192E] dark:text-[#E14D63] mb-1">
                  Primeros pasos
                </div>
                <h2 className="text-xl font-bold">Inicia un proyecto analítico</h2>
                <p className="mt-2 text-sm text-[#71717A] dark:text-[#A1A1AA] max-w-lg leading-relaxed">
                  Crea un proyecto para cargar tus propias bases en CSV o Excel, importa un respaldo JSON previo o selecciona uno de los casos demostrativos.
                </p>
              </div>
              <div className="mt-6 flex flex-wrap gap-3">
                <PrimaryButton onClick={() => setOpenNewProjectModal(true)}>
                  <Plus className="w-4 h-4" />
                  Crear proyecto nuevo
                </PrimaryButton>
                <PrimaryButton variant="secondary" onClick={() => importInputRef.current?.click()}>
                  <FileUp className="w-4 h-4" />
                  Importar respaldo JSON
                </PrimaryButton>
              </div>
            </div>
          )}
        </div>

        {/* Quick Module Shortcuts */}
        <div className="lg:col-span-5 rounded-2xl border border-[#E4E4E7] dark:border-[#242733] bg-white dark:bg-[#13151C] p-5 flex flex-col justify-between">
          <div className="mb-3">
            <h2 className="text-sm font-semibold">Accesos rápidos del espacio de trabajo</h2>
            <p className="text-xs text-[#71717A] dark:text-[#A1A1AA]">
              Salta directamente a cualquier etapa operativa
            </p>
          </div>
          <div className="grid grid-cols-2 gap-2.5">
            {QUICK_ACCESS_MODULES.map((m) => {
              const Icon = m.icon;
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setActiveModule(m.id)}
                  className="text-left p-3 rounded-xl border border-[#E4E4E7] dark:border-[#242733] bg-[#FAF9F7] dark:bg-[#181B24] hover:border-[#A6192E]/50 transition-colors group"
                >
                  <div className="flex items-center justify-between">
                    <Icon className="w-4 h-4 text-[#A6192E] dark:text-[#E14D63]" />
                    <span className="font-mono text-[11px] text-[#71717A]">{m.num}</span>
                  </div>
                  <div className="text-xs font-semibold mt-2 truncate group-hover:text-[#A6192E] dark:group-hover:text-[#E14D63]">
                    {m.title}
                  </div>
                  <div className="text-[11px] text-[#71717A] truncate">{m.desc}</div>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Row 2: Interactive CRISP-DM Process Map when project is active */}
      {activeProject && <CrispDmMap />}

      {/* Row 3: Balanced 12-Col Split — Recent Projects (7) + Compact Use Cases Explorer (5) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-7 rounded-2xl border border-[#E4E4E7] dark:border-[#242733] bg-white dark:bg-[#13151C] p-5">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-sm font-semibold">Proyectos recientes ({projects.length})</h2>
          </div>
          {projects.length === 0 ? (
            <p className="text-xs text-[#71717A] dark:text-[#A1A1AA] py-4">
              Aún no tienes proyectos guardados en el navegador. Crea un proyecto nuevo o inicia un caso de demostración.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead>
                  <tr className="border-b border-[#E4E4E7] dark:border-[#242733] text-[#71717A] dark:text-[#A1A1AA]">
                    <th className="py-2 pr-3 font-medium">Proyecto</th>
                    <th className="py-2 px-3 font-medium">Sector</th>
                    <th className="py-2 px-3 font-medium text-right">Base</th>
                    <th className="py-2 px-3 font-medium text-right">Modelos</th>
                    <th className="py-2 pl-3 font-medium text-right">Acciones</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E4E4E7] dark:divide-[#242733]">
                  {projects.map((p) => {
                    const isCurrent = p.id === activeProject?.id;
                    return (
                      <tr key={p.id} className="hover:bg-[#FAF9F7] dark:hover:bg-[#181B24] transition-colors">
                        <td className="py-2.5 pr-3">
                          <div className="font-medium text-[#171717] dark:text-[#F4F4F6]">
                            {p.name}
                            {isCurrent && (
                              <span className="ml-2 text-[11px] text-[#A6192E] dark:text-[#E14D63] font-semibold">
                                Activo
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-[#71717A] truncate max-w-[230px]">
                            {p.description || 'Sin descripción'}
                          </div>
                        </td>
                        <td className="py-2.5 px-3 text-[#52525B] dark:text-[#A1A1AA]">{p.business.sector}</td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                          {p.tables.length > 0 ? 'Cargada' : 'Sin base'}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums">{p.modelRuns.length}</td>
                        <td className="py-2.5 pl-3 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => selectProject(p.id)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded-md border border-[#E4E4E7] dark:border-[#2C303F] hover:border-[#A6192E]"
                            >
                              <FolderOpen className="w-3 h-3" />
                              Abrir
                            </button>
                            <button
                              type="button"
                              onClick={() => deleteProject(p.id)}
                              title="Eliminar proyecto"
                              className="p-1.5 text-[#71717A] hover:text-red-600 rounded-md"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Compact "Explorar casos de uso" Section */}
        <div className="lg:col-span-5 rounded-2xl border border-[#E4E4E7] dark:border-[#242733] bg-white dark:bg-[#13151C] p-5 space-y-3">
          <div>
            <h2 className="text-sm font-semibold">Explorar casos de uso</h2>
            <p className="text-xs text-[#71717A] dark:text-[#A1A1AA]">
              Demostraciones compactas con base única sintética etiquetada para probar EDA, boxplots y los 6 modelos ML.
            </p>
          </div>

          <div className="p-3.5 rounded-xl border border-[#E4E4E7] dark:border-[#242733] bg-[#FAF9F7] dark:bg-[#181B24] flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="text-[11px] text-[#71717A]">Finanzas · Base única sintética</div>
              <div className="text-xs font-semibold truncate mt-0.5">Caso COFINFAD (Clientes y Transacciones)</div>
            </div>
            <PrimaryButton
              variant="secondary"
              onClick={() => handleLaunchDemo('financial')}
              className="!py-1.5 !px-3 text-xs shrink-0"
            >
              <Sparkles className="w-3.5 h-3.5 text-[#A6192E]" />
              Iniciar
            </PrimaryButton>
          </div>

          <div className="p-3.5 rounded-xl border border-[#E4E4E7] dark:border-[#242733] bg-[#FAF9F7] dark:bg-[#181B24] flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="text-[11px] text-[#71717A]">Gastronomía · Base única sintética</div>
              <div className="text-xs font-semibold truncate mt-0.5">Caso Restaurante (Comensales y Combos)</div>
            </div>
            <PrimaryButton
              variant="secondary"
              onClick={() => handleLaunchDemo('gastronomy')}
              className="!py-1.5 !px-3 text-xs shrink-0"
            >
              <Layers className="w-3.5 h-3.5 text-[#A6192E]" />
              Iniciar
            </PrimaryButton>
          </div>

          <div className="pt-2 border-t border-[#E4E4E7] dark:border-[#242733] flex items-center justify-between gap-3 text-xs">
            <span className="text-[#71717A]">¿Otro sector (Retail, Salud, Logística)?</span>
            <button
              type="button"
              onClick={() => setOpenNewProjectModal(true)}
              className="font-semibold text-[#A6192E] dark:text-[#E14D63] hover:underline whitespace-nowrap"
            >
              Configurar proyecto
            </button>
          </div>
        </div>
      </div>

      {/* Create Project Modal */}
      {openNewProjectModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/45 backdrop-blur-[1px]">
          <form
            onSubmit={handleCreate}
            className="w-full max-w-lg rounded-2xl border border-[#E4E4E7] dark:border-[#262934] bg-white dark:bg-[#14161D] p-6 space-y-4"
          >
            <h2 className="text-lg font-semibold">Crear nuevo proyecto analítico</h2>

            <div>
              <label className="block text-xs font-medium mb-1">Nombre del proyecto *</label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Ej. Segmentación y Retención Q4"
                className="w-full px-3 py-2 text-sm rounded-lg border border-[#E4E4E7] dark:border-[#2E3240] bg-[#FAF9F7] dark:bg-[#0B0C10]"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium mb-1">Empresa / Organización</label>
                <input
                  type="text"
                  value={companyName}
                  onChange={(e) => setCompanyName(e.target.value)}
                  placeholder="Ej. Organización Andina S.A."
                  className="w-full px-3 py-2 text-sm rounded-lg border border-[#E4E4E7] dark:border-[#2E3240] bg-[#FAF9F7] dark:bg-[#0B0C10]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Sector económico *</label>
                <select
                  value={sector}
                  onChange={(e) => setSector(e.target.value as SectorId)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-[#E4E4E7] dark:border-[#2E3240] bg-[#FAF9F7] dark:bg-[#0B0C10]"
                >
                  {SECTORS.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {sector === 'Otro' && (
              <div>
                <label className="block text-xs font-medium mb-1">Especifica el sector</label>
                <input
                  type="text"
                  value={customSector}
                  onChange={(e) => setCustomSector(e.target.value)}
                  placeholder="Ej. Energía renovable"
                  className="w-full px-3 py-2 text-sm rounded-lg border border-[#E4E4E7] dark:border-[#2E3240] bg-[#FAF9F7] dark:bg-[#0B0C10]"
                />
              </div>
            )}

            <div>
              <label className="block text-xs font-medium mb-1">Descripción breve</label>
              <textarea
                rows={2}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Contexto inicial del proyecto y propósito del análisis..."
                className="w-full px-3 py-2 text-sm rounded-lg border border-[#E4E4E7] dark:border-[#2E3240] bg-[#FAF9F7] dark:bg-[#0B0C10]"
              />
            </div>

            <div>
              <label className="block text-xs font-medium mb-1">Datos iniciales (opcional)</label>
              <div className="grid grid-cols-3 gap-2 text-xs">
                {[
                  { id: null, label: 'Proyecto vacío (cargar CSV/XLSX)' },
                  { id: 'financial' as const, label: 'Demo Financiero (Sintético)' },
                  { id: 'gastronomy' as const, label: 'Demo Gastronomía (Sintético)' },
                ].map((opt) => (
                  <button
                    key={String(opt.id)}
                    type="button"
                    onClick={() => setDemoChoice(opt.id)}
                    className={`p-2.5 rounded-lg border text-left transition-colors ${
                      demoChoice === opt.id
                        ? 'border-[#A6192E] bg-[#A6192E]/10 text-[#A6192E] dark:text-[#E14D63] font-medium'
                        : 'border-[#E4E4E7] dark:border-[#2E3240]'
                    }`}
                  >
                    <Database className="w-3.5 h-3.5 mb-1" />
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <PrimaryButton variant="secondary" onClick={() => setOpenNewProjectModal(false)}>
                Cancelar
              </PrimaryButton>
              <PrimaryButton type="submit">Crear proyecto</PrimaryButton>
            </div>
          </form>
        </div>
      )}

      <ModuleFlowFooter
        stepNumber={1}
        nextModule="business"
        nextLabel="Ir a Comprensión del negocio"
        nextHint={
          activeProject
            ? 'Define el contexto del negocio o continúa directamente a cargar tu base de datos.'
            : 'Crea o selecciona un proyecto para comenzar el recorrido analítico.'
        }
        nextDisabledReason={!activeProject ? 'Crea o selecciona un proyecto arriba para avanzar al módulo 02.' : undefined}
      />
    </div>
  );
}
