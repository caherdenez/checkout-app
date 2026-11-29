/** Plain-field validation for the customer and delivery data. The API validates again: this is for the user. */
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE = /^\+?\d{7,15}$/;

export const required =
  (message: string) =>
  (value: string): string | null =>
    value.trim() === '' ? message : null;

export const validateEmail = (value: string): string | null => {
  if (value.trim() === '') return 'Enter your email';
  return EMAIL.test(value.trim()) ? null : 'Enter a valid email';
};

export const validatePhone = (value: string): string | null => {
  if (value.trim() === '') return 'Enter your phone number';
  return PHONE.test(value.trim()) ? null : 'Use 7 to 15 digits';
};
