import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import Modal from './Modal';

describe('Modal', () => {
  it('is an accessible dialog with a title and its content', () => {
    render(
      <Modal title="Pay" onClose={() => undefined}>
        <p>Content</p>
      </Modal>,
    );
    const dialog = screen.getByRole('dialog', { name: 'Pay' });
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(dialog).toHaveTextContent('Content');
  });

  it('takes focus when it opens and gives it back when it closes', () => {
    const opener = document.createElement('button');
    document.body.append(opener);
    opener.focus();
    const { unmount } = render(
      <Modal title="Pay" onClose={() => undefined}>
        x
      </Modal>,
    );
    expect(screen.getByRole('dialog')).toHaveFocus();
    unmount();
    expect(opener).toHaveFocus();
    opener.remove();
  });

  it('closes with Escape and ignores other keys', async () => {
    const onClose = jest.fn();
    render(
      <Modal title="Pay" onClose={onClose}>
        x
      </Modal>,
    );
    const user = userEvent.setup();
    await user.keyboard('a');
    expect(onClose).not.toHaveBeenCalled();
    await user.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('stops the page behind from scrolling while open, and restores it after', () => {
    document.body.style.overflow = 'auto';
    const { unmount } = render(
      <Modal title="Pay" onClose={() => undefined}>
        x
      </Modal>,
    );
    expect(document.body.style.overflow).toBe('hidden');
    unmount();
    expect(document.body.style.overflow).toBe('auto');
    document.body.style.overflow = '';
  });
});
