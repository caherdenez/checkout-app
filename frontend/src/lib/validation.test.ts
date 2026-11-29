import { required, validateEmail, validatePhone } from './validation';

describe('required', () => {
  it('fails on empty or blank values with the given message', () => {
    const city = required('Enter your city');
    expect(city('')).toBe('Enter your city');
    expect(city('   ')).toBe('Enter your city');
    expect(city('Bogota')).toBeNull();
  });
});

describe('validateEmail', () => {
  it('accepts normal addresses', () => {
    expect(validateEmail('ana@example.com')).toBeNull();
    expect(validateEmail(' ana.perez+shop@mail.co ')).toBeNull();
  });
  it('asks for it when empty and refuses malformed ones', () => {
    expect(validateEmail('')).toBe('Enter your email');
    expect(validateEmail('   ')).toBe('Enter your email');
    for (const bad of [
      'ana',
      'ana@',
      '@example.com',
      'ana@example',
      'a b@example.com',
    ]) {
      expect(validateEmail(bad)).toBe('Enter a valid email');
    }
  });
});

describe('validatePhone', () => {
  it('accepts 7 to 15 digits with an optional leading +', () => {
    expect(validatePhone('3001234567')).toBeNull();
    expect(validatePhone('+573001234567')).toBeNull();
    expect(validatePhone('1234567')).toBeNull();
  });
  it('asks for it when empty and refuses anything else', () => {
    expect(validatePhone('')).toBe('Enter your phone number');
    for (const bad of [
      '123456',
      '1234567890123456',
      'abc',
      '300 123 4567',
      '++573001234567',
    ]) {
      expect(validatePhone(bad)).toBe('Use 7 to 15 digits');
    }
  });
});
