// Browser code imports only types from here, because the rest needs the database
export { saveAttendance, type SaveResult, type Status } from './attendance'
export { lectureInput, timeInput } from './input'
export {
  closeLectures, createLectures, previewWeekly, restoreLecture, updateLectures, type ShownLecture, type WeeklyPreview,
} from './lectures'
export {
  dayHasEnded, defaultPeriod, hasEnded, hasStarted, MAX_LECTURES, overlap, recordingRefused, sameSlot, weeklySlots,
  type Period, type Slot, type WeeklyTime,
} from './time'
