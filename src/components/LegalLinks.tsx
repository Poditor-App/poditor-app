import { PRIVACY_URL, TERMS_URL } from '../lib/legal.ts';

export default function LegalLinks() {
  return (
    <span className="legal-links">
      <a href={TERMS_URL} target="_blank" rel="noreferrer noopener">Terms</a> ·{' '}
      <a href={PRIVACY_URL} target="_blank" rel="noreferrer noopener">Privacy</a>
    </span>
  );
}
