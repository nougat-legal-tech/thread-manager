const { logger, SystemCapabilities } = require('@librechat/data-schemas');
const { hasCapability } = require('~/server/middleware/roles/capabilities');
const { getAssistant } = require('~/models');

/**
 * Throws unless the caller may use and change the assistant: its recorded owner, or an
 * assistants admin of the same tenant.
 *
 * Every user's assistants sit in one provider account, so this holds whatever the endpoint
 * configuration says. Only our own record names the owner. An assistant without one is left
 * to admins that belong to no tenant.
 * @param {object} params
 * @param {object} params.req - Express Request
 * @param {object} params.req.body - The request payload.
 * @param {string} [params.overrideAssistantId] - The override assistant ID
 * @returns {Promise<void>}
 */
const validateAuthor = async ({ req, overrideAssistantId }) => {
  const assistant_id =
    overrideAssistantId ?? req.params.id ?? req.body?.assistant_id ?? req.query.assistant_id;

  /* A list would match on any of its entries, so one owned id would vouch for the others. */
  if (typeof assistant_id !== 'string' || !assistant_id) {
    throw new Error('A single assistant ID is required.');
  }

  if (await getAssistant({ assistantId: assistant_id, user: req.user.id })) {
    return;
  }

  let canManageAssistants = false;
  try {
    canManageAssistants = await hasCapability(req.user, SystemCapabilities.MANAGE_ASSISTANTS);
  } catch (err) {
    logger.warn(`[validateAuthor] capability check failed, denying bypass: ${err.message}`);
  }

  if (canManageAssistants) {
    const { tenantId } = req.user;
    const assistantDoc = tenantId ? await getAssistant({ assistantId: assistant_id }) : null;
    if (!tenantId || assistantDoc?.tenantId === tenantId) {
      logger.debug(`[validateAuthor] MANAGE_ASSISTANTS bypass for user ${req.user.id}`);
      return;
    }
  }

  throw new Error(`Assistant ${assistant_id} is not authored by the user.`);
};

module.exports = validateAuthor;
