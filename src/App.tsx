/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect } from 'react';
import { LandingPage } from './components/landing/LandingPage';
import { AppShell } from './components/layout/AppShell';
import { AssistantModule } from './components/modules/AssistantModule';
import { BiModule } from './components/modules/BiModule';
import { BusinessModule } from './components/modules/BusinessModule';
import { DataModule } from './components/modules/DataModule';
import { EdaModule } from './components/modules/EdaModule';
import { EvaluationModule } from './components/modules/EvaluationModule';
import { HomeModule } from './components/modules/HomeModule';
import { MlModule } from './components/modules/MlModule';
import { PreparationModule } from './components/modules/PreparationModule';
import { ReportsModule } from './components/modules/ReportsModule';
import { NexusProvider, useNexus } from './context/NexusContext';

function ModuleRouter() {
  const { activeModule } = useNexus();

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, [activeModule]);

  switch (activeModule) {
    case 'home':
      return <HomeModule />;
    case 'business':
      return <BusinessModule />;
    case 'data':
      return <DataModule />;
    case 'eda':
      return <EdaModule />;
    case 'preparation':
      return <PreparationModule />;
    case 'ml':
      return <MlModule />;
    case 'evaluation':
      return <EvaluationModule />;
    case 'bi':
      return <BiModule />;
    case 'assistant':
      return <AssistantModule />;
    case 'reports':
      return <ReportsModule />;
    default:
      return <HomeModule />;
  }
}

function EnvironmentRouter() {
  const { environment } = useNexus();

  if (environment === 'landing') {
    return <LandingPage />;
  }

  return (
    <AppShell>
      <ModuleRouter />
    </AppShell>
  );
}

export default function App() {
  return (
    <NexusProvider>
      <EnvironmentRouter />
    </NexusProvider>
  );
}
