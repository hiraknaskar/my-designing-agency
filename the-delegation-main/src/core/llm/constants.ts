export const DEFAULT_MODELS = {
  text: 'gemini-3-flash-preview',
  image: 'gemini-3.1-flash-image-preview',
  music: 'lyria-3-clip-preview',
  video: 'veo-3.1-lite-generate-preview'
} as const;

export const DEFAULT_OPENROUTER_MODEL = 'z-ai/glm-4.5-air:free';

export const LLM_PROVIDERS = {
  gemini: 'Gemini',
  openrouter: 'OpenRouter'
} as const;

export type LLMProviderId = keyof typeof LLM_PROVIDERS;

export const AVAILABLE_MODELS = {
  text: [
    DEFAULT_OPENROUTER_MODEL,
    'gemini-3-flash-preview',
    'gemini-3.1-pro-preview',
    'gemini-3.1-flash-lite-preview'
  ],
  image: [
    'gemini-3.1-flash-image-preview',
    'gemini-3-pro-image-preview',
    'gemini-2.5-flash-image'
  ],
  music: [
    'lyria-3-clip-preview',
    'lyria-3-pro-preview'
  ],
  video: [
    'veo-3.1-lite-generate-preview',
    'veo-3.1-fast-generate-preview',
    'veo-3.1-generate-preview'
  ]
} as const;

export type ModelType = keyof typeof AVAILABLE_MODELS;
