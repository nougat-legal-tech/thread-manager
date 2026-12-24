const mockGetAssistants = jest.fn();
const mockHasCapability = jest.fn();
const mockList = jest.fn();

jest.mock('librechat-data-provider', () => ({
  EModelEndpoint: {
    assistants: 'assistants',
    azureAssistants: 'azureAssistants',
    azureOpenAI: 'azureOpenAI',
  },
  defaultOrderQuery: {},
  defaultAssistantsVersion: { assistants: 2, azureAssistants: 1 },
}));
jest.mock('@librechat/data-schemas', () => ({
  logger: { debug: jest.fn(), warn: jest.fn(), error: jest.fn() },
  SystemCapabilities: { MANAGE_ASSISTANTS: 'manage:assistants' },
}));
jest.mock('~/server/services/Endpoints/azureAssistants', () => ({ initializeClient: jest.fn() }));
jest.mock('~/server/services/Endpoints/assistants', () => ({
  initializeClient: jest.fn(async () => ({
    openai: { beta: { assistants: { list: (...args) => mockList(...args) } } },
  })),
}));
jest.mock('~/server/middleware/roles/capabilities', () => ({
  hasCapability: (...args) => mockHasCapability(...args),
}));
jest.mock('~/server/services/Config', () => ({ getEndpointsConfig: jest.fn() }));
jest.mock('~/models', () => ({ getAssistants: (...args) => mockGetAssistants(...args) }));

const { fetchAssistants } = require('./helpers');

const records = [
  { assistant_id: 'asst_mine', user: 'user-1', tenantId: 'firm-a' },
  { assistant_id: 'asst_colleague', user: 'user-2', tenantId: 'firm-a' },
  { assistant_id: 'asst_other_firm', user: 'user-3', tenantId: 'firm-b' },
];

describe('fetchAssistants', () => {
  const list = async ({ endpoints = {}, tenantId = 'firm-a' } = {}) => {
    const body = await fetchAssistants({
      req: {
        baseUrl: '/api/assistants/v2',
        user: { id: 'user-1', tenantId },
        query: { endpoint: 'assistants' },
        config: { endpoints },
      },
      res: {},
    });
    expect(body.first_id).toBe(body.data[0]?.id);
    expect(body.last_id).toBe(body.data[body.data.length - 1]?.id);
    return body.data.map(({ id }) => id);
  };

  beforeEach(() => {
    jest.clearAllMocks();
    mockHasCapability.mockResolvedValue(false);
    mockGetAssistants.mockImplementation(async ({ user }) =>
      records.filter((record) => !user || record.user === user),
    );
    mockList.mockResolvedValue({
      body: {
        data: [
          { id: 'asst_other_firm', metadata: { author: 'user-3' } },
          { id: 'asst_mine', metadata: { author: 'user-1' } },
          { id: 'asst_colleague', metadata: { author: 'user-2' } },
          { id: 'asst_unrecorded', metadata: { author: 'user-1' } },
        ],
        has_more: false,
        first_id: 'asst_other_firm',
        last_id: 'asst_unrecorded',
      },
    });
  });

  it.each([
    ['the endpoint has no configuration', {}],
    ['privateAssistants is off', { assistants: { privateAssistants: false } }],
    ['privateAssistants is on', { assistants: { privateAssistants: true } }],
    ['ids are excluded', { assistants: { excludedIds: ['asst_other_firm'] } }],
  ])("lists only the caller's own assistants when %s", async (_name, endpoints) => {
    expect(await list({ endpoints })).toEqual(['asst_mine']);
  });

  it('lists no assistant of someone else just because it is a supported one', async () => {
    const endpoints = { assistants: { supportedIds: ['asst_colleague'] } };
    expect(await list({ endpoints })).toEqual([]);
  });

  it('lists the assistants of the tenant for its admin', async () => {
    mockHasCapability.mockResolvedValue(true);
    expect(await list()).toEqual(['asst_mine', 'asst_colleague']);
  });

  it('lists every assistant for an admin that belongs to no tenant', async () => {
    mockHasCapability.mockResolvedValue(true);
    expect(await list({ tenantId: '' })).toHaveLength(4);
  });
});
