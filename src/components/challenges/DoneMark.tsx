/** Ticked off: a green disc with a check. The word "Geschafft" beside it says the same to a screen reader. */
export default function DoneMark() {
  return (
    <svg className="lc-done-mark" viewBox="0 0 18 18" width="18" height="18" aria-hidden>
      <circle cx="9" cy="9" r="9" />
      <path d="M5.2 9.3 7.9 12l5-5.6" fill="none" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
