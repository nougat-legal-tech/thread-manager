import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { TPromptGroup } from 'librechat-data-provider';
import VariableDialog from '../VariableDialog';

const mockSubmit = jest.fn();
const mockRecordUsage = jest.fn();
let mockOutside: ((event: { preventDefault: () => void }) => void) | undefined;
let mockOpenChange: ((open: boolean) => void) | undefined;

jest.mock('@librechat/client', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  return {
    OGDialog: ({
      open,
      onOpenChange,
      children,
    }: {
      open: boolean;
      onOpenChange: (open: boolean) => void;
      children: React.ReactNode;
    }) => {
      mockOpenChange = onOpenChange;
      return open ? React.createElement(React.Fragment, null, children) : null;
    },
    OGDialogContent: ({
      children,
      onInteractOutside,
    }: {
      children: React.ReactNode;
      onInteractOutside?: (event: { preventDefault: () => void }) => void;
    }) => {
      mockOutside = onInteractOutside;
      return React.createElement('div', { role: 'dialog' }, children);
    },
    OGDialogTitle: ({ children }: { children: React.ReactNode }) =>
      React.createElement('h2', null, children),
    Button: ({
      variant: _variant,
      ...props
    }: React.ButtonHTMLAttributes<HTMLButtonElement> & {
      variant?: string;
    }) => React.createElement('button', props),
    TextareaAutosize: React.forwardRef<
      HTMLTextAreaElement,
      React.TextareaHTMLAttributes<HTMLTextAreaElement> & {
        maxRows?: number;
      }
    >(({ maxRows: _maxRows, ...props }, ref) => React.createElement('textarea', { ...props, ref })),
    InputCombobox: () => null,
  };
});
jest.mock('react-markdown', () => ({ __esModule: true, default: () => null }));
jest.mock('remark-gfm', () => ({ __esModule: true, default: () => null }));
jest.mock('remark-math', () => ({ __esModule: true, default: () => null }));
jest.mock('remark-supersub', () => ({ __esModule: true, default: () => null }));
jest.mock('rehype-katex', () => ({ __esModule: true, default: () => null }));
jest.mock('rehype-highlight', () => ({ __esModule: true, default: () => null }));
jest.mock('../../editor/Markdown', () => ({ PromptVariableGfm: () => null }));
jest.mock('~/components/Chat/Messages/Content/MarkdownComponents', () => ({
  codeNoExecution: () => null,
}));
jest.mock('librechat-data-provider', () => ({
  replaceSpecialVars: ({ text }: { text: string }) => text,
}));
jest.mock('~/data-provider', () => ({
  useRecordPromptUsage: () => ({ mutate: mockRecordUsage }),
}));
jest.mock('~/hooks', () => ({
  useAuthContext: () => ({ user: null }),
  useLocalize: () => (key: string) => key,
  useSubmitMessage: () => ({ submitPrompt: mockSubmit }),
}));
jest.mock('~/utils', () => ({
  cn: (...parts: string[]) => parts.join(' '),
  defaultTextProps: '',
  detectVariables: () => true,
  wrapVariable: (variable: string) => '{{' + variable + '}}',
  extractVariableInfo: () => ({
    allVariables: ['name', 'place'],
    uniqueVariables: ['name', 'place'],
    variableIndexMap: new Map([
      ['name', 0],
      ['place', 1],
    ]),
  }),
}));

const group = {
  _id: 'prompt-group',
  name: 'Draft',
  productionPrompt: { prompt: 'Hello {{name}} in {{place}}' },
} as unknown as TPromptGroup;

/** Exercise the actual form and dismissal callback; only the dialog primitive is simulated. */
describe('VariableDialog outside dismissal', () => {
  const outside = () => {
    const preventDefault = jest.fn();
    mockOutside?.({ preventDefault });
    return preventDefault;
  };

  it('protects either entered variable and allows dismissal after both are cleared', async () => {
    render(<VariableDialog open={true} group={group} onClose={jest.fn()} />);
    const name = screen.getByRole('textbox', { name: 'name' });
    const place = screen.getByRole('textbox', { name: 'place' });

    expect(outside()).not.toHaveBeenCalled();
    fireEvent.change(name, { target: { value: 'Ada' } });
    expect(outside()).toHaveBeenCalledTimes(1);
    expect(name).toHaveValue('Ada');
    fireEvent.change(place, { target: { value: 'London' } });
    fireEvent.change(name, { target: { value: '' } });
    expect(outside()).toHaveBeenCalledTimes(1);
    fireEvent.change(place, { target: { value: '' } });
    expect(outside()).not.toHaveBeenCalled();
  });

  it('does not intercept explicit dismissal when the form is dirty', () => {
    const onClose = jest.fn();
    render(<VariableDialog open={true} group={group} onClose={onClose} />);
    fireEvent.change(screen.getByRole('textbox', { name: 'name' }), { target: { value: 'Ada' } });
    expect(outside()).toHaveBeenCalledTimes(1);
    mockOpenChange?.(false);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('submits entered values and closes normally', async () => {
    const onClose = jest.fn();
    render(<VariableDialog open={true} group={group} onClose={onClose} />);
    fireEvent.change(screen.getByRole('textbox', { name: 'name' }), { target: { value: 'Ada' } });
    fireEvent.change(screen.getByRole('textbox', { name: 'place' }), {
      target: { value: 'London' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'com_ui_submit' }));
    await waitFor(() => expect(mockSubmit).toHaveBeenCalledWith('Hello Ada in London'));
    expect(mockRecordUsage).toHaveBeenCalledWith('prompt-group');
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
