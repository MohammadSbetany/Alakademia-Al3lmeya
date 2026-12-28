/** The way back to the academic record from a page about one subject: the class of the subject opens there (Fold) */
export const recordAddress = (studentId: string, enrollmentId?: string | null) =>
  `/admin/students/${studentId}${enrollmentId ? `#subject-${enrollmentId}` : ''}`

/** The same for its grade */
export const recordGradeAddress = (studentId: string, enrollmentId: string) => `/admin/students/${studentId}#grade-${enrollmentId}`
