import { NextRequest, NextResponse } from 'next/server';
import { invokeWithRateLimitRetry } from '@/lib/ai/server-providers';
import type { ProviderId } from '@/lib/types/domain';

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      providerId?: ProviderId;
      modelId?: string;
      apiKey?: string;
    };

    if (!body.providerId || !body.modelId) {
      return NextResponse.json(
        { ok: false, error: 'Falta el proveedor o el modelo para probar la conexión.' },
        { status: 400 }
      );
    }

    if (body.providerId === 'imagen') {
      return NextResponse.json({
        ok: true,
        message: 'Configuración guardada. La generación de imágenes está fuera del MVP.',
      });
    }

    const result = await invokeWithRateLimitRetry(
      {
        providerId: body.providerId,
        modelId: body.modelId,
        apiKey: body.apiKey,
        prompt: 'Responde únicamente con la palabra: OK',
      },
      2
    );

    return NextResponse.json({
      ok: true,
      message: result.fallbackTriggered
        ? `Conexión verificada con respaldo (${result.usedModelId}): ${result.text.slice(0, 40) || 'OK'}.`
        : `Conexión exitosa (${result.text.slice(0, 40) || 'OK'}).`,
      tokensIn: result.tokensIn,
      tokensOut: result.tokensOut,
      requestedModelId: result.requestedModelId,
      usedModelId: result.usedModelId,
      fallbackTriggered: result.fallbackTriggered,
      fallbackReason: result.fallbackReason,
    });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'No se pudo conectar con el proveedor de IA.';
    return NextResponse.json({ ok: false, error: message }, { status: 400 });
  }
}
