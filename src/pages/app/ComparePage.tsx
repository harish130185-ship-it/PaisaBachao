import React from 'react';
import { AppShell } from '@/components/layout/AppShell';
import { GroceryCompareWorkspace } from '@/components/grocery/GroceryCompareWorkspace';

export const ComparePage: React.FC = () => (
  <AppShell>
    <GroceryCompareWorkspace initialStep="bill" />
  </AppShell>
);
