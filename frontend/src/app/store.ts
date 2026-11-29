import { combineReducers, configureStore } from '@reduxjs/toolkit';
import {
  type WebStorage,
  FLUSH,
  PAUSE,
  PERSIST,
  PURGE,
  REGISTER,
  REHYDRATE,
  persistReducer,
  persistStore,
} from 'redux-persist';
import { api } from '../api/api';
import checkoutReducer from '../features/checkout/checkoutSlice';

/**
 * sessionStorage as a redux-persist storage: it survives a refresh but not closing the tab, so the
 * personal data and the access key never stay on a shared computer. Written by hand because the packaged
 * `redux-persist/lib/storage` arrives wrapped in `{ default }` under Vite's ES modules and then has
 * no getItem (the page stayed blank in a real browser while Jest, which is CommonJS, passed).
 */
const storage: WebStorage = {
  getItem: (key) => Promise.resolve(sessionStorage.getItem(key)),
  setItem: (key, value) => {
    sessionStorage.setItem(key, value);
    return Promise.resolve();
  },
  removeItem: (key) => {
    sessionStorage.removeItem(key);
    return Promise.resolve();
  },
};

const rootReducer = combineReducers({
  [api.reducerPath]: api.reducer,
  checkout: checkoutReducer,
});

/**
 * Only the checkout slice is persisted (a whitelist, never the other way round): server data comes
 * from the API again, and the slice itself never holds card data.
 */
export const persistConfig = {
  key: 'root',
  version: 1,
  storage,
  whitelist: ['checkout'],
};

export const createAppStore = () =>
  configureStore({
    reducer: persistReducer(persistConfig, rootReducer),
    middleware: (getDefaultMiddleware) =>
      getDefaultMiddleware({
        serializableCheck: {
          ignoredActions: [FLUSH, REHYDRATE, PAUSE, PERSIST, PURGE, REGISTER],
        },
      }).concat(api.middleware),
  });

export const store = createAppStore();
export const persistor = persistStore(store);

export type AppStore = ReturnType<typeof createAppStore>;
export type RootState = ReturnType<typeof rootReducer>;
export type AppDispatch = AppStore['dispatch'];
