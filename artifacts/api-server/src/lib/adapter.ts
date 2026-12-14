/**
 * Unified DataAdapter interface — implemented by both PostgreSQL (Drizzle) and
 * Firebase (Firestore). All routes import getAdapter() and use this interface.
 */

export interface ListQueryOptions {
  fromDate?: string;
  toDate?: string;
  updatedSince?: string;
  limit?: number;
  offset?: number;
}

export interface DataAdapter {
  classes: {
    list(): Promise<string[]>;
    create(name: string): Promise<{ name: string }>;
    rename(oldName: string, newName: string): Promise<{ name: string } | null>;
    delete(name: string): Promise<boolean>;
  };
  sections: {
    list(): Promise<string[]>;
    create(name: string): Promise<{ name: string }>;
    rename(oldName: string, newName: string): Promise<{ name: string } | null>;
    delete(name: string): Promise<boolean>;
  };
  students: {
    list(includeGraduated?: boolean, opts?: ListQueryOptions & { className?: string }): Promise<any[]>;
    listLite(includeGraduated?: boolean, opts?: ListQueryOptions & { className?: string }): Promise<any[]>;
    getById(id: string): Promise<any | null>;
    getPhoto(id: string): Promise<string | null>;
    listByClassLite(className: string, includeGraduated?: boolean): Promise<any[]>;
    findByAdmissionNo(admissionNo: string): Promise<any | null>;
    create(data: any): Promise<any>;
    update(id: string, data: any): Promise<any | null>;
    delete(id: string): Promise<void>;
    setStatus(id: string, status: "active" | "inactive" | "graduated"): Promise<any | null>;
  };
  teachers: {
    list(opts?: ListQueryOptions): Promise<any[]>;
    getById(id: string): Promise<any | null>;
    findByUsername(username: string): Promise<any | null>;
    listLite(opts?: ListQueryOptions): Promise<any[]>;
    create(data: any): Promise<any>;
    update(id: string, data: any): Promise<any | null>;
    updatePermissions(id: string, permissions: Record<string, unknown>): Promise<boolean>;
    delete(id: string): Promise<void>;
  };
  appSettings: {
    get(key: string): Promise<any | null>;
    set(key: string, value: any): Promise<any>;
  };
  subjects: {
    list(): Promise<string[]>;
    create(name: string, id?: string): Promise<{ name: string }>;
    delete(name: string): Promise<void>;
  };
  attendance: {
    list(filters?: ListQueryOptions & { date?: string; className?: string; studentId?: string }): Promise<any[]>;
    listByStudent(studentId: string): Promise<any[]>;
    getStudentSummary(studentId: string): Promise<{
      present: number;
      absent: number;
      holiday: number;
      leave: number;
      totalClasses: number;
    }>;
    bulkUpsert(date: string, cls: string, records: any[]): Promise<any[]>;
    /** Replace only system-generated holiday rows for one date, preserving manual attendance. */
    reconcileGeneratedHolidays(date: string, records: any[]): Promise<void>;
    clearGeneratedHolidaysExcept(dates: string[]): Promise<void>;
    /** After attendance upsert: count consecutive absents and mark students inactive if over limit. Returns newly inactivated student IDs. */
    checkAndMarkInactive(date: string, cls: string, absentStudentIds: string[]): Promise<string[]>;
  };
  inactivationRequests: {
    list(): Promise<any[]>;
    listLite(filters?: ListQueryOptions & { status?: string }): Promise<any[]>;
    get(id: string): Promise<any | null>;
    listByStudent(studentId: string): Promise<any[]>;
    create(data: any): Promise<any>;
    updateStatus(id: string, status: "approved" | "rejected", adminNote?: string): Promise<any | null>;
    clearDocument(id: string): Promise<any | null>;
    delete(id: string): Promise<boolean>;
  };
  exams: {
    list(opts?: { updatedSince?: string }): Promise<any[]>;
    create(data: any): Promise<any>;
    update(id: string, data: any): Promise<any | null>;
    delete(id: string): Promise<void>;
  };
  feeTypes: {
    list(opts?: { updatedSince?: string }): Promise<any[]>;
    create(data: any): Promise<any>;
    update(id: string, data: any): Promise<any | null>;
    delete(id: string): Promise<void>;
  };
  feeRecords: {
    list(filters?: ListQueryOptions & { studentId?: string }): Promise<any[]>;
    getById(id: string): Promise<any | null>;
    findExistingRefs(ids: string[], receiptNumbers: string[]): Promise<{ ids: Set<string>; receipts: Set<string> }>;
    listByStudent(studentId: string): Promise<any[]>;
    create(data: any): Promise<any>;
    update(id: string, data: any): Promise<any | null>;
    delete(id: string): Promise<void>;
  };
  salaryRecords: {
    list(filters?: ListQueryOptions & { teacherId?: string; year?: number; month?: string }): Promise<any[]>;
    create(data: any): Promise<any>;
    update(id: string, data: any): Promise<any | null>;
    upsertByTeacher(
      teacherId: string,
      month: string,
      year: number,
      data: any,
    ): Promise<{ row: any; created: boolean }>;
    delete(id: string): Promise<void>;
  };
  teacherAttendance: {
    list(filters?: ListQueryOptions & { teacherId?: string; month?: string }): Promise<any[]>;
    getByTeacherDate(teacherId: string, date: string): Promise<any | null>;
    create(data: any): Promise<any>;
    createIfAbsent(teacherId: string, date: string, data: any): Promise<{ row: any; created: boolean }>;
    /** Replace only system-generated holiday rows for one date, preserving manual attendance. */
    reconcileGeneratedHolidays(date: string, records: any[]): Promise<void>;
    clearGeneratedHolidaysExcept(dates: string[]): Promise<void>;
    updateCheckOut(id: string, data: any): Promise<any | null>;
    setAutoCheckoutEnabled(id: string, teacherId: string, enabled: boolean): Promise<any | null>;
    updateLastSchoolLocation(
      id: string,
      teacherId: string,
      data: { at: string; latitude: number; longitude: number },
    ): Promise<any | null>;
    autoCheckOutIfOpen(
      id: string,
      data: {
        checkOutAt: string;
        checkOutLatitude: number;
        checkOutLongitude: number;
        checkOutMethod: "automatic_location" | "automatic_end_of_day";
      },
    ): Promise<any | null>;
    listAutoCheckoutCandidates(date: string): Promise<any[]>;
    reset(teacherId?: string): Promise<number>;
  };
  teacherLeaveApplications: {
    list(filters?: { teacherId?: string; status?: string; updatedSince?: string }): Promise<any[]>;
    create(data: any): Promise<any>;
    update(id: string, teacherId: string, data: any): Promise<any | null>;
    delete(id: string, teacherId: string): Promise<boolean>;
    updateStatus(id: string, status: "approved" | "rejected", adminNote?: string): Promise<any | null>;
  };
  teacherHolidays: {
    list(): Promise<any[]>;
    get(id: string): Promise<any | null>;
    create(data: any): Promise<any>;
    update(id: string, data: any): Promise<any | null>;
    delete(id: string): Promise<void>;
  };
  expenses: {
    list(filters?: ListQueryOptions): Promise<any[]>;
    create(data: any): Promise<any>;
    update(id: string, data: any): Promise<any | null>;
    delete(id: string): Promise<void>;
  };
  promotions: {
    list(filters?: ListQueryOptions): Promise<any[]>;
    promoteStudent(studentId: string, toClass: string, record: any): Promise<any>;
    bulkPromote(fromClass: string, toClass: string, records: any[]): Promise<any[]>;
  };
  markSubmissions: {
    list(opts?: { updatedSince?: string }): Promise<any[]>;
    get(examId: string, cls: string, subject: string): Promise<any | null>;
    upsert(data: {
      examId: string; class: string; subject: string; status: string;
      teacherId?: string | null; teacherName?: string | null;
      submittedAt?: Date | null; lockedBy?: string | null; lockedAt?: Date | null;
    }): Promise<any>;
  };
  markAuditLog: {
    list(opts?: { updatedSince?: string; limit?: number }): Promise<any[]>;
    create(data: {
      examId: string; class: string; subject: string; action: string;
      actorId: string; actorName: string; actorRole: string; notes?: string;
    }): Promise<any>;
  };
  alumni: {
    list(filters?: ListQueryOptions & { batch?: string; lite?: boolean }): Promise<any[]>;
    /** Repair legacy Alumni imports so graduated students have no active placement. */
    syncGraduatedStudents(): Promise<void>;
    create(data: any): Promise<any>;
    /** Upsert alumni records and mark matching students as graduated without deleting history. */
    bulkCreate(records: any[]): Promise<any[]>;
    update(id: string, data: any): Promise<any | null>;
    delete(id: string): Promise<void>;
  };
  examResults: {
    list(filters?: ListQueryOptions & { examId?: string; className?: string; studentId?: string }): Promise<any[]>;
    listByStudent(studentId: string): Promise<any[]>;
    listByExam(examId: string): Promise<any[]>;
    create(data: any): Promise<any>;
    bulkUpsert(results: any[]): Promise<any[]>;
    /** Replace marks for a single subject without touching other subjects' marks. */
    replaceSubjectMarks(
      examId: string, cls: string, subject: string,
      rows: Array<{ studentId: string; studentName: string; rollNumber: string; mark: number }>
    ): Promise<void>;
  };
}
