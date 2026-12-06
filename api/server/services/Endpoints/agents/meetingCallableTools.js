const { Constants } = require('librechat-data-provider');

const VIENNA_MEETING_MCP_SERVER = 'juristai-django';

/**
 * Add only the app-scoped MCP callables Django supplied for this signed
 * meeting turn. Tool execution still passes the meeting authorization gate.
 * @param {object} agent
 * @param {object} requestBody
 * @param {boolean} hasMeetingGrant
 */
function addMeetingCallableTools(agent, requestBody, hasMeetingGrant) {
  if (!hasMeetingGrant || !agent || typeof agent !== 'object') {
    return;
  }

  const toolContext = requestBody?.juristaiToolContext;
  const availableTools = Array.isArray(toolContext?.availableTools)
    ? toolContext.availableTools
    : [];
  const contextAppId = toolContext?.user?.appId;
  const requestedAppId = requestBody?.additionalModelRequestFields?.appId ?? requestBody?.appId;
  const contextCaseId = toolContext?.case?.caseId;
  const requestedCaseId = requestBody?.caseId ?? requestBody?.metadata?.caseId;

  if (
    contextAppId == null ||
    String(contextAppId).trim() === '' ||
    (requestedAppId != null && String(contextAppId ?? '') !== String(requestedAppId)) ||
    (requestedCaseId != null && String(contextCaseId ?? '') !== String(requestedCaseId))
  ) {
    return;
  }

  const callableKeys = availableTools
    .filter(
      (record) =>
        record?.mcpCallable === true &&
        !(requestBody?.channel === 'meeting' && record.name === 'join_meeting') &&
        (!Array.isArray(record.appIds) ||
          record.appIds.map(String).includes(String(contextAppId))) &&
        typeof (record.mcpToolName || record.name) === 'string' &&
        /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,127}$/.test(record.mcpToolName || record.name),
    )
    .map(
      (record) =>
        `${record.mcpToolName || record.name}${Constants.mcp_delimiter}${VIENNA_MEETING_MCP_SERVER}`,
    );

  if (callableKeys.length === 0) {
    return;
  }

  agent.tools = [...new Set([...(Array.isArray(agent.tools) ? agent.tools : []), ...callableKeys])];
}

module.exports = { addMeetingCallableTools };
