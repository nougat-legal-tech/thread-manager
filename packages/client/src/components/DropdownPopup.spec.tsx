import React from 'react';
import * as Ariakit from '@ariakit/react';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import DropdownPopup from './DropdownPopup';

describe('DropdownPopup', () => {
  it.each([
    { key: '{ArrowDown}', item: 'First item' },
    { key: '{ArrowUp}', item: 'Last item' },
    { key: '{Enter}', item: 'First item' },
  ])('focuses $item when $key opens a menu that mounts by state', async ({ key, item }) => {
    function Example() {
      const [open, setOpen] = React.useState(false);
      return (
        <DropdownPopup
          menuId="late-menu"
          isOpen={open}
          setIsOpen={setOpen}
          mountByState={true}
          trigger={<Ariakit.MenuButton>Options</Ariakit.MenuButton>}
          items={[{ label: 'First item' }, { label: 'Last item' }]}
        />
      );
    }

    // JSDOM has no layout: Ariakit otherwise considers every item invisible.
    // Supply visibility only for this fixture; keep real keyboard and focus behavior.
    const originalVisibility = Object.getOwnPropertyDescriptor(
      HTMLElement.prototype,
      'checkVisibility',
    );
    Object.defineProperty(HTMLElement.prototype, 'checkVisibility', {
      configurable: true,
      value(this: HTMLElement) {
        const display = getComputedStyle(this).display;
        return this.isConnected && !this.closest('[hidden]') && display !== 'none';
      },
    });
    try {
      const user = userEvent.setup();
      render(<Example />);
      act(() => screen.getByRole('button', { name: 'Options' }).focus());
      await act(async () => {
        await user.keyboard(key);
      });
      await waitFor(() => expect(screen.getByRole('menuitem', { name: item })).toHaveFocus());
    } finally {
      if (originalVisibility) {
        Object.defineProperty(HTMLElement.prototype, 'checkVisibility', originalVisibility);
      } else {
        Reflect.deleteProperty(HTMLElement.prototype, 'checkVisibility');
      }
    }
  });

  it('restores pointer events on portaled menus so they stay clickable inside modal dialogs', () => {
    // A modal Radix dialog (OGDialog) sets `pointer-events: none` on body and only
    // re-enables it on its own content. A portaled menu is a body-level sibling and
    // would inherit `none`, making every item hit-transparent (#14487).
    document.body.style.pointerEvents = 'none';

    render(
      <DropdownPopup
        menuId="portal-click-test-menu"
        isOpen={true}
        setIsOpen={jest.fn()}
        modal={true}
        unmountOnHide={true}
        trigger={
          <Ariakit.MenuButton>
            <span>trigger</span>
          </Ariakit.MenuButton>
        }
        items={[{ label: 'From Local Computer', onClick: jest.fn() }]}
      />,
    );

    const menu = document.getElementById('portal-click-test-menu');
    expect(menu).not.toBeNull();
    expect(menu?.style.pointerEvents).toBe('auto');

    document.body.style.pointerEvents = '';
  });
});
