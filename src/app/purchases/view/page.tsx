import { Suspense } from 'react';
import PurchaseDetail from '@/app/purchases/view/detail';

// Static route (id in the query string) so the page shell can be cached for offline use.
export default function PurchaseViewPage() {
  return (
    <Suspense>
      <PurchaseDetail />
    </Suspense>
  );
}
