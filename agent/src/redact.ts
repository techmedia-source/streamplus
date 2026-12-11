const MASK = "[REDACTED]";
const HUB_URL = "[streamhub-url]";

/**
 * Central filter applied to every log line and every error text: one-time token, permanent token,
 * StreamHub API key and complete StreamHub URLs (they carry `api_key`) never leave the process.
 */
export class Redactor {
  private secrets: string[] = [];
  private hosts = new Set<string>();

  addSecret(secret: string | null | undefined): void {
    if (!secret || secret.length < 4) return;
    const forms = new Set([secret, encodeURIComponent(secret), JSON.stringify(secret).slice(1, -1)]);
    for (const form of forms) if (!this.secrets.includes(form)) this.secrets.push(form);
    this.secrets.sort((a, b) => b.length - a.length);
  }

  /** Every URL to this host is replaced as a whole. */
  addHost(host: string): void {
    this.hosts.add(host.toLowerCase());
  }

  redact(text: string): string {
    let out = text.replace(/https?:\/\/[^\s"'\\<>]+/gi, (url) => {
      try {
        const parsed = new URL(url);
        if (this.hosts.has(parsed.hostname.toLowerCase()) || /api_key=/i.test(url)) return HUB_URL;
      } catch {
        if (/api_key=/i.test(url)) return HUB_URL;
      }
      return url;
    });
    out = out.replace(/(api_key=)[^&\s"'\\]+/gi, `$1${MASK}`);
    for (const secret of this.secrets) out = out.split(secret).join(MASK);
    return out;
  }
}
