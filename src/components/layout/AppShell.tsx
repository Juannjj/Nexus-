import React, { useState } from 'react';
import {
  ArrowLeft,
  BarChart3,
  Bot,
  Briefcase,
  ChevronRight,
  Cpu,
  Database,
  FileDown,
  GitCompare,
  Home,
  LineChart,
  Menu,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Settings,
  SlidersHorizontal,
  Sun,
  X,
} from 'lucide-react';
import { useNexus } from '../../context/NexusContext';
import { ModuleId } from '../../types/nexus';
import { AssistantDrawer } from '../assistant/AssistantDrawer';
import { NexusMark, PrimaryButton } from '../ui/CommonUi';

const NAV_ITEMS: Array<{
  id: ModuleId;
  num: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'home', num: '01', label: 'Inicio', icon: Home },
  { id: 'business', num: '02', label: 'Comprensión del negocio', icon: Briefcase },
  { id: 'data', num: '03', label: 'Carga y comprensión de datos', icon: Database },
  { id: 'eda', num: '04', label: 'Análisis exploratorio', icon: BarChart3 },
  { id: 'preparation', num: '05', label: 'Preparación de datos', icon: SlidersHorizontal },
  { id: 'ml', num: '06', label: 'Machine Learning', icon: Cpu },
  { id: 'evaluation', num: '07', label: 'Evaluación de modelos', icon: GitCompare },
  { id: 'bi', num: '08', label: 'Inteligencia de negocios', icon: LineChart },
  { id: 'assistant', num: '09', label: 'Asistente IA', icon: Bot },
  { id: 'reports', num: '10', label: 'Informes y exportación', icon: FileDown },
];

export function AppShell({ children }: { children: React.ReactNode }) {
  const {
    setEnvironment,
    projects,
    activeProject,
    selectProject,
    setOpenNewProjectModal,
    activeModule,
    setActiveModule,
    settings,
    setMode,
    setTheme,
    updateSettings,
    processingState,
    setAssistantOpen,
    crispProgressPct,
  } = useNexus();

  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);

  const staleModelsCount = activeProject?.modelRuns.filter((m) => m.isStale).length ?? 0;
  const activeNavItem = NAV_ITEMS.find((n) => n.id === activeModule) || NAV_ITEMS[0];

  const handleProjectSelectChange = async (value: string) => {
    if (value === '__new__') {
      setActiveModule('home');
      setOpenNewProjectModal(true);
      return;
    }
    if (value) {
      await selectProject(value);
    }
  };

  return (
    <div className="min-h-screen flex bg-[#FAF9F7] dark:bg-[#0B0C10] text-[#171717] dark:text-[#F4F4F6]">
      {/* Desktop Collapsible Signature Sidebar (Deep Charcoal-Burgundy Surface) */}
      <aside
        className={`hidden lg:flex flex-col shrink-0 border-r border-[#2A1D21] dark:border-[#222530] bg-gradient-to-b from-[#240B12] via-[#171717] to-[#171717] dark:from-[#161117] dark:via-[#111319] dark:to-[#111319] text-white transition-all duration-200 ${
          sidebarCollapsed ? 'w-[74px]' : 'w-[278px]'
        }`}
      >
        <div className="h-14 px-4 flex items-center justify-between border-b border-white/10 shrink-0">
          {!sidebarCollapsed && (
            <button
              type="button"
              onClick={() => setActiveModule('home')}
              className="inline-flex items-center gap-2.5 text-sm font-bold tracking-tight text-white whitespace-nowrap truncate"
            >
              <NexusMark className="w-6 h-6 shrink-0" light />
              <span>
                NEXUS <span className="text-[#E14D63]">Analytics</span>
              </span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setSidebarCollapsed((c) => !c)}
            aria-label={sidebarCollapsed ? 'Expandir menú' : 'Colapsar menú'}
            className="p-1.5 rounded-lg text-white/65 hover:text-white hover:bg-white/10 mx-auto lg:mx-0 transition-colors"
          >
            {sidebarCollapsed ? <PanelLeftOpen className="w-4 h-4" /> : <PanelLeftClose className="w-4 h-4" />}
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto p-2.5 space-y-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeModule === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveModule(item.id)}
                title={item.label}
                className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-[13px] font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-[#A6192E] text-white'
                    : 'text-white/70 hover:text-white hover:bg-white/[0.08]'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                {!sidebarCollapsed && (
                  <span className="truncate">
                    <span className={`font-mono text-[11px] mr-1.5 ${active ? 'text-white/85' : 'text-white/45'}`}>
                      {item.num}
                    </span>
                    {item.label}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="border-t border-white/10 p-3 space-y-3">
          {!sidebarCollapsed && (
            <div className="px-1 text-xs text-white/70">
              <div className="flex items-center justify-between mb-1.5">
                <span>Progreso CRISP-DM</span>
                <span className="font-mono tabular-nums font-semibold text-white">
                  {crispProgressPct}%
                </span>
              </div>
              <div className="h-1.5 rounded-full bg-white/15 overflow-hidden">
                <div
                  className="h-full bg-[#A6192E] transition-all duration-300"
                  style={{ width: `${crispProgressPct}%` }}
                />
              </div>
            </div>
          )}

          <button
            type="button"
            onClick={() => setEnvironment('landing')}
            title="Volver a la página de presentación"
            className="w-full flex items-center justify-center lg:justify-start gap-2.5 px-3 py-2 rounded-lg text-xs font-medium text-white/65 hover:text-white hover:bg-white/10 transition-colors whitespace-nowrap"
          >
            <ArrowLeft className="w-3.5 h-3.5 shrink-0" />
            {!sidebarCollapsed && <span>Página de presentación</span>}
          </button>
        </div>
      </aside>

      {/* Mobile Drawer Nav */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="w-72 bg-[#171717] text-white h-full border-r border-white/10 flex flex-col">
            <div className="h-14 px-4 flex items-center justify-between border-b border-white/10">
              <span className="inline-flex items-center gap-2 text-sm font-bold">
                <NexusMark className="w-6 h-6" light />
                <span>
                  NEXUS <span className="text-[#E14D63]">Analytics</span>
                </span>
              </span>
              <button type="button" onClick={() => setMobileNavOpen(false)} className="p-1.5 text-white/70">
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex-1 overflow-y-auto p-3 space-y-1">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = activeModule === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setActiveModule(item.id);
                      setMobileNavOpen(false);
                    }}
                    className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium ${
                      active ? 'bg-[#A6192E] text-white' : 'text-white/75 hover:bg-white/10'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span className="truncate">
                      {item.num}. {item.label}
                    </span>
                  </button>
                );
              })}
            </nav>
            <div className="p-3 border-t border-white/10">
              <button
                type="button"
                onClick={() => {
                  setEnvironment('landing');
                  setMobileNavOpen(false);
                }}
                className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-xs text-white/75 hover:bg-white/10"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Página de presentación</span>
              </button>
            </div>
          </div>
          <div className="flex-1 bg-black/50" onClick={() => setMobileNavOpen(false)} />
        </div>
      )}

      {/* Main Column */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Bar with Breadcrumbs, Project Switcher, Mode, Theme, CRISP Progress & AI */}
        <header className="h-14 px-4 lg:px-6 border-b border-[#E4E4E7] dark:border-[#222530] bg-white dark:bg-[#13151C] flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              aria-label="Abrir navegación"
              className="lg:hidden p-1.5 rounded-lg hover:bg-[#F5F5F7] dark:hover:bg-[#1E212B]"
            >
              <Menu className="w-5 h-5" />
            </button>

            {/* Breadcrumbs */}
            <nav aria-label="Ruta de navegación" className="hidden xl:flex items-center gap-1.5 text-xs text-[#71717A] dark:text-[#A1A1AA] shrink-0">
              <button
                type="button"
                onClick={() => setActiveModule('home')}
                className="hover:text-[#171717] dark:hover:text-[#F4F4F6] transition-colors"
              >
                Workspace
              </button>
              <ChevronRight className="w-3.5 h-3.5 opacity-60" />
              <span className="font-medium text-[#171717] dark:text-[#F4F4F6] whitespace-nowrap">
                {activeNavItem.num}. {activeNavItem.label}
              </span>
            </nav>

            <span aria-hidden="true" className="hidden xl:inline text-[#D4D4D8] dark:text-[#2E3240]">
              /
            </span>

            {/* Interactive Project Selector */}
            <div className="flex items-center gap-2 min-w-0">
              <select
                aria-label="Selector de proyecto"
                value={activeProject?.id || ''}
                onChange={(e) => handleProjectSelectChange(e.target.value)}
                className="max-w-[190px] sm:max-w-[230px] px-2.5 py-1.5 text-xs font-medium rounded-lg border border-[#E4E4E7] dark:border-[#2A2E3D] bg-[#FAF9F7] dark:bg-[#0B0C10] text-[#171717] dark:text-[#F4F4F6] truncate focus:outline-none focus:ring-2 focus:ring-[#A6192E]"
              >
                {!activeProject && <option value="">Seleccionar proyecto...</option>}
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
                <option value="__new__">+ Crear nuevo proyecto</option>
              </select>

              {activeProject && (
                <div className="hidden md:flex items-center gap-2 text-xs text-[#71717A] dark:text-[#A1A1AA] truncate">
                  <span className="truncate max-w-[120px]">
                    {activeProject.business.sector === 'Otro'
                      ? activeProject.business.customSector || 'Otro sector'
                      : activeProject.business.sector}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums whitespace-nowrap">
                    CRISP-DM {crispProgressPct}%
                  </span>
                </div>
              )}

              {processingState && (
                <span className="text-xs text-[#A6192E] dark:text-[#E14D63] font-medium truncate">
                  · {processingState}
                </span>
              )}

              {staleModelsCount > 0 && !processingState && (
                <button
                  type="button"
                  onClick={() => setActiveModule('evaluation')}
                  className="hidden 2xl:inline text-xs text-amber-600 dark:text-amber-400 hover:underline whitespace-nowrap"
                >
                  · {staleModelsCount} modelo(s) por recalcular
                </button>
              )}
            </div>
          </div>

          {/* Right Controls */}
          <div className="flex items-center gap-2 shrink-0">
            <div
              role="group"
              aria-label="Modo de experiencia"
              className="hidden sm:flex items-center p-0.5 rounded-lg bg-[#F5F5F7] dark:bg-[#1A1D27] border border-[#E4E4E7] dark:border-[#2A2E3D]"
            >
              <button
                type="button"
                onClick={() => setMode('guided')}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  settings.mode === 'guided'
                    ? 'bg-white dark:bg-[#13151C] text-[#171717] dark:text-[#F4F4F6] shadow-xs'
                    : 'text-[#71717A] dark:text-[#A1A1AA] hover:text-[#171717] dark:hover:text-[#F4F4F6]'
                }`}
              >
                Guiado
              </button>
              <button
                type="button"
                onClick={() => setMode('professional')}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  settings.mode === 'professional'
                    ? 'bg-white dark:bg-[#13151C] text-[#171717] dark:text-[#F4F4F6] shadow-xs'
                    : 'text-[#71717A] dark:text-[#A1A1AA] hover:text-[#171717] dark:hover:text-[#F4F4F6]'
                }`}
              >
                Profesional
              </button>
            </div>

            <button
              type="button"
              onClick={() => setTheme(settings.theme === 'light' ? 'dark' : 'light')}
              aria-label="Cambiar tema visual"
              title="Cambiar tema claro/oscuro"
              className="p-2 rounded-lg border border-[#E4E4E7] dark:border-[#2A2E3D] text-[#52525B] dark:text-[#A1A1AA] hover:text-[#171717] dark:hover:text-[#F4F4F6] hover:bg-[#F5F5F7] dark:hover:bg-[#1E212B] transition-colors"
            >
              {settings.theme === 'light' ? <Moon className="w-4 h-4" /> : <Sun className="w-4 h-4" />}
            </button>

            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              aria-label="Configuración"
              title="Configuración del entorno"
              className="p-2 rounded-lg border border-[#E4E4E7] dark:border-[#2A2E3D] text-[#52525B] dark:text-[#A1A1AA] hover:text-[#171717] dark:hover:text-[#F4F4F6] hover:bg-[#F5F5F7] dark:hover:bg-[#1E212B] transition-colors"
            >
              <Settings className="w-4 h-4" />
            </button>

            <PrimaryButton onClick={() => setAssistantOpen(true)} className="!py-1.5 !px-3 text-xs">
              <Bot className="w-3.5 h-3.5" />
              <span className="hidden md:inline">Asistente IA</span>
            </PrimaryButton>
          </div>
        </header>

        {/* Main Viewport */}
        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1440px] w-full mx-auto animate-settle">
          {children}
        </main>
      </div>

      {/* Global Slide-Over AI Drawer */}
      <AssistantDrawer />

      {/* Settings Modal */}
      {settingsOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/45 backdrop-blur-[1px]">
          <div className="w-full max-w-md rounded-2xl border border-[#E4E4E7] dark:border-[#262934] bg-white dark:bg-[#14161D] p-6 space-y-5">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-semibold">Configuración de NEXUS Analytics</h2>
              <button type="button" onClick={() => setSettingsOpen(false)} className="p-1 text-[#71717A] hover:text-[#171717] dark:hover:text-white">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-4 text-sm">
              <div>
                <label className="block text-xs font-medium mb-1">Modo de experiencia</label>
                <select
                  value={settings.mode}
                  onChange={(e) => setMode(e.target.value as 'guided' | 'professional')}
                  className="w-full px-3 py-2 rounded-lg border border-[#E4E4E7] dark:border-[#2E3240] bg-[#FAF9F7] dark:bg-[#0B0C10]"
                >
                  <option value="guided">Modo Guiado (explicaciones paso a paso)</option>
                  <option value="professional">Modo Profesional (acceso directo y compacto)</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium mb-1">
                  Límite de muestreo en archivos masivos (filas en memoria)
                </label>
                <input
                  type="number"
                  min={500}
                  max={50000}
                  step={500}
                  value={settings.largeFileSampleSize}
                  onChange={(e) => updateSettings({ largeFileSampleSize: Number(e.target.value) || 5000 })}
                  className="w-full px-3 py-2 rounded-lg border border-[#E4E4E7] dark:border-[#2E3240] bg-[#FAF9F7] dark:bg-[#0B0C10] font-mono tabular-nums"
                />
                <p className="mt-1 text-xs text-[#71717A]">
                  Para archivos CSV superiores a este umbral se aplica muestreo por reservorio reproducible con divulgación explícita.
                </p>
              </div>

              <div>
                <label className="block text-xs font-medium mb-1">Semilla aleatoria predeterminada</label>
                <input
                  type="number"
                  value={settings.defaultSeed}
                  onChange={(e) => updateSettings({ defaultSeed: Number(e.target.value) || 42 })}
                  className="w-full px-3 py-2 rounded-lg border border-[#E4E4E7] dark:border-[#2E3240] bg-[#FAF9F7] dark:bg-[#0B0C10] font-mono tabular-nums"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              {!activeProject && (
                <PrimaryButton
                  variant="secondary"
                  onClick={() => {
                    setSettingsOpen(false);
                    setActiveModule('home');
                    setOpenNewProjectModal(true);
                  }}
                >
                  <Plus className="w-4 h-4" /> Nuevo proyecto
                </PrimaryButton>
              )}
              <PrimaryButton onClick={() => setSettingsOpen(false)}>Guardar y cerrar</PrimaryButton>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
