jest.mock('axios', () => ({ delete: jest.fn(), post: jest.fn() }));
jest.mock('form-data', () => jest.fn());
jest.mock('librechat-data-provider', () => ({ FileSources: { vectordb: 'vectordb' } }));
jest.mock('@librechat/data-schemas', () => ({
  logger: { warn: jest.fn(), error: jest.fn(), debug: jest.fn(), info: jest.fn() },
}));
jest.mock('@librechat/api', () => ({
  logAxiosError: jest.fn(),
  generateShortLivedToken: jest.fn((userId) => `user:${userId}`),
  generateRagScopedToken: jest.fn((userId, entityId) => `entity:${userId}:${entityId}`),
}));
jest.mock('~/models', () => ({ getFiles: jest.fn() }));

const axios = require('axios');
const { getFiles } = require('~/models');
const { deleteVectors } = require('./crud');

const req = { user: { id: 'user-1' } };
const tokensUsed = () =>
  axios.delete.mock.calls.map(([, options]) => options.headers.Authorization);

describe('deleteVectors', () => {
  beforeEach(() => {
    process.env.RAG_API_URL = 'http://rag';
    axios.delete.mockResolvedValue({ status: 200 });
  });

  it('deletes under the user and every agent namespace on the stored record', async () => {
    getFiles.mockResolvedValue([
      {
        file_id: 'f1',
        metadata: { embeddedEntities: ['agent_a', 'user-1', 'agent_b', 'agent_a'] },
      },
    ]);
    await deleteVectors(req, { file_id: 'f1', embedded: true });
    expect(getFiles).toHaveBeenCalledWith({ file_id: 'f1' });
    expect(tokensUsed()).toEqual([
      'Bearer user:user-1',
      'Bearer entity:user-1:agent_a',
      'Bearer entity:user-1:agent_b',
    ]);
    expect(
      axios.delete.mock.calls.every(
        ([url, options]) => url === 'http://rag/documents' && options.data[0] === 'f1',
      ),
    ).toBe(true);
  });

  it('ignores namespaces sent in the request body', async () => {
    getFiles.mockResolvedValue([{ file_id: 'f1', metadata: {} }]);
    await deleteVectors(req, {
      file_id: 'f1',
      embedded: true,
      metadata: { embeddedEntities: ['someone_elses_agent'] },
    });
    expect(tokensUsed()).toEqual(['Bearer user:user-1']);
  });

  it('adds the agent a checked delete is made from, for records without namespaces', async () => {
    getFiles.mockResolvedValue([{ file_id: 'f1', metadata: {} }]);
    await deleteVectors(
      { ...req, body: { agent_id: 'agent_c', tool_resource: 'file_search' } },
      { file_id: 'f1', embedded: true },
    );
    expect(tokensUsed()).toEqual(['Bearer user:user-1', 'Bearer entity:user-1:agent_c']);
  });

  it('does not add an agent named without a tool resource, which the route does not check', async () => {
    getFiles.mockResolvedValue([{ file_id: 'f1', metadata: {} }]);
    await deleteVectors(
      { ...req, body: { agent_id: 'agent_c' } },
      { file_id: 'f1', embedded: true },
    );
    expect(tokensUsed()).toEqual(['Bearer user:user-1']);
  });

  it('treats a namespace without the file as done and keeps going', async () => {
    getFiles.mockResolvedValue([{ file_id: 'f1', metadata: { embeddedEntities: ['agent_a'] } }]);
    axios.delete
      .mockRejectedValueOnce(Object.assign(new Error('nf'), { response: { status: 404 } }))
      .mockResolvedValueOnce({ status: 200 });
    await expect(deleteVectors(req, { file_id: 'f1', embedded: true })).resolves.toBeUndefined();
    expect(tokensUsed()).toEqual(['Bearer user:user-1', 'Bearer entity:user-1:agent_a']);
  });

  it('fails the delete when RAG fails, so the record is kept', async () => {
    getFiles.mockResolvedValue([{ file_id: 'f1', metadata: { embeddedEntities: ['agent_a'] } }]);
    axios.delete
      .mockResolvedValueOnce({ status: 200 })
      .mockRejectedValueOnce(Object.assign(new Error('down'), { response: { status: 503 } }));
    await expect(deleteVectors(req, { file_id: 'f1', embedded: true })).rejects.toThrow('down');
  });

  it('with entityId deletes only that agent copy, without reading the record', async () => {
    await deleteVectors(req, { file_id: 'f1', embedded: true }, { entityId: 'agent_a' });
    expect(getFiles).not.toHaveBeenCalled();
    expect(tokensUsed()).toEqual(['Bearer entity:user-1:agent_a']);
  });

  it('with entityId fails when the vector store fails, so the agent is kept', async () => {
    axios.delete.mockRejectedValueOnce(
      Object.assign(new Error('down'), { response: { status: 503 } }),
    );
    await expect(
      deleteVectors(req, { file_id: 'f1', embedded: true }, { entityId: 'agent_a' }),
    ).rejects.toThrow('down');
  });

  it('fails the delete on a connection error with no response, so the record is kept', async () => {
    getFiles.mockResolvedValue([{ file_id: 'f1', metadata: {} }]);
    axios.delete.mockRejectedValueOnce(new Error('ECONNREFUSED'));
    await expect(deleteVectors(req, { file_id: 'f1', embedded: true })).rejects.toThrow(
      'ECONNREFUSED',
    );
  });

  it('does nothing for a file that was never embedded', async () => {
    await deleteVectors(req, { file_id: 'f1', embedded: false });
    expect(getFiles).not.toHaveBeenCalled();
    expect(axios.delete).not.toHaveBeenCalled();
  });
});
