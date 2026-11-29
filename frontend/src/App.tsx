import { useAppSelector } from './app/hooks';
import CheckoutFlow from './features/checkout/CheckoutFlow';
import StatusPage from './features/checkout/StatusPage';
import ProductPage from './features/product/ProductPage';

/** The five-screen flow: product -> card + delivery -> summary -> final status -> product. */
export default function App() {
  const step = useAppSelector((state) => state.checkout.step);
  if (step === 'status') return <StatusPage />;
  return (
    <>
      <div inert={step !== 'product'}>
        <ProductPage />
      </div>
      {/* The card and summary steps open over the product page */}
      <CheckoutFlow />
    </>
  );
}
