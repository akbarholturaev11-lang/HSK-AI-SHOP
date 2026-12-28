// The approved HSK AI knot (owner decision 2026-12-17). Master vector copied
// unchanged from HSK-AI-Bot branding/hsk-ai-logo.svg at d9ad361 (blob
// 171a49f9093367cc88d3a81b83133a85e8bb4be9).
// The waiting picture asks for it by the same address before this code arrives.
const logoUrl = "/icons/hsk-ai-logo.svg";

export function Logo({ size = 32 }: { size?: number }) {
  return <img src={logoUrl} width={size} height={size} alt="" className="rounded-sm" />;
}
