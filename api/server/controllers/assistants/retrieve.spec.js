const mockGetAssistant = jest.fn();
const mockRetrieve = jest.fn();

jest.mock('@librechat/data-schemas', () => ({
  logger: { debug: jest.fn(), warn: jest.fn(), error: jest.fn() },
  SystemCapabilities: {},
}));
jest.mock('@librechat/api', () => ({}));
jest.mock('librechat-data-provider', () => ({ FileContext: {} }));
jest.mock('~/models', () => ({ getAssistant: (...args) => mockGetAssistant(...args) }));
jest.mock('~/server/middleware/roles/capabilities', () => ({
  hasCapability: async () => false,
}));
jest.mock('~/server/services/Files/process', () => ({}));
jest.mock('~/server/services/Files/strategies', () => ({}));
jest.mock('~/server/services/ActionService', () => ({}));
jest.mock('~/server/services/MCP', () => ({}));
jest.mock('~/app/clients/tools', () => ({}));
jest.mock('./helpers', () => ({
  getOpenAIClient: jest.fn(async () => ({
    openai: { beta: { assistants: { retrieve: (...args) => mockRetrieve(...args) } } },
  })),
}));

const { retrieveAssistant } = require('./v1');

describe('retrieveAssistant with privateAssistants on', () => {
  const run = async () => {
    const res = { status: jest.fn().mockReturnThis(), json: jest.fn() };
    /* A GET carries no body, so express leaves `req.body` undefined. */
    await retrieveAssistant(
      {
        user: { id: 'user-1' },
        params: { id: 'asst_1' },
        query: { endpoint: 'assistants' },
        config: { endpoints: { assistants: { privateAssistants: true } } },
      },
      res,
    );
    return res;
  };

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("does not return another user's assistant", async () => {
    mockGetAssistant.mockResolvedValue(null);
    mockRetrieve.mockResolvedValue({
      id: 'asst_1',
      instructions: 'private',
      metadata: { author: 'user-2' },
    });

    const res = await run();

    expect(res.status).toHaveBeenCalledWith(500);
    expect(JSON.stringify(res.json.mock.calls)).not.toContain('private');
  });

  it("returns the caller's own assistant", async () => {
    const assistant = { id: 'asst_1', instructions: 'mine' };
    mockGetAssistant.mockResolvedValue({ user: 'user-1' });
    mockRetrieve.mockResolvedValue(assistant);

    const res = await run();

    expect(res.json).toHaveBeenCalledWith(assistant);
  });
});
