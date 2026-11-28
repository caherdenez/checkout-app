import { combineReducers, configureStore } from '@reduxjs/toolkit'
import {
  FLUSH,
  PAUSE,
  PERSIST,
  PURGE,
  REGISTER,
  REHYDRATE,
  persistReducer,
  persistStore,
} from 'redux-persist'
import storage from 'redux-persist/lib/storage'
import { api } from '../api/api'
import checkoutReducer from '../features/checkout/checkoutSlice'

const rootReducer = combineReducers({
  [api.reducerPath]: api.reducer,
  checkout: checkoutReducer,
})

/**
 * Only the checkout slice is persisted (a whitelist, never the other way round): server data comes
 * from the API again, and the slice itself never holds card data.
 */
export const persistConfig = { key: 'root', version: 1, storage, whitelist: ['checkout'] }

export const createAppStore = () =>
  configureStore({
    reducer: persistReducer(persistConfig, rootReducer),
    middleware: (getDefaultMiddleware) =>
      getDefaultMiddleware({
        serializableCheck: { ignoredActions: [FLUSH, REHYDRATE, PAUSE, PERSIST, PURGE, REGISTER] },
      }).concat(api.middleware),
  })

export const store = createAppStore()
export const persistor = persistStore(store)

export type AppStore = ReturnType<typeof createAppStore>
export type RootState = ReturnType<typeof rootReducer>
export type AppDispatch = AppStore['dispatch']
