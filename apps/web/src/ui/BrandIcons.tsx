/** Generic placeholder brand marks (coloured shapes, not the real artwork). */
type P = { size?: number };

export function RocketlaneMark({ size = 22 }: P) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden>
      <defs><linearGradient id="rlm" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#0f62fe" /><stop offset="1" stopColor="#7c3aed" /></linearGradient></defs>
      <rect x="2" y="2" width="20" height="20" rx="6" fill="url(#rlm)" />
      <path d="M8 16 16 8M10 8h6v6" stroke="#fff" strokeWidth="2" fill="none" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
export function ZapierMark({ size = 28 }: P) {
  return (
    <svg width={size} height={size} viewBox="0 0 28 28" aria-hidden>
      <g stroke="#ff4a00" strokeWidth="3" strokeLinecap="round"><path d="M14 3v22M3 14h22M6.2 6.2l15.6 15.6M21.8 6.2 6.2 21.8" /></g>
    </svg>
  );
}
export function JiraMark({ size = 28 }: P) {
  return (
    <svg width={size} height={size} viewBox="0 0 28 28" aria-hidden>
      <path d="M14 2 26 14 14 26 2 14Z" fill="#2684ff" />
      <path d="M14 8 20 14 14 20 8 14Z" fill="#fff" />
      <path d="M14 11.5 16.5 14 14 16.5 11.5 14Z" fill="#2684ff" />
    </svg>
  );
}
export function SalesforceMark({ size = 28 }: P) {
  return (
    <svg width={size * 1.5} height={size} viewBox="0 0 42 28" aria-hidden>
      <path d="M9 22a6 6 0 0 1-.5-11.9A8 8 0 0 1 23 7.5a7 7 0 0 1 11.5 3A6.5 6.5 0 0 1 34 22Z" fill="#00a1e0" />
      <text x="21" y="18" textAnchor="middle" fontSize="6" fill="#fff" fontWeight="700" fontFamily="system-ui">salesforce</text>
    </svg>
  );
}
export function SlackMark({ size = 28 }: P) {
  return (
    <svg width={size} height={size} viewBox="0 0 28 28" aria-hidden>
      <rect x="4" y="11" width="9" height="4.4" rx="2.2" fill="#36c5f0" />
      <rect x="15" y="4" width="4.4" height="9" rx="2.2" fill="#2eb67d" />
      <rect x="15" y="15" width="9" height="4.4" rx="2.2" fill="#ecb22e" />
      <rect x="8.6" y="15" width="4.4" height="9" rx="2.2" fill="#e01e5a" />
    </svg>
  );
}
export function WorkatoMark({ size = 28 }: P) {
  return (
    <svg width={size} height={size} viewBox="0 0 28 28" aria-hidden>
      <path d="M2 8l5 12 4-8 4 8 5-12" stroke="#3ddbc0" strokeWidth="3.4" fill="none" strokeLinecap="round" strokeLinejoin="round" transform="translate(1 0)" />
    </svg>
  );
}
export function HubSpotMark({ size = 28 }: P) {
  return (
    <svg width={size} height={size} viewBox="0 0 28 28" aria-hidden>
      <g stroke="#ff7a59" strokeWidth="2.4" fill="none"><circle cx="17" cy="16" r="5" /><path d="M17 11V5M12.5 13 6 8M13 19.5 7 23" /></g>
      <circle cx="17" cy="4.5" r="2.2" fill="#ff7a59" /><circle cx="5.5" cy="7.5" r="2.2" fill="#ff7a59" /><circle cx="6" cy="23.5" r="2.2" fill="#ff7a59" />
    </svg>
  );
}
export function NetSuiteMark({ size = 28 }: P) {
  return (
    <svg width={size} height={size} viewBox="0 0 28 28" aria-hidden>
      <path d="M14 14c-3-6-11-6-11 0s8 6 11 0 8-6 11 0-8 6-11 0Z" stroke="#4a6a8a" strokeWidth="3.4" fill="none" strokeLinejoin="round" />
    </svg>
  );
}
