import { useEffect, useState } from "react";
import { labels } from "./text.ts";

/**
 * Settings › Downloads: the folder downloads go to, which is one of the Library's folders.
 */
export function DownloadSettings({ onError }: { readonly onError: () => void }) {
  const [folder, setFolder] = useState<string>();
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let live = true;
    void window.wave.downloads
      .folder()
      .then((path) => {
        if (live) setFolder(path);
      })
      .catch(onError);
    return () => {
      live = false;
    };
  }, [onError]);
  return (
    <div className="mt-8 max-w-3xl" data-testid="download-settings">
      <h2 className="text-lg font-semibold">{labels.downloads}</h2>
      <div className="mt-4 flex items-center justify-between gap-4 border-y border-separator py-3">
        <div className="min-w-0">
          <p>{labels.downloadsFolder}</p>
          <p className="break-all text-sm text-secondary" data-testid="downloads-folder">
            {folder}
          </p>
        </div>
        <button
          disabled={busy}
          onClick={() => {
            setBusy(true);
            void window.wave.downloads
              .pickFolder()
              .then((path) => {
                if (path !== null) setFolder(path);
              })
              .catch(onError)
              .finally(() => setBusy(false));
          }}
        >
          {labels.changeFolder}
        </button>
      </div>
    </div>
  );
}
