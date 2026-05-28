import { LLMMessage, LLMProvider, LLMResponse, LLMToolCall, LLMToolDefinition } from '../types';
import { DEFAULT_OPENROUTER_MODEL } from '../constants';

type OpenRouterMessage = {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string | Array<{ type: 'text'; text: string } | { type: 'image_url'; image_url: { url: string } }>;
  name?: string;
  tool_call_id?: string;
  tool_calls?: LLMToolCall[];
};

export class OpenRouterProvider implements LLMProvider {
  constructor(
    private apiKey: string,
    private baseUrl: string = 'https://openrouter.ai/api/v1'
  ) {}

  async generateCompletion(
    messages: LLMMessage[],
    tools?: LLMToolDefinition[],
    systemInstruction?: string,
    modelName: string = DEFAULT_OPENROUTER_MODEL
  ): Promise<LLMResponse> {
    const systemMessages = this.buildSystemMessages(systemInstruction, tools);
    const mappedMessages = this.mapMessages(messages);

    const payload: any = {
      model: modelName || DEFAULT_OPENROUTER_MODEL,
      messages: [...systemMessages, ...mappedMessages],
      temperature: 0.4,
      max_tokens: 2048,
      include_reasoning: false,
      reasoning: {
        enabled: false,
        exclude: true
      },
    };

    if (tools?.length) {
      payload.tools = tools;
      payload.tool_choice = 'auto';
    }

    const response = await fetch(`${this.baseUrl.replace(/\/$/, '')}/chat/completions`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${this.apiKey}`,
        'Content-Type': 'application/json',
        'HTTP-Referer': this.getReferer(),
        'X-Title': 'The Delegation'
      },
      body: JSON.stringify(payload)
    });

    const result = await response.json().catch(() => null);

    if (!response.ok) {
      const message = result?.error?.message || result?.message || `OpenRouter request failed (${response.status})`;
      throw new Error(message);
    }

    const choice = result?.choices?.[0];
    const message = choice?.message || {};
    const text = this.contentToText(message.content);
    const nativeToolCalls = this.normalizeToolCalls(message.tool_calls);
    const parsed = nativeToolCalls.length > 0 ? null : this.parseToolCallsFromText(text);
    const toolCalls = nativeToolCalls.length > 0 ? nativeToolCalls : parsed.toolCalls;
    const content = nativeToolCalls.length > 0 ? text : parsed.content;

    const usage = result?.usage ? {
      promptTokens: result.usage.prompt_tokens || 0,
      completionTokens: result.usage.completion_tokens || 0,
      totalTokens: result.usage.total_tokens || 0
    } : undefined;

    return {
      content,
      tool_calls: toolCalls.length > 0 ? toolCalls : undefined,
      usage,
      finishReason: choice?.finish_reason,
      raw: result,
      request: {
        contents: payload.messages,
        systemInstruction,
        tools
      }
    };
  }

  private buildSystemMessages(systemInstruction?: string, tools?: LLMToolDefinition[]): OpenRouterMessage[] {
    const messages: OpenRouterMessage[] = [];
    const fallbackInstruction = tools?.length
      ? `If native tool calling is unavailable, return only this JSON shape with no markdown: {"tool_calls":[{"name":"tool_name","args":{}}]}. Use one of these tool names: ${tools.map(t => t.function.name).join(', ')}.`
      : '';
    const content = [systemInstruction, fallbackInstruction].filter(Boolean).join('\n\n');
    if (content) messages.push({ role: 'system', content });
    return messages;
  }

  private mapMessages(messages: LLMMessage[]): OpenRouterMessage[] {
    return messages
      .filter(m => m.role !== 'system')
      .map(m => {
        const role = m.role === 'assistant' ? 'assistant' : m.role === 'tool' ? 'tool' : 'user';
        const message: OpenRouterMessage = {
          role,
          content: this.mapContent(m)
        };

        if (m.role === 'tool') {
          message.name = m.name;
          message.tool_call_id = m.name || 'tool';
        }

        if (m.tool_calls?.length) {
          message.tool_calls = this.normalizeToolCalls(m.tool_calls);
        }

        return message;
      });
  }

  private mapContent(message: LLMMessage): OpenRouterMessage['content'] {
    if (!message.images?.length) return message.content || '';

    const content: Array<{ type: 'text'; text: string } | { type: 'image_url'; image_url: { url: string } }> = [];
    if (message.content) content.push({ type: 'text', text: message.content });
    for (const image of message.images) {
      content.push({ type: 'image_url', image_url: { url: image } });
    }
    return content;
  }

  private normalizeToolCalls(toolCalls: any[] | undefined): LLMToolCall[] {
    if (!Array.isArray(toolCalls)) return [];
    return toolCalls
      .map((tc) => {
        const name = tc?.function?.name || tc?.name;
        if (!name) return null;
        const rawArgs = tc?.function?.arguments ?? tc?.arguments ?? {};
        const args = typeof rawArgs === 'string' ? rawArgs : JSON.stringify(rawArgs);
        return {
          id: tc.id || Math.random().toString(36).slice(2),
          type: 'function' as const,
          function: { name, arguments: args }
        };
      })
      .filter(Boolean) as LLMToolCall[];
  }

  private parseToolCallsFromText(text: string): { content: string | null; toolCalls: LLMToolCall[] } {
    const parsed = this.tryParseJsonBlock(text);
    const candidates = Array.isArray(parsed?.tool_calls)
      ? parsed.tool_calls
      : Array.isArray(parsed?.tools)
        ? parsed.tools
        : parsed?.name
          ? [parsed]
          : [];

    const toolCalls = candidates
      .map((call: any) => {
        const name = call?.name || call?.function?.name;
        if (!name) return null;
        const args = call?.args ?? call?.arguments ?? call?.function?.arguments ?? {};
        return {
          id: Math.random().toString(36).slice(2),
          type: 'function' as const,
          function: {
            name,
            arguments: typeof args === 'string' ? args : JSON.stringify(args)
          }
        };
      })
      .filter(Boolean) as LLMToolCall[];

    return {
      content: toolCalls.length > 0 ? '' : text,
      toolCalls
    };
  }

  private tryParseJsonBlock(text: string): any {
    if (!text) return null;

    const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
    const raw = fenced?.[1] || text;

    try {
      return JSON.parse(raw.trim());
    } catch {}

    const objectMatch = raw.match(/\{[\s\S]*\}/);
    if (!objectMatch) return null;

    try {
      return JSON.parse(objectMatch[0]);
    } catch {
      return null;
    }
  }

  private contentToText(content: any): string {
    if (typeof content === 'string') return content;
    if (!Array.isArray(content)) return '';
    return content
      .map(part => typeof part === 'string' ? part : part?.text || '')
      .join('');
  }

  private getReferer(): string {
    if (typeof window !== 'undefined' && window.location?.origin) return window.location.origin;
    return 'http://localhost:3000';
  }
}
