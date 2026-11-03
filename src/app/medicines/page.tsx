import { Suspense } from 'react';
import ItemsPage from '@/components/items/ItemsPage';

export const metadata = { title: 'Medicines' };

export default function MedicinesPage() {
  return (
    <Suspense>
      <ItemsPage section="medicine" />
    </Suspense>
  );
}
