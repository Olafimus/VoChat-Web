import { AUTO_ADVANCE_OPTIONS } from "../lib/learning";
/** Auswahl, ob und wie schnell es nach einer richtig getippten Antwort weitergeht. */
export function AutoAdvanceSelect({ value, onChange }: { value: number; onChange: (ms: number) => void }) {
  const options: readonly number[] = AUTO_ADVANCE_OPTIONS.includes(value as (typeof AUTO_ADVANCE_OPTIONS)[number]) ? AUTO_ADVANCE_OPTIONS : [...AUTO_ADVANCE_OPTIONS, value];
  return (
    <select value={value} onChange={(e) => onChange(Number(e.target.value))} aria-label="Bei richtiger Antwort">
      {options.map((ms) => (
        <option key={ms} value={ms}>{ms === 0 ? "erst auf „Weiter“" : `automatisch weiter nach ${(ms / 1000).toLocaleString("de-DE")} s`}</option>
      ))}
    </select>
  );
}
