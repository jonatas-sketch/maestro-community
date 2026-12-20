/* Modified for Maestro Community. See CHANGES.md and NOTICE. */
import { createContext, useContext } from "react";
import { CalendarDays, FolderKanban, ListPlus } from "lucide-react";
import { m, type Page } from "./work";

export const DeskContext = createContext<(page: Page) => void>(() => undefined);

export function RoomTools() {
  const show = useContext(DeskContext);
  return (
    <div className="mds-room">
      <button onClick={() => show("roomProjects")}>
        <FolderKanban />
        {m("manage")}
      </button>
      <button onClick={() => show("roomCalendar")}>
        <CalendarDays />
        {m("calendar")}
      </button>
      <button onClick={() => show("fromChat")}>
        <ListPlus />
        {m("newCard")}
      </button>
    </div>
  );
}
