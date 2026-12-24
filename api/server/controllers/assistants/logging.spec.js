const mockLogger = {
  debug: jest.fn(),
  info: jest.fn(),
  warn: jest.fn(),
  error: jest.fn(),
};
const mockCreate = jest.fn();
const mockGetOpenAIClient = jest.fn();
const mockUpdateAssistantDoc = jest.fn();
const mockUpdate = jest.fn();

jest.mock('@librechat/data-schemas', () => ({ logger: mockLogger }));
jest.mock('@librechat/api', () => ({
  resolveAssistantToolPermissions: jest.fn(async () => () => true),
}));
jest.mock('librechat-data-provider', () => ({
  FileContext: { avatar: 'avatar' },
  ToolCallTypes: {},
}));
jest.mock('~/models', () => ({
  deleteFileByFilter: jest.fn(),
  updateAssistantDoc: mockUpdateAssistantDoc,
  getAssistants: jest.fn(),
}));
jest.mock('~/server/services/Files/process', () => ({
  uploadImageBuffer: jest.fn(),
  filterFile: jest.fn(),
}));
jest.mock('~/server/middleware/assistants/validateAuthor', () => jest.fn());
jest.mock('~/server/services/Files/strategies', () => ({
  getStrategyFunctions: jest.fn(),
}));
jest.mock('~/server/services/ActionService', () => ({
  deleteAssistantActions: jest.fn(),
  validateAndUpdateTool: jest.fn(),
}));
jest.mock('~/server/controllers/assistants/helpers', () => ({
  getOpenAIClient: mockGetOpenAIClient,
  fetchAssistants: jest.fn(),
}));
jest.mock('~/server/services/Config', () => ({
  getCachedTools: jest.fn().mockResolvedValue({}),
}));
jest.mock('~/server/services/MCP', () => ({
  healMcpToolNames: jest.fn(({ tools }) => tools),
  getAssistantToolDefinitions: jest.fn().mockResolvedValue({}),
  toProviderToolDefinition: jest.fn((tool) => tool),
}));
jest.mock('~/app/clients/tools', () => ({
  manifestToolMap: {},
  isAgentsOnlyTool: jest.fn((tool) => typeof tool === 'object'),
}));

const controllers = [[require('./v1')], [require('./v2')]];

describe.each(controllers)('assistant writes', ({ createAssistant, patchAssistant }) => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockCreate.mockImplementation(async (data) => ({ id: 'assistant-1', ...data }));
    mockGetOpenAIClient.mockResolvedValue({
      openai: {
        locals: {},
        beta: { assistants: { create: mockCreate, update: mockUpdate } },
      },
    });
    mockUpdateAssistantDoc.mockResolvedValue({
      conversation_starters: ['PRIVATE-SENTINEL'],
    });
  });

  it('takes neither provider file ids nor the author from the request', async () => {
    const createRequest = () => ({
      user: { id: 'user-1' },
      params: { id: 'assistant-1' },
      body: {
        endpoint: 'assistants',
        name: 'Mine',
        tools: [],
        file_ids: ['file-of-someone-else'],
        tool_resources: { code_interpreter: { file_ids: ['file-of-someone-else'] } },
        metadata: { author: 'user-2', avatar: '/images/user-2/a.png', avatar_source: 'local' },
      },
    });
    const res = { status: jest.fn().mockReturnThis(), json: jest.fn() };
    mockUpdate.mockResolvedValue({});

    await createAssistant(createRequest(), res);
    await patchAssistant(createRequest(), res);

    expect(mockCreate).toHaveBeenCalledWith({
      name: 'Mine',
      tools: [],
      metadata: { author: 'user-1', endpoint: 'assistants' },
    });
    expect(mockUpdate).toHaveBeenCalledWith('assistant-1', { name: 'Mine', tools: [] });
  });

  it('does not log submitted assistant content or tool names', async () => {
    const res = {
      status: jest.fn().mockReturnThis(),
      json: jest.fn(),
    };
    await createAssistant(
      {
        user: { id: 'user-1' },
        body: {
          endpoint: 'assistants',
          name: 'PRIVATE-SENTINEL',
          instructions: 'PRIVATE-SENTINEL',
          conversation_starters: ['PRIVATE-SENTINEL'],
          tools: [{ type: 'function', function: { name: 'PRIVATE-SENTINEL' } }],
        },
      },
      res,
    );

    expect(res.status).toHaveBeenCalledWith(201);
    expect(
      JSON.stringify([...mockLogger.warn.mock.calls, ...mockLogger.debug.mock.calls]),
    ).not.toContain('PRIVATE-SENTINEL');
  });
});
