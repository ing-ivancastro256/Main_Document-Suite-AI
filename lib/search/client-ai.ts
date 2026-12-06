import {
  renderSearchPromptTemplate,
  SEARCH_QUERY_ARCHITECT_TEMPLATE,
} from '@/lib/prompts/search-prompts';
import { resolvePromptForFunction } from '@/lib/prompts-library/function-bindings';
import type { SearchAiSuggestion, SearchVertical } from '@/lib/search/types';
import type { ProviderId } from '@/lib/types/domain';
import { parseJsonResponseSafely } from '@/lib/utils';

export async function optimizeSearchQueryWithAi(params: {
  userGoal: string;
  activeVertical: SearchVertical;
  preferredLanguage: string;
  providerId: ProviderId;
  modelId: string;
  apiKey?: string;
}): Promise<{
  suggestion: SearchAiSuggestion;
  usedModelId: string;
  promptName: string;
}> {
  let template = SEARCH_QUERY_ARCHITECT_TEMPLATE;
  let promptName = 'Arquitecto de Búsqueda Avanzada';

  try {
    const resolved = await resolvePromptForFunction('search-query-architect');
    if (resolved?.content?.trim()) {
      template = resolved.content;
      promptName = resolved.prompt.name;
    }
  } catch {
    // fallback to built-in template
  }

  const systemInstruction = renderSearchPromptTemplate(template, {
    active_vertical: params.activeVertical,
    preferred_language: params.preferredLanguage,
    user_goal: params.userGoal,
  });

  const res = await fetch('/api/ai/search-assist', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      providerId: params.providerId,
      modelId: params.modelId,
      apiKey: params.apiKey,
      systemInstruction,
      userMessage: `Convierte este objetivo en parámetros exactos de Google Search:\n\n${params.userGoal}`,
    }),
  });

  const payload = await parseJsonResponseSafely<{
    data?: Partial<SearchAiSuggestion>;
    error?: string;
    usedModelId?: string;
  }>(res);

  if (!res.ok || !payload.data) {
    throw new Error(payload.error || `Error del servidor (${res.status}).`);
  }

  const d = payload.data;
  const suggestion: SearchAiSuggestion = {
    suggestedVertical: d.suggestedVertical ?? params.activeVertical,
    query: typeof d.query === 'string' ? d.query : '',
    exactPhrase: typeof d.exactPhrase === 'string' ? d.exactPhrase : '',
    anyWords: typeof d.anyWords === 'string' ? d.anyWords : '',
    excludeWords: typeof d.excludeWords === 'string' ? d.excludeWords : '',
    siteFilter: typeof d.siteFilter === 'string' ? d.siteFilter : '',
    inurlFilter: typeof d.inurlFilter === 'string' ? d.inurlFilter : '',
    intitleFilter: typeof d.intitleFilter === 'string' ? d.intitleFilter : '',
    filetypeFilter: typeof d.filetypeFilter === 'string' ? d.filetypeFilter : '',
    timeRange: d.timeRange ?? 'any',
    imageRights: d.imageRights ?? 'any',
    imageFormat: d.imageFormat ?? 'any',
    englishAlternative:
      typeof d.englishAlternative === 'string' ? d.englishAlternative : '',
    explanationEs: typeof d.explanationEs === 'string' ? d.explanationEs : '',
  };

  return {
    suggestion,
    usedModelId: payload.usedModelId || params.modelId,
    promptName,
  };
}
