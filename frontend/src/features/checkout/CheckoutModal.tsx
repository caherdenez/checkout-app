import { useRef, useState, type FormEvent } from 'react';
import { useGetPaymentTermsQuery } from '../../api/api';
import type { Customer, Delivery } from '../../api/types';
import { useAppSelector } from '../../app/hooks';
import BrandLogo from '../../components/BrandLogo';
import Modal from '../../components/Modal';
import TextField from '../../components/TextField';
import {
  detectBrand,
  digitsOnly,
  formatCardNumber,
  formatExpiry,
  validateCardNumber,
  validateCvc,
  validateExpiry,
  validateHolder,
  type CardBrand,
} from '../../lib/card';
import { TokenizationError, tokenizeCard } from '../../lib/tokenize';
import { required, validateEmail, validatePhone } from '../../lib/validation';
import ContractDisclosure from './ContractDisclosure';
import { contractUrl } from './contractPdf';
import styles from './CheckoutModal.module.css';

/** What step 3 needs. The card itself is already gone: only its token, brand and last digits remain. */
export interface FormResult {
  cardToken: string;
  brand: CardBrand;
  last4: string;
  acceptanceToken: string;
  personalDataAuthToken: string;
  customer: Customer;
  delivery: Delivery;
}

interface Props {
  onDone: (result: FormResult) => void;
  onCancel: () => void;
}

type Errors = Partial<Record<string, string>>;

const ORDER = [
  'number',
  'holder',
  'expiry',
  'cvc',
  'email',
  'fullName',
  'phone',
  'address',
  'city',
  'region',
  'postalCode',
  'terms',
  'personalData',
];

/**
 * Step 2: card and delivery data. The card number, expiry and CVC live only in this component's
 * state (never in Redux, never persisted) and are only used to ask the gateway for a token.
 */
export default function CheckoutModal({ onDone, onCancel }: Props) {
  const saved = useAppSelector((state) => state.checkout);
  const terms = useGetPaymentTermsQuery();
  const linksAvailable =
    terms.data &&
    contractUrl(terms.data.terms.permalink) &&
    contractUrl(terms.data.personalDataAuth.permalink);

  const [number, setNumber] = useState('');
  const [holder, setHolder] = useState('');
  const [expiry, setExpiry] = useState('');
  const [cvc, setCvc] = useState('');
  const [customer, setCustomer] = useState<Customer>(saved.customer);
  const [delivery, setDelivery] = useState<Delivery>(saved.delivery);
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [acceptedPersonalData, setAcceptedPersonalData] = useState(false);
  const [errors, setErrors] = useState<Errors>({});
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const form = useRef<HTMLFormElement>(null);

  const brand = detectBrand(number);

  const validate = (): Errors => {
    const found: Errors = {
      number: validateCardNumber(number) ?? undefined,
      holder: validateHolder(holder) ?? undefined,
      expiry: validateExpiry(expiry) ?? undefined,
      cvc: validateCvc(cvc) ?? undefined,
      email: validateEmail(customer.email) ?? undefined,
      fullName:
        required('Enter your full name')(customer.fullName) ?? undefined,
      phone: validatePhone(customer.phone) ?? undefined,
      address:
        required('Enter the delivery address')(delivery.address) ?? undefined,
      city: required('Enter the city')(delivery.city) ?? undefined,
      region: required('Enter the region')(delivery.region) ?? undefined,
      postalCode:
        required('Enter the postal code')(delivery.postalCode) ?? undefined,
      terms: acceptedTerms ? undefined : 'Accept the terms to continue',
      personalData: acceptedPersonalData
        ? undefined
        : 'Accept the personal data authorization to continue',
    };
    return Object.fromEntries(
      Object.entries(found).filter(([, message]) => message),
    );
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setSubmitError(null);
    const found = validate();
    setErrors(found);
    const firstInvalid = ORDER.find((name) => found[name]);
    if (firstInvalid) {
      form.current
        ?.querySelector<HTMLElement>(`[name="${firstInvalid}"]`)
        ?.focus();
      return;
    }
    if (!terms.data || !linksAvailable || !brand) return;

    setSubmitting(true);
    try {
      const cardToken = await tokenizeCard({ number, cvc, expiry, holder });
      onDone({
        cardToken,
        brand,
        last4: digitsOnly(number).slice(-4),
        acceptanceToken: terms.data.terms.token,
        personalDataAuthToken: terms.data.personalDataAuth.token,
        customer: {
          ...customer,
          email: customer.email.trim(),
          fullName: customer.fullName.trim(),
          phone: customer.phone.trim(),
        },
        delivery,
      });
    } catch (error) {
      setSubmitError(
        error instanceof TokenizationError && error.reason === 'rejected'
          ? 'The card was not accepted. Check the data and try again.'
          : 'We could not verify the card right now. Please try again.',
      );
      setSubmitting(false);
    }
  };

  const setCustomerField = (name: keyof Customer) => (value: string) =>
    setCustomer({ ...customer, [name]: value });
  const setDeliveryField = (name: keyof Delivery) => (value: string) =>
    setDelivery({ ...delivery, [name]: value });

  return (
    <Modal title="Pay with credit card" onClose={onCancel}>
      <form ref={form} className={styles.form} onSubmit={submit} noValidate>
        <fieldset className={styles.group}>
          <legend className={styles.legend}>Card</legend>
          <TextField
            id="card-number"
            name="number"
            label="Card number"
            value={number}
            onChange={(v) => setNumber(formatCardNumber(v))}
            error={errors.number}
            inputMode="numeric"
            autoComplete="cc-number"
            placeholder="4242 4242 4242 4242"
            adornment={<BrandLogo brand={brand} />}
          />
          <TextField
            id="card-holder"
            name="holder"
            label="Name on the card"
            value={holder}
            onChange={setHolder}
            error={errors.holder}
            autoComplete="cc-name"
          />
          <div className={styles.row}>
            <TextField
              id="card-expiry"
              name="expiry"
              label="Expiry (MM/YY)"
              value={expiry}
              onChange={(v) => setExpiry(formatExpiry(v))}
              error={errors.expiry}
              inputMode="numeric"
              autoComplete="cc-exp"
              placeholder="12/30"
            />
            <TextField
              id="card-cvc"
              name="cvc"
              label="Security code"
              value={cvc}
              onChange={(v) => setCvc(digitsOnly(v).slice(0, 3))}
              error={errors.cvc}
              inputMode="numeric"
              autoComplete="cc-csc"
              placeholder="123"
            />
          </div>
        </fieldset>

        <fieldset className={styles.group}>
          <legend className={styles.legend}>Contact</legend>
          <TextField
            id="email"
            name="email"
            label="Email"
            type="email"
            value={customer.email}
            onChange={setCustomerField('email')}
            error={errors.email}
            autoComplete="email"
          />
          <TextField
            id="full-name"
            name="fullName"
            label="Full name"
            value={customer.fullName}
            onChange={setCustomerField('fullName')}
            error={errors.fullName}
            autoComplete="name"
          />
          <TextField
            id="phone"
            name="phone"
            label="Phone"
            type="tel"
            value={customer.phone}
            onChange={setCustomerField('phone')}
            error={errors.phone}
            autoComplete="tel"
          />
        </fieldset>

        <fieldset className={styles.group}>
          <legend className={styles.legend}>Delivery</legend>
          <TextField
            id="address"
            name="address"
            label="Address"
            value={delivery.address}
            onChange={setDeliveryField('address')}
            error={errors.address}
            autoComplete="street-address"
          />
          <div className={styles.row}>
            <TextField
              id="city"
              name="city"
              label="City"
              value={delivery.city}
              onChange={setDeliveryField('city')}
              error={errors.city}
              autoComplete="address-level2"
            />
            <TextField
              id="region"
              name="region"
              label="Region"
              value={delivery.region}
              onChange={setDeliveryField('region')}
              error={errors.region}
              autoComplete="address-level1"
            />
          </div>
          <TextField
            id="postal-code"
            name="postalCode"
            label="Postal code"
            value={delivery.postalCode}
            onChange={setDeliveryField('postalCode')}
            error={errors.postalCode}
            autoComplete="postal-code"
          />
        </fieldset>

        <fieldset className={styles.group}>
          <legend className={styles.legend}>Terms</legend>
          {terms.isLoading && <p role="status">Loading the terms…</p>}
          {(terms.isError || (terms.data && !linksAvailable)) && (
            <div role="alert" className={styles.error}>
              <p>We could not load the terms.</p>
              <button
                type="button"
                className={styles.secondary}
                onClick={() => terms.refetch()}
              >
                Try again
              </button>
            </div>
          )}
          {terms.data && (
            <>
              <label className={styles.check}>
                <input
                  type="checkbox"
                  name="terms"
                  checked={acceptedTerms}
                  onChange={(e) => setAcceptedTerms(e.target.checked)}
                />
                <span>I have read and accept the terms and conditions</span>
              </label>
              <ContractDisclosure
                title="Terms and conditions"
                permalink={terms.data.terms.permalink}
              />
              {errors.terms && <p className={styles.error}>{errors.terms}</p>}
              <label className={styles.check}>
                <input
                  type="checkbox"
                  name="personalData"
                  checked={acceptedPersonalData}
                  onChange={(e) => setAcceptedPersonalData(e.target.checked)}
                />
                <span>
                  I have read and authorize the processing of my personal data
                </span>
              </label>
              <ContractDisclosure
                title="Personal data authorization"
                permalink={terms.data.personalDataAuth.permalink}
              />
              {errors.personalData && (
                <p className={styles.error}>{errors.personalData}</p>
              )}
            </>
          )}
        </fieldset>

        {submitError && (
          <p role="alert" className={styles.error}>
            {submitError}
          </p>
        )}

        <div className={styles.actions}>
          <button
            type="button"
            className={styles.secondary}
            onClick={onCancel}
            disabled={submitting}
          >
            Cancel
          </button>
          <button
            type="submit"
            className={styles.primary}
            disabled={submitting || !linksAvailable}
          >
            {submitting ? 'Securing your card…' : 'Continue'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
