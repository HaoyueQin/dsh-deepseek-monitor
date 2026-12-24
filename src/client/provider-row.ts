/**
 * Provider-row display names whose Models-page row receives the balance
 * augmentation. DSH 0.3.0 renamed the API-key provider row to "DeepSeek API"
 * when the separate "DeepSeek Account" row (`deepseek-account`, a different
 * credential/billing path) was added. The pre-0.3.0 name stays accepted for
 * older kernels; the account row is deliberately excluded.
 */
const PROVIDER_ROW_NAMES = new Set(['DeepSeek', 'DeepSeek API'])

export function isMonitoredProviderRowName(name: string): boolean {
  return PROVIDER_ROW_NAMES.has(name)
}
