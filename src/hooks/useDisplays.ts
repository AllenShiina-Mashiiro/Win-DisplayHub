import { useCallback, useEffect, useState } from "react";
import { api, errorText } from "../api";
import type { Display } from "../types";

/**
 * Loads the active displays from Windows and keeps the current selection valid
 * across refreshes (for example when a display is switched off).
 */
export function useDisplays() {
  const [displays, setDisplays] = useState<Display[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [selectedId, setSelectedId] = useState(0);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const result = await api.getDisplays();
      setDisplays(result);
      setSelectedId((current) =>
        result.some((item) => item.id === current) ? current : (result[0]?.id ?? 0),
      );
    } catch (caught) {
      setError(errorText(caught));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const selected = displays.find((item) => item.id === selectedId) ?? displays[0];

  return { displays, loading, error, refresh, selectedId, setSelectedId, selected };
}
