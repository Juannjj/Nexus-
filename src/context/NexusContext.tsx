import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { validateModelEvidence } from '../engine/analyticalIntelligence';
import { uid } from '../engine/dataEngine';
import { generateSyntheticDataset } from '../engine/syntheticGenerator';
import {
  deleteProjectById,
  getLastActiveProjectId,
  getProjectById,
  listProjects,
  loadSettings,
  saveProject,
  saveSettings,
  setLastActiveProjectId,
} from '../services/storage';
import {
  AppSettings,
  CrispDmPhaseId,
  DataTable,
  ExperienceMode,
  ModelRun,
  ModuleId,
  NexusProject,
  SectorId,
  ThemeMode,
} from '../types/nexus';

interface NexusContextValue {
  environment: 'landing' | 'workspace';
  setEnvironment: (env: 'landing' | 'workspace') => void;
  openNewProjectModal: boolean;
  setOpenNewProjectModal: (open: boolean) => void;
  projects: NexusProject[];
  activeProject: NexusProject | null;
  activeModule: ModuleId;
  setActiveModule: (mod: ModuleId) => void;
  settings: AppSettings;
  setMode: (mode: ExperienceMode) => void;
  setTheme: (theme: ThemeMode) => void;
  updateSettings: (partial: Partial<AppSettings>) => void;
  processingState: string | null;
  setProcessingState: (label: string | null) => void;
  assistantOpen: boolean;
  setAssistantOpen: (open: boolean) => void;
  createProject: (params: {
    name: string;
    description: string;
    sector: SectorId;
    customSector?: string;
    companyName?: string;
    withDemoData?: 'financial' | 'gastronomy' | null;
  }) => Promise<NexusProject>;
  selectProject: (id: string) => Promise<void>;
  deleteProject: (id: string) => Promise<void>;
  importProjectJson: (jsonText: string) => Promise<NexusProject>;
  updateActiveProject: (updater: (prev: NexusProject) => NexusProject) => void;
  addTableToProject: (table: DataTable) => void;
  replaceTableInProject: (table: DataTable) => void;
  updateTableInProject: (updatedTable: DataTable, snapshotBefore?: Record<string, unknown>[]) => void;
  addModelRun: (run: ModelRun) => void;
  crispProgressPct: number;
}

const NexusContext = createContext<NexusContextValue | null>(null);

export function createEmptyCrispDm(): NexusProject['crispDm'] {
  return {
    business_understanding: { status: 'active', decisions: [], alerts: [] },
    data_understanding: { status: 'pending', decisions: [], alerts: [] },
    data_preparation: { status: 'pending', decisions: [], alerts: [] },
    modeling: { status: 'pending', decisions: [], alerts: [] },
    evaluation: { status: 'pending', decisions: [], alerts: [] },
    deployment: { status: 'pending', decisions: [], alerts: [] },
  };
}

function recomputeCrispDm(proj: NexusProject): NexusProject['crispDm'] {
  const staleCount = proj.modelRuns.filter((m) => m.isStale).length;
  const hasBusiness = Boolean(
    proj.business.companyName.trim() ||
      proj.business.problemStatement.trim() ||
      proj.business.questions.length > 0 ||
      proj.business.objectives.length > 0
  );
  const activeTable = proj.tables[0];
  const hasData = Boolean(activeTable);
  const hasPrep = proj.transformations.length > 0;
  const hasModels = proj.modelRuns.length > 0;
  const hasEval = proj.modelRuns.some((m) => !m.isStale);
  const hasDeploy = proj.strategies.length > 0;

  return {
    business_understanding: {
      status: hasBusiness ? 'completed' : 'active',
      decisions: proj.business.questions.length > 0 ? [`${proj.business.questions.length} pregunta(s) de negocio`] : [],
      alerts: [],
    },
    data_understanding: {
      status: hasData ? 'completed' : hasBusiness ? 'active' : 'pending',
      decisions: activeTable
        ? [`${activeTable.name} · ${activeTable.rowCount.toLocaleString('es-CO')} filas · ${activeTable.columns.length} variables`]
        : [],
      alerts: [],
    },
    data_preparation: {
      status: hasPrep ? 'completed' : hasData ? 'active' : 'pending',
      decisions: hasPrep ? [`${proj.transformations.length} transformación(es) registrada(s)`] : [],
      alerts: [],
    },
    modeling: {
      status: staleCount > 0 ? 'warning' : hasModels ? 'completed' : hasData ? 'active' : 'pending',
      decisions: hasModels ? [`${proj.modelRuns.length} modelo(s) entrenado(s)`] : [],
      alerts: staleCount > 0 ? [`${staleCount} modelo(s) desactualizado(s) por cambios en datos.`] : [],
    },
    evaluation: {
      status: staleCount > 0 ? 'warning' : hasEval ? 'completed' : hasModels ? 'active' : 'pending',
      decisions: hasEval ? [`Evaluación de ${proj.modelRuns.filter((m) => !m.isStale).length} modelo(s) vigente(s)`] : [],
      alerts: staleCount > 0 ? ['Recalcula los modelos desactualizados antes de comparar.'] : [],
    },
    deployment: {
      status: hasDeploy ? 'completed' : hasEval ? 'active' : 'pending',
      decisions: hasDeploy ? [`${proj.strategies.length} estrategia(s) formulada(s)`] : [],
      alerts: [],
    },
  };
}

export function NexusProvider({ children }: { children: React.ReactNode }) {
  const [environment, setEnvironment] = useState<'landing' | 'workspace'>('landing');
  const [openNewProjectModal, setOpenNewProjectModal] = useState(false);
  const [projects, setProjects] = useState<NexusProject[]>([]);
  const [activeProject, setActiveProject] = useState<NexusProject | null>(null);
  const [activeModule, setActiveModule] = useState<ModuleId>('home');
  const [settings, setSettings] = useState<AppSettings>(() => loadSettings());
  const [processingState, setProcessingState] = useState<string | null>(null);
  const [assistantOpen, setAssistantOpen] = useState(false);

  // Sync dark mode class on <html>
  useEffect(() => {
    const root = document.documentElement;
    if (settings.theme === 'dark') root.classList.add('dark');
    else root.classList.remove('dark');
    saveSettings(settings);
  }, [settings]);

  // Load projects on mount
  useEffect(() => {
    (async () => {
      const list = await listProjects();
      setProjects(list);
      const lastId = getLastActiveProjectId();
      if (lastId) {
        const found = await getProjectById(lastId);
        if (found) setActiveProject(found);
      }
    })();
  }, []);

  const persistActive = useCallback((updated: NexusProject) => {
    const withCrisp: NexusProject = {
      ...updated,
      updatedAt: new Date().toISOString(),
      crispDm: recomputeCrispDm(updated),
    };
    setActiveProject(withCrisp);
    setProjects((prev) => {
      const exists = prev.some((p) => p.id === withCrisp.id);
      const next = exists ? prev.map((p) => (p.id === withCrisp.id ? withCrisp : p)) : [withCrisp, ...prev];
      return next.sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
    });
    saveProject(withCrisp).catch((err) => console.error('Error guardando proyecto en IndexedDB:', err));
  }, []);

  const updateActiveProject = useCallback(
    (updater: (prev: NexusProject) => NexusProject) => {
      setActiveProject((curr) => {
        if (!curr) return curr;
        const next = updater(curr);
        const withCrisp: NexusProject = {
          ...next,
          updatedAt: new Date().toISOString(),
          crispDm: recomputeCrispDm(next),
        };
        setProjects((prev) => {
          const exists = prev.some((p) => p.id === withCrisp.id);
          const arr = exists ? prev.map((p) => (p.id === withCrisp.id ? withCrisp : p)) : [withCrisp, ...prev];
          return arr.sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
        });
        saveProject(withCrisp).catch((err) => console.error('Error guardando proyecto:', err));
        return withCrisp;
      });
    },
    []
  );

  const createProject = useCallback(
    async (params: {
      name: string;
      description: string;
      sector: SectorId;
      customSector?: string;
      companyName?: string;
      withDemoData?: 'financial' | 'gastronomy' | null;
    }) => {
      const now = new Date().toISOString();
      let tables: DataTable[] = [];
      let companyName = params.companyName || params.name;
      let description = params.description;
      let problemStatement = '';
      let objectives: string[] = [];
      let productsServices = '';

      if (params.withDemoData === 'financial') {
        const gen = generateSyntheticDataset({
          sector: 'Financiero',
          rowCount: 450,
          numTables: 1,
          missingRate: 0.03,
          noiseLevel: 0.15,
          seed: settings.defaultSeed,
          startDate: '2023-01-01',
          endDate: '2023-12-31',
        });
        tables = gen.tables.slice(0, 1);
        if (gen.suggestedBusiness) {
          companyName = gen.suggestedBusiness.companyName || companyName;
          description = gen.suggestedBusiness.description || description;
          problemStatement = gen.suggestedBusiness.problemStatement || '';
          objectives = gen.suggestedBusiness.objectives || [];
          productsServices = gen.suggestedBusiness.productsServices || '';
        }
      } else if (params.withDemoData === 'gastronomy') {
        const gen = generateSyntheticDataset({
          sector: 'Gastronomía',
          rowCount: 350,
          numTables: 1,
          missingRate: 0.02,
          noiseLevel: 0.15,
          seed: settings.defaultSeed,
          startDate: '2023-01-01',
          endDate: '2023-12-31',
        });
        tables = gen.tables.slice(0, 1);
        if (gen.suggestedBusiness) {
          companyName = gen.suggestedBusiness.companyName || companyName;
          description = gen.suggestedBusiness.description || description;
          problemStatement = gen.suggestedBusiness.problemStatement || '';
          objectives = gen.suggestedBusiness.objectives || [];
          productsServices = gen.suggestedBusiness.productsServices || '';
        }
      }

      const defaultQuestions =
        params.withDemoData === 'financial'
          ? [
              { id: uid('q'), question: '¿Qué perfiles de clientes existen según su comportamiento transaccional?', suggestedModel: 'K-Means Clustering', suggestedModels: ['K-Means Clustering'], viability: 'pending' as const },
              { id: uid('q'), question: '¿Qué variables están asociadas al ingreso y volumen transaccional?', suggestedModel: 'Regresión Lineal Múltiple', suggestedModels: ['Regresión Lineal Múltiple'], viability: 'pending' as const },
              { id: uid('q'), question: '¿Qué clientes presentan riesgo de inactividad temporal en Q4?', suggestedModel: 'Regresión Logística / Árboles de Decisión', suggestedModels: ['Regresión Logística', 'Árboles de Decisión'], viability: 'pending' as const },
              { id: uid('q'), question: '¿Qué productos financieros suelen coexistir para campañas de cross-selling?', suggestedModel: 'Apriori', suggestedModels: ['Apriori'], viability: 'pending' as const },
            ]
          : params.withDemoData === 'gastronomy'
            ? [
                { id: uid('q'), question: '¿Qué platos y bebidas suelen pedirse juntos en una misma orden?', suggestedModel: 'Apriori', suggestedModels: ['Apriori'], viability: 'pending' as const },
                { id: uid('q'), question: '¿Qué segmentos de comensales existen por visitas y canal?', suggestedModel: 'K-Means Clustering', suggestedModels: ['K-Means Clustering'], viability: 'pending' as const },
              ]
            : [];

      const defaultRules =
        params.withDemoData === 'financial'
          ? [
              {
                id: uid('rul'),
                name: 'Monto transaccional positivo',
                ruleCategory: 'business' as const,
                column: 'monto_total_q1_q3',
                operator: 'gt' as const,
                minValue: 0,
                description: 'Un monto transaccional debe ser estrictamente mayor que cero.',
                confirmed: true,
                source: 'user' as const,
              },
              {
                id: uid('rul'),
                name: 'Límite operativo de segmentos',
                ruleCategory: 'business' as const,
                operator: 'custom' as const,
                description: 'El equipo comercial solamente puede gestionar hasta 4 segmentos diferenciados.',
                confirmed: true,
                source: 'user' as const,
              },
            ]
          : [];

      const proj: NexusProject = {
        id: uid('prj'),
        name: params.name,
        description,
        createdAt: now,
        updatedAt: now,
        business: {
          companyName,
          sector: params.sector,
          customSector: params.customSector,
          description,
          productsServices,
          contextDetail: '',
          problemStatement,
          objectives,
          targetAudience: '',
          constraints: '',
          successCriteria: '',
          questions: defaultQuestions,
          rules: defaultRules,
        },
        tables,
        tableSnapshots: {},
        relationships: [],
        transformations: [],
        kpis: [],
        modelRuns: [],
        strategies: [],
        chatHistory: [],
        crispDm: createEmptyCrispDm(),
      };

      const withCrisp = { ...proj, crispDm: recomputeCrispDm(proj) };
      await saveProject(withCrisp);
      setActiveProject(withCrisp);
      setLastActiveProjectId(withCrisp.id);
      setProjects((prev) => [withCrisp, ...prev]);
      return withCrisp;
    },
    [settings.defaultSeed]
  );

  const selectProject = useCallback(async (id: string) => {
    const found = await getProjectById(id);
    if (found) {
      setActiveProject(found);
      setLastActiveProjectId(found.id);
    }
  }, []);

  const deleteProject = useCallback(
    async (id: string) => {
      await deleteProjectById(id);
      setProjects((prev) => prev.filter((p) => p.id !== id));
      if (activeProject?.id === id) {
        setActiveProject(null);
        setLastActiveProjectId(null);
      }
    },
    [activeProject?.id]
  );

  const importProjectJson = useCallback(
    async (jsonText: string) => {
      const parsed = JSON.parse(jsonText) as NexusProject;
      if (!parsed || !parsed.name || !parsed.business) {
        throw new Error('El archivo JSON no corresponde a un proyecto válido de NEXUS Analytics.');
      }
      const cloned: NexusProject = {
        ...parsed,
        id: uid('prj'),
        name: `${parsed.name} (Importado)`,
        updatedAt: new Date().toISOString(),
      };
      persistActive(cloned);
      setLastActiveProjectId(cloned.id);
      return cloned;
    },
    [persistActive]
  );

  const replaceTableInProject = useCallback(
    (table: DataTable) => {
      updateActiveProject((prev) => ({
        ...prev,
        tables: [table],
        tableSnapshots: {
          [table.id]: table.rows.map((r) => ({ ...r })),
        },
        relationships: [],
        transformations: [],
        edaInterpretation: undefined,
        kpis: [],
        strategies: [],
        executiveSummary: undefined,
        biHasSufficientEvidence: undefined,
        biEvidenceSummary: undefined,
        methodologicalNextSteps: undefined,
        modelRuns: prev.modelRuns.map((m) => ({ ...m, isStale: true })),
      }));
    },
    [updateActiveProject]
  );

  const addTableToProject = useCallback(
    (table: DataTable) => {
      replaceTableInProject(table);
    },
    [replaceTableInProject]
  );

  const updateTableInProject = useCallback(
    (updatedTable: DataTable, snapshotBefore?: Record<string, unknown>[]) => {
      updateActiveProject((prev) => {
        const nextSnapshots = { ...prev.tableSnapshots };
        if (snapshotBefore && !nextSnapshots[updatedTable.id]) {
          nextSnapshots[updatedTable.id] = snapshotBefore;
        }
        // Mark any model trained on an older version of this table as stale!
        const nextModels = prev.modelRuns.map((m) =>
          m.tableId === updatedTable.id && m.tableVersionAtRun < updatedTable.version
            ? { ...m, isStale: true }
            : m
        );
        return {
          ...prev,
          tables: prev.tables.map((t) => (t.id === updatedTable.id ? updatedTable : t)),
          tableSnapshots: nextSnapshots,
          modelRuns: nextModels,
        };
      });
    },
    [updateActiveProject]
  );

  const addModelRun = useCallback(
    (run: ModelRun) => {
      updateActiveProject((prev) => {
        const table = prev.tables.find((t) => t.id === run.tableId) || prev.tables[0];
        const enrichedRun: ModelRun = {
          ...run,
          evidenceValidation: run.evidenceValidation || validateModelEvidence(run, table, prev.business),
        };
        return {
          ...prev,
          modelRuns: [enrichedRun, ...prev.modelRuns],
        };
      });
    },
    [updateActiveProject]
  );

  const setMode = useCallback((mode: ExperienceMode) => {
    setSettings((s) => ({ ...s, mode }));
  }, []);

  const setTheme = useCallback((theme: ThemeMode) => {
    setSettings((s) => ({ ...s, theme }));
  }, []);

  const updateSettings = useCallback((partial: Partial<AppSettings>) => {
    setSettings((s) => ({ ...s, ...partial }));
  }, []);

  const crispProgressPct = activeProject
    ? Math.round(
        (Object.values(activeProject.crispDm).filter((p) => p.status === 'completed').length / 6) * 100
      )
    : 0;

  return (
    <NexusContext.Provider
      value={{
        environment,
        setEnvironment,
        openNewProjectModal,
        setOpenNewProjectModal,
        projects,
        activeProject,
        activeModule,
        setActiveModule,
        settings,
        setMode,
        setTheme,
        updateSettings,
        processingState,
        setProcessingState,
        assistantOpen,
        setAssistantOpen,
        createProject,
        selectProject,
        deleteProject,
        importProjectJson,
        updateActiveProject,
        addTableToProject,
        replaceTableInProject,
        updateTableInProject,
        addModelRun,
        crispProgressPct,
      }}
    >
      {children}
    </NexusContext.Provider>
  );
}

export function useNexus() {
  const ctx = useContext(NexusContext);
  if (!ctx) throw new Error('useNexus must be used within NexusProvider');
  return ctx;
}
