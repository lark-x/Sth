// Sth glyphs share the 24 × 24 grid with MingCute. The lighter plane (tone)
// uses the foreground color so cutouts work on paper, ink and colored surfaces.
const rays = 'M12 1.5V4 M3.9 4.9l1.8 1.8 M20.1 4.9l-1.8 1.8 M1 12h2 M21 12h2'
const sun = 'M5.7 14a6.5 6.5 0 1 1 12.6.3c-4.2 1.9-8-1.9-12.6-.3Z'
const reflection = 'M2.2 17.4C9.3 12.7 14 20.9 21.8 16.4q1.5-.8.9.9C17.9 26.4 10 17.4 2.6 19.9c-1.9.6-2-1.4-.4-2.5Z'
const pencil = 'M2.1 20.2 4 14.5q.3-.9 1-1.6L15.2 2.7a4.2 4.2 0 0 1 6 6L11 18.9q-.7.7-1.6 1l-5.7 1.9a1.25 1.25 0 0 1-1.6-1.6Z'
const pencilCap = 'M13 4.9l2.2-2.2a4.2 4.2 0 0 1 6 6L19 10.9Z'
const pencilPoint = 'M4.1 14.3 9.6 19.8l-5.9 2a1.25 1.25 0 0 1-1.6-1.6Z'
const baseline = 'M14 20.8h7.6'
const writing = { solid: pencil + ' M11.6 6.3 13 4.9l6 6-1.4 1.4Z', line: baseline }
const leftPage = 'M11.1 5.4C8.9 4 6 3.2 2.7 3.2A1.7 1.7 0 0 0 1 4.9V17c0 1 .7 1.7 1.7 1.7 3.3 0 6.2.8 8.4 2.2Z'
const rightPage = 'M12.9 5.4C15.1 4 18 3.2 21.3 3.2A1.7 1.7 0 0 1 23 4.9V17c0 1-.7 1.7-1.7 1.7-3.3 0-6.2.8-8.4 2.2Z'
const frame = 'M8.5 2h7C20 2 22 4 22 8.5v7C22 20 20 22 15.5 22h-7C4 22 2 20 2 15.5v-7C2 4 4 2 8.5 2Z'
const moon = 'M10.2 8a2 2 0 1 1-4 0 2 2 0 1 1 4 0Z'
const hills = 'M2.1 17.2 6 13.3a2.2 2.2 0 0 1 3.2 0l2 2 5.7-5.7a2.2 2.2 0 0 1 3.2 0L22 11.5v4C22 20 20 22 15.5 22h-7q-5.7 0-6.4-4.8Z'
const gear = 'M9.4 2.5q.5-1.3 2-1.3h1.2q1.5 0 2 1.3c.8 2 2 2.6 4.1 2.3q1.4-.2 2.2 1l.7 1.2q.7 1.3-.2 2.5c-1.3 1.7-1.3 3.3 0 5q.9 1.2.2 2.5l-.7 1.2q-.8 1.2-2.2 1c-2.1-.3-3.3.3-4.1 2.3q-.5 1.3-2 1.3h-1.2q-1.5 0-2-1.3c-.8-2-2-2.6-4.1-2.3q-1.4.2-2.2-1L2.4 17q-.7-1.3.2-2.5c1.3-1.7 1.3-3.3 0-5Q1.7 8.3 2.4 7l.7-1.2q.8-1.2 2.2-1c2.1.3 3.3-.3 4.1-2.3Z'
const hub = 'M15.7 12a3.7 3.7 0 1 1-7.4 0 3.7 3.7 0 1 1 7.4 0Z'
const lens = 'M18.3 10.6a7.7 7.7 0 1 1-15.4 0 7.7 7.7 0 1 1 15.4 0Z'
const clock = 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0Z'
const taskPaper = 'M8 3.5h8q5 0 5 5V17q0 5-5 5H8q-5 0-5-5V8.5q0-5 5-5Z'
const taskClip = 'M10 1h4a2.5 2.5 0 0 1 0 5h-4a2.5 2.5 0 0 1 0-5Z'
const tick = 'M8 13.2l2.8 2.8 5.5-5.8'

export const sthIcons = {
  TodayIcon: { tone: sun, line: rays, solid: reflection },
  TodayActiveIcon: { line: rays, solid: sun + ' ' + reflection },
  NotebookIcon: { tone: pencil, solid: pencilPoint + ' ' + pencilCap, line: baseline },
  NotebookActiveIcon: writing,
  BooksIcon: { tone: leftPage, solid: rightPage },
  BooksActiveIcon: { solid: leftPage + ' ' + rightPage },
  GalleryIcon: { tone: frame, solid: moon + ' ' + hills },
  GalleryActiveIcon: {
    solid: frame + ' ' + moon + ' M4 16.6l2.5-2.5a2 2 0 0 1 2.8 0l1.9 1.9 5.5-5.5a2 2 0 0 1 2.8 0l.5.5v2.8l-1.9-1.9-6.2 6.2a1 1 0 0 1-1.4 0l-2.6-2.6-3.2 3.2Q4 18 4 16.6Z',
  },
  Cog6ToothIcon: { tone: gear, line: hub },
  Cog6ToothActiveIcon: { solid: gear + ' ' + hub },
  MagnifyingGlassIcon: { tone: lens, line: lens + ' M16.2 16.2l5 5' },
  EllipsisHorizontalIcon: { solid: 'M6 12a2 2 0 1 1-4 0 2 2 0 1 1 4 0 M14 12a2 2 0 1 1-4 0 2 2 0 1 1 4 0 M22 12a2 2 0 1 1-4 0 2 2 0 1 1 4 0' },
  CalendarIcon: {
    tone: 'M2 9h20v8q0 5-5 5H7q-5 0-5-5Z',
    solid: 'M2 9q0-5 5-5h10q5 0 5 5Z M11.5 14.5a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0Z',
    line: 'M7.5 2v4 M16.5 2v4',
  },
  ClockIcon: { tone: clock, line: 'M12 6v6l4 2.5' },
  ClipboardDocumentCheckIcon: { tone: taskPaper, solid: taskClip, line: tick },
  ClipboardDocumentCheckActiveIcon: {
    solid: 'M6 3.8Q3 4.4 3 8.5V17q0 5 5 5h8q5 0 5-5V8.5q0-4.1-3-4.7Q18 7.5 14 7.5h-4Q6 7.5 6 3.8Z M6.6 13.2 8 11.8l2.8 2.8 4.8-5.1 1.5 1.4-6.3 6.6Z ' + taskClip,
  },
  DocumentDuplicateIcon: {
    tone: 'M2 6.5Q2 2 6.5 2h5Q16 2 16 6.5v5q0 4.5-4.5 4.5h-5Q2 16 2 11.5Z',
    line: 'M7.5 12Q7.5 7.5 12 7.5h5q4.5 0 4.5 4.5v5q0 4.5-4.5 4.5h-5q-4.5 0-4.5-4.5Z',
  },
  AddToSelectionIcon: { tone: clock, line: 'M7.5 12h9 M12 7.5v9' },
  MultiSelectIcon: { line: 'M2.5 6.5l2 2 3.5-4 M11.5 6.5h10 M2.5 17l2 2 3.5-4 M11.5 17h10' },
  FilterIcon: { solid: 'M2 5.5Q1 3 4 3h16q3 0 2 2.5l-7.2 8.3V19l-4 2q-1.6.8-1.6-1v-6.2Z' },
  PencilIcon: { tone: pencil, solid: pencilCap + ' ' + pencilPoint },
  PencilSquareIcon: writing,
  ViewfinderCircleIcon: {
    tone: 'M17.5 12a5.5 5.5 0 1 1-11 0 5.5 5.5 0 1 1 11 0Z',
    line: 'M3 8V6a3 3 0 0 1 3-3h2 M16 3h2a3 3 0 0 1 3 3v2 M21 16v2a3 3 0 0 1-3 3h-2 M8 21H6a3 3 0 0 1-3-3v-2',
  },
  TextSizeIcon: { line: 'M1.5 19 5.3 9.5a.5.5 0 0 1 .94 0L10 19 M3 16h5.5 M10.8 19l5.4-14.3a.6.6 0 0 1 1.15 0L22.7 19 M12.9 14h7.8' },
  Square3Stack3DIcon: {
    solid: 'M2 7.2 10.8 3a3 3 0 0 1 2.4 0L22 7.2a1.2 1.2 0 0 1 0 2.2l-8.8 4.2a3 3 0 0 1-2.4 0L2 9.4a1.2 1.2 0 0 1 0-2.2Z',
    tone: 'M2 13l.8-.4 7.9 3.7a3 3 0 0 0 2.6 0l7.9-3.7.8.4a1.5 1.5 0 0 1 0 2.8l-8.7 4.3a3 3 0 0 1-2.6 0L2 15.8A1.5 1.5 0 0 1 2 13Z',
  },
  AdjustmentsHorizontalIcon: {
    line: 'M2 7h20 M2 17h20',
    solid: 'M11.5 7a3.5 3.5 0 1 1-7 0 3.5 3.5 0 1 1 7 0 M19.5 17a3.5 3.5 0 1 1-7 0 3.5 3.5 0 1 1 7 0',
  },
  FolderIcon: {
    tone: 'M1.5 8q0-5 5-5H9q1.5 0 2.5 1.3L13 6h5q4.5 0 4.5 4.5V15h-21Z',
    solid: 'M1.5 10h21v6q0 5-5 5h-11q-5 0-5-5Z',
  },
  SparklesIcon: {
    solid: 'M10 4c1.5 5.8 2.4 6.7 8.2 8.2q1.5.5 0 1C12.4 14.7 11.5 15.6 10 21.4q-.5 1.5-1 0c-1.5-5.8-2.4-6.7-8.2-8.2q-1.5-.5 0-1C6.6 10.7 7.5 9.8 9 4q.5-1.5 1 0Z',
    tone: 'M18.5 0Q19.2 4.7 24 5.5 19.2 6.3 18.5 11 17.8 6.3 13 5.5 17.8 4.7 18.5 0Z',
  },
}
