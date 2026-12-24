const mockGetAssistant = jest.fn();
const mockHasCapability = jest.fn();

jest.mock('@librechat/data-schemas', () => ({
  logger: { debug: jest.fn(), warn: jest.fn(), error: jest.fn() },
  SystemCapabilities: { MANAGE_ASSISTANTS: 'manage:assistants' },
}));
jest.mock('~/models', () => ({ getAssistant: (...args) => mockGetAssistant(...args) }));
jest.mock('~/server/middleware/roles/capabilities', () => ({
  hasCapability: (...args) => mockHasCapability(...args),
}));

const validateAuthor = require('./validateAuthor');

const records = [
  { assistant_id: 'asst_mine', user: 'user-1', tenantId: 'firm-a' },
  { assistant_id: 'asst_colleague', user: 'user-2', tenantId: 'firm-a' },
  { assistant_id: 'asst_other_firm', user: 'user-3', tenantId: 'firm-b' },
];

describe('validateAuthor', () => {
  const check = (assistant_id, { tenantId = 'firm-a', ...req } = {}) =>
    validateAuthor({
      req: {
        user: { id: 'user-1', tenantId },
        params: {},
        query: {},
        body: { endpoint: 'assistants', assistant_id },
        config: { endpoints: {} },
        ...req,
      },
    });

  beforeEach(() => {
    jest.clearAllMocks();
    mockHasCapability.mockResolvedValue(false);
    mockGetAssistant.mockImplementation(async ({ assistantId, user }) => {
      const found = records.find(
        (record) =>
          [assistantId].flat().includes(record.assistant_id) && (!user || record.user === user),
      );
      return found ?? null;
    });
  });

  it.each([
    ['the endpoint has no configuration', {}],
    ['privateAssistants is off', { assistants: { privateAssistants: false } }],
    ['privateAssistants is on', { assistants: { privateAssistants: true } }],
    ['the assistant is a supported one', { assistants: { supportedIds: ['asst_colleague'] } }],
  ])('lets only the recorded owner through when %s', async (_name, endpoints) => {
    const req = { config: { endpoints } };
    await expect(check('asst_mine', req)).resolves.toBeUndefined();
    await expect(check('asst_colleague', req)).rejects.toThrow('not authored by the user');
  });

  it('refuses an assistant with no recorded owner', async () => {
    await expect(check('asst_unrecorded')).rejects.toThrow('not authored by the user');
  });

  it.each([[['asst_mine', 'asst_colleague']], [undefined], [''], [{ id: 'asst_mine' }]])(
    'refuses %j as an assistant id',
    async (assistant_id) => {
      mockHasCapability.mockResolvedValue(true);
      await expect(check(assistant_id)).rejects.toThrow('single assistant ID');
      expect(mockGetAssistant).not.toHaveBeenCalled();
    },
  );

  it('lets an assistants admin manage the assistants of the same tenant only', async () => {
    mockHasCapability.mockResolvedValue(true);
    await expect(check('asst_colleague')).resolves.toBeUndefined();
    await expect(check('asst_other_firm')).rejects.toThrow('not authored by the user');
    await expect(check('asst_unrecorded')).rejects.toThrow('not authored by the user');
  });

  it('leaves unrecorded assistants to an admin that belongs to no tenant', async () => {
    mockHasCapability.mockResolvedValue(true);
    await expect(check('asst_unrecorded', { tenantId: '' })).resolves.toBeUndefined();
  });

  it('refuses when the capability check fails', async () => {
    mockHasCapability.mockRejectedValue(new Error('db down'));
    await expect(check('asst_colleague')).rejects.toThrow('not authored by the user');
  });
});
