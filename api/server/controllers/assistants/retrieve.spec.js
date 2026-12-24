const mockGetAssistant = jest.fn();
const mockGetAssistants = jest.fn();
const mockRetrieve = jest.fn();

jest.mock('@librechat/data-schemas', () => ({
  logger: { debug: jest.fn(), warn: jest.fn(), error: jest.fn() },
  SystemCapabilities: {},
}));
jest.mock('@librechat/api', () => ({}));
jest.mock('librechat-data-provider', () => ({ FileContext: {} }));
jest.mock('~/models', () => ({
  getAssistant: (...args) => mockGetAssistant(...args),
  getAssistants: (...args) => mockGetAssistants(...args),
}));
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

const { retrieveAssistant, getAssistantDocuments } = require('./v1');

describe.each([
  ['on', { assistants: { privateAssistants: true } }],
  ['off', { assistants: { privateAssistants: false } }],
  ['not configured', {}],
])('reading assistants with privateAssistants %s', (_setting, endpoints) => {
  const run = async (controller) => {
    const res = { status: jest.fn().mockReturnThis(), json: jest.fn() };
    /* A GET carries no body, so express leaves `req.body` undefined. */
    await controller(
      {
        user: { id: 'user-1' },
        params: { id: 'asst_1' },
        query: { endpoint: 'assistants' },
        config: { endpoints },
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

    const res = await run(retrieveAssistant);

    expect(res.status).toHaveBeenCalledWith(500);
    expect(JSON.stringify(res.json.mock.calls)).not.toContain('private');
  });

  it("returns the caller's own assistant", async () => {
    const assistant = { id: 'asst_1', instructions: 'mine' };
    mockGetAssistant.mockResolvedValue({ user: 'user-1' });
    mockRetrieve.mockResolvedValue(assistant);

    const res = await run(retrieveAssistant);

    expect(res.json).toHaveBeenCalledWith(assistant);
  });

  it("asks only for the caller's own assistant documents", async () => {
    mockGetAssistants.mockResolvedValue([{ user: 'user-1', assistant_id: 'asst_1' }]);

    const res = await run(getAssistantDocuments);

    expect(mockGetAssistants).toHaveBeenCalledWith({ user: 'user-1' }, expect.anything());
    expect(res.json).toHaveBeenCalledWith([{ assistant_id: 'asst_1' }]);
  });
});
