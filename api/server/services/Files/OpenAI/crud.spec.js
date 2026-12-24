jest.mock('@librechat/agents', () => ({ sleep: jest.fn() }));

const OpenAI = require('openai');
const { deleteOpenAIFile } = require('./crud');

describe('deleteOpenAIFile', () => {
  const req = { user: { id: 'user-1' } };

  /* A real client, so that a method the SDK does not have fails here. */
  const createClient = (result) => {
    const openai = new OpenAI({ apiKey: 'test' });
    jest.spyOn(openai.files, 'delete').mockResolvedValue(result);
    return openai;
  };

  it('deletes the file at the provider', async () => {
    const openai = createClient({ deleted: true });
    await deleteOpenAIFile(req, { file_id: 'file-1' }, openai);
    expect(openai.files.delete).toHaveBeenCalledWith('file-1');
  });

  it('fails when the provider keeps the file', async () => {
    const openai = createClient({ deleted: false });
    await expect(deleteOpenAIFile(req, { file_id: 'file-1' }, openai)).rejects.toThrow(
      'returned `false`',
    );
  });
});
