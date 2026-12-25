import type { ReactNode } from "react";
import type { EndpointFolder, EndpointGroup } from "../../feedList";

interface EndpointTreeProps {
  folders: EndpointFolder[];
  /** Draws one endpoint. Takes the endpoint; returns its row. */
  renderEndpoint: (group: EndpointGroup) => ReactNode;
}

/** The endpoints as a tree: server, then path folders, then calls. A folder draws the folders inside it with this same component. */
export function EndpointTree({ folders, renderEndpoint }: EndpointTreeProps) {
  return (
    <>
      {folders.map((folder) => (
        <details key={folder.key} open className="text-xs">
          <summary className="cursor-pointer rounded px-1 py-1 font-mono text-[11px] font-semibold text-slate-500 hover:bg-slate-500/10 dark:text-slate-400">
            {folder.name}
          </summary>
          <div className="ml-2 border-l border-slate-200 pl-2 dark:border-slate-700">
            {folder.endpoints.length > 0 && <ul>{folder.endpoints.map(renderEndpoint)}</ul>}
            <EndpointTree folders={folder.folders} renderEndpoint={renderEndpoint} />
          </div>
        </details>
      ))}
    </>
  );
}
