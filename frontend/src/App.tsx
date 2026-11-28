import { useAppSelector } from './app/hooks'

/** The five-screen flow: product -> card + delivery -> summary -> final status -> product. */
export default function App() {
  const step = useAppSelector((state) => state.checkout.step)
  return (
    <main>
      <h1>Checkout</h1>
      <p>Step: {step}</p>
    </main>
  )
}
