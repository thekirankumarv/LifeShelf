import { Suspense } from 'react';
import ItemsPage from '@/components/items/ItemsPage';

export const metadata = { title: 'Groceries & Household' };

export default function GroceriesPage() {
  return (
    <Suspense>
      <ItemsPage section="grocery" />
    </Suspense>
  );
}
