import { formatPesos } from './format';

describe('formatPesos', () => {
  it('writes whole pesos with the Colombian separators and no decimals', () => {
    expect(formatPesos(329000).replace(/\s/g, ' ')).toMatch(/^\$\s?329\.000$/);
    expect(formatPesos(0).replace(/\s/g, ' ')).toMatch(/^\$\s?0$/);
    expect(formatPesos(1500000).replace(/\s/g, ' ')).toMatch(/1\.500\.000$/);
  });
});
