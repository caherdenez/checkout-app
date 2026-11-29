import type { CardBrand } from '../lib/card';

/** Small inline marks for the two accepted brands. Decorative: the field already says what it is. */
export default function BrandLogo({ brand }: { brand: CardBrand | null }) {
  if (brand === 'visa') {
    return (
      <svg
        role="img"
        aria-label="Visa"
        width="44"
        height="28"
        viewBox="0 0 44 28"
      >
        <rect width="44" height="28" rx="5" fill="#1a1f71" />
        <text
          x="22"
          y="19"
          textAnchor="middle"
          fontSize="13"
          fontWeight="800"
          fontStyle="italic"
          fill="#fff"
          fontFamily="Arial, sans-serif"
        >
          VISA
        </text>
      </svg>
    );
  }
  if (brand === 'mastercard') {
    return (
      <svg
        role="img"
        aria-label="Mastercard"
        width="44"
        height="28"
        viewBox="0 0 44 28"
      >
        <rect width="44" height="28" rx="5" fill="#fff" stroke="#d9dde4" />
        <circle cx="17" cy="14" r="8" fill="#eb001b" />
        <circle cx="27" cy="14" r="8" fill="#f79e1b" fillOpacity="0.9" />
      </svg>
    );
  }
  return null;
}
