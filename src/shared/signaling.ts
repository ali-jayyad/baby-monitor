export function normalizePairingCode(raw: string): string {
  return raw.replace(/\D/g, '').slice(0, 6);
}

/**
 * Extracts a 6-digit pairing code from either a plain 6-digit string
 * or a companion URL such as `https://example.run.app/?view=companion&code=482910`.
 */
export function parseQrCodePayload(rawText: string): string | null {
  const trimmed = rawText.trim();
  if (!trimmed) return null;

  if (/^\d{6}$/.test(trimmed)) {
    return trimmed;
  }

  try {
    const parsed = trimmed.startsWith('http://') || trimmed.startsWith('https://')
      ? new URL(trimmed)
      : new URL(trimmed.startsWith('?') ? `https://local.invalid/${trimmed}` : `https://local.invalid/?${trimmed}`);
    const codeParam = parsed.searchParams.get('code');
    if (codeParam) {
      const cleaned = normalizePairingCode(codeParam);
      if (/^\d{6}$/.test(cleaned)) {
        return cleaned;
      }
    }
  } catch {
    // ignore URL parse error and fall back to digit extraction
  }

  const match = trimmed.match(/\b(\d{6})\b/);
  return match ? match[1] : null;
}

export class SignalingRegistry {
  private codeToMonitor = new Map<string, string>();
  private monitorToCode = new Map<string, string>();

  registerMonitor(monitorId: string, rawCode: string): boolean {
    const code = rawCode.trim();
    if (!/^\d{6}$/.test(code)) return false;

    const prevCode = this.monitorToCode.get(monitorId);
    if (prevCode && this.codeToMonitor.get(prevCode) === monitorId) {
      this.codeToMonitor.delete(prevCode);
    }

    this.codeToMonitor.set(code, monitorId);
    this.monitorToCode.set(monitorId, code);
    return true;
  }

  unregisterMonitor(monitorId: string): void {
    const prevCode = this.monitorToCode.get(monitorId);
    if (prevCode && this.codeToMonitor.get(prevCode) === monitorId) {
      this.codeToMonitor.delete(prevCode);
    }
    this.monitorToCode.delete(monitorId);
  }

  resolveMonitorByCode(rawCode: string): string | null {
    const code = rawCode.trim();
    if (!/^\d{6}$/.test(code)) return null;
    return this.codeToMonitor.get(code) ?? null;
  }

  getCodeForMonitor(monitorId: string): string | null {
    return this.monitorToCode.get(monitorId) ?? null;
  }
}
