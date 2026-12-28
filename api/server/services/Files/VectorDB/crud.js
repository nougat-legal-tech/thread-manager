const fs = require('fs');
const axios = require('axios');
const FormData = require('form-data');
const { logger } = require('@librechat/data-schemas');
const { FileSources } = require('librechat-data-provider');
const {
  logAxiosError,
  generateShortLivedToken,
  generateRagScopedToken,
} = require('@librechat/api');
const { getFiles } = require('~/models');

/**
 * Deletes a file from the vector database. This function takes a file object, constructs the full path, and
 * verifies the path's validity before deleting the file. If the path is invalid, an error is thrown.
 *
 * @param {ServerRequest} req - The request object from Express.
 * @param {MongoFile} file - The file object to be deleted. It should have a `filepath` property that is
 *                           a string representing the path of the file relative to the publicPath.
 *
 * @returns {Promise<void>}
 *          A promise that resolves when the file has been successfully deleted, or throws an error if the
 *          file path is invalid or if there is an error in deletion.
 */
const deleteVectors = async (req, file, { entityId } = {}) => {
  if (!file.embedded || !process.env.RAG_API_URL) {
    return;
  }
  /* With entityId, only that agent's copy goes, as when the agent itself is deleted
   * and the file stays with its owner and any other agent. */
  if (entityId) {
    try {
      await axios.delete(`${process.env.RAG_API_URL}/documents`, {
        headers: {
          Authorization: `Bearer ${generateRagScopedToken(req.user.id.toString(), String(entityId))}`,
          'Content-Type': 'application/json',
          accept: 'application/json',
        },
        data: [file.file_id],
      });
    } catch (error) {
      logAxiosError({ error, message: 'Error deleting agent vectors' });
      if (error.response?.status !== 404) {
        throw new Error(error.message || 'An error occurred during vector deletion.');
      }
    }
    return;
  }
  /* Vectors live under each namespace that embedded them: the user's own, and each
   * agent's entity id. A user token reaches only the first, and RAG answers 404 for the
   * rest, so without a token scoped to each agent its copy outlived the file. The list
   * comes from the stored record, never from the request body. Records from before
   * namespaces were tracked list none, so the agent a delete is made from is added too,
   * but only when the route checked edit access to it (agent_id with tool_resource). */
  const userId = req.user.id.toString();
  const [stored] = await getFiles({ file_id: file.file_id });
  const checkedAgentId =
    req.body?.agent_id && req.body?.tool_resource ? String(req.body.agent_id) : null;
  const entityIds = [
    ...new Set([
      ...(stored?.metadata?.embeddedEntities ?? []).map((id) => String(id)),
      ...(checkedAgentId ? [checkedAgentId] : []),
    ]),
  ].filter((id) => id && id !== userId);
  const tokens = [
    generateShortLivedToken(userId),
    ...entityIds.map((entityId) => generateRagScopedToken(userId, entityId)),
  ];
  for (const jwtToken of tokens) {
    try {
      await axios.delete(`${process.env.RAG_API_URL}/documents`, {
        headers: {
          Authorization: `Bearer ${jwtToken}`,
          'Content-Type': 'application/json',
          accept: 'application/json',
        },
        data: [file.file_id],
      });
    } catch (error) {
      logAxiosError({
        error,
        message: 'Error deleting vectors',
      });
      /* Only a 404 means the namespace holds nothing of this file. Any other failure,
       * a connection error with no response included, keeps the record so a retry
       * can still find the vectors. */
      if (error.response?.status !== 404) {
        logger.warn('Error deleting vectors, file will not be deleted');
        throw new Error(error.message || 'An error occurred during file deletion.');
      }
    }
  }
};

/**
 * Uploads a file to the configured Vector database
 *
 * @param {Object} params - The params object.
 * @param {Object} params.req - The request object from Express. It should have a `user` property with an `id` representing the user
 * @param {Express.Multer.File} params.file - The file object, which is part of the request. The file object should
 *                                     have a `path` property that points to the location of the uploaded file.
 * @param {string} params.file_id - The file ID.
 * @param {string} [params.entity_id] - The entity ID for shared resources.
 * @param {Object} [params.storageMetadata] - Storage metadata for dual storage pattern.
 *
 * @returns {Promise<{ filepath: string, bytes: number }>}
 *          A promise that resolves to an object containing:
 *            - filepath: The path where the file is saved.
 *            - bytes: The size of the file in bytes.
 */
async function uploadVectors({ req, file, file_id, entity_id, storageMetadata, signal }) {
  if (!process.env.RAG_API_URL) {
    throw new Error('RAG_API_URL not defined');
  }

  try {
    const jwtToken = entity_id
      ? generateRagScopedToken(req.user.id, entity_id)
      : generateShortLivedToken(req.user.id);
    const formData = new FormData();
    formData.append('file_id', file_id);
    formData.append('file', fs.createReadStream(file.path));
    if (entity_id != null && entity_id) {
      formData.append('entity_id', entity_id);
    }

    // Include storage metadata for RAG API to store with embeddings
    if (storageMetadata) {
      formData.append('storage_metadata', JSON.stringify(storageMetadata));
    }

    const formHeaders = formData.getHeaders();

    const response = await axios.post(`${process.env.RAG_API_URL}/embed`, formData, {
      ...(signal ? { signal } : {}),
      headers: {
        Authorization: `Bearer ${jwtToken}`,
        accept: 'application/json',
        ...formHeaders,
      },
    });

    const responseData = response.data;
    logger.debug('Response from embedding file', responseData);

    if (responseData.known_type === false) {
      throw new Error(`File embedding failed. The filetype ${file.mimetype} is not supported`);
    }

    if (!responseData.status) {
      throw new Error('File embedding failed.');
    }

    return {
      bytes: file.size,
      filename: file.originalname,
      filepath: FileSources.vectordb,
      embedded: Boolean(responseData.known_type),
    };
  } catch (error) {
    const detail = error?.response?.data?.detail;
    if (detail?.code === 'embedding_quota_exhausted') {
      logger.warn('Vector indexing deferred because embedding quota is exhausted');
      throw Object.assign(
        new Error(
          detail.message || 'Document indexing is deferred until embedding quota is available.',
        ),
        { code: 'EMBEDDING_QUOTA_EXHAUSTED', userErrorStatusCode: 503 },
      );
    }

    logAxiosError({
      error,
      message: 'Error uploading vectors',
    });
    throw new Error(error.message || 'An error occurred during file upload.');
  }
}

module.exports = {
  deleteVectors,
  uploadVectors,
};
