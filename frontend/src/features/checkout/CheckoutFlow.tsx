import { useState } from 'react'
import { useAppDispatch, useAppSelector } from '../../app/hooks'
import { resetCheckout, saveForm } from './checkoutSlice'
import CheckoutModal, { type FormResult } from './CheckoutModal'

/**
 * Steps 2 and 3, over the product page. What must not outlive the page (the card token and the
 * accepted contract tokens) is kept here, in component state; the rest of the checkout is in Redux.
 */
export default function CheckoutFlow() {
  const dispatch = useAppDispatch()
  const step = useAppSelector((state) => state.checkout.step)
  const [secured, setSecured] = useState<FormResult | null>(null)

  if (step === 'form') {
    return (
      <CheckoutModal
        onCancel={() => dispatch(resetCheckout())}
        onDone={(result) => {
          setSecured(result)
          dispatch(saveForm({ customer: result.customer, delivery: result.delivery }))
        }}
      />
    )
  }
  // Step 3 (the summary) is built next; until then show which card was secured.
  if (step === 'summary' && secured) return <p>Summary for the {secured.brand} card ending {secured.last4}</p>
  return null
}
