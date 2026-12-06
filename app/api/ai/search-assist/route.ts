import { NextRequest, NextResponse } from 'next/server';
import { invokeWithRateLimitRetry } from '@/lib/ai/server-providers';
import type { ProviderId } from '@/lib/types/domain';

interface SearchAssistRequestBody {
  providerId?: ProviderId;
  modelId?: string;
  apiKey?: string;
  systemInstruction?: string;
  userMessage?: string;
}

function tryParseJsonCandidate(candidate: string): unknown | null {
  try {
    return JSON.parse(candidate);
  } catch {
    const repaired = candidate
      .replace(/,\s*([}\]])/g, '$1')
      .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');
    try {
      return JSON.parse(repaired);
    } catch {
      return null;
    }
  }
}

function extractJsonObject(raw: string): Record<string, unknown> {
  const cleaned = raw
    .trim()
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/\s*```$/, '')
    .trim();

  const direct = tryParseJsonCandidate(cleaned);
  if (direct && typeof direct === 'object' && !Array.isArray(direct)) {
    return direct as Record<string, unknown>;
  }

  const firstBrace = cleaned.indexOf('{');
  const lastBrace = cleaned.lastIndexOf('}');
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    const sliced = tryParseJsonCandidate(cleaned.slice(firstBrace, lastBrace + 1));
    if (sliced && typeof sliced === 'object' && !Array.isArray(sliced)) {
      return sliced as Record<string, unknown>;
    }
  }

  throw Object.assign(
    new Error('El modelo no devolvió un JSON válido de parámetros de búsqueda.'),
    { statusCode: 502 }
  );
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as SearchAssistRequestBody;
    const providerId: ProviderId = body.providerId ?? 'gemini';
    const modelId = body.modelId?.trim() || 'gemini-4-hydrogen';
    const systemInstruction = body.systemInstruction?.trim() ?? '';
    const userMessage = body.userMessage?.trim() ?? '';

    if (!systemInstruction || !userMessage) {
      return NextResponse.json(
        { error: 'Escribe qué necesitas buscar para que la IA sugiera los operadores.' },
        { status: 400 }
      );
    }

    if (providerId === 'imagen') {
      return NextResponse.json(
        { error: 'Selecciona un proveedor de texto válido para el asistente de búsqueda.' },
        { status: 400 }
      );
    }

    const result = await invokeWithRateLimitRetry({
      providerId,
      modelId,
      apiKey: body.apiKey,
      systemInstruction,
      prompt: userMessage,
    });

    const data = extractJsonObject(result.text);

    return NextResponse.json({
      data,
      tokensIn: result.tokensIn,
      tokensOut: result.tokensOut,
      usedModelId: result.usedModelId,
    });
  } catch (err) {
    const status =
      typeof (err as { statusCode?: number } | null)?.statusCode === 'number'
        ? (err as { statusCode: number }).statusCode
        : 500;
    const message =
      err instanceof Error ? err.message : 'No se pudo optimizar la búsqueda con IA.';
    return NextResponse.json({ error: message }, { status });
  }
}
