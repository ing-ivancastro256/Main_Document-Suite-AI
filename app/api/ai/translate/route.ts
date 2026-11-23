import { NextRequest, NextResponse } from 'next/server';
import { invokeWithRateLimitRetry } from '@/lib/ai/server-providers';
import { buildBlockTranslationPrompt } from '@/lib/prompts/translation-prompts';
import {
  cleanTranslatedBlock,
  cleanTranslatedParagraphFormatting,
} from '@/lib/translation/text-utils';
import type { GlossaryTerm, ProviderId } from '@/lib/types/domain';

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      providerId?: ProviderId;
      modelId?: string;
      apiKey?: string;
      targetLanguage?: string;
      paragraphs?: string[];
      glossaryTerms?: GlossaryTerm[];
      previousBlockTail?: string;
    };

    if (
      !body.providerId ||
      !body.modelId ||
      !body.targetLanguage ||
      !Array.isArray(body.paragraphs) ||
      body.paragraphs.length === 0
    ) {
      return NextResponse.json(
        { error: 'Faltan datos requeridos para traducir el bloque.' },
        { status: 400 }
      );
    }

    const expectedCount = body.paragraphs.length;
    const requestedModelId = body.modelId;
    let activeModelId = body.modelId;
    let fallbackTriggered = false;
    let fallbackReason: string | undefined;
    let totalTokensIn = 0;
    let totalTokensOut = 0;

    // Try up to 3 attempts expecting exact paragraph count
    for (let attempt = 1; attempt <= 3; attempt += 1) {
      const prompt = buildBlockTranslationPrompt({
        targetLanguage: body.targetLanguage,
        paragraphs: body.paragraphs,
        glossaryTerms: body.glossaryTerms,
        previousBlockTail: body.previousBlockTail,
      });

      const res = await invokeWithRateLimitRetry({
        providerId: body.providerId,
        modelId: activeModelId,
        apiKey: body.apiKey,
        prompt,
      });

      if (res.fallbackTriggered) {
        fallbackTriggered = true;
        fallbackReason = res.fallbackReason;
        activeModelId = res.usedModelId;
      }

      totalTokensIn += res.tokensIn;
      totalTokensOut += res.tokensOut;

      const parsedParagraphs = cleanTranslatedBlock(res.text);
      if (parsedParagraphs.length === expectedCount) {
        return NextResponse.json({
          translatedParagraphs: parsedParagraphs,
          tokensIn: totalTokensIn,
          tokensOut: totalTokensOut,
          warning: false,
          requestedModelId,
          usedModelId: activeModelId,
          fallbackTriggered,
          fallbackReason,
        });
      }
    }

    // Fallback: translate paragraph by paragraph so alignment is preserved and flag warning
    const fallbackParagraphs: string[] = [];
    for (let i = 0; i < expectedCount; i += 1) {
      const singlePara = body.paragraphs[i];
      const prompt = buildBlockTranslationPrompt({
        targetLanguage: body.targetLanguage,
        paragraphs: [singlePara],
        glossaryTerms: body.glossaryTerms,
        previousBlockTail:
          i === 0 ? body.previousBlockTail : fallbackParagraphs[i - 1]?.slice(-160),
      });

      const res = await invokeWithRateLimitRetry({
        providerId: body.providerId,
        modelId: activeModelId,
        apiKey: body.apiKey,
        prompt,
      });

      if (res.fallbackTriggered) {
        fallbackTriggered = true;
        fallbackReason = res.fallbackReason;
        activeModelId = res.usedModelId;
      }

      totalTokensIn += res.tokensIn;
      totalTokensOut += res.tokensOut;

      const cleaned = cleanTranslatedParagraphFormatting(res.text);
      fallbackParagraphs.push(cleaned || singlePara);
    }

    return NextResponse.json({
      translatedParagraphs: fallbackParagraphs,
      tokensIn: totalTokensIn,
      tokensOut: totalTokensOut,
      warning: true,
      requestedModelId,
      usedModelId: activeModelId,
      fallbackTriggered,
      fallbackReason,
    });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Error al traducir el bloque.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
