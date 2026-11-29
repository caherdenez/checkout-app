import {
  detectBrand,
  digitsOnly,
  formatCardNumber,
  formatExpiry,
  luhn,
  parseExpiry,
  validateCardNumber,
  validateCvc,
  validateExpiry,
  validateHolder,
} from './card';

const NOW = new Date('2026-11-29T12:00:00');

describe('digitsOnly', () => {
  it('keeps only the digits', () => {
    expect(digitsOnly('4242 4242-4242 abc')).toBe('424242424242');
    expect(digitsOnly('')).toBe('');
  });
});

describe('luhn', () => {
  it.each([
    '4242424242424242',
    '4111111111111111',
    '5555555555554444',
    '2223003122003222',
    '4242 4242 4242 4242',
  ])('accepts the valid number %s', (number) =>
    expect(luhn(number)).toBe(true),
  );
  it.each([
    '4242424242424241',
    '1234567890123456',
    '4111111111111112',
    '5555555555554445',
  ])('rejects the number with a wrong check digit %s', (number) =>
    expect(luhn(number)).toBe(false),
  );
  it('rejects an empty value', () => {
    expect(luhn('')).toBe(false);
    expect(luhn('abc')).toBe(false);
  });
  it('doubles from the right and subtracts 9 when a doubled digit passes 9', () => {
    expect(luhn('79927398713')).toBe(true); // the classic Luhn example
    expect(luhn('79927398710')).toBe(false);
  });
});

describe('detectBrand', () => {
  it.each([
    ['4', 'visa'],
    ['4242424242424242', 'visa'],
    ['51', 'mastercard'],
    ['5555555555554444', 'mastercard'],
    ['55', 'mastercard'],
    ['2221', 'mastercard'],
    ['2223003122003222', 'mastercard'],
    ['2720', 'mastercard'],
  ])('detects %s as %s', (number, brand) =>
    expect(detectBrand(number)).toBe(brand),
  );

  it.each([
    '',
    '3',
    '37',
    '3782',
    '6011',
    '50',
    '56',
    '2220',
    '2721',
    '222',
    '1234',
  ])('does not support %s', (number) => expect(detectBrand(number)).toBeNull());
  it('ignores spaces', () => expect(detectBrand('4242 4242')).toBe('visa'));
});

describe('formatCardNumber', () => {
  it('groups by four while typing', () => {
    expect(formatCardNumber('4')).toBe('4');
    expect(formatCardNumber('4242')).toBe('4242');
    expect(formatCardNumber('42424')).toBe('4242 4');
    expect(formatCardNumber('4242424242424242')).toBe('4242 4242 4242 4242');
  });
  it('drops non digits and anything past 16 digits', () => {
    expect(formatCardNumber('4242-4242 4242.4242 99')).toBe(
      '4242 4242 4242 4242',
    );
    expect(formatCardNumber('')).toBe('');
  });
});

describe('formatExpiry', () => {
  it('adds the slash after the month', () => {
    expect(formatExpiry('1')).toBe('1');
    expect(formatExpiry('12')).toBe('12');
    expect(formatExpiry('123')).toBe('12/3');
    expect(formatExpiry('1230')).toBe('12/30');
    expect(formatExpiry('12/30')).toBe('12/30');
    expect(formatExpiry('123099')).toBe('12/30');
    expect(formatExpiry('')).toBe('');
  });
});

describe('parseExpiry', () => {
  it('reads MM/YY', () => {
    expect(parseExpiry('12/30')).toEqual({ month: 12, year: 2030 });
    expect(parseExpiry(' 01/27 ')).toEqual({ month: 1, year: 2027 });
  });
  it.each(['', '1230', '12/2030', '1/30', 'ab/cd', '12-30'])(
    'rejects %s',
    (raw) => expect(parseExpiry(raw)).toBeNull(),
  );
});

describe('validateCardNumber', () => {
  it('accepts a valid Visa and Mastercard, with or without spaces', () => {
    expect(validateCardNumber('4242 4242 4242 4242')).toBeNull();
    expect(validateCardNumber('4111111111111111')).toBeNull();
    expect(validateCardNumber('5555 5555 5555 4444')).toBeNull();
    expect(validateCardNumber('2223003122003222')).toBeNull();
  });
  it('asks for the number when empty', () => {
    expect(validateCardNumber('')).toBe('Enter the card number');
    expect(validateCardNumber('   ')).toBe('Enter the card number');
  });
  it('refuses other brands, even with a valid checksum', () => {
    expect(validateCardNumber('378282246310005')).toBe(
      'Only Visa and Mastercard are accepted',
    ); // Amex
    expect(validateCardNumber('6011111111111117')).toBe(
      'Only Visa and Mastercard are accepted',
    ); // Discover
    expect(validateCardNumber('1234567890123456')).toBe(
      'Only Visa and Mastercard are accepted',
    );
  });
  it('refuses an incomplete number', () => {
    expect(validateCardNumber('4242 4242')).toBe(
      'The card number is incomplete',
    );
    expect(validateCardNumber('424242424242424')).toBe(
      'The card number is incomplete',
    );
  });
  it('refuses a number that fails the Luhn check', () => {
    expect(validateCardNumber('4242 4242 4242 4241')).toBe(
      'The card number is not valid',
    );
    expect(validateCardNumber('5555555555554445')).toBe(
      'The card number is not valid',
    );
  });
});

describe('validateExpiry', () => {
  it('accepts a future date, and the current month (valid through its last day)', () => {
    expect(validateExpiry('12/30', NOW)).toBeNull();
    expect(validateExpiry('11/26', NOW)).toBeNull(); // November 2026, the current month
    expect(validateExpiry('12/26', NOW)).toBeNull();
    expect(validateExpiry('01/27', NOW)).toBeNull();
  });
  it('refuses an expired card', () => {
    expect(validateExpiry('10/26', NOW)).toBe('The card has expired');
    expect(validateExpiry('12/25', NOW)).toBe('The card has expired');
    expect(validateExpiry('01/20', NOW)).toBe('The card has expired');
  });
  it('refuses a date too far in the future', () => {
    expect(validateExpiry('11/46', NOW)).toBeNull(); // exactly 20 years
    expect(validateExpiry('12/46', NOW)).toBeNull();
    expect(validateExpiry('01/47', NOW)).toBe('The expiry date is not valid');
  });
  it('refuses an impossible or malformed date', () => {
    expect(validateExpiry('13/30', NOW)).toBe('Use the format MM/YY');
    expect(validateExpiry('00/30', NOW)).toBe('Use the format MM/YY');
    expect(validateExpiry('1230', NOW)).toBe('Use the format MM/YY');
    expect(validateExpiry('ab/cd', NOW)).toBe('Use the format MM/YY');
  });
  it('asks for the date when empty', () => {
    expect(validateExpiry('', NOW)).toBe('Enter the expiry date');
    expect(validateExpiry('  ', NOW)).toBe('Enter the expiry date');
  });
  it('uses the real clock by default', () => {
    expect(validateExpiry('01/99')).toBe('The expiry date is not valid');
    expect(validateExpiry('01/20')).toBe('The card has expired');
  });
});

describe('validateCvc', () => {
  it('accepts exactly three digits', () => {
    expect(validateCvc('123')).toBeNull();
    expect(validateCvc(' 737 ')).toBeNull();
  });
  it('asks for the code when empty', () => {
    expect(validateCvc('')).toBe('Enter the security code');
    expect(validateCvc('  ')).toBe('Enter the security code');
  });
  it.each(['12', '1234', 'abc', '12a', '1 2'])('refuses %s', (value) =>
    expect(validateCvc(value)).toBe('The security code has 3 digits'),
  );
});

describe('validateHolder', () => {
  it('accepts a normal name', () => {
    expect(validateHolder('Ana Perez')).toBeNull();
    expect(validateHolder('  Ana Perez  ')).toBeNull();
    expect(validateHolder('A'.repeat(64))).toBeNull();
    expect(validateHolder('abcde')).toBeNull();
  });
  it('asks for the name when empty', () => {
    expect(validateHolder('')).toBe('Enter the name on the card');
    expect(validateHolder('   ')).toBe('Enter the name on the card');
  });
  it('refuses a name that is too short or too long', () => {
    expect(validateHolder('Ana')).toBe('Enter the full name on the card');
    expect(validateHolder('abcd')).toBe('Enter the full name on the card');
    expect(validateHolder('A'.repeat(65))).toBe('The name is too long');
  });
});
