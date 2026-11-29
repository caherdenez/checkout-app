/**
 * Card validation, done in the browser before anything is sent. The card number, expiry and CVC
 * are only ever used to ask the gateway for a token: they are never stored, logged or sent to our API.
 */
export type CardBrand = 'visa' | 'mastercard';

const CARD_LENGTH = 16;
const CVC_LENGTH = 3;

export const digitsOnly = (value: string): string => value.replace(/\D/g, '');

/** Luhn checksum: catches a mistyped digit and most random numbers. */
export const luhn = (number: string): boolean => {
  const digits = digitsOnly(number);
  if (digits.length === 0) return false;
  let sum = 0;
  let double = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let digit = Number(digits[i]);
    if (double) {
      digit *= 2;
      if (digit > 9) digit -= 9;
    }
    sum += digit;
    double = !double;
  }
  return sum % 10 === 0;
};

/** Visa starts with 4. Mastercard with 51-55 or 2221-2720. Anything else is not supported. */
export const detectBrand = (number: string): CardBrand | null => {
  const digits = digitsOnly(number);
  if (/^4/.test(digits)) return 'visa';
  if (/^5[1-5]/.test(digits)) return 'mastercard';
  const range = Number(digits.slice(0, 4));
  if (digits.length >= 4 && range >= 2221 && range <= 2720) return 'mastercard';
  return null;
};

/** 4242424242424242 -> "4242 4242 4242 4242", while typing too. */
export const formatCardNumber = (raw: string): string =>
  digitsOnly(raw)
    .slice(0, CARD_LENGTH)
    .replace(/(\d{4})(?=\d)/g, '$1 ');

/** 1230 -> "12/30": adds the slash by itself while typing. */
export const formatExpiry = (raw: string): string => {
  const digits = digitsOnly(raw).slice(0, 4);
  return digits.length > 2
    ? `${digits.slice(0, 2)}/${digits.slice(2)}`
    : digits;
};

export const parseExpiry = (
  raw: string,
): { month: number; year: number } | null => {
  const match = /^(\d{2})\/(\d{2})$/.exec(raw.trim());
  if (!match) return null;
  return { month: Number(match[1]), year: 2000 + Number(match[2]) };
};

export const validateCardNumber = (raw: string): string | null => {
  const digits = digitsOnly(raw);
  if (digits.length === 0) return 'Enter the card number';
  if (detectBrand(digits) === null)
    return 'Only Visa and Mastercard are accepted';
  if (digits.length < CARD_LENGTH) return 'The card number is incomplete';
  if (!luhn(digits)) return 'The card number is not valid';
  return null;
};

/** A card is valid through the LAST day of the month it shows. */
export const validateExpiry = (
  raw: string,
  now: Date = new Date(),
): string | null => {
  if (raw.trim() === '') return 'Enter the expiry date';
  const expiry = parseExpiry(raw);
  if (!expiry || expiry.month < 1 || expiry.month > 12)
    return 'Use the format MM/YY';
  const currentYear = now.getFullYear();
  const currentMonth = now.getMonth() + 1;
  if (
    expiry.year < currentYear ||
    (expiry.year === currentYear && expiry.month < currentMonth)
  ) {
    return 'The card has expired';
  }
  if (expiry.year > currentYear + 20) return 'The expiry date is not valid';
  return null;
};

export const validateCvc = (raw: string): string | null => {
  if (raw.trim() === '') return 'Enter the security code';
  return /^\d{3}$/.test(raw.trim())
    ? null
    : `The security code has ${CVC_LENGTH} digits`;
};

/** The gateway accepts 5 to 64 characters. */
export const validateHolder = (raw: string): string | null => {
  const name = raw.trim();
  if (name === '') return 'Enter the name on the card';
  if (name.length < 5) return 'Enter the full name on the card';
  if (name.length > 64) return 'The name is too long';
  return null;
};
