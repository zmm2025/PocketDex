import { useState } from "react";
import { Upload } from "lucide-react";
import { aliases } from "./data";
import type { Counts } from "./rank";
export const base =
  import.meta.env.VITE_SUPABASE_URL?.replace(/\/$/, "") + "/functions/v1";
export type Token = () => Promise<string | null>;
export type Snapshot = {
  counts: Counts;
  time: number;
  imported?: boolean;
  dotgg?: boolean;
  gameSync?: boolean;
  unmapped?: number;
};
export function ImportCards({
  token,
  save,
}: {
  token?: Token;
  save: (s: Snapshot) => Promise<void>;
}) {
  const [counts, setCounts] = useState<Counts>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function choose(file?: File) {
    setError("");
    setCounts(undefined);
    if (!file) return;
    setBusy(true);
    try {
      if (file.size > 2_000_000) throw Error("Choose a collection under 2 MB.");
      const [{ readCards }, text] = await Promise.all([
        import("./parseCollection"),
        file.text(),
      ]);
      setCounts(readCards(text, aliases));
    } catch (e) {
      setError(
        e instanceof SyntaxError
          ? "Invalid JSON file."
          : e instanceof Error
            ? e.message
            : "Could not read file.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <p className="fine">
        Use a CSV with card and count columns, or a JSON object such as{" "}
        <code>{'{"A1-001": 2}'}</code>. The file is read on this device.
      </p>
      <input
        type="file"
        aria-label="Collection file"
        accept=".json,.csv"
        disabled={busy}
        onChange={(e) => void choose(e.target.files?.[0])}
      />
      {error && <p role="alert">{error}</p>}
      {counts && (
        <>
          <p>
            <strong>
              {Object.keys(counts).length.toLocaleString()} unique cards ·{" "}
              {Object.values(counts)
                .reduce((a, b) => a + b, 0)
                .toLocaleString()}{" "}
              copies
            </strong>
          </p>
          <p>
            This replaces{" "}
            {token
              ? "your saved PocketDex account collection across devices"
              : "the collection on this device"}{" "}
            with these card counts.
          </p>
          <button
            className="primary"
            onClick={() => save({ counts, time: Date.now(), imported: true })}
          >
            <Upload />
            Replace collection
          </button>
        </>
      )}
    </>
  );
}
