import { useState } from 'react';
import type { Product } from '../../api/types';
import { formatPesos } from '../../lib/format';
import styles from './ProductCard.module.css';

/** More than this per purchase is refused by the API. */
export const MAX_QUANTITY = 10;

interface Props {
  product: Product;
  onPay: (productId: string, quantity: number) => void;
}

export default function ProductCard({ product, onPay }: Props) {
  const max = Math.min(product.stock, MAX_QUANTITY);
  const [quantity, setQuantity] = useState(1);
  const [imageFailed, setImageFailed] = useState(false);
  const soldOut = product.stock === 0;

  return (
    <article className={styles.card} aria-labelledby={`name-${product.id}`}>
      <div className={styles.imageBox}>
        {imageFailed ? (
          <div
            className={styles.placeholder}
            role="img"
            aria-label={`${product.name} (image unavailable)`}
          />
        ) : (
          <img
            className={styles.image}
            src={product.imageUrl}
            alt={product.name}
            width={600}
            height={600}
            loading="lazy"
            decoding="async"
            onError={() => setImageFailed(true)}
          />
        )}
      </div>

      <div className={styles.body}>
        <h2 id={`name-${product.id}`} className={styles.name}>
          {product.name}
        </h2>
        <p className={styles.description}>{product.description}</p>
        <p className={styles.price}>{formatPesos(product.priceInPesos)}</p>
        <p
          className={soldOut ? styles.soldOut : styles.stock}
          aria-live="polite"
        >
          {soldOut
            ? 'Sold out'
            : `${product.stock} ${product.stock === 1 ? 'unit' : 'units'} available`}
        </p>

        {!soldOut && (
          <div
            className={styles.quantity}
            role="group"
            aria-label={`Quantity of ${product.name}`}
          >
            <button
              type="button"
              className={styles.step}
              aria-label="Decrease quantity"
              disabled={quantity <= 1}
              onClick={() => setQuantity(quantity - 1)}
            >
              −
            </button>
            <output className={styles.count} aria-label="Quantity">
              {quantity}
            </output>
            <button
              type="button"
              className={styles.step}
              aria-label="Increase quantity"
              disabled={quantity >= max}
              onClick={() => setQuantity(quantity + 1)}
            >
              +
            </button>
          </div>
        )}

        <button
          type="button"
          className={styles.pay}
          disabled={soldOut}
          onClick={() => onPay(product.id, quantity)}
        >
          Pay with credit card
        </button>
      </div>
    </article>
  );
}
