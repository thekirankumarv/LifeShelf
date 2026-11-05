import { Suspense } from 'react';
import ItemsPage from '@/components/items/ItemsPage';

export const metadata = { title: 'Personal care' };

export default function PersonalCarePage() {
  return (
    <Suspense>
      <ItemsPage section="care" />
    </Suspense>
  );
}
