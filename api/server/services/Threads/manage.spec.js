/**
 * Tests for recordUsage - the assistants-side token spend path.
 *
 * `createTransaction` reads the guard out of caller-supplied data, so an
 * omitted `transactions` is indistinguishable from an enabled one and the
 * write proceeds even when the resolved config says `enabled: false`.
 */

const mockSpendTokens = jest.fn().mockResolvedValue();

jest.mock('@librechat/api', () => ({
  countTokens: jest.fn().mockResolvedValue(0),
}));

jest.mock('@librechat/data-schemas', () => ({
  escapeRegExp: jest.fn((str) => str),
}));

jest.mock('~/models', () => ({
  saveMessage: jest.fn(),
  getMessages: jest.fn(),
  saveConvo: jest.fn(),
  spendTokens: (...args) => mockSpendTokens(...args),
}));

jest.mock('~/server/services/Files/process', () => ({
  retrieveAndProcessFile: jest.fn(),
}));

const { recordUsage, initThread } = require('./manage');

describe('recordUsage', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('forwards the resolved transactions config to spendTokens', async () => {
    await recordUsage({
      prompt_tokens: 100,
      completion_tokens: 50,
      model: 'gpt-4',
      user: 'user-123',
      conversationId: 'convo-123',
      transactions: { enabled: false },
    });

    expect(mockSpendTokens).toHaveBeenCalledTimes(1);
    expect(mockSpendTokens).toHaveBeenCalledWith(
      {
        user: 'user-123',
        model: 'gpt-4',
        context: 'message',
        conversationId: 'convo-123',
        transactions: { enabled: false },
      },
      { promptTokens: 100, completionTokens: 50 },
    );
  });

  it('forwards the config alongside an explicit context', async () => {
    await recordUsage({
      prompt_tokens: 10,
      completion_tokens: 5,
      model: 'gpt-4',
      user: 'user-123',
      conversationId: 'convo-123',
      context: 'incomplete',
      transactions: { enabled: true },
    });

    expect(mockSpendTokens).toHaveBeenCalledWith(
      expect.objectContaining({ context: 'incomplete', transactions: { enabled: true } }),
      expect.any(Object),
    );
  });

  it('leaves the call unchanged when no config is supplied', async () => {
    await recordUsage({
      prompt_tokens: 10,
      completion_tokens: 5,
      model: 'gpt-4',
      user: 'user-123',
      conversationId: 'convo-123',
    });

    expect(mockSpendTokens).toHaveBeenCalledWith(
      expect.objectContaining({ transactions: undefined }),
      expect.any(Object),
    );
  });
});

describe('initThread', () => {
  const body = { messages: [{ role: 'user', content: 'hello' }], metadata: { user: 'user-123' } };
  const createOpenAI = (retrieve) => ({
    req: { user: { id: 'user-123' } },
    beta: {
      threads: {
        retrieve,
        create: jest.fn().mockResolvedValue({ id: 'thread-new' }),
        messages: { create: jest.fn().mockResolvedValue({ id: 'message-1' }) },
      },
    },
  });

  it.each([
    ["another user's thread", { metadata: { user: 'user-456' } }],
    ['a thread that names no user', { metadata: {} }],
  ])('refuses %s', async (_name, thread) => {
    const openai = createOpenAI(jest.fn().mockResolvedValue(thread));

    await expect(initThread({ openai, body, thread_id: 'thread-1' })).rejects.toThrow(
      'Thread does not belong to the user',
    );
    expect(openai.beta.threads.messages.create).not.toHaveBeenCalled();
  });

  it("adds the message to the user's own thread", async () => {
    const openai = createOpenAI(jest.fn().mockResolvedValue({ metadata: { user: 'user-123' } }));

    const result = await initThread({ openai, body, thread_id: 'thread-1' });

    expect(result.thread_id).toBe('thread-1');
    expect(openai.beta.threads.messages.create).toHaveBeenCalledTimes(1);
  });

  it('creates a thread without a lookup when none is given', async () => {
    const openai = createOpenAI(jest.fn());

    const result = await initThread({ openai, body });

    expect(result.thread_id).toBe('thread-new');
    expect(openai.beta.threads.retrieve).not.toHaveBeenCalled();
  });
});
