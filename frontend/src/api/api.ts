import { createApi, fetchBaseQuery } from '@reduxjs/toolkit/query/react'
import { config } from '../appConfig'
import type {
  CreatedTransaction,
  CreateTransactionBody,
  PaymentTerms,
  Product,
  Quote,
  Transaction,
} from './types'

/** Server state lives here (RTK Query); the checkout slice only holds what the user is doing. */
export const api = createApi({
  reducerPath: 'api',
  baseQuery: fetchBaseQuery({ baseUrl: config.apiUrl }),
  tagTypes: ['Product'],
  endpoints: (build) => ({
    getProducts: build.query<Product[], void>({
      query: () => '/products',
      providesTags: ['Product'],
    }),
    getProduct: build.query<Product, string>({
      query: (id) => `/products/${id}`,
      providesTags: ['Product'],
    }),
    getQuote: build.query<Quote, { productId: string; quantity: number }>({
      query: ({ productId, quantity }) => ({ url: '/quote', params: { productId, quantity } }),
    }),
    // The acceptance tokens expire: never serve them from the cache.
    getPaymentTerms: build.query<PaymentTerms, void>({
      query: () => '/payment/terms',
      keepUnusedDataFor: 0,
    }),
    createTransaction: build.mutation<CreatedTransaction, CreateTransactionBody>({
      query: (body) => ({ url: '/transactions', method: 'POST', body }),
    }),
    getTransaction: build.query<Transaction, { id: string; accessKey: string }>({
      query: ({ id, accessKey }) => ({
        url: `/transactions/${id}`,
        headers: { 'x-access-key': accessKey },
      }),
    }),
  }),
})

export const {
  useGetProductsQuery,
  useGetProductQuery,
  useGetQuoteQuery,
  useGetPaymentTermsQuery,
  useCreateTransactionMutation,
  useGetTransactionQuery,
} = api
