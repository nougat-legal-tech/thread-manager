const express = require('express');
const request = require('supertest');

const mockGetFiles = jest.fn();
const mockGetAssistant = jest.fn();
const mockProcessDeleteRequest = jest.fn();

jest.mock('@librechat/data-schemas', () => ({
  logger: { warn: jest.fn(), error: jest.fn(), debug: jest.fn(), info: jest.fn() },
  SystemCapabilities: {},
}));
jest.mock('@librechat/api', () => ({
  buildDeleteFilesResponse: (result, message) => ({ message, ...result }),
}));
jest.mock('librechat-data-provider', () => ({
  Time: {},
  isUUID: { safeParse: () => ({ success: false }) },
  CacheKeys: {},
  FileSources: { openai: 'openai', azure: 'azure', local: 'local', vectordb: 'vectordb' },
  ResourceType: {},
  EModelEndpoint: { azureAssistants: 'azureAssistants', assistants: 'assistants' },
  EToolResources: {
    execute_code: 'execute_code',
    file_search: 'file_search',
    image_edit: 'image_edit',
    context: 'context',
    ocr: 'ocr',
  },
  PermissionBits: {},
  checkOpenAIStorage: () => false,
  isAssistantsEndpoint: () => false,
  hasActivePiiPatterns: () => false,
  mergeFileConfig: () => ({}),
}));
jest.mock('~/server/services/Files/process', () => ({
  filterFile: jest.fn(),
  processFileUpload: jest.fn(),
  processDeleteRequest: (...args) => mockProcessDeleteRequest(...args),
  processAgentFileUpload: jest.fn(),
}));
jest.mock('~/server/services/Files/routing', () => ({}));
jest.mock('~/server/middleware/accessResources/fileAccess', () => ({ fileAccess: jest.fn() }));
jest.mock('~/server/services/Files/strategies', () => ({ getStrategyFunctions: jest.fn() }));
jest.mock('~/server/controllers/assistants/helpers', () => ({ getOpenAIClient: jest.fn() }));
jest.mock('~/server/middleware/roles/capabilities', () => ({ hasCapability: jest.fn() }));
jest.mock('~/server/services/PermissionService', () => ({ checkPermission: jest.fn() }));
jest.mock('~/server/utils/files', () => ({}));
jest.mock('~/server/utils/pathSafety', () => ({}));
jest.mock('~/cache', () => ({ getLogStores: jest.fn() }));
jest.mock('~/server/middleware/limiters/uploadLimiters', () => ({
  createFileLimiters: () => ({
    fileUploadIpLimiter: (_req, _res, next) => next(),
    fileUploadUserLimiter: (_req, _res, next) => next(),
  }),
}));
jest.mock('~/models', () => ({
  getRoleByName: jest.fn(),
  getFiles: (...args) => mockGetFiles(...args),
  getAssistant: (...args) => mockGetAssistant(...args),
}));

const router = require('../files');

const app = express();
app.use(express.json());
app.use((req, _res, next) => {
  req.user = { id: 'user-1' };
  next();
});
app.use('/files', router);

const unrecordedFile = { file_id: 'file-abc', filepath: 'https://x', source: 'openai' };

describe('DELETE /files for files with no record, on an assistant', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockGetFiles.mockResolvedValue([]);
    mockProcessDeleteRequest.mockResolvedValue({ deletedFileIds: [], failedFileIds: [] });
  });

  it('refuses when the caller does not own the assistant', async () => {
    mockGetAssistant.mockResolvedValue(null);
    const res = await request(app)
      .delete('/files')
      .send({ files: [unrecordedFile], assistant_id: 'asst_other', tool_resource: 'file_search' });
    expect(res.status).toBe(403);
    expect(mockGetAssistant).toHaveBeenCalledWith({ assistantId: 'asst_other', user: 'user-1' });
    expect(mockProcessDeleteRequest).not.toHaveBeenCalled();
  });

  it('refuses the Azure branch when the caller does not own the assistant', async () => {
    mockGetAssistant.mockResolvedValue(null);
    const res = await request(app)
      .delete('/files')
      .send({
        files: [{ ...unrecordedFile, filepath: 'azureAssistants' }],
        assistant_id: 'asst_other',
      });
    expect(res.status).toBe(403);
    expect(mockProcessDeleteRequest).not.toHaveBeenCalled();
  });

  it('passes on only Azure files, by id, from the Azure branch', async () => {
    mockGetAssistant.mockResolvedValue({ assistant_id: 'asst_mine', user: 'user-1' });
    const azureFile = { file_id: 'assistant-abc', filepath: 'azureAssistants', source: 'azure' };
    const res = await request(app)
      .delete('/files')
      .send({
        assistant_id: 'asst_mine',
        files: [
          { ...azureFile, embedded: true, user: 'victim' },
          { file_id: 'record-of-someone-else', source: 'text' },
          { file_id: 'record-of-someone-else', source: 'azure', embedded: true },
          { file_id: 'file-other', filepath: 'images/victim/a.png', source: 's3', user: 'victim' },
        ],
      });
    expect(res.status).toBe(200);
    expect(mockProcessDeleteRequest).toHaveBeenCalledWith(
      expect.objectContaining({ files: [azureFile] }),
    );
  });

  it("refuses to unlink the caller's own recorded file from someone else's assistant", async () => {
    mockGetFiles.mockResolvedValue([{ ...unrecordedFile, user: 'user-1' }]);
    mockGetAssistant.mockResolvedValue(null);
    const res = await request(app)
      .delete('/files')
      .send({ files: [unrecordedFile], assistant_id: 'asst_other', tool_resource: 'file_search' });
    expect(res.status).toBe(403);
    expect(mockProcessDeleteRequest).not.toHaveBeenCalled();
  });

  it("refuses a list that names someone else's assistant next to one the caller owns", async () => {
    mockGetAssistant.mockResolvedValue({ assistant_id: 'asst_mine', user: 'user-1' });
    const res = await request(app)
      .delete('/files')
      .send({ files: [unrecordedFile], assistant_id: ['asst_mine', 'asst_other'] });
    expect(res.status).toBe(403);
    expect(mockProcessDeleteRequest).not.toHaveBeenCalled();
  });

  it.each([['file-x/../../../files/file-1'], [['file-1']]])(
    'drops %j, which is no plain provider file id',
    async (file_id) => {
      mockGetAssistant.mockResolvedValue({ assistant_id: 'asst_mine', user: 'user-1' });
      await request(app)
        .delete('/files')
        .send({
          assistant_id: 'asst_mine',
          files: [{ file_id, filepath: 'azureAssistants', source: 'azure' }],
        });
      expect(mockProcessDeleteRequest).not.toHaveBeenCalled();
    },
  );

  it('unlinks from an assistant the caller owns', async () => {
    mockGetAssistant.mockResolvedValue({
      assistant_id: 'asst_mine',
      user: 'user-1',
      tool_resources: { file_search: { file_ids: ['file-abc'] } },
    });
    const res = await request(app)
      .delete('/files')
      .send({ files: [unrecordedFile], assistant_id: 'asst_mine', tool_resource: 'file_search' });
    expect(res.status).toBe(200);
    expect(mockProcessDeleteRequest).toHaveBeenCalledTimes(1);
  });
});
