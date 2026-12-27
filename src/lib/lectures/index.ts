// Browser code imports only types from here, because the rest needs the database
export {
  getAdminLecture, getAdminLectures, getAdminOffering, getAdminOfferingLectures, getLectureFilterChoices, getMissingCount, getMissingLectures, getWeeklyPage,
  getEnrollmentAttendance, getRecordAttendance, type AdminListItem, type EnrollmentTotals, type History,
} from './admin-views'
export { saveAttendance, type SaveResult, type Status } from './attendance'
export { lectureInput, timeInput } from './input'
export {
  closeLectures, createLectures, previewWeekly, restoreLecture, updateLectures, type ShownLecture, type WeeklyPreview,
} from './lectures'
export {
  dayHasEnded, defaultPeriod, hasEnded, hasStarted, MAX_LECTURES, overlap, recordingRefused, sameSlot, weeklySlots,
  type Period, type Slot, type WeeklyTime,
} from './time'
export {
  getStudentAttendance, getStudentLectures, getTeacherLecture, getTeacherLectures, getTeacherOfferingLectures,
  getTeacherStudent, type AttendanceRow, type PageOf, type StudentLectureView, type StudentSubject, type TeacherLecture,
} from './views'
