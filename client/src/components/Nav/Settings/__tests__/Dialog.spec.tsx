/* eslint-disable i18next/no-literal-string */
import userEvent from '@testing-library/user-event';
import { render, screen } from 'test/layout-test-utils';
import { SettingsDialog } from '../index';

jest.mock('../Content', () =>
  jest.fn(({ query }: { activeTab: string; query: string; ctx: unknown }) =>
    query.trim() ? (
      <div aria-label="Search results" aria-live="polite" />
    ) : (
      <div>
        <h3>Appearance</h3>
      </div>
    ),
  ),
);

describe('SettingsDialog', () => {
  it('renders the General tab by default with its sections', () => {
    render(<SettingsDialog open onOpenChange={jest.fn()} />);
    expect(screen.getByRole('heading', { name: /settings/i, level: 2 })).toBeInTheDocument();
    expect(screen.getByText('Appearance')).toBeInTheDocument();
  });

  it('allows the title to shrink and wrap without shrinking the close button', () => {
    render(<SettingsDialog open onOpenChange={jest.fn()} />);
    const title = screen.getByRole('heading', { name: /settings/i, level: 2 });
    const close = screen.getByRole('button', { name: /close settings/i });
    expect(title).toHaveClass('min-w-0', 'flex-1', '[overflow-wrap:anywhere]');
    expect(close).toHaveClass('shrink-0');
  });

  it('renders the active panel as a tabpanel wired to its trigger', () => {
    render(<SettingsDialog open onOpenChange={jest.fn()} />);
    const panel = screen.getByRole('tabpanel');
    const trigger = screen.getByRole('tab', { selected: true });
    expect(trigger).toHaveAttribute('aria-controls', panel.id);
    expect(panel).toHaveAttribute('aria-labelledby', trigger.id);
  });

  it('switches to search results when typing a query', async () => {
    render(<SettingsDialog open onOpenChange={jest.fn()} />);
    await userEvent.type(screen.getByRole('textbox'), 'language');
    expect(await screen.findByLabelText('Search results')).toBeInTheDocument();
  });
});
