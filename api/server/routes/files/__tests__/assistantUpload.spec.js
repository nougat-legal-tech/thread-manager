const mockValidateAuthor = jest.fn();
const mockProcessFileUpload = jest.fn();
const mockOpenAI = {
  beta: { assistants: { retrieve: async () => ({ tools: [] }) } },
};

jest.mock('@librechat/data-schemas', () => ({
  logger: { warn: jest.fn(), error: jest.fn(), debug: jest.fn(), info: jest.fn() },
  SystemCapabilities: {},
}));
jest.mock('@librechat/api', () => ({
  sanitizeFilename: (name) => name,
  shouldUseUploadSse: () => false,
  sendUploadPolicyError: () => false,
  hasActiveFilePolicy: () => false,
  resolveUploadErrorMessage: (error) => error.message,
  getSafeErrorMetadata: () => ({}),
  assertUploadContentAllowed: async () => undefined,
  checkToolResourceUploadPermission: async () => true,
  resolveAssistantToolPermissions: async () => () => true,
}));
jest.mock('librechat-data-provider', () => ({
  EToolResources: {},
  EModelEndpoint: {},
  isAssistantsEndpoint: () => true,
  hasActivePiiPatterns: () => false,
  mergeFileConfig: () => ({}),
}));
jest.mock('~/server/services/Files/process', () => ({
  filterFile: jest.fn(),
  processFileUpload: (...args) => mockProcessFileUpload(...args),
}));
jest.mock('~/server/services/Files/routing', () => ({
  resolveEffectiveToolResource: async () => null,
  resolveUploadEndpoint: async () => 'assistants',
  resolveUploadAgent: async () => null,
}));
jest.mock('~/server/middleware/accessResources/fileAccess', () => ({ fileAccess: jest.fn() }));
jest.mock('~/server/services/Files/strategies', () => ({}));
jest.mock('~/server/controllers/assistants/helpers', () => ({
  getOpenAIClient: async () => ({ openai: mockOpenAI }),
}));
jest.mock(
  '~/server/middleware/assistants/validateAuthor',
  () =>
    (...args) =>
      mockValidateAuthor(...args),
);
jest.mock('~/server/middleware/roles/capabilities', () => ({ hasCapability: jest.fn() }));
jest.mock('~/server/services/PermissionService', () => ({ checkPermission: jest.fn() }));
jest.mock('~/server/utils/files', () => ({}));
jest.mock('~/server/utils/pathSafety', () => ({ assertSinglePathSegment: (_name, v) => v }));
jest.mock('~/cache', () => ({ getLogStores: jest.fn() }));
jest.mock('~/server/middleware/limiters/uploadLimiters', () => ({
  createFileLimiters: () => ({
    fileUploadIpLimiter: (_req, _res, next) => next(),
    fileUploadUserLimiter: (_req, _res, next) => next(),
  }),
}));
jest.mock('~/models', () => ({}));

const { handleFileUpload } = require('../files');

describe('POST /files attaching a file to an assistant', () => {
  const upload = async () => {
    const req = {
      user: { id: 'user-1' },
      body: { endpoint: 'assistants', assistant_id: 'asst_1' },
      file: { filename: 'a.txt', originalname: 'a.txt' },
      config: {},
    };
    const res = { status: jest.fn().mockReturnThis(), json: jest.fn() };
    await handleFileUpload(req, res);
    return { req, res };
  };

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('uploads nothing when the caller may not edit the assistant', async () => {
    mockValidateAuthor.mockRejectedValueOnce(new Error('not authored by the user'));

    const { req, res } = await upload();

    expect(mockValidateAuthor).toHaveBeenCalledWith({
      req,
      openai: mockOpenAI,
      overrideAssistantId: 'asst_1',
    });
    expect(res.status).toHaveBeenCalledWith(500);
    expect(mockProcessFileUpload).not.toHaveBeenCalled();
  });

  it('uploads when the caller may edit the assistant', async () => {
    await upload();

    expect(mockProcessFileUpload).toHaveBeenCalledTimes(1);
  });
});
