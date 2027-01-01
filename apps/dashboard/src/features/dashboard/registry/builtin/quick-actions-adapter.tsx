import { useNavigate } from "react-router-dom"
import { QuickActions } from "../../components/quick-actions"

// The global CommandPalette owns its open state and listens for Alt+N on `document`. Re-dispatching that key combo
// opens its "create" page, with its permission rules, without coupling this slice to the command-palette slice.
function openCreatePalette() {
  document.dispatchEvent(new KeyboardEvent("keydown", { key: "n", code: "KeyN", altKey: true, bubbles: true }))
}

export function QuickActionsAdapter() {
  const navigate = useNavigate()
  return (
    <QuickActions
      onAction={(action) => {
        if (action === "new-entry") openCreatePalette()
        else if (action === "settings" || action === "media" || action === "collections") void navigate("/settings")
      }}
    />
  )
}
