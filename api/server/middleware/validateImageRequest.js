const cookie = require('cookie');
const {
  createImageAuthorizationMiddleware,
  getAppConfigOptionsFromUser,
  getBasePath,
  isEnabled,
} = require('@librechat/api');
const {
  findSession,
  getAgent,
  getAssistant,
  getUserById,
  getUserPrincipals,
  hasCapabilityForPrincipals,
  hasPermission,
} = require('~/models');
const { getAppConfig } = require('~/server/services/Config');

/**
 * Thin Express adapter for the typed image-authorization service in `@librechat/api`.
 * @param {boolean | {secureImageLinks?: boolean}} [config]
 */
function createValidateImageRequest(config = {}) {
  const resolveDynamicConfig = typeof config !== 'boolean';
  const options =
    typeof config === 'boolean'
      ? { secureImageLinks: config }
      : { secureImageLinks: config.secureImageLinks };

  const deps = {
    parseCookies: cookie.parse,
    isOpenIdReuseEnabled: () => isEnabled(process.env.OPENID_REUSE_TOKENS),
    getBasePath,
    findSession,
    getAgent,
    getAssistant,
    getUserById,
    getUserPrincipals,
    hasCapabilityForPrincipals,
    hasPermission,
  };
  if (resolveDynamicConfig) {
    deps.getImageConfig = async ({ userId, user }) => {
      const appConfig = await getAppConfig(
        getAppConfigOptionsFromUser({ ...user, id: userId }, user.tenantId),
      );
      return { secureImageLinks: appConfig.secureImageLinks };
    };
  }

  return createImageAuthorizationMiddleware(options, deps);
}

module.exports = createValidateImageRequest;
