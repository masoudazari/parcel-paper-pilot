<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.

## What Lovable manages

Rules outside this block are the project's own. Change the pieces below in
Lovable, not by hand. With the [Lovable MCP](https://mcp.lovable.dev)
connected, `send_message` asks Lovable to do it; otherwise ask the user to
use the editor.

- **Database.** Do not add or edit `supabase/migrations/` or `drizzle/`.
  Ask Lovable to change the schema.
- **Generated files.** Do not edit a file whose header says it is automatically
  generated.
- **AI gateway.** Keep model calls on Lovable's gateway, and keep
  `LOVABLE_API_KEY` out of browser code.
- **Connectors.** Lovable provides native connectors. `list_connectors` shows
  which are enabled; `add_connector` only returns the dashboard link. When a
  connector is enabled, calls go through the connector gateway and need
  `LOVABLE_API_KEY`. When Lovable does not provide one, users can bring their
  own key and store it in Secrets.
- **Secrets.** Lovable manages them. Do not put secret values in the repo.
<!-- LOVABLE:END -->

- Keep parcel validation and CSV serialization in the shared browser-safe parcel module so the preview and server use the same field contract.
- Prepare selected inputs through the cancellable three-task intake pipeline, using client-only compression and lazy legacy PDF rasterization; this keeps large input work off the server and results in selection order.
- Pack already-compressed adjacent JPEGs once per estimated-size batch and verify serialized PDF limits in prepare-inputs, retaining sequential PDF splitting as a fallback; this avoids repeated rebuilding without reordering mixed inputs.
- Prefix province and destination city only while parsing model extraction results, never during CSV serialization or supplements; this preserves seven export fields and avoids repeated address prefixes.
- Call Gemini only inside the extraction server-function module with strict PDF-or-text extraction and numbered-row supplement contracts, so prompts and workspace credentials remain private.
- Merge manual notes once after all parts succeed, using global parcel indices and shared parcel validation; this prevents part-local numbering and invalid carton sizes from corrupting the final CSV.
- Send prepared parts through the sequential process-inputs pipeline and expose final CSV only after every part succeeds, so failed parts cannot produce a misleading partial download.
- Keep a credential-free root Drizzle configuration pointing to the managed schema placeholder and migration directory, so draft updates can validate and apply migration history even when it is empty.
