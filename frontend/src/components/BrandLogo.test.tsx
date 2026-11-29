import { render, screen } from '@testing-library/react';
import BrandLogo from './BrandLogo';

describe('BrandLogo', () => {
  it('shows the Visa and Mastercard marks', () => {
    const { rerender } = render(<BrandLogo brand="visa" />);
    expect(screen.getByRole('img', { name: 'Visa' })).toBeInTheDocument();
    rerender(<BrandLogo brand="mastercard" />);
    expect(screen.getByRole('img', { name: 'Mastercard' })).toBeInTheDocument();
  });
  it('shows nothing for an unknown brand', () => {
    const { container } = render(<BrandLogo brand={null} />);
    expect(container).toBeEmptyDOMElement();
  });
});
