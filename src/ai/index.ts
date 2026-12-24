export {
  asJsonObject,
  isValidApiKey,
  normalizeBaseUrl,
  parseHttpBaseUrl,
  readBounded,
  readModelJson,
} from './http.ts';
export {
  openModelSecret,
  readTextModelSecretForEndpoint,
  sealModelSecret,
} from './secrets.ts';
export {
  AiChatError,
  FREE_ROUTER_BASE_URL,
  isContextLengthError,
  requestChatCompletion,
  stripMarkdownCodeFence,
  type AiChatErrorKind,
  type ChatCompletionOptions,
  type ChatCompletionResult,
} from './chat.ts';
export {
  classifyDiscoveredModel,
  discoverRouterModels,
  type DiscoveredModel,
} from './discovery.ts';
