import { useGetProductsQuery } from '../../api/api';
import { useAppDispatch } from '../../app/hooks';
import { startCheckout } from '../checkout/checkoutSlice';
import ProductCard from './ProductCard';
import styles from './ProductPage.module.css';

/** Step 1 (and step 5, once the stock has been refreshed): what is for sale and how many units are left. */
export default function ProductPage() {
  const dispatch = useAppDispatch();
  const { data: products, isLoading, isError, refetch } = useGetProductsQuery();

  return (
    <section className={styles.page} aria-labelledby="products-title">
      <h1 id="products-title" className={styles.title}>
        Store
      </h1>

      {isLoading && (
        <p role="status" className={styles.message}>
          Loading products…
        </p>
      )}

      {isError && (
        <div role="alert" className={styles.message}>
          <p>We could not load the products.</p>
          <button
            type="button"
            className={styles.retry}
            onClick={() => refetch()}
          >
            Try again
          </button>
        </div>
      )}

      {products?.length === 0 && (
        <p className={styles.message}>There are no products yet.</p>
      )}

      {products && products.length > 0 && (
        <ul className={styles.grid}>
          {products.map((product) => (
            <li key={product.id}>
              <ProductCard
                product={product}
                onPay={(productId, quantity) =>
                  dispatch(startCheckout(productId, quantity))
                }
              />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
