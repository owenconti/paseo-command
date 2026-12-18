import { copyText } from "./nativePlatform";
import { useState } from "react";
import { Bot, Check, Copy } from "lucide-react";
import { providerLogos } from "./providerLogos";
import { providerName, tone } from "./types";

/** For every text field: no browser autofill, autocorrect or
 * auto-capitalisation (names, branches and prompts are typed as meant). */
export const plainText = {
  autoComplete: "off",
  autoCorrect: "off",
  autoCapitalize: "off",
} as const;

export function Badge({ status }: { status: string }) {
  return (
    <span className={`badge ${tone(status)}`}>
      <span className={`dot ${tone(status)}`} />
      {status.replaceAll("_", " ")}
    </span>
  );
}
const PROVIDER_LOGO_ALIAS: Record<string, string> = {
  antigravity: "gemini",
  google: "gemini",
  "gemini-cli": "gemini",
  agy: "gemini",
};
export function ProviderIcon({ provider }: { provider: string }) {
  const name = providerName(provider).toLowerCase();
  const logoKey = Object.hasOwn(providerLogos, name)
    ? name
    : PROVIDER_LOGO_ALIAS[name];
  const logo = logoKey ? providerLogos[logoKey] : undefined;
  return logo ? (
    <span
      className={`provider-icon ${name}${logoKey && logoKey !== name ? ` ${logoKey}` : ""}`}
      aria-hidden="true"
      dangerouslySetInnerHTML={{ __html: logo }}
    />
  ) : (
    <span className={`provider-icon ${name}`} aria-hidden="true">
      <Bot size={13} />
    </span>
  );
}
export function CopyButton({
  value,
  label,
  className = "icon-btn",
}: {
  value: string;
  label: string;
  className?: string;
}) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      className={className}
      data-tip={copied ? "Copied" : label}
      aria-label={label}
      onClick={(e) => {
        e.stopPropagation();
        void copyText(value).then(
          () => {
            setCopied(true);
            setTimeout(() => setCopied(false), 1200);
          },
          () => {},
        );
      }}
    >
      {copied ? <Check size={13} /> : <Copy size={13} />}
    </button>
  );
}
