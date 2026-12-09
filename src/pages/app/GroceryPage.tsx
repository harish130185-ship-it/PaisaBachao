import React from 'react';
import { useSearchParams } from 'react-router-dom';
import { AppShell } from '@/components/layout/AppShell';
import {
  GroceryCompareWorkspace,
  type GroceryFlowStep,
} from '@/components/grocery/GroceryCompareWorkspace';

export const GroceryPage: React.FC = () => {
  const [searchParams] = useSearchParams();
  const rawStep = searchParams.get('step');
  const initialStep: GroceryFlowStep =
    rawStep === 'prices' || rawStep === 'bill' ? rawStep : 'list';

  return (
    <AppShell>
      <GroceryCompareWorkspace initialStep={initialStep} />
    </AppShell>
  );
};
