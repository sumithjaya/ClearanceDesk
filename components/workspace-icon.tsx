const paths = {
  menu: "M4 6h16 M4 12h16 M4 18h16",
  close: "M6 6l12 12 M18 6 6 18",
  dashboard: "M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z",
  job: "M5 7h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2Z M8 7V3h8v4 M3 12h18 M10 12v3h4v-3",
  document: "M6 3h8l4 4v14H6z M14 3v5h4 M9 12h6 M9 16h6",
  check: "M9 3h6v4H9z M9 5H5v16h14V5h-4 M8 14l3 3 5-6",
  users:
    "M16 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2 M8 7a3 3 0 1 0 6 0 3 3 0 0 0-6 0 M18 5a3 3 0 0 1 0 6 M18 15a4 4 0 0 1 3 4v2",
  wallet: "M3 7h18v14H3z M3 7V4h15v3 M16 12h5v5h-5z",
  truck:
    "M3 5h12v13H3z M15 9h4l3 5v4h-7 M6 18a2 2 0 1 0 4 0 M16 18a2 2 0 1 0 4 0",
  search: "M10 3a7 7 0 1 0 0 14 7 7 0 0 0 0-14 M15 15l6 6",
  arrow: "M5 12h14 M13 6l6 6-6 6",
  clock: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18 M12 7v5l3 2",
  shield: "M12 3 4 6v6c0 4 4 7 8 9 4-2 8-5 8-9V6z M8 12l3 3 5-6",
  plus: "M12 5v14 M5 12h14",
  clients:
    "M16 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2 " +
    "M8 7a3 3 0 1 0 6 0 3 3 0 0 0-6 0 " +
    "M18 5a3 3 0 0 1 0 6 " +
    "M18 15a4 4 0 0 1 3 4v2",

  // Suppliers - Business / Warehouse
  suppliers:
    "M3 21V8l9-5 9 5v13 " +
    "M3 10h18 " +
    "M7 21v-7h10v7 " +
    "M10 14v7 M14 14v7",
};
export type WorkspaceIconName = keyof typeof paths;
export function WorkspaceIcon({ name }: { name: WorkspaceIconName }) {
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.65"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={paths[name]} />
    </svg>
  );
}
