import { useAppSelector } from './app/hooks'
import ProductPage from './features/product/ProductPage'

/** The five-screen flow: product -> card + delivery -> summary -> final status -> product. */
export default function App() {
  const step = useAppSelector((state) => state.checkout.step)
  if (step === 'product') return <ProductPage />
  return (
    <main>
      <p>Step: {step}</p>
    </main>
  )
}
