import type { AIModelRate, AIProviderConfig, ProviderId } from '@/lib/types/domain';

export function isModelEnabled(model: AIModelRate): boolean {
  return model.enabled !== false;
}

export function getEnabledModels(provider: AIProviderConfig): AIModelRate[] {
  return provider.models.filter(isModelEnabled);
}

export function isProviderVerifiedAndActive(provider: AIProviderConfig): boolean {
  return (
    provider.kind === 'text' &&
    provider.enabled === true &&
    provider.lastTestOk === true &&
    getEnabledModels(provider).length > 0
  );
}

export function getReadyTextProviders(
  providers: AIProviderConfig[]
): AIProviderConfig[] {
  return providers.filter(isProviderVerifiedAndActive);
}

export function flattenReadyModels(
  providers: AIProviderConfig[]
): Array<{ provider: AIProviderConfig; model: AIModelRate }> {
  const result: Array<{ provider: AIProviderConfig; model: AIModelRate }> = [];
  for (const provider of getReadyTextProviders(providers)) {
    for (const model of getEnabledModels(provider)) {
      result.push({ provider, model });
    }
  }
  return result;
}

export function resolveProviderModelLabel(
  providers: AIProviderConfig[],
  providerId: ProviderId | string | undefined,
  modelId: string | undefined
): string {
  if (!modelId) return '';
  if (providerId) {
    const prov = providers.find((p) => p.id === providerId);
    const match = prov?.models.find((m) => m.id === modelId);
    if (match) return match.label;
  }
  for (const p of providers) {
    const match = p.models.find((m) => m.id === modelId);
    if (match) return match.label;
  }
  return modelId;
}
