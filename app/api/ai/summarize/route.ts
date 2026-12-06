import { NextRequest, NextResponse } from 'next/server';
import { invokeWithRateLimitRetry } from '@/lib/ai/server-providers';
import {
  buildSectionSummaryPrompt,
  renderSectionSummaryPromptTemplate,
} from '@/lib/prompts/translation-prompts';
import type { ProviderId } from '@/lib/types/domain';

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      providerId?: ProviderId;
      modelId?: string;
      apiKey?: string;
      sectionTitle?: string;
      sectionText?: string;
      customPromptTemplate?: string;
    };

    if (!body.providerId || !body.modelId || !body.sectionTitle || !body.sectionText) {
      return NextResponse.json(
        { error: 'Faltan parámetros para generar el resumen de sección.' },
        { status: 400 }
      );
    }

    const prompt = body.customPromptTemplate?.trim()
      ? renderSectionSummaryPromptTemplate(body.customPromptTemplate, {
          sectionTitle: body.sectionTitle,
          sectionText: body.sectionText,
        })
      : buildSectionSummaryPrompt({
          sectionTitle: body.sectionTitle,
          sectionText: body.sectionText,
        });

    const response = await invokeWithRateLimitRetry({
      providerId: body.providerId,
      modelId: body.modelId,
      apiKey: body.apiKey,
      prompt,
    });

    return NextResponse.json({
      summary: response.text,
      tokensIn: response.tokensIn,
      tokensOut: response.tokensOut,
      requestedModelId: response.requestedModelId,
      usedModelId: response.usedModelId,
      fallbackTriggered: response.fallbackTriggered,
      fallbackReason: response.fallbackReason,
    });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'No se pudo generar el resumen de la sección.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
