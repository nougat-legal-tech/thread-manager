import { executeFileSearchQuery } from './search';

describe('executeFileSearchQuery', () => {
  it('returns safe retry guidance when every RAG request fails', async () => {
    const logAxiosError = jest.fn();
    const result = await executeFileSearchQuery({
      query: 'confidential legal question',
      userId: 'user-1',
      files: [{ file_id: 'file-1' }],
      fileCitations: true,
      ragApiUrl: 'https://rag.example.test',
      httpClient: {
        post: jest.fn().mockRejectedValue(new Error('provider credit_balance_exhausted')),
      },
      generateShortLivedToken: jest.fn().mockReturnValue('short-lived-token'),
      generateRagScopedToken: jest.fn().mockReturnValue('scoped-token'),
      logAxiosError,
      selectFileCitationSources: jest.fn().mockReturnValue([]),
      logger: { debug: jest.fn() },
    });

    expect(result).toEqual([
      'File search is temporarily unavailable. Tell the user you could not verify the answer against their files and ask them to retry. Do not present an answer as grounded in those files.',
      undefined,
    ]);
    expect(JSON.stringify(result)).not.toContain('credit_balance_exhausted');
    expect(JSON.stringify(result)).not.toContain('confidential legal question');
    expect(logAxiosError.mock.calls[0][0].error.message).toBe('RAG request failed');
  });

  it('warns the model when results omit files whose retrieval failed', async () => {
    const result = await executeFileSearchQuery({
      query: 'compare these agreements',
      userId: 'user-1',
      files: [{ file_id: 'file-1' }, { file_id: 'file-2' }],
      fileCitations: false,
      ragApiUrl: 'https://rag.example.test',
      httpClient: {
        post: jest
          .fn()
          .mockResolvedValueOnce({
            data: [
              [
                {
                  page_content: 'The first agreement has a 30-day term.',
                  metadata: { source: 'first.pdf', page: 0 },
                },
                0.2,
              ],
            ],
          })
          .mockRejectedValueOnce(new Error('provider credit_balance_exhausted')),
      },
      generateShortLivedToken: jest.fn().mockReturnValue('short-lived-token'),
      generateRagScopedToken: jest.fn().mockReturnValue('scoped-token'),
      logAxiosError: jest.fn(),
      selectFileCitationSources: jest.fn().mockReturnValue([]),
      logger: { debug: jest.fn() },
    });

    expect(result[0]).toContain('The first agreement has a 30-day term.');
    expect(result[0]).toContain('retrieval failed for 1 of 2 attached files');
    expect(result[0]).toContain('results are incomplete');
    expect(result[0]).not.toContain('credit_balance_exhausted');
    expect(result[0]).not.toContain('compare these agreements');
  });

  it('binds agent namespace queries to a signed RAG entity token', async () => {
    const post = jest.fn().mockResolvedValue({ data: [] });
    const debug = jest.fn();
    const generateRagScopedToken = jest.fn().mockReturnValue('agent-scoped-token');
    await executeFileSearchQuery({
      query: 'matter',
      userId: 'user-1',
      files: [{ file_id: 'file-1', fromAgent: true }],
      entity_id: 'agent-1',
      fileCitations: false,
      ragApiUrl: 'https://rag.example.test',
      httpClient: { post },
      generateShortLivedToken: jest.fn().mockReturnValue('ordinary-token'),
      generateRagScopedToken,
      logAxiosError: jest.fn(),
      selectFileCitationSources: jest.fn().mockReturnValue([]),
      logger: { debug },
    });

    expect(generateRagScopedToken).toHaveBeenCalledWith('user-1', 'agent-1');
    expect(post.mock.calls[0][1]).toMatchObject({ entity_id: 'agent-1' });
    expect(post.mock.calls[0][2].headers.Authorization).toBe('Bearer agent-scoped-token');
    expect(JSON.stringify(debug.mock.calls)).not.toContain('matter');
    expect(JSON.stringify(debug.mock.calls)).not.toContain('file-1');
  });
});
