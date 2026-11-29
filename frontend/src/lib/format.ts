const pesos = new Intl.NumberFormat('es-CO', {
  style: 'currency',
  currency: 'COP',
  maximumFractionDigits: 0,
});

/** Whole COP pesos, the way a Colombian customer reads them: $ 329.000 */
export const formatPesos = (amount: number): string => pesos.format(amount);
