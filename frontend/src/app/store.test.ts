import { persistStore, type Persistor } from 'redux-persist';
import { api } from '../api/api';
import {
  paymentCreated,
  saveForm,
  startCheckout,
} from '../features/checkout/checkoutSlice';
import { createAppStore, persistConfig } from './store';

const saved = () => JSON.parse(sessionStorage.getItem('persist:root') ?? '{}');

beforeEach(() => sessionStorage.clear());

/** Starts persistence and resolves once the saved state has been restored (as the PersistGate does). */
const boot = (store: ReturnType<typeof createAppStore>) =>
  new Promise<Persistor>((resolve) => {
    const persistor = persistStore(store, null, () => resolve(persistor));
  });

describe('store persistence', () => {
  it('persists only the checkout slice (a whitelist)', () => {
    expect(persistConfig.whitelist).toEqual(['checkout']);
  });

  it('uses a storage that works as a plain object (no `default` wrapper, which blanked the page under Vite)', async () => {
    const { storage } = persistConfig;
    expect(typeof storage.getItem).toBe('function');
    expect(typeof storage.setItem).toBe('function');
    expect(typeof storage.removeItem).toBe('function');
    await storage.setItem('probe', 'value');
    expect(await storage.getItem('probe')).toBe('value');
    expect(sessionStorage.getItem('probe')).toBe('value');
    await storage.removeItem('probe');
    expect(await storage.getItem('probe')).toBeNull();
  });

  it('writes the checkout to storage and nothing else', async () => {
    const store = createAppStore();
    const persistor = await boot(store);
    store.dispatch(startCheckout('p1', 2));
    store.dispatch(
      saveForm({
        customer: {
          email: 'ana@example.com',
          fullName: 'Ana Perez',
          phone: '3001234567',
        },
        delivery: {
          address: 'Calle 1',
          city: 'Bogota',
          region: 'DC',
          postalCode: '110111',
        },
      }),
    );
    store.dispatch(paymentCreated({ transactionId: 't1', accessKey: 'key-1' }));
    await persistor.flush();

    const persisted = saved();
    expect(Object.keys(persisted).filter((k) => k !== '_persist')).toEqual([
      'checkout',
    ]);
    expect(JSON.parse(persisted.checkout)).toMatchObject({
      step: 'status',
      transactionId: 't1',
      accessKey: 'key-1',
    });
  });

  it('never stores the API cache (server data is fetched again)', async () => {
    const store = createAppStore();
    const persistor = await boot(store);
    store.dispatch(api.util.upsertQueryData('getProducts', undefined, []));
    await persistor.flush();
    expect(sessionStorage.getItem('persist:root') ?? '').not.toContain('"api"');
  });

  it('has no place for card data: the checkout state only has safe fields', () => {
    const state = createAppStore().getState().checkout;
    expect(Object.keys(state).sort()).toEqual(
      [
        'accessKey',
        'customer',
        'delivery',
        'idempotencyKey',
        'productId',
        'quantity',
        'step',
        'transactionId',
      ].sort(),
    );
    expect(JSON.stringify(state)).not.toMatch(/card|cvc|cvv|expiry|number/i);
  });

  it('restores the checkout after a reload (a new store reading the same storage)', async () => {
    const first = createAppStore();
    const persistor = await boot(first);
    first.dispatch(startCheckout('p9', 3));
    await persistor.flush();

    const reloaded = createAppStore();
    await boot(reloaded);
    expect(reloaded.getState().checkout).toMatchObject({
      step: 'form',
      productId: 'p9',
      quantity: 3,
    });
  });
});
