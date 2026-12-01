import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import toast, { Toaster } from 'react-hot-toast'
import LoginPage from './login/LoginPage.jsx'
import WorkspaceFooter from './components/workspace/WorkspaceFooter.jsx'
import WorkspaceHeader from './components/workspace/WorkspaceHeader.jsx'
import WorkspaceSidebar from './components/workspace/WorkspaceSidebar.jsx'
import SemesterManagement from './components/workspace/SemesterManagement.jsx'
import InstructorFormDialog from './components/workspace/InstructorFormDialog.jsx'
import InstructorAvailabilityEditor from './components/workspace/InstructorAvailabilityEditor.jsx'
import StatCard from './components/workspace/StatCard.jsx'
import WorkflowProgress from './components/workspace/WorkflowProgress.jsx'
import { buildAssignmentRecommendations } from './utils/assignmentRecommendations.js'
import { clearSession, getSessionToken, getSessionUser, logout } from './services/authService.js'
import "./App.css";

const API_BASE = import.meta.env.VITE_API_BASE_URL || "http://localhost:8080";
const DEFAULT_SEMESTER_YEAR = new Date().getFullYear() + 1;
const SCHEDULE_DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"];
const DAY_ABBREVIATIONS = { Monday: 'M', Tuesday: 'Tu', Wednesday: 'W', Thursday: 'Th', Friday: 'F' };
const COURSE_COLOR_TONES = ['course-color-sky', 'course-color-lavender', 'course-color-peach', 'course-color-butter', 'course-color-rose', 'course-color-aqua', 'course-color-sage', 'course-color-blue', 'course-color-plum', 'course-color-citrus', 'course-color-coral', 'course-color-periwinkle'];
const MEETING_PATTERNS = [
  { label: 'MW', days: ['Monday', 'Wednesday'] },
  { label: 'TuTh', days: ['Tuesday', 'Thursday'] },
  { label: 'MWF', days: ['Monday', 'Wednesday', 'Friday'] },
  { label: 'Once a week', days: null },
  { label: 'Custom', days: null },
];
const sectionMeetingDays = (section) => section.meetingDays?.length ? section.meetingDays : (section.day ? [section.day] : []);
const isUniversityBlockAvailable = (block, day) => block?.enabled !== false
  && (block?.courseTypes || []).includes('Lecture')
  && !(block?.reservedDays || []).some((item) => item.toLowerCase() === day.toLowerCase())
  && (!(block?.availableDays || []).length || block.availableDays.some((item) => item.toLowerCase() === day.toLowerCase()));
const meetingBlocksFor = (startTimeBlock, day, durationMinutes, blocks) => {
  const available = blocks.filter((block) => isUniversityBlockAvailable(block, day))
  const start = available.find((block) => block.timeBlock === startTimeBlock)
  if (!start) return []
  if (durationMinutes === 80) return [start.timeBlock]
  if (durationMinutes !== 170) return []
  const [startTime, endTime] = start.timeBlock.split('-').map((value) => {
    const [hours, minutes] = value.split(':').map(Number)
    return hours * 60 + minutes
  })
  if (endTime - startTime !== 80) return []
  const next = available.find((block) => {
    const [nextStart, nextEnd] = block.timeBlock.split('-').map((value) => {
      const [hours, minutes] = value.split(':').map(Number)
      return hours * 60 + minutes
    })
    return nextStart === endTime + 10 && nextEnd - nextStart === 80
  })
  return next ? [start.timeBlock, next.timeBlock] : []
}
const sectionDuration = (section) => Number(section.durationMinutes) || 80
const sectionBlocksFor = (section, day, blocks) => meetingBlocksFor(section.timeBlock, day, sectionDuration(section), blocks)
const formatSectionMeetingTime = (section, blocks) => {
  if (sectionDuration(section) !== 170) return formatScheduleTimeBlock(section.timeBlock, blocks)
  const day = sectionMeetingDays(section)[0]
  const occupied = sectionBlocksFor(section, day, blocks)
  if (occupied.length !== 2) return formatScheduleTimeBlock(section.timeBlock, blocks)
  const startLabel = formatScheduleTimeBlock(occupied[0], blocks).split('–')[0]
  const endLabel = formatScheduleTimeBlock(occupied[1], blocks).split('–').at(-1)
  return `${startLabel}–${endLabel} · 2 hr 50 min`
}
function isMeetingPatternSelected(pattern, selectedDays) {
  if (pattern.label === 'Once a week') return selectedDays.length === 1;
  if (pattern.label === 'Custom') return selectedDays.length > 1 && !MEETING_PATTERNS.some((option) => option.days?.length === selectedDays.length && option.days.every((day) => selectedDays.includes(day)));
  return Boolean(pattern.days && pattern.days.length === selectedDays.length && pattern.days.every((day) => selectedDays.includes(day)));
}

function courseHasConflict(courseCode, conflictCodes) {
  return conflictCodes.has(String(courseCode || '').trim().toLowerCase())
}

function formatScheduleTimeBlock(timeBlock, blocks = []) {
  return blocks.find((block) => block.timeBlock === timeBlock)?.label || timeBlock || 'Unassigned'
}

function formatAvailabilityLabel(value, blocks = []) {
  const text = String(value || '').trim()
  const separator = text.indexOf(' ')
  if (separator < 0) return text
  return `${text.slice(0, separator)} · ${formatScheduleTimeBlock(text.slice(separator + 1), blocks)}`
}

function roomMeetsCourseRequirements(room, course, equipmentRuleEnabled = true) {
  return Boolean(room && String(room.roomType || '').toLowerCase() === 'lecture'
    && (!course || (room.capacity >= (course.predictedEnrollment || 0)
      && (!equipmentRuleEnabled || (course.requiredEquipment || []).every((equipment) => (room.equipment || []).some((item) => item.toLowerCase() === equipment.toLowerCase()))))))
}

async function request(path, options = {}) {
  const token = getSessionToken()
  const response = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(options.headers || {}),
    },
  })

  const responseText = await response.text()

  let data = null

  try {
    data = responseText ? JSON.parse(responseText) : null
  } catch {
    data = responseText
  }

  if (!response.ok) {
    if (response.status === 401) { clearSession(); window.dispatchEvent(new Event('schedulespark:session-expired')) }
    const errorMessage =
      data?.message ||
      data?.title ||
      data ||
      `${response.status} ${response.statusText}`

    throw new Error(errorMessage)
  }

  return data
}

function getConflictComparisonKey(item) {
  const conflict = typeof item === 'string' ? { message: item } : item
  const rawCourses = conflict.affectedCourseCodes?.length
    ? conflict.affectedCourseCodes
    : [conflict.courseCode, conflict.conflictingCourseCode].filter(Boolean)
  const courseCodes = (Array.isArray(rawCourses) ? rawCourses : [rawCourses])
    .flatMap((value) => String(value || '').split(','))
    .map((value) => value.trim().toLowerCase())
    .filter(Boolean)
    .sort()
  return `${conflict.code || conflict.category || 'conflict'}|${courseCodes.join(',')}|${courseCodes.length ? '' : (conflict.message || '').toLowerCase()}`
}

function getAffectedCourseCodes(item) {
  const conflict = typeof item === 'string' ? { courseCode: item } : item
  const rawCodes = conflict.affectedCourseCodes?.length
    ? conflict.affectedCourseCodes
    : [conflict.courseCode, conflict.conflictingCourseCode, conflict.relatedCourseCode].filter(Boolean)
  return (Array.isArray(rawCodes) ? rawCodes : [rawCodes])
    .flatMap((value) => String(value || '').split(','))
    .map((value) => value.trim().toLowerCase())
    .filter(Boolean)
}

function csvCell(value) {
  let text = String(value ?? '')
  if (/^\s*[=+\-@]/.test(text)) text = `'${text}`
  return `"${text.replaceAll('"', '""')}"`
}

function getConflictExplanation(conflict) {
  const explanations = {
    INSTRUCTOR_UNASSIGNED: 'No instructor is assigned to this course. Choose an instructor before saving the schedule.',
    INSTRUCTOR_UNQUALIFIED: 'The selected instructor is not listed as qualified to teach this course.',
    INSTRUCTOR_UNAVAILABLE: 'The selected time is outside this instructor’s available teaching blocks.',
    INSTRUCTOR_OVERLAP: 'The same instructor is assigned to multiple courses at the same time.',
    INSTRUCTOR_MAX_LOAD: 'The instructor has more assigned courses than their maximum course load.',
    ROOM_UNASSIGNED: 'No room is assigned. Select a room that meets the course requirements.',
    ROOM_CAPACITY: 'The room has fewer seats than the course’s predicted enrollment.',
    ROOM_EQUIPMENT_MISSING: 'The selected room does not have all equipment required by the course.',
    ROOM_UNAVAILABLE: 'The room is not available during the selected day and time block.',
    ROOM_OVERLAP: 'The same room is assigned to multiple courses at the same time.',
    PARALLEL_COURSE_LIMIT: 'No more than four courses may run in parallel in the same day and block.',
    INVALID_TIME_BLOCK: 'The selected time is not enabled for this semester and course type.',
  }
  return explanations[conflict.code] || `This assignment does not meet the ${conflict.category || 'scheduling'} rule. Review the details and suggested action below.`
}

function compareDraftAssignments(draftA, draftB) {
  const sectionsA = new Map((draftA.sections || []).map((section) => [section.courseCode.toLowerCase(), section]))
  const sectionsB = new Map((draftB.sections || []).map((section) => [section.courseCode.toLowerCase(), section]))
  const changes = []

  for (const [courseKey, sectionA] of sectionsA) {
    const sectionB = sectionsB.get(courseKey)
    if (!sectionB) {
      changes.push({ courseCode: sectionA.courseCode, type: 'Course removed', from: 'Included in Draft A', to: 'Not in Draft B' })
      continue
    }
    const timeA = `${sectionA.day || 'Unassigned'} · ${sectionA.timeBlock || 'Unassigned'}`
    const timeB = `${sectionB.day || 'Unassigned'} · ${sectionB.timeBlock || 'Unassigned'}`
    if (timeA !== timeB) changes.push({ courseCode: sectionA.courseCode, type: 'Course time changed', from: timeA, to: timeB })
    const instructorA = sectionA.instructorId || sectionA.instructorName || 'Unassigned'
    const instructorB = sectionB.instructorId || sectionB.instructorName || 'Unassigned'
    if (instructorA !== instructorB) changes.push({ courseCode: sectionA.courseCode, type: 'Instructor changed', from: sectionA.instructorName || 'Unassigned', to: sectionB.instructorName || 'Unassigned' })
    const roomA = sectionA.roomId || sectionA.roomNumber || 'Unassigned'
    const roomB = sectionB.roomId || sectionB.roomNumber || 'Unassigned'
    if (roomA !== roomB) changes.push({ courseCode: sectionA.courseCode, type: 'Room changed', from: sectionA.roomNumber || 'Unassigned', to: sectionB.roomNumber || 'Unassigned' })
  }

  for (const [courseKey, sectionB] of sectionsB) {
    if (!sectionsA.has(courseKey)) changes.push({ courseCode: sectionB.courseCode, type: 'Course added', from: 'Not in Draft A', to: 'Included in Draft B' })
  }
  return changes
}

function WorkspaceApp({ user, onLogout }) {
  const [semester, setSemester] = useState("Fall 2026");
  const [semesters, setSemesters] = useState([]);
  const [semesterForm, setSemesterForm] = useState({ term: 'Spring', year: DEFAULT_SEMESTER_YEAR, startDate: '', endDate: '', copyFromSemester: '', copyCourseOfferings: true, copyInstructorAvailability: false, copyRoomAvailability: false, copyUniversityBlocks: true, copyConstraints: true });
  const [semesterDeleteConfirmation, setSemesterDeleteConfirmation] = useState('');
  const [semesterDraftCount, setSemesterDraftCount] = useState(null);
  const [selectedOfferingIds, setSelectedOfferingIds] = useState([]);
  const [workspace, setWorkspace] = useState({
    offerings: [],
    instructors: [],
    rooms: [],
    constraints: [],
    scheduleBlocks: [],
  });
  const [draft, setDraft] = useState(null);
  const [validationStatus, setValidationStatus] = useState('pending');
  const [savedDraftId, setSavedDraftId] = useState(null);
  const [conflicts, setConflicts] = useState([]);
  const [scheduleFilters, setScheduleFilters] = useState({ courseCode: '', instructorId: '', roomId: '', day: '', timeBlock: '', status: '' });
  const [view, setView] = useState(() => {
    const requestedView = window.location.hash.slice(1)
    return ['planning', 'schedule', 'conflicts', 'saved', 'print'].includes(requestedView) ? requestedView : 'planning'
  });
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [offeringPage, setOfferingPage] = useState(1);
  const [offeringPageSize, setOfferingPageSize] = useState(10);
  const [offeringSort, setOfferingSort] = useState({ key: 'courseCode', direction: 'asc' });
  const [courseDetails, setCourseDetails] = useState(null);
  const courseDetailsDialogRef = useRef(null);
  const [instructorSearch, setInstructorSearch] = useState("");
  const [roomSearch, setRoomSearch] = useState("");
  const [constraintSearch, setConstraintSearch] = useState("");
  const [savedDraftSearch, setSavedDraftSearch] = useState("");
  const [loading, setLoading] = useState(false);
  const [scheduleBlockDraft, setScheduleBlockDraft] = useState([]);
  const [savingScheduleBlocks, setSavingScheduleBlocks] = useState(false);
  const [instructorAvailabilityDraft, setInstructorAvailabilityDraft] = useState({});
  const [instructorSettingsDraft, setInstructorSettingsDraft] = useState({});
  const [roomAvailabilityDraft, setRoomAvailabilityDraft] = useState({});
  const [savingInstructorAvailabilityId, setSavingInstructorAvailabilityId] = useState(null);
  const [isAddInstructorOpen, setIsAddInstructorOpen] = useState(false);
  const [isAddingInstructor, setIsAddingInstructor] = useState(false);
  const [instructorBeingEdited, setInstructorBeingEdited] = useState(null);
  const [savingRoomAvailabilityId, setSavingRoomAvailabilityId] = useState(null);
  const [importFiles, setImportFiles] = useState([]);
  const [importPreview, setImportPreview] = useState(null);
  const [importSummary, setImportSummary] = useState(null);
  const [importLoading, setImportLoading] = useState(false);
  const [importConfirming, setImportConfirming] = useState(false);
  const [validationLoading, setValidationLoading] = useState(false);
  const [workspaceLoading, setWorkspaceLoading] = useState(false);
  const [connected, setConnected] = useState(false);
  const [planningTab, setPlanningTab] = useState("offerings");
  const [savedDrafts, setSavedDrafts] = useState([]);
  const [historyDraftId, setHistoryDraftId] = useState('');
  const [draftVersions, setDraftVersions] = useState([]);
  const [versionsLoading, setVersionsLoading] = useState(false);
  const [restoringVersion, setRestoringVersion] = useState(null);
  const [compareDraftAId, setCompareDraftAId] = useState('');
  const [compareDraftBId, setCompareDraftBId] = useState('');
  const [draftComparison, setDraftComparison] = useState(null);
  const [comparisonLoading, setComparisonLoading] = useState(false);
  const [draftsLoading, setDraftsLoading] = useState(false);
  const [draftsLoaded, setDraftsLoaded] = useState(false);
  const [editingSection, setEditingSection] = useState(null);
  const [confirmation, setConfirmation] = useState(null);
  const editDialogRef = useRef(null);
  const confirmationDialogRef = useRef(null);
  const confirmationCancelRef = useRef(null);
  const mobileNavToggleRef = useRef(null);
  const pageTitleRef = useRef(null);
  const modalReturnFocusRef = useRef(null);
  const modalWasOpenRef = useRef(false);
  const draftsRequestRef = useRef(false);
  const closeEditModalRef = useRef(() => {});
  const [deletingDraftId, setDeletingDraftId] = useState(null);
  const [duplicatingDraftId, setDuplicatingDraftId] = useState(null);
  const [editingConflicts, setEditingConflicts] = useState([]);
  const [editForm, setEditForm] = useState({
    instructorId: "",
    roomId: "",
    day: "Monday",
    meetingDays: ['Monday'],
    timeBlock: "15:00-16:20",
    durationMinutes: 80,
  });

  function navigateToView(nextView) {
    if (!['planning', 'schedule', 'conflicts', 'saved', 'print'].includes(nextView)) return
    const cameFromMobileMenu = mobileNavOpen && window.matchMedia('(max-width: 700px)').matches
    setMobileNavOpen(false)
    if (nextView === view) {
      if (cameFromMobileMenu) pageTitleRef.current?.focus({ preventScroll: true })
      return
    }
    window.history.pushState({ view: nextView }, '', `#${nextView}`)
    setView(nextView)
    if (cameFromMobileMenu) pageTitleRef.current?.focus({ preventScroll: true })
  }

  useEffect(() => {
    const syncViewFromHistory = () => {
      const requestedView = window.location.hash.slice(1)
      setView(['planning', 'schedule', 'conflicts', 'saved', 'print'].includes(requestedView) ? requestedView : 'planning')
      setMobileNavOpen(false)
    }
    window.addEventListener('popstate', syncViewFromHistory)
    return () => window.removeEventListener('popstate', syncViewFromHistory)
  }, [])

  useEffect(() => {
    if (!mobileNavOpen) return undefined
    const closeMenuOnEscape = (event) => {
      if (event.key === 'Escape') {
        setMobileNavOpen(false)
        mobileNavToggleRef.current?.focus()
      }
    }
    window.addEventListener('keydown', closeMenuOnEscape)
    return () => window.removeEventListener('keydown', closeMenuOnEscape)
  }, [mobileNavOpen])

  const loadWorkspace = useCallback(async ({ showLoading = true } = {}) => {
    if (showLoading) setWorkspaceLoading(true);
    try {
      // The workspace endpoint includes enabled constraints for planning. Fetch
      // the full list separately so users can also see and re-enable disabled rules.
      const [loadedWorkspace, constraints] = await Promise.all([
        request(`/api/planning/workspace/${encodeURIComponent(semester)}`),
        request(`/api/constraints?semester=${encodeURIComponent(semester)}`),
      ])
      const nextWorkspace = { ...loadedWorkspace, constraints }
      setWorkspace(nextWorkspace)
      setScheduleBlockDraft(nextWorkspace.scheduleBlocks || [])
      setInstructorAvailabilityDraft((current) => Object.fromEntries(nextWorkspace.instructors.map((item) => {
        const id = item.id || item._id
        return [id, current[id] ?? item.semesterAvailableBlocks ?? item.availableBlocks ?? []]
      }).filter(([id]) => id)))
      setInstructorSettingsDraft((current) => Object.fromEntries(nextWorkspace.instructors.map((item) => {
        const id = item.id || item._id
        return [id, current[id] ?? {
          maximumCourseLoad: item.semesterMaximumCourseLoad ?? item.maximumCourseLoad ?? 2,
          preferredCourses: (item.semesterPreferredCourses ?? item.preferredCourses ?? []).join(', '),
          preferredDays: item.semesterPreferredDays ?? [],
          preferredTimeBlocks: item.semesterPreferredTimeBlocks ?? [],
        }]
      }).filter(([id]) => id)))
      setRoomAvailabilityDraft(Object.fromEntries(nextWorkspace.rooms.map((room) => [
        room.id || room._id,
        room.availableBlocks ?? [],
      ]).filter(([id]) => id)))
      setConnected(true);
    } catch (error) {
      setConnected(false);
      toast.error(`Could not load planning data: ${error.message}`)
    } finally {
      setWorkspaceLoading(false);
    }
  }, [semester]);

  const loadSemesters = useCallback(async () => {
    try {
      const records = await request('/api/planning/semesters')
      setSemesters(records || [])
    } catch (error) {
      toast.error(`Could not load semesters: ${error.message}`)
    }
  }, []);

  function changeSemester(nextSemester) {
    const name = nextSemester.trim()
    if (!name || name === semester) return
    if (draft && !savedDraftId && !window.confirm('You have an unsaved schedule draft. Switch semesters and discard this working draft?')) return
    setSemesterDeleteConfirmation('')
    setSemesterDraftCount(null)
    setSelectedOfferingIds([])
    setOfferingPage(1)
    setWorkspaceLoading(true)
    setWorkspace({ offerings: [], instructors: [], rooms: [], constraints: [], scheduleBlocks: [] })
    setScheduleBlockDraft([])
    setInstructorAvailabilityDraft({})
    setInstructorSettingsDraft({})
    setRoomAvailabilityDraft({})
    setDraft(null)
    setSavedDraftId(null)
    setConflicts([])
    setValidationStatus('pending')
    setEditingSection(null)
    setCourseDetails(null)
    setImportPreview(null)
    setImportSummary(null)
    setImportFiles([])
    setSemester(name)
  }

  async function createSemester(event) {
    event.preventDefault()
    const name = `${semesterForm.term} ${semesterForm.year}`
    try {
      const created = await request('/api/planning/semesters', {
        method: 'POST',
        body: JSON.stringify({
          name, term: semesterForm.term, year: Number(semesterForm.year),
          startDate: semesterForm.startDate || null, endDate: semesterForm.endDate || null,
          copyFromSemester: semesterForm.copyFromSemester || null,
          copyCourseOfferings: semesterForm.copyCourseOfferings,
          copyInstructorAvailability: semesterForm.copyInstructorAvailability,
          copyRoomAvailability: semesterForm.copyRoomAvailability,
          copyUniversityBlocks: semesterForm.copyUniversityBlocks,
          copyConstraints: semesterForm.copyConstraints,
        }),
      })
      setSemesters((current) => [...current, created].sort((a, b) => a.year - b.year || a.term.localeCompare(b.term)))
      setSemesterForm((current) => ({ ...current, copyFromSemester: '' }))
      changeSemester(created.name)
      toast.success(`${created.name} created.`)
    } catch (error) {
      toast.error(`Could not create semester: ${error.message}`)
    }
  }

  async function deleteSemester() {
    if (draft && !savedDraftId && !window.confirm('This also discards the unsaved schedule draft currently open. Continue?')) return
    try {
      await request(`/api/planning/semesters/${encodeURIComponent(semester)}`, {
        method: 'DELETE', body: JSON.stringify({ confirmationName: semesterDeleteConfirmation }),
      })
      const remaining = semesters.filter((item) => item.name !== semester)
      setSemesters(remaining)
      setSemesterDeleteConfirmation('')
      setDraft(null)
      setSavedDraftId(null)
      toast.success(`${semester} deleted.`)
      if (remaining.length) changeSemester(remaining[0].name)
      else {
        setWorkspace({ offerings: [], instructors: [], rooms: [], constraints: [], scheduleBlocks: [] })
        setSemester('')
      }
    } catch (error) {
      toast.error(`Could not delete semester: ${error.message}`)
    }
  }

  async function reviewSemesterDeletion() {
    setSemesterDeleteConfirmation('')

    try {
      const drafts = await request('/api/schedules/drafts')
      const semesterDrafts = (drafts || []).filter((item) => item.semester === semester)
      setSemesterDraftCount(semesterDrafts.length)
    } catch (error) {
      toast.error(`Could not inspect saved drafts: ${error.message}`)
    }
  }

  function updateSemesterForm(field, value) {
    setSemesterForm((current) => ({ ...current, [field]: value }))
  }

  function toggleRoomAvailability(roomId, selection) {
    setRoomAvailabilityDraft((current) => {
      const selected = current[roomId] || []
      return { ...current, [roomId]: selected.includes(selection) ? selected.filter((item) => item !== selection) : [...selected, selection] }
    })
  }

  async function saveRoomAvailability(room) {
    const roomId = room.id || room._id
    setSavingRoomAvailabilityId(roomId)
    try {
      const saved = await request(`/api/planning/rooms/${encodeURIComponent(roomId)}/availability/${encodeURIComponent(semester)}`, {
        method: 'PUT', body: JSON.stringify({ availableBlocks: roomAvailabilityDraft[roomId] || [] }),
      })
      setWorkspace((current) => ({ ...current, rooms: current.rooms.map((item) => (item.id || item._id) === roomId ? { ...item, availableBlocks: saved.availableBlocks } : item) }))
      toast.success(`${room.roomNumber} availability saved for ${semester}.`)
    } catch (error) {
      toast.error(`Could not save room availability: ${error.message}`)
    } finally {
      setSavingRoomAvailabilityId(null)
    }
  }

  async function saveScheduleBlocks() {
    setSavingScheduleBlocks(true)
    try {
      const configuration = await request(`/api/planning/blocks/${encodeURIComponent(semester)}`, {
        method: 'PUT',
        body: JSON.stringify({ blocks: scheduleBlockDraft }),
      })
      setWorkspace((current) => ({ ...current, scheduleBlocks: configuration.blocks || [] }))
      toast.success(`Approved blocks saved for ${semester}.`)
    } catch (error) {
      toast.error(`Could not save scheduling blocks: ${error.message}`)
    } finally {
      setSavingScheduleBlocks(false)
    }
  }

  function updateScheduleBlock(timeBlock, update) {
    setScheduleBlockDraft((current) => current.map((block) => block.timeBlock === timeBlock ? update(block) : block))
  }

  function toggleInstructorAvailability(instructorId, selection) {
    const selected = instructorAvailabilityDraft[instructorId] || []
    const isRemoving = selected.includes(selection)
    setInstructorAvailabilityDraft((current) => {
      const currentSelection = current[instructorId] || []
      return { ...current, [instructorId]: isRemoving ? currentSelection.filter((item) => item !== selection) : [...currentSelection, selection] }
    })
    if (isRemoving && !selection.startsWith('Asynchronous ')) {
      setInstructorSettingsDraft((current) => {
        const settings = current[instructorId] || {}
        return {
          ...current,
          [instructorId]: {
            ...settings,
            preferredTimeBlocks: (settings.preferredTimeBlocks || []).filter((item) => item !== selection),
          },
        }
      })
    }
  }

  function updateInstructorSettings(instructorId, key, value) {
    setInstructorSettingsDraft((current) => ({ ...current, [instructorId]: { ...(current[instructorId] || {}), [key]: value } }))
  }

  function toggleInstructorPreferredTime(instructorId, day, timeBlock) {
    const selection = `${day} ${timeBlock}`
    setInstructorSettingsDraft((current) => {
      const settings = current[instructorId] || {}
      const preferredDays = settings.preferredDays || []
      const preferredTimeBlocks = settings.preferredTimeBlocks || []
      const isDayPreference = preferredDays.includes(day)

      if (isDayPreference) {
        const dayAvailability = (instructorAvailabilityDraft[instructorId] || [])
          .filter((item) => item.startsWith(`${day} `))
        const normalizedPreferences = new Set([...preferredTimeBlocks, ...dayAvailability])
        normalizedPreferences.delete(selection)
        return {
          ...current,
          [instructorId]: {
            ...settings,
            preferredDays: preferredDays.filter((item) => item !== day),
            preferredTimeBlocks: [...normalizedPreferences],
          },
        }
      }

      return {
        ...current,
        [instructorId]: {
          ...settings,
          preferredTimeBlocks: preferredTimeBlocks.includes(selection)
            ? preferredTimeBlocks.filter((item) => item !== selection)
            : [...preferredTimeBlocks, selection],
        },
      }
    })
  }

  function toggleInstructorPreferredCourse(instructorId, course) {
    const normalizedCourse = course.toLowerCase()
    const currentCourses = String(instructorSettingsDraft[instructorId]?.preferredCourses ?? '')
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean)
    const hasCourse = currentCourses.some((item) => item.toLowerCase() === normalizedCourse)
    const nextCourses = hasCourse
      ? currentCourses.filter((item) => item.toLowerCase() !== normalizedCourse)
      : [...currentCourses, course]
    updateInstructorSettings(instructorId, 'preferredCourses', nextCourses.join(', '))
  }

  async function saveInstructorAvailability(instructor) {
    const instructorId = instructor.id || instructor._id
    const availableBlocks = instructorAvailabilityDraft[instructorId] || []
    setSavingInstructorAvailabilityId(instructorId)
    try {
      const saved = await request(`/api/planning/instructors/${encodeURIComponent(instructorId)}/availability/${encodeURIComponent(semester)}`, {
        method: 'PUT',
        body: JSON.stringify({
          availableBlocks,
          maximumCourseLoad: Number(instructorSettingsDraft[instructorId]?.maximumCourseLoad ?? instructor.semesterMaximumCourseLoad ?? instructor.maximumCourseLoad ?? 2),
          preferredCourses: String(instructorSettingsDraft[instructorId]?.preferredCourses ?? (instructor.semesterPreferredCourses ?? instructor.preferredCourses ?? []).join(',')).split(',').map((value) => value.trim()).filter(Boolean),
          preferredDays: instructorSettingsDraft[instructorId]?.preferredDays ?? instructor.semesterPreferredDays ?? [],
          preferredTimeBlocks: instructorSettingsDraft[instructorId]?.preferredTimeBlocks ?? instructor.semesterPreferredTimeBlocks ?? [],
        }),
      })
      setWorkspace((current) => ({
        ...current,
        instructors: current.instructors.map((item) => (item.id || item._id) === instructorId ? { ...item, semesterAvailableBlocks: saved.availableBlocks, semesterMaximumCourseLoad: saved.maximumCourseLoad, semesterPreferredCourses: saved.preferredCourses, semesterPreferredDays: saved.preferredDays, semesterPreferredTimeBlocks: saved.preferredTimeBlocks } : item),
      }))
      toast.success(`${instructor.name || 'Instructor'} availability saved for ${semester}.`)
      return true
    } catch (error) {
      toast.error(`Could not save instructor availability: ${error.message}`)
      return false
    } finally {
      setSavingInstructorAvailabilityId(null)
    }
  }

  async function createInstructor(instructor) {
    setIsAddingInstructor(true)
    try {
      const created = await request('/api/instructors', {
        method: 'POST',
        body: JSON.stringify(instructor),
      })
      const instructorForSemester = {
        ...created,
        semesterAvailableBlocks: [],
        semesterMaximumCourseLoad: created.maximumCourseLoad ?? instructor.maximumCourseLoad,
        semesterPreferredCourses: [],
        semesterPreferredDays: [],
        semesterPreferredTimeBlocks: [],
      }
      setWorkspace((current) => ({ ...current, instructors: [...current.instructors, instructorForSemester] }))
      setInstructorSearch('')
      setIsAddInstructorOpen(false)
      toast.success(`${created.name} added. Set teaching availability for ${semester} on their card.`)
    } catch (error) {
      toast.error(`Could not add instructor: ${error.message}`)
    } finally {
      setIsAddingInstructor(false)
    }
  }

  async function updateInstructor(instructor) {
    if (!instructorBeingEdited) return
    const instructorId = instructorBeingEdited.id || instructorBeingEdited._id
    setIsAddingInstructor(true)
    try {
      await request(`/api/instructors/${encodeURIComponent(instructorId)}`, {
        method: 'PUT',
        body: JSON.stringify({
          name: instructor.name,
          email: instructor.email,
          academicRank: instructor.academicRank,
          qualifiedCourses: instructor.qualifiedCourses,
        }),
      })
      setWorkspace((current) => ({
        ...current,
        instructors: current.instructors.map((item) => (item.id || item._id) === instructorId
          ? { ...item, name: instructor.name, email: instructor.email, academicRank: instructor.academicRank, qualifiedCourses: instructor.qualifiedCourses }
          : item),
      }))
      setInstructorBeingEdited(null)
      toast.success(`${instructor.name} updated.`)
    } catch (error) {
      toast.error(`Could not update instructor: ${error.message}`)
    } finally {
      setIsAddingInstructor(false)
    }
  }

  async function previewScheduleImport() {
    if (!importFiles.length) {
      toast.error('Choose one Excel workbook or one or more CSV files first.')
      return
    }
    const formData = new FormData()
    formData.append('semester', semester)
    importFiles.forEach((file) => formData.append('files', file))
    setImportLoading(true)
    setImportSummary(null)
    try {
      const token = getSessionToken()
      const response = await fetch(`${API_BASE}/api/planning/import/preview`, { method: 'POST', headers: token ? { Authorization: `Bearer ${token}` } : {}, body: formData })
      if (response.status === 401) { clearSession(); window.dispatchEvent(new Event('schedulespark:session-expired')) }
      const result = await response.json()
      if (!response.ok) throw new Error(result?.message || 'Unable to read the selected import files.')
      setImportPreview(result)
    } catch (error) {
      toast.error(`Could not preview import: ${error.message}`)
    } finally {
      setImportLoading(false)
    }
  }

  async function confirmScheduleImport() {
    if (!importPreview?.canConfirm) return
    setImportConfirming(true)
    try {
      const result = await request('/api/planning/import/confirm', {
        method: 'POST',
        body: JSON.stringify(importPreview.batch),
      })
      setImportSummary({ ...result, warnings: importPreview.warnings || [], errors: [...(importPreview.errors || []), ...(result.errors || [])] })
      setImportPreview(null)
      setImportFiles([])
      toast.success('Valid scheduling data was imported.')
      await loadWorkspace()
    } catch (error) {
      toast.error(`Could not confirm import: ${error.message}`)
    } finally {
      setImportConfirming(false)
    }
  }

  async function toggleConstraint(item) {
    const id = item.id || item._id
    if (!id) {
      toast.error('This rule cannot be updated because it has no ID.')
      return
    }

    const updated = { ...item, id, enabled: !(item.enabled === true || item.enabled === 'true' || item.enabled === 1) }
    try {
      await request(`/api/constraints/${encodeURIComponent(id)}`, {
        method: 'PUT',
        body: JSON.stringify(updated),
      })
      setWorkspace((current) => ({
        ...current,
        constraints: current.constraints.map((constraint) =>
          (constraint.id || constraint._id) === id ? updated : constraint,
        ),
      }))

      if (draft) {
        setConflicts([])
        setValidationStatus('pending')
        setValidationLoading(true)
        try {
          const validation = await request('/api/schedules/validate', {
            method: 'POST',
            body: JSON.stringify({ draft }),
          })
          setConflicts(validation.errors || [])
          setValidationStatus(validation.isValid ? 'valid' : 'issues')
        } catch (validationError) {
          toast.error(`Constraint saved, but review could not refresh: ${validationError.message}. Run validation again.`)
          return
        } finally {
          setValidationLoading(false)
        }
      }

      toast.success(`${updated.name || 'Rule'} ${updated.enabled ? 'enabled' : 'disabled'}.`)
    } catch (error) {
      toast.error(`Could not update rule: ${error.message}`)
    }
  }
  useEffect(() => {
    let isCurrent = true
    void Promise.resolve().then(() => isCurrent && loadWorkspace({ showLoading: false }))
    return () => { isCurrent = false }
  }, [loadWorkspace]);
  useEffect(() => {
    let isCurrent = true
    void Promise.resolve().then(() => isCurrent && loadSemesters())
    return () => { isCurrent = false }
  }, [loadSemesters]);

  useEffect(() => {
    if (!draft || savedDraftId) return undefined
    const warnBeforeUnload = (event) => {
      event.preventDefault()
      event.returnValue = ''
    }
    window.addEventListener('beforeunload', warnBeforeUnload)
    return () => window.removeEventListener('beforeunload', warnBeforeUnload)
  }, [draft, savedDraftId])

  useEffect(() => {
    const dialog = confirmation ? confirmationDialogRef.current : editingSection ? editDialogRef.current : null
    if (!dialog) {
      if (modalWasOpenRef.current) {
        modalWasOpenRef.current = false
        if (modalReturnFocusRef.current?.isConnected) modalReturnFocusRef.current.focus()
        modalReturnFocusRef.current = null
      }
      return undefined
    }

    if (!modalWasOpenRef.current) modalReturnFocusRef.current = document.activeElement
    modalWasOpenRef.current = true
    const focusableSelector = 'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
    const focusable = [...dialog.querySelectorAll(focusableSelector)]
    const initialFocus = confirmation ? confirmationCancelRef.current : focusable[0]
    ;(initialFocus || dialog).focus()

    function keepFocusInDialog(event) {
      if (event.key === 'Escape') {
        event.preventDefault()
        if (confirmation) setConfirmation(null)
        else closeEditModalRef.current()
        return
      }
      if (event.key !== 'Tab') return
      const currentFocusable = [...dialog.querySelectorAll(focusableSelector)]
      if (!currentFocusable.length) {
        event.preventDefault()
        dialog.focus()
        return
      }
      const first = currentFocusable[0]
      const last = currentFocusable[currentFocusable.length - 1]
      if (!dialog.contains(document.activeElement)) {
        event.preventDefault()
        first.focus()
      } else if (event.shiftKey && document.activeElement === first) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault()
        first.focus()
      }
    }
    document.addEventListener('keydown', keepFocusInDialog)
    return () => document.removeEventListener('keydown', keepFocusInDialog)
  }, [confirmation, editingSection])

  useEffect(() => {
    if (!courseDetails) return undefined
    const dialog = courseDetailsDialogRef.current
    if (!dialog) return undefined
    const returnFocus = document.activeElement
    dialog.querySelector('button')?.focus()
    function closeOnEscape(event) {
      if (event.key === 'Escape') {
        event.preventDefault()
        setCourseDetails(null)
        return
      }
      if (event.key !== 'Tab') return
      const focusable = [...dialog.querySelectorAll('button:not([disabled]), [tabindex]:not([tabindex="-1"])')]
      if (!focusable.length) {
        event.preventDefault()
        dialog.focus()
      } else if (event.shiftKey && document.activeElement === focusable[0]) {
        event.preventDefault()
        focusable[focusable.length - 1].focus()
      } else if (!event.shiftKey && document.activeElement === focusable[focusable.length - 1]) {
        event.preventDefault()
        focusable[0].focus()
      }
    }
    document.addEventListener('keydown', closeOnEscape)
    return () => {
      document.removeEventListener('keydown', closeOnEscape)
      if (returnFocus?.isConnected) returnFocus.focus()
    }
  }, [courseDetails])

  const loadDrafts = useCallback(async (force = false) => {
    if (draftsRequestRef.current || (draftsLoaded && !force)) return
    draftsRequestRef.current = true
    setDraftsLoading(true)
    try {
      setSavedDrafts(await request("/api/schedules/drafts"));
      setDraftsLoaded(true)
    } catch (error) {
      toast.error(`Could not load saved drafts: ${error.message}`)
    } finally {
      setDraftsLoading(false)
      draftsRequestRef.current = false
    }
  }, [draftsLoaded])

  useEffect(() => {
    let isCurrent = true
    if (view === 'saved') void Promise.resolve().then(() => isCurrent && loadDrafts())
    if (view !== 'print') {
      const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
      window.scrollTo({ top: 0, behavior: reduceMotion ? 'instant' : 'smooth' })
    }
    return () => { isCurrent = false }
  }, [view, loadDrafts])

  const closeEditModal = useCallback(() => {
    if (loading) return
    const changed = editingSection && (
      (editForm.instructorId || '') !== (editingSection.instructorId || '') ||
      (editForm.roomId || '') !== (editingSection.roomId || '') ||
      (editForm.day || '') !== (editingSection.day || '') ||
      JSON.stringify(editForm.meetingDays || []) !== JSON.stringify(sectionMeetingDays(editingSection)) ||
      (editForm.timeBlock || '') !== (editingSection.timeBlock || '')
      || Number(editForm.durationMinutes) !== sectionDuration(editingSection)
    )
    if (changed) {
      setConfirmation({ kind: 'discardEdit' })
      return
    }
    setEditingSection(null)
  }, [loading, editingSection, editForm])

  useEffect(() => {
    closeEditModalRef.current = closeEditModal
  }, [closeEditModal])

  async function saveDraft() {
    if (!draft) {
      toast.error('There is no draft to save.')
      return
    }

    const toastId = toast.loading('Saving draft...')

    try {
      const saved = await request('/api/schedules/drafts', {
        method: 'POST',
        body: JSON.stringify({
          ...draft,
          name: draft.name || `${semester} Schedule Draft`,
        }),
      })

      setDraft(saved)
      setSavedDraftId(saved.id || saved._id || true)
      await loadDrafts(true)

      toast.dismiss(toastId)
      toast.success('Draft saved successfully.')
    } catch (error) {
      toast.dismiss(toastId)
      toast.error(`Could not save draft: ${error.message}`)
    }
  }

  async function openDraft(id, skipUnsavedConfirmation = false) {
    if (draft && !savedDraftId && !skipUnsavedConfirmation && (draft.id || draft._id) !== id) {
      setConfirmation({ kind: 'openAnotherDraft', id })
      return
    }
    try {
      const openedDraft = await request(`/api/schedules/drafts/${id}`)
      setDraft(openedDraft)
      setSavedDraftId(id)
      setValidationStatus('pending')
      setConflicts([])
      setScheduleFilters({ courseCode: '', instructorId: '', roomId: '', day: '', timeBlock: '', status: '' })
      navigateToView("schedule");
      toast.success('Saved draft opened.')
      try {
        setValidationLoading(true)
        const validation = await request('/api/schedules/validate', { method: 'POST', body: JSON.stringify({ draft: openedDraft }) })
        setConflicts(validation.errors || [])
        setValidationStatus(validation.isValid ? 'valid' : 'issues')
      } catch {
        toast.error('Draft opened, but validation could not be loaded.')
      } finally {
        setValidationLoading(false)
      }
    } catch (error) {
      toast.error(`Could not open draft: ${error.message}`)
    }
  }

  async function deleteDraft(item) {
    const id = item.id || item._id
    if (!id) {
      toast.error('This draft cannot be deleted because it has no ID.')
      return
    }
    setConfirmation({ kind: 'deleteDraft', item })
  }

  async function duplicateDraft(item) {
    const id = item.id || item._id
    if (!id) {
      toast.error('This draft cannot be duplicated because it has no ID.')
      return
    }
    setDuplicatingDraftId(id)
    try {
      const duplicate = await request(`/api/schedules/drafts/${encodeURIComponent(id)}/duplicate`, { method: 'POST' })
      setSavedDrafts((current) => [duplicate, ...current])
      toast.success('Draft duplicated.')
    } catch (error) {
      toast.error(`Could not duplicate draft: ${error.message}`)
    } finally {
      setDuplicatingDraftId(null)
    }
  }

  async function loadDraftVersions(draftId) {
    setHistoryDraftId(draftId)
    setDraftVersions([])
    setVersionsLoading(true)
    try {
      setDraftVersions(await request(`/api/schedules/drafts/${encodeURIComponent(draftId)}/versions`))
    } catch (error) {
      toast.error(`Could not load draft history: ${error.message}`)
    } finally {
      setVersionsLoading(false)
    }
  }

  async function restoreDraftVersion(draftId, versionNumber) {
    setRestoringVersion(versionNumber)
    try {
      const restored = await request(`/api/schedules/drafts/${encodeURIComponent(draftId)}/versions/${versionNumber}/restore`, { method: 'POST' })
      setSavedDrafts((current) => current.map((item) => (item.id || item._id) === draftId ? restored : item))
      if ((draft?.id || draft?._id) === draftId) {
        setDraft(restored)
        setSavedDraftId(draftId)
        const validation = await request('/api/schedules/validate', { method: 'POST', body: JSON.stringify({ draft: restored }) })
        setConflicts(validation.errors || [])
        setValidationStatus(validation.isValid ? 'valid' : 'issues')
      }
      await loadDraftVersions(draftId)
      toast.success(`Version ${versionNumber} restored as version ${restored.versionNumber}.`)
    } catch (error) {
      toast.error(`Could not restore version: ${error.message}`)
    } finally {
      setRestoringVersion(null)
    }
  }

  async function compareDrafts() {
    if (!compareDraftAId || !compareDraftBId || compareDraftAId === compareDraftBId) {
      toast.error('Choose two different saved drafts to compare.')
      return
    }
    setComparisonLoading(true)
    setDraftComparison(null)
    try {
      const [draftA, draftB] = await Promise.all([
        request(`/api/schedules/drafts/${encodeURIComponent(compareDraftAId)}`),
        request(`/api/schedules/drafts/${encodeURIComponent(compareDraftBId)}`),
      ])
      const [validationA, validationB] = await Promise.all([
        request('/api/schedules/validate', { method: 'POST', body: JSON.stringify({ draft: draftA }) }),
        request('/api/schedules/validate', { method: 'POST', body: JSON.stringify({ draft: draftB }) }),
      ])
      const conflictsA = validationA.errors || []
      const conflictsB = validationB.errors || []
      const keysA = new Set(conflictsA.map(getConflictComparisonKey))
      const keysB = new Set(conflictsB.map(getConflictComparisonKey))
      setDraftComparison({
        draftA,
        draftB,
        assignmentChanges: compareDraftAssignments(draftA, draftB),
        addedConflicts: conflictsB.filter((item) => !keysA.has(getConflictComparisonKey(item))),
        resolvedConflicts: conflictsA.filter((item) => !keysB.has(getConflictComparisonKey(item))),
      })
      toast.success('Draft comparison is ready.')
    } catch (error) {
      toast.error(`Could not compare drafts: ${error.message}`)
    } finally {
      setComparisonLoading(false)
    }
  }

  async function confirmAction() {
    if (!confirmation) return
    if (confirmation.kind === 'discardEdit') {
      setConfirmation(null)
      setEditingSection(null)
      return
    }
    if (confirmation.kind === 'replaceDraft') {
      setConfirmation(null)
      await generateDraft(true)
      return
    }
    if (confirmation.kind === 'openAnotherDraft') {
      const { id } = confirmation
      setConfirmation(null)
      await openDraft(id, true)
      return
    }

    const item = confirmation.item
    const id = item?.id || item?._id
    if (!id) return
    setConfirmation(null)
    setDeletingDraftId(id)
    try {
      await request(`/api/schedules/drafts/${encodeURIComponent(id)}`, { method: 'DELETE' })
      setSavedDrafts((current) => current.filter((saved) => (saved.id || saved._id) !== id))
      window.setTimeout(() => document.getElementById('saved-drafts-title')?.focus(), 0)
      if (historyDraftId === id) {
        setHistoryDraftId('')
        setDraftVersions([])
      }
      if (compareDraftAId === id) setCompareDraftAId('')
      if (compareDraftBId === id) setCompareDraftBId('')
      if (compareDraftAId === id || compareDraftBId === id) setDraftComparison(null)
      const openId = draft?.id || draft?._id
      if (openId === id) {
        setDraft(null)
        setSavedDraftId(null)
        setConflicts([])
        setValidationStatus('pending')
      }
      toast.success('Draft deleted.')
    } catch (error) {
      toast.error(`Could not delete draft: ${error.message}`)
    } finally {
      setDeletingDraftId(null)
    }
  }

  const offerings = useMemo(
    () =>
      workspace.offerings.filter((item) =>
        `${item.courseCode} ${item.courseTitle}`
          .toLowerCase()
          .includes(search.toLowerCase()),
      ),
    [workspace.offerings, search],
  );
  const sortedOfferings = useMemo(() => {
    const getValue = (item, key) => ({
      courseCode: item.courseCode,
      courseTitle: item.courseTitle,
      credits: item.credits,
      predictedEnrollment: item.predictedEnrollment,
      programLevel: item.programLevel,
    })[key]
    return [...offerings].sort((a, b) => {
      const left = getValue(a, offeringSort.key)
      const right = getValue(b, offeringSort.key)
      let result
      if (left == null && right == null) result = 0
      else if (left == null) result = 1
      else if (right == null) result = -1
      else if (typeof left === 'number' && typeof right === 'number') result = left - right
      else result = String(left).localeCompare(String(right), undefined, { numeric: true, sensitivity: 'base' })
      return result * (offeringSort.direction === 'asc' ? 1 : -1)
    })
  }, [offerings, offeringSort])
  const offeringPageCount = Math.ceil(sortedOfferings.length / offeringPageSize)
  const currentOfferingPage = Math.min(offeringPage, Math.max(offeringPageCount, 1))
  const pagedOfferings = sortedOfferings.slice((currentOfferingPage - 1) * offeringPageSize, currentOfferingPage * offeringPageSize)
  const offeringRangeStart = sortedOfferings.length ? (currentOfferingPage - 1) * offeringPageSize + 1 : 0
  const offeringRangeEnd = Math.min(currentOfferingPage * offeringPageSize, sortedOfferings.length)
  function sortOfferingsBy(key) {
    setOfferingSort((current) => current.key === key
      ? { key, direction: current.direction === 'asc' ? 'desc' : 'asc' }
      : { key, direction: 'asc' })
  }
  function offeringSortHeader(key, label) {
    const active = offeringSort.key === key
    return <button type="button" className="offering-sort-button" onClick={() => sortOfferingsBy(key)} aria-label={`Sort by ${label}${active ? `, currently ${offeringSort.direction === 'asc' ? 'ascending' : 'descending'}` : ''}`} aria-sort={active ? (offeringSort.direction === 'asc' ? 'ascending' : 'descending') : 'none'}>{label}<span aria-hidden="true">{active ? (offeringSort.direction === 'asc' ? ' ▲' : ' ▼') : ' ↕'}</span></button>
  }
  const allOfferingIds = workspace.offerings.map((item) => item.id || item._id).filter(Boolean).map(String)
  const allOfferingsSelected = allOfferingIds.length > 0 && allOfferingIds.every((id) => selectedOfferingIds.includes(id))

  function toggleOffering(id) {
    const normalizedId = String(id)
    setSelectedOfferingIds((current) => current.includes(normalizedId)
      ? current.filter((selectedId) => selectedId !== normalizedId)
      : [...current, normalizedId])
  }

  function selectAllOfferings() {
    setSelectedOfferingIds(allOfferingIds)
  }
  const filteredInstructors = useMemo(() => workspace.instructors.filter((item) => {
    const qualified = Array.isArray(item.qualifiedCourses) ? item.qualifiedCourses.join(' ') : (item.qualifiedCourses || '')
    const preferred = Array.isArray(item.preferredCourses) ? item.preferredCourses.join(' ') : (item.preferredCourses || '')
    const availability = item.semesterAvailableBlocks ?? item.availableBlocks
    const blocks = Array.isArray(availability) ? availability.join(' ') : (availability || '')
    return `${item.name || ''} ${qualified} ${preferred} ${blocks}`.toLowerCase().includes(instructorSearch.toLowerCase())
  }), [workspace.instructors, instructorSearch]);
  const filteredRooms = useMemo(() => workspace.rooms.filter((item) => {
    const searchableValues = [item.roomNumber, item.building, item.roomType, item.equipment, item.availableBlocks]
      .flatMap((value) => Array.isArray(value) ? value : [value || ''])
    return searchableValues.join(' ').toLowerCase().includes(roomSearch.toLowerCase())
  }), [workspace.rooms, roomSearch]);
  const filteredConstraints = useMemo(() => workspace.constraints.filter((item) => (
    `${item.name || ''} ${item.type || ''} ${item.priority || ''} ${item.description || ''} ${item.enabled === true || item.enabled === 'true' || item.enabled === 1 ? 'enabled active' : 'disabled inactive'}`
      .toLowerCase().includes(constraintSearch.toLowerCase())
  )), [workspace.constraints, constraintSearch]);
  const semesterSavedDrafts = useMemo(() => savedDrafts
    .filter((item) => item.semester === semester)
    .sort((left, right) => (Date.parse(right.lastModifiedAtUtc || right.createdAtUtc || '') || 0) - (Date.parse(left.lastModifiedAtUtc || left.createdAtUtc || '') || 0)),
  [savedDrafts, semester]);
  const filteredSavedDrafts = useMemo(() => semesterSavedDrafts.filter((item) => (
    `${item.name || ''} ${item.semester || ''} ${item.status || ''} ${item.createdAtUtc || ''}`
      .toLowerCase().includes(savedDraftSearch.toLowerCase())
  )), [semesterSavedDrafts, savedDraftSearch]);
  const days = SCHEDULE_DAYS;
  const scheduleDays = [...days, 'Asynchronous'];
  const enabledInstructorBlocks = (workspace.scheduleBlocks || [])
  const editAllowedBlocks = (workspace.scheduleBlocks || []).filter((block) => block.enabled && block.courseTypes?.includes('Lecture'))
  const isConstraintEnabled = (name) => (workspace.constraints || []).some((item) =>
    item.enabled && String(item.name || '').trim().toLowerCase() === name.toLowerCase())
  const roomEquipmentRuleEnabled = isConstraintEnabled('Required room equipment')
  const instructorLoadRuleEnabled = isConstraintEnabled('Instructor maximum load')
  const editDecision = useMemo(() => {
    if (!editingSection) return { qualified: [], recommendations: [], issues: [], warnings: [], course: null }
    const section = editingSection
    const course = workspace.offerings.find((item) => item.id === section.courseOfferingId || item._id === section.courseOfferingId || item.courseCode?.toLowerCase() === section.courseCode?.toLowerCase())
    const sections = draft?.sections || []
    const normalize = (value) => String(value || '').trim().toLowerCase()
    const matchesAvailability = (entry, day, timeBlock) => normalize(entry).replace(/\s+/g, ' ') === normalize(`${day} ${timeBlock}`).replace(/\s+/g, ' ')
    const instructorAvailability = (instructor) => instructor.semesterAvailableBlocks ?? instructor.availableBlocks ?? []
    const meetingDays = editForm.meetingDays ?? [editForm.day]
    const durationMinutes = Number(editForm.durationMinutes) || 80
    const isAsync = editForm.day === 'Asynchronous' || editForm.timeBlock?.toUpperCase() === 'ASYNC'
    const selectedMeetingBlocks = (day) => meetingBlocksFor(editForm.timeBlock, day, durationMinutes, editAllowedBlocks)
    const isCurrentAssignment = (item) => (!item.courseOfferingId || !section.courseOfferingId || item.courseOfferingId === section.courseOfferingId)
      && item.courseCode?.toLowerCase() === section.courseCode?.toLowerCase()
      && Number(item.sectionNumber || 1) === Number(section.sectionNumber || 1)
    const parallelLimitExceeded = (day, blocks) => blocks.some((timeBlock) => sections.filter((item) => !isCurrentAssignment(item)
      && sectionMeetingDays(item).includes(day)
      && sectionBlocksFor(item, day, editAllowedBlocks).includes(timeBlock)).length >= 4)
    const occupiedByOthers = (other, day) => !isCurrentAssignment(other)
      && sectionMeetingDays(other).includes(day)
      && sectionBlocksFor(other, day, editAllowedBlocks).some((timeBlock) => selectedMeetingBlocks(day).includes(timeBlock))
    const qualified = workspace.instructors.map((instructor) => {
      const qualifies = (instructor.qualifiedCourses || []).some((item) => normalize(item) === normalize(section.courseCode))
      const assignments = sections.filter((item) => item.instructorId === instructor.id && !isCurrentAssignment(item))
      const available = meetingDays.every((day) => selectedMeetingBlocks(day).every((timeBlock) => instructorAvailability(instructor).some((entry) => matchesAvailability(entry, day, timeBlock))))
      const conflict = !isAsync && meetingDays.some((day) => assignments.some((item) => occupiedByOthers(item, day)))
      const maximumCourseLoad = instructor.semesterMaximumCourseLoad ?? instructor.maximumCourseLoad
      const overload = instructorLoadRuleEnabled && maximumCourseLoad != null && assignments.length >= maximumCourseLoad
      const preferredCourses = instructor.semesterPreferredCourses ?? instructor.preferredCourses ?? []
      const preferredCourse = preferredCourses.some((item) => normalize(item) === normalize(section.courseCode))
      const preferredTimeBlocks = instructor.semesterPreferredTimeBlocks ?? instructor.preferredTimeBlocks ?? []
      const preferredTime = meetingDays.every((day) => selectedMeetingBlocks(day).every((timeBlock) => preferredTimeBlocks.some((entry) => matchesAvailability(entry, day, timeBlock))) && selectedMeetingBlocks(day).length > 0)
      const preferredDays = instructor.semesterPreferredDays ?? instructor.preferredDays ?? []
      return { ...instructor, qualifies, assignments: assignments.length, available, conflict, overload, preferredCourse, preferredTime, preferredCourses, preferredTimeBlocks, preferredDays }
    })
    const selectedInstructor = qualified.find((item) => item.id === editForm.instructorId)
    const selectedRoom = workspace.rooms.find((item) => item.id === editForm.roomId)
    const roomSuitable = (room) => roomMeetsCourseRequirements(room, course, roomEquipmentRuleEnabled)
    const roomAvailability = (room) => meetingDays.every((day) => selectedMeetingBlocks(day).every((timeBlock) => (room.availableBlocks || []).some((entry) => matchesAvailability(entry, day, timeBlock))) && selectedMeetingBlocks(day).length > 0)
    const roomConflict = (room) => !isAsync && meetingDays.some((day) => sections.some((item) => !isCurrentAssignment(item) && item.roomId === room.id && occupiedByOthers(item, day)))
    const issues = []
    const warnings = []
    const selectedTimeBlock = editAllowedBlocks.find((block) => block.timeBlock === editForm.timeBlock)
    if (!isAsync && meetingDays.length === 0) issues.push('Choose at least one weekday for this course.')
    if (!editAllowedBlocks.some((block) => block.timeBlock === editForm.timeBlock)) issues.push('Select an approved lecture time block.')
    if (!isAsync && selectedTimeBlock && meetingDays.some((day) => !isUniversityBlockAvailable(selectedTimeBlock, day))) issues.push(`${selectedTimeBlock.label} is not available on every selected day under the university schedule.`)
    if (meetingDays.some((day) => selectedMeetingBlocks(day).length !== (durationMinutes === 170 ? 2 : 1))) issues.push(durationMinutes === 170 ? 'A 2 hour 50 minute meeting needs two consecutive available blocks on every selected day.' : 'Select a valid meeting duration.')
    if (!isAsync && meetingDays.some((day) => parallelLimitExceeded(day, selectedMeetingBlocks(day)))) issues.push('A maximum of four courses can run concurrently in each time block per day. Choose another time.')
    if (!editForm.instructorId) issues.push('Assign an instructor.')
    else if (selectedInstructor && !selectedInstructor.qualifies) issues.push(`${selectedInstructor.name} is not qualified to teach ${section.courseCode}.`)
    if (selectedInstructor?.qualifies && !selectedInstructor.available) issues.push(`${selectedInstructor.name} is not available on every selected day (${meetingDays.join(', ')}) at ${editForm.timeBlock}.`)
    if (selectedInstructor?.conflict) issues.push(`${selectedInstructor.name} is already teaching another course at this time.`)
    if (selectedInstructor?.overload) issues.push(`${selectedInstructor.name} is at the maximum course load (${selectedInstructor.maximumCourseLoad}).`)
    if (selectedInstructor?.qualifies && selectedInstructor.preferredCourses.length && !selectedInstructor.preferredCourse) warnings.push(`${selectedInstructor.name} does not list ${section.courseCode} as a preferred course.`)
    if (selectedInstructor?.qualifies && selectedInstructor.preferredTimeBlocks.length && !selectedInstructor.preferredTime) warnings.push(`${editForm.day} ${editForm.timeBlock} is not a preferred teaching block for ${selectedInstructor.name}.`)
    if (!isAsync) {
      if (!editForm.roomId) issues.push('Assign a room for this in-person course.')
      if (selectedRoom && !roomSuitable(selectedRoom)) issues.push(`${selectedRoom.roomNumber} does not meet the course capacity, room type, or equipment requirements.`)
      if (selectedRoom && !roomAvailability(selectedRoom)) issues.push(`${selectedRoom.roomNumber} is not available on every selected day (${meetingDays.join(', ')}) at ${editForm.timeBlock}.`)
      if (selectedRoom && roomConflict(selectedRoom)) issues.push(`${selectedRoom.roomNumber} is already assigned to another course at this time.`)
    }
    const recommendations = buildAssignmentRecommendations({
      section,
      course,
      instructors: workspace.instructors,
      rooms: workspace.rooms,
      scheduleSections: sections,
      weekdays: days,
      blocks: editAllowedBlocks,
      durationMinutes,
      currentMeetingDays: meetingDays,
      equipmentRuleEnabled: roomEquipmentRuleEnabled,
      loadRuleEnabled: instructorLoadRuleEnabled,
      isBlockAvailableOnDay: isUniversityBlockAvailable,
      getMeetingBlocks: meetingBlocksFor,
    })
    return { qualified: qualified.filter((item) => item.qualifies), recommendations, issues, warnings, course }
  }, [editingSection, editForm, draft?.sections, workspace.offerings, workspace.instructors, workspace.rooms, editAllowedBlocks, days, roomEquipmentRuleEnabled, instructorLoadRuleEnabled])
  const scheduledCount = draft?.sections?.length || 0
  const assignedCount = draft?.sections?.filter((section) => section.instructorId && (section.roomId || section.timeBlock === 'ASYNC') && section.day && section.timeBlock).length || 0
  const conflictCourseCodes = useMemo(() => {
    const codes = new Set()
    for (const item of conflicts) {
      const conflict = typeof item === 'string' ? { courseCode: item } : item
      if (String(conflict.severity || '').toLowerCase() === 'preference') continue
      const values = conflict.affectedCourseCodes?.length
        ? conflict.affectedCourseCodes
        : [conflict.courseCode, conflict.conflictingCourseCode, conflict.relatedCourseCode].filter(Boolean)
      for (const value of (Array.isArray(values) ? values : [values])) {
        for (const code of String(value || '').split(',')) if (code.trim()) codes.add(code.trim().toLowerCase())
      }
    }
    return codes
  }, [conflicts])
  const filteredScheduleSections = useMemo(() => (draft?.sections || []).filter((section) => {
    const courseMatches = !scheduleFilters.courseCode || `${section.courseCode || ''}`.toLowerCase().includes(scheduleFilters.courseCode.toLowerCase())
    const instructorMatches = !scheduleFilters.instructorId || (scheduleFilters.instructorId === '__unassigned__' ? !section.instructorId : section.instructorId === scheduleFilters.instructorId)
    const roomMatches = !scheduleFilters.roomId || (scheduleFilters.roomId === '__unassigned__' ? !section.roomId : section.roomId === scheduleFilters.roomId)
    const dayMatches = !scheduleFilters.day || sectionMeetingDays(section).includes(scheduleFilters.day)
    const timeMatches = !scheduleFilters.timeBlock || (scheduleFilters.timeBlock === '__unassigned__' ? !section.timeBlock : sectionMeetingDays(section).some((day) => sectionBlocksFor(section, day, workspace.scheduleBlocks || []).includes(scheduleFilters.timeBlock)))
    const hasConflict = conflictCourseCodes.has((section.courseCode || '').toLowerCase())
    const statusMatches = !scheduleFilters.status || (scheduleFilters.status === 'conflict' ? hasConflict : !hasConflict)
    return courseMatches && instructorMatches && roomMatches && dayMatches && timeMatches && statusMatches
  }), [draft?.sections, scheduleFilters, conflictCourseCodes, workspace.scheduleBlocks])
  const scheduleGridBlocks = useMemo(() => (workspace.scheduleBlocks || []).filter((block) =>
    block.category !== 'Asynchronous' && String(block.timeBlock || '').toUpperCase() !== 'ASYNC'
  ), [workspace.scheduleBlocks])
  const scheduleGridBlockIds = useMemo(() => new Set(scheduleGridBlocks.map((block) => String(block.timeBlock || '').toUpperCase())), [scheduleGridBlocks])
  const scheduleCourseColors = useMemo(() => {
    const courseCodes = [...new Set((draft?.sections || []).map((section) => String(section.courseCode || '').trim().toUpperCase()).filter(Boolean))]
    const colors = new Map()
    if (courseCodes.includes('CSI 508')) colors.set('CSI 508', 'course-color-mint')
    let colorIndex = 0
    courseCodes.filter((code) => code !== 'CSI 508').forEach((code) => {
      colors.set(code, COURSE_COLOR_TONES[colorIndex % COURSE_COLOR_TONES.length])
      colorIndex += 1
    })
    return colors
  }, [draft?.sections])
  const unplacedScheduleSections = useMemo(() => (draft?.sections || []).filter((section) =>
    !section.timeBlock || sectionMeetingDays(section).length === 0
      || (String(section.timeBlock).toUpperCase() !== 'ASYNC' && !scheduleGridBlockIds.has(String(section.timeBlock).toUpperCase()))
  ), [draft?.sections, scheduleGridBlockIds])
  const scheduleInstructorOptions = [...new Map([
    ...workspace.instructors.map((item) => [item.id, { id: item.id, name: item.name }]),
    ...(draft?.sections || []).filter((section) => section.instructorId).map((section) => [section.instructorId, { id: section.instructorId, name: section.instructorName }]),
  ].filter(([id]) => id)).values()]
  const scheduleRoomOptions = [...new Map([
    ...workspace.rooms.map((item) => [item.id, { id: item.id, name: item.roomNumber }]),
    ...(draft?.sections || []).filter((section) => section.roomId).map((section) => [section.roomId, { id: section.roomId, name: section.roomNumber }]),
  ].filter(([id]) => id)).values()]
  const scheduleTimeOptions = [...new Set((draft?.sections || []).flatMap((section) => sectionMeetingDays(section).flatMap((day) => sectionBlocksFor(section, day, workspace.scheduleBlocks || []))).filter(Boolean))].sort()
  const scheduleOfferingsByCode = new Map((workspace.offerings || []).map((offering) => [String(offering.courseCode || '').trim().toUpperCase(), offering]))
  const visibleScheduleDays = days.filter((day) => !scheduleFilters.day || scheduleFilters.day === day)
  const visibleScheduleBlocks = scheduleGridBlocks.filter((block) =>
    scheduleFilters.timeBlock !== '__unassigned__' && (!scheduleFilters.timeBlock || scheduleFilters.timeBlock === block.timeBlock)
  )
  const hasScheduleFilters = Object.values(scheduleFilters).some(Boolean)
  const scheduleUtilization = useMemo(() => {
    const sections = filteredScheduleSections
    const availableRoomSlots = workspace.rooms.reduce((total, room) => total + new Set(room.availableBlocks || []).size, 0)
    const occupiedRoomSlots = new Set(sections
      .filter((section) => section.roomId && sectionMeetingDays(section).length && section.timeBlock)
      .flatMap((section) => sectionMeetingDays(section).flatMap((day) => sectionBlocksFor(section, day, workspace.scheduleBlocks || []).map((timeBlock) => `${section.roomId}|${day}|${timeBlock}`)))).size
    const coursesPerDay = [...days, 'Asynchronous'].map((day) => ({ day, count: sections.filter((section) => sectionMeetingDays(section).includes(day)).length }))
    const periods = [...new Set(sections.map((section) => section.timeBlock).filter(Boolean))]
      .map((timeBlock) => ({ timeBlock, count: sections.filter((section) => section.timeBlock === timeBlock).length }))
      .sort((left, right) => right.count - left.count || left.timeBlock.localeCompare(right.timeBlock))
    return {
      roomUtilization: availableRoomSlots ? Math.round(occupiedRoomSlots / availableRoomSlots * 100) : null,
      occupiedRoomSlots,
      availableRoomSlots,
      coursesPerDay,
      unassignedRooms: sections.filter((section) => !section.roomId && section.timeBlock !== 'ASYNC').length,
      unassignedInstructors: sections.filter((section) => !section.instructorId).length,
      periods,
      peakPeriod: periods[0] || null,
    }
  }, [filteredScheduleSections, workspace.rooms, workspace.scheduleBlocks, days])
  const scheduleStatusLabel = validationStatus === 'valid' ? 'Valid' : validationStatus === 'issues' ? 'Needs Review' : (draft?.status || 'Not validated')

  async function generateDraft(skipUnsavedConfirmation = false) {
    if (!workspace.offerings.length) {
      toast.error(`No course offerings exist for ${semester}. Add or import courses before generating a draft.`)
      return
    }
    if (!selectedOfferingIds.length) {
      toast.error('Select at least one course offering to generate a draft.')
      return
    }
    if (!workspace.instructors.some((instructor) => (instructor.semesterAvailableBlocks ?? instructor.availableBlocks ?? []).length > 0)) {
      toast.error(`Configure instructor availability for ${semester} before generating a schedule.`)
      return
    }
    if (draft && !savedDraftId && !skipUnsavedConfirmation) {
      setConfirmation({ kind: 'replaceDraft' })
      return
    }

    const toastId = toast.loading('Generating schedule draft...')
    const selectedCount = selectedOfferingIds.length

    try {
      setLoading(true)

      const generatedDraft = await request('/api/schedules/generate', {
        method: 'POST',
        body: JSON.stringify({
          semester,
          offeringIds: selectedOfferingIds,
        }),
      })

      setDraft(generatedDraft)
      setValidationStatus('pending')
      setSavedDraftId(null)
      setConflicts([])
      setScheduleFilters({ courseCode: '', instructorId: '', roomId: '', day: '', timeBlock: '', status: '' })
      navigateToView('schedule')

      try {
        const validation = await request('/api/schedules/validate', { method: 'POST', body: JSON.stringify({ draft: generatedDraft }) })
        setConflicts(validation.errors || [])
        setValidationStatus(validation.isValid ? 'valid' : 'issues')
      } catch {
        toast.error('Draft generated, but validation could not be loaded.')
      }

      toast.dismiss(toastId)
      toast.success(`Draft generated with ${selectedCount} selected ${selectedCount === 1 ? 'course' : 'courses'}.`)
    } catch (error) {
      toast.dismiss(toastId)
      toast.error(`Draft generation failed: ${error.message}`)
    } finally {
      setLoading(false)
    }
  }

  async function validateDraft() {
    if (!draft) {
      toast.error('There is no draft to validate.')
      return
    }

    const toastId = toast.loading('Validating schedule...')
    setValidationLoading(true)

    try {
      const result = await request('/api/schedules/validate', {
        method: 'POST',
        body: JSON.stringify({ draft }),
      })

      setConflicts(result.errors || [])
      setValidationStatus(result.isValid ? 'valid' : 'issues')

      toast.dismiss(toastId)

      if (result.isValid) {
        toast.success('Schedule passed validation.')
        navigateToView('schedule')
      } else {
        toast.error(`${result.errors.length} conflict(s) found.`)
        navigateToView('conflicts')
      }
    } catch (error) {
      toast.dismiss(toastId)
      toast.error(`Validation failed: ${error.message}`)
    } finally {
      setValidationLoading(false)
    }
  }

  function exportCsv() {
    if (!draft) return
    const rows = [[
      'Semester', 'Draft name', 'Schedule status', 'Course', 'Instructor', 'Room', 'Day', 'Time', 'Duration minutes', 'Conflict summary',
    ]]
    for (const section of draft.sections || []) {
      const sectionConflicts = conflicts.filter((item) => getAffectedCourseCodes(item).includes((section.courseCode || '').toLowerCase()))
      rows.push([
        draft.semester,
        draft.name,
        scheduleStatusLabel,
        section.courseCode,
        section.instructorName || 'Unassigned',
        section.roomNumber || 'Unassigned',
        sectionMeetingDays(section).join('/') || 'Unassigned',
        section.timeBlock ? formatSectionMeetingTime(section, workspace.scheduleBlocks) : 'Unassigned',
        sectionDuration(section),
        sectionConflicts.map((item) => typeof item === 'string' ? item : item.message || item.category).join(' | ') || 'No conflicts',
      ])
    }
    const csv = rows.map((row) => row.map(csvCell).join(',')).join('\r\n')
    const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `${(draft.name || 'schedule').replace(/[^a-z0-9_-]+/gi, '-')}.csv`
    document.body.appendChild(link)
    link.click()
    link.remove()
    window.setTimeout(() => URL.revokeObjectURL(url), 1000)
    toast.success('Schedule exported as CSV.')
  }

  function openPrintView(exportPdf = false) {
    if (!draft) return
    navigateToView('print')
    if (exportPdf) window.setTimeout(() => window.print(), 250)
  }

  function getConflictQuickFixes(conflict, section) {
    if (!draft || !section) return []
    const sections = draft.sections || []
    const otherSections = sections.filter((item) => !(item.courseCode?.toLowerCase() === section.courseCode?.toLowerCase()
      && Number(item.sectionNumber || 1) === Number(section.sectionNumber || 1)))
    const normalized = (value) => String(value || '').trim().toLowerCase()
    const availabilityMatches = (blocks, day, timeBlock) => {
      const values = Array.isArray(blocks) ? blocks : (blocks ? [blocks] : [])
      return values.some((block) => {
        const text = normalized(block)
        return text === normalized(`${day} ${timeBlock}`) || (text.includes(normalized(day)) && text.includes(normalized(timeBlock)))
      })
    }
    const requiredEquipment = Array.isArray(section.requiredEquipment) ? section.requiredEquipment : []
    const isRoomSuitable = (room) =>
      Number(room.capacity || 0) >= Number(section.predictedEnrollment || 0) &&
      requiredEquipment.every((equipment) => (room.equipment || []).some((available) => normalized(available) === normalized(equipment)))
    const roomIsFree = (roomId, day, timeBlock) => !otherSections.some((item) => item.roomId === roomId && sectionMeetingDays(item).includes(day) && sectionBlocksFor(item, day, workspace.scheduleBlocks || []).includes(timeBlock))
    const instructorIsFree = (instructorId, day, timeBlock) => !otherSections.some((item) => item.instructorId === instructorId && sectionMeetingDays(item).includes(day) && sectionBlocksFor(item, day, workspace.scheduleBlocks || []).includes(timeBlock))
    const code = String(conflict.code || '').toUpperCase()
    const fixes = []

    const sectionDays = sectionMeetingDays(section)
    const sectionSlotsByDay = sectionDays.map((day) => ({ day, slots: sectionBlocksFor(section, day, workspace.scheduleBlocks || []) }))
    const sectionSlots = sectionSlotsByDay[0]?.slots || []
    const suitableRooms = code === 'PARALLEL_COURSE_LIMIT' ? [] : workspace.rooms.filter((room) => isRoomSuitable(room) &&
      sectionSlotsByDay.every(({ day, slots }) => slots.length > 0 && slots.every((timeBlock) => availabilityMatches(room.availableBlocks, day, timeBlock) && roomIsFree(room.id, day, timeBlock))) && room.id !== section.roomId)
    for (const room of suitableRooms.slice(0, 2)) fixes.push({
      label: `Assign ${room.roomNumber}`,
      assignment: { roomId: room.id },
    })

    const qualifiedInstructors = code === 'PARALLEL_COURSE_LIMIT' ? [] : workspace.instructors.filter((instructor) => {
      const qualifiedCourses = Array.isArray(instructor.qualifiedCourses) ? instructor.qualifiedCourses : [instructor.qualifiedCourses].filter(Boolean)
      const load = otherSections.filter((item) => item.instructorId === instructor.id).length
      return qualifiedCourses.some((course) => normalized(course) === normalized(section.courseCode)) &&
        sectionSlotsByDay.every(({ day, slots }) => slots.length > 0 && slots.every((timeBlock) => availabilityMatches(instructor.semesterAvailableBlocks ?? instructor.availableBlocks, day, timeBlock) && instructorIsFree(instructor.id, day, timeBlock))) &&
        load < Number(instructor.maximumCourseLoad ?? Infinity) && instructor.id !== section.instructorId
    })
    for (const instructor of qualifiedInstructors.slice(0, 2)) fixes.push({
      label: `Assign ${instructor.name}`,
      assignment: { instructorId: instructor.id },
    })

    const courseType = 'Lecture'
    const candidateDays = SCHEDULE_DAYS
    for (const day of candidateDays) {
      const candidateTimes = (workspace.scheduleBlocks || []).filter((block) => block.enabled && block.courseTypes?.includes(courseType) && isUniversityBlockAvailable(block, day)).map((block) => block.timeBlock)
      for (const timeBlock of candidateTimes) {
        if (day === section.day && timeBlock === section.timeBlock) continue
        const assignedRoom = workspace.rooms.find((room) => room.id === section.roomId)
        const assignedInstructor = workspace.instructors.find((instructor) => instructor.id === section.instructorId)
        const candidateSlots = meetingBlocksFor(timeBlock, day, sectionDuration(section), workspace.scheduleBlocks || [])
        if (candidateSlots.length !== sectionSlots.length) continue
        if (candidateSlots.some((slot) => otherSections.filter((item) => sectionMeetingDays(item).includes(day) && sectionBlocksFor(item, day, workspace.scheduleBlocks || []).includes(slot)).length >= 4)) continue
        if (section.roomId && (!assignedRoom || !isRoomSuitable(assignedRoom) || !candidateSlots.every((slot) => availabilityMatches(assignedRoom.availableBlocks, day, slot) && roomIsFree(section.roomId, day, slot)))) continue
        if (section.instructorId && (!assignedInstructor || !candidateSlots.every((slot) => availabilityMatches(assignedInstructor.semesterAvailableBlocks ?? assignedInstructor.availableBlocks, day, slot) && instructorIsFree(section.instructorId, day, slot)))) continue
        const label = formatScheduleTimeBlock(timeBlock, workspace.scheduleBlocks)
        fixes.push({ label: `Move to ${day} ${label}`, assignment: { day, timeBlock, durationMinutes: sectionDuration(section) } })
        if (fixes.length >= 5) break
      }
      if (fixes.length >= 5) break
    }

    const roomConflict = code.startsWith('ROOM_')
    const instructorConflict = code.startsWith('INSTRUCTOR_')
    const ranked = fixes.sort((left, right) => {
      const roomFirst = roomConflict ? left.assignment.roomId : instructorConflict ? left.assignment.instructorId : null
      const rightRoomFirst = roomConflict ? right.assignment.roomId : instructorConflict ? right.assignment.instructorId : null
      return Number(Boolean(rightRoomFirst)) - Number(Boolean(roomFirst))
    })
    return ranked.slice(0, 3)
  }

  function startEdit(section, suggestedAssignment = {}) {
    setEditingSection(section);
    setEditingConflicts([]);
    setEditForm({
      instructorId: suggestedAssignment.instructorId ?? section.instructorId ?? "",
      roomId: suggestedAssignment.roomId ?? section.roomId ?? "",
      day: suggestedAssignment.day ?? section.day ?? "Monday",
      meetingDays: suggestedAssignment.meetingDays ?? (suggestedAssignment.day ? [suggestedAssignment.day] : (sectionMeetingDays(section).length ? sectionMeetingDays(section) : ['Monday'])),
      timeBlock: suggestedAssignment.timeBlock ?? section.timeBlock ?? editAllowedBlocks[0]?.timeBlock ?? "",
      durationMinutes: suggestedAssignment.durationMinutes ?? sectionDuration(section),
    });
  }

  function applyAssignmentRecommendation(recommendation, room) {
    const meetingDays = recommendation.meetingDays
    setEditForm({
      instructorId: recommendation.instructorId,
      roomId: room?.id || '',
      day: meetingDays[0] || 'Asynchronous',
      meetingDays,
      timeBlock: recommendation.timeBlock,
      durationMinutes: recommendation.durationMinutes,
    })
  }

  async function saveSectionEdit() {
    if (!draft || !editingSection) {
      toast.error('Please select an assignment first.')
      return
    }
    if (!editAllowedBlocks.some((block) => block.timeBlock === editForm.timeBlock) || ((editForm.meetingDays || []).some((day) => day !== 'Asynchronous') && (editForm.meetingDays || []).some((day) => !isUniversityBlockAvailable(editAllowedBlocks.find((block) => block.timeBlock === editForm.timeBlock), day))) || (editForm.meetingDays || []).some((day) => meetingBlocksFor(editForm.timeBlock, day, Number(editForm.durationMinutes) || 80, editAllowedBlocks).length !== ((Number(editForm.durationMinutes) || 80) === 170 ? 2 : 1))) {
      toast.error('Select an enabled university block for this course type before saving.')
      return
    }

    const toastId = toast.loading('Saving and validating assignment...')

    try {
      setLoading(true)

      const draftId = draft.id || draft._id

      if (!draftId) {
        throw new Error('Draft ID is missing.')
      }

      const result = await request(
        `/api/schedules/drafts/${draftId}/sections/${encodeURIComponent(
          editingSection.courseCode
        )}`,
        {
          method: 'PUT',
          body: JSON.stringify({
            instructorId: editForm.instructorId || '',
            roomId: editForm.roomId || '',
            day: editForm.day,
            meetingDays: editForm.day === 'Asynchronous' ? ['Asynchronous'] : editForm.meetingDays,
            timeBlock: editForm.timeBlock,
            durationMinutes: Number(editForm.durationMinutes) || 80,
            sectionNumber: editingSection.sectionNumber ?? 1,
          }),
        }
      )

      setDraft(result.draft)
      setSavedDraftId(result.draft.id || result.draft._id)
      setValidationStatus(result.isValid ? 'valid' : 'issues')
      setConflicts(result.errors || [])
      setEditingConflicts(result.errors || [])

      toast.dismiss(toastId)

      if (result.isValid) {
        setEditingSection(null)
        toast.success(result.errors?.length ? 'Assignment saved. Review the instructor preference warning.' : 'Assignment updated successfully.')
        navigateToView('schedule')
      } else {
        toast.error(`${result.errors?.length || 1} conflict(s) found. Review the warning and adjust this assignment.`)
      }
    } catch (error) {
      console.error('Save assignment error:', error)

      toast.dismiss(toastId)
      toast.error(error.message || 'Unable to save assignment.')
    } finally {
      setLoading(false)
    }
  }

  const suitableEditRooms = workspace.rooms.filter((room) => roomMeetsCourseRequirements(room, editDecision.course, roomEquipmentRuleEnabled))
  const editPanel = editingSection && (
      <div className="modal-backdrop" onClick={(event) => { if (event.target === event.currentTarget) closeEditModal() }}>
      <div
        className="edit-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="edit-assignment-title"
        aria-describedby="edit-assignment-description"
        tabIndex={-1}
        ref={editDialogRef}
        onClick={(event) => event.stopPropagation()}
      >
        <div className="edit-modal-header">
          <div>
            <span className="eyebrow">SCHEDULE ASSIGNMENT</span>
            <h2 id="edit-assignment-title">Edit {editingSection.courseCode}</h2>
            <p id="edit-assignment-description">Update the assignment and validate the change.</p>
          </div>

          <button
            className="modal-close"
            onClick={closeEditModal}
            disabled={loading}
            aria-label="Close"
          >
            ×
          </button>
        </div>

        <div className="current-assignment" role="group" aria-label="Current assignment values">
          <strong>Current assignment</strong>
          <span><b>Instructor</b>{editingSection.instructorName || 'Unassigned'}</span>
          <span><b>Room</b>{editingSection.roomNumber || 'Unassigned'}</span>
          <span><b>Meeting days</b>{sectionMeetingDays(editingSection).join(' · ') || 'Unassigned'}</span>
          <span><b>Time</b>{formatSectionMeetingTime(editingSection, workspace.scheduleBlocks)}</span>
        </div>

        {editingConflicts.some((item) => typeof item === 'object' && item.severity === 'Preference') && (
          <div className="edit-decision-notice preference" role="status">
            <strong>Preference warning · this assignment can still be saved</strong>
            {editingConflicts.filter((item) => typeof item === 'object' && item.severity === 'Preference').map((item, index) => <p key={index}>{item.message}</p>)}
          </div>
        )}
        {editingConflicts.some((item) => typeof item === 'string' || item.severity !== 'Preference') && (
          <div className="edit-conflict-warning" role="alert">
            <strong>⚠ Required conflict · draft will need review</strong>
            {editingConflicts.filter((item) => typeof item === 'string' || item.severity !== 'Preference').map((item, index) => (
              <p key={index}>
                {typeof item === 'string' ? item : (item.message || item.category || 'Scheduling conflict')}
                {typeof item === 'object' && item.courseCode && ` with ${item.courseCode}`}
                {typeof item === 'object' && item.suggestedAction && ` ${item.suggestedAction}`}
              </p>
            ))}
            <small>Choose another room or time, then save and validate again.</small>
          </div>
        )}

        <div className="edit-fields">
          <label className="assignment-instructor-field">
            Instructor
            <select
              value={editForm.instructorId}
              onChange={(event) =>
                setEditForm({
                  ...editForm,
                  instructorId: event.target.value,
                })
              }
            >
              <option value="">Unassigned</option>

              {[...workspace.instructors].sort((a, b) => Number(editDecision.qualified.some((x) => x.id === b.id)) - Number(editDecision.qualified.some((x) => x.id === a.id))).map((item) => {
                const instructorCheck = editDecision.qualified.find((instructor) => instructor.id === item.id)
                const status = !instructorCheck ? 'Not qualified' : instructorCheck.conflict ? 'Busy at this time' : instructorCheck.overload ? 'At course limit' : instructorCheck.available ? 'Available' : 'Unavailable on a meeting day'
                return <option value={item.id} key={item.id}>
                  {item.name} · {status}
                </option>
              })}
            </select>
          </label>

          <label className="assignment-room-field">
            Room
            <select
              value={editForm.roomId}
              onChange={(event) =>
                setEditForm({
                  ...editForm,
                  roomId: event.target.value,
                })
              }
            >
              <option value="">Unassigned</option>
              {suitableEditRooms.map((item) => <option value={item.id} key={item.id}>
                {item.roomNumber} · {item.roomType || 'Room'} · Capacity {item.capacity}
              </option>)}
              {editDecision.course && !suitableEditRooms.length && <option value="" disabled>No suitable rooms available</option>}
            </select>
          </label>

          <fieldset className="meeting-pattern-fieldset">
            <legend>Meeting pattern</legend>
            <div className="meeting-pattern-options">
              {MEETING_PATTERNS.map((pattern) => <button type="button" key={pattern.label}
                className={`meeting-pattern-option${isMeetingPatternSelected(pattern, editForm.meetingDays || []) ? ' is-selected' : ''}`}
                aria-pressed={isMeetingPatternSelected(pattern, editForm.meetingDays || [])}
                onClick={() => {
                  const meetingDays = pattern.label === 'Once a week' ? [editForm.meetingDays?.[0] || 'Monday'] : pattern.days || (editForm.meetingDays?.length ? editForm.meetingDays : ['Monday'])
                  setEditForm({ ...editForm, day: meetingDays[0] || 'Monday', meetingDays })
                }}>{pattern.label}</button>)}
            </div>
            <div className="meeting-day-options">
              {days.map((day) => <label key={day}><input type="checkbox" checked={editForm.meetingDays?.includes(day) || false}
                onChange={(event) => {
                  const selectedDays = event.target.checked ? [...(editForm.meetingDays || []), day] : (editForm.meetingDays || []).filter((item) => item !== day)
                  const meetingDays = days.filter((item) => selectedDays.includes(item))
                  setEditForm({ ...editForm, day: meetingDays[0] || day, meetingDays })
                }} />{day.slice(0, 3)}</label>)}
              {editAllowedBlocks.some((block) => block.category === 'Asynchronous') && <label><input type="checkbox" checked={editForm.day === 'Asynchronous'} onChange={(event) => {
                const asyncBlock = editAllowedBlocks.find((block) => block.category === 'Asynchronous')
                const physicalBlock = editAllowedBlocks.find((block) => block.category !== 'Asynchronous')
                setEditForm({ ...editForm, day: event.target.checked ? 'Asynchronous' : 'Monday', meetingDays: event.target.checked ? ['Asynchronous'] : ['Monday'], timeBlock: event.target.checked ? asyncBlock?.timeBlock : physicalBlock?.timeBlock, durationMinutes: 80, roomId: event.target.checked ? '' : editForm.roomId })
              }} />Async</label>}
            </div>
            <small>{editForm.meetingDays?.join(' + ') || 'Choose at least one day'} · repeats each week</small>
          </fieldset>

          <label className="assignment-time-field">
            Time block
            <select
              value={editForm.timeBlock}
              onChange={(event) => {
                const timeBlock = event.target.value
                const selectedBlock = editAllowedBlocks.find((block) => block.timeBlock === timeBlock)
                const isAsync = selectedBlock?.category === 'Asynchronous'
                const day = isAsync ? 'Asynchronous' : editForm.day === 'Asynchronous' ? 'Monday' : editForm.day
                setEditForm({ ...editForm, timeBlock, day, meetingDays: isAsync ? ['Asynchronous'] : editForm.day === 'Asynchronous' ? ['Monday'] : editForm.meetingDays, durationMinutes: isAsync ? 80 : editForm.durationMinutes, roomId: isAsync ? '' : editForm.roomId })
              }}
            >
              {editingSection.timeBlock && !editAllowedBlocks.some((block) => block.timeBlock === editingSection.timeBlock) && (
                <option value={editingSection.timeBlock} disabled>{editingSection.timeBlock} · not approved</option>
              )}
              {['Normal', 'Evening', 'Asynchronous'].map((category) => {
                const blocks = editAllowedBlocks.filter((block) => block.category === category)
                return blocks.length ? (
                  <optgroup label={category === 'Normal' ? 'Daytime' : category} key={category}>
                    {blocks.map((block) => <option value={block.timeBlock} key={block.timeBlock}>{block.label}</option>)}
                  </optgroup>
                ) : null
              })}
            </select>
          </label>
          <label className="assignment-duration-field">
            Meeting length
            <select value={Number(editForm.durationMinutes) || 80} disabled={editForm.day === 'Asynchronous'} onChange={(event) => setEditForm({ ...editForm, durationMinutes: Number(event.target.value) })}>
              <option value={80}>1 hour 20 minutes · 1 block</option>
              <option value={170}>2 hours 50 minutes · 2 consecutive blocks</option>
            </select>
            <small>Long meetings reserve two consecutive blocks on every selected day.</small>
          </label>
        </div>

        <section className="edit-decision-panel" aria-label="Assignment guidance">
          <div className="edit-decision-columns">
            <div>
              <details className="edit-guidance-disclosure">
                <summary>Instructor details <span>{editDecision.qualified.filter((instructor) => instructor.available && !instructor.conflict && !instructor.overload).length} available · {editDecision.qualified.length} qualified</span></summary>
                {editDecision.qualified.length ? editDecision.qualified.map((instructor) => <article className="edit-decision-row" key={instructor.id}>
                  <strong>{instructor.name}{instructor.id === editForm.instructorId ? ' · Selected' : ''}</strong>
                  {instructor.preferredCourses?.length ? <div className="edit-chip-set"><span className="edit-chip-label">Prefers</span><div className="edit-chips" aria-label="Preferred courses">{instructor.preferredCourses.map((course) => <span className="edit-info-chip preferred-course-chip" key={course}>{course}</span>)}</div></div> : <span>No course preferences recorded</span>}
                  <span>{instructor.preferredTimeBlocks?.length ? `Preferred times: ${instructor.preferredTimeBlocks.join('; ')}` : 'No preferred times recorded'}</span>
                  {(instructor.semesterAvailableBlocks ?? instructor.availableBlocks ?? []).length ? <div className="edit-chip-set"><span className="edit-chip-label">Availability</span><div className="edit-chips" aria-label="Instructor availability">{(instructor.semesterAvailableBlocks ?? instructor.availableBlocks).map((block) => <span className="edit-info-chip availability-chip" key={block}>{formatAvailabilityLabel(block, workspace.scheduleBlocks)}</span>)}</div></div> : <span>Availability not recorded</span>}
                  <span className={`edit-availability-status${instructor.available && !instructor.conflict && !instructor.overload ? ' is-available' : instructor.conflict || instructor.overload ? ' is-busy' : ' is-unavailable'}`}><i aria-hidden="true" />{instructor.conflict ? 'Busy at selected time' : instructor.overload ? 'At course limit' : instructor.available ? 'Available on all selected days' : 'Unavailable on a selected day'} · Load {instructor.assignments} / {instructor.maximumCourseLoad ?? '—'}</span>
                </article>) : <p className="edit-decision-empty">No qualified instructors are recorded for this course.</p>}
              </details>
            </div>
            <div>
              <details className="edit-guidance-disclosure">
                <summary>Suitable room details <span>{suitableEditRooms.length} rooms</span></summary>
                {suitableEditRooms.length ? suitableEditRooms.map((room) => {
                const selectedDays = editForm.meetingDays?.length ? editForm.meetingDays : [editForm.day]
                const selectedBlocks = selectedDays.flatMap((day) => meetingBlocksFor(editForm.timeBlock, day, Number(editForm.durationMinutes) || 80, editAllowedBlocks).map((timeBlock) => `${day} ${timeBlock}`))
                const available = editForm.day === 'Asynchronous' || selectedBlocks.length === selectedDays.length * ((Number(editForm.durationMinutes) || 80) === 170 ? 2 : 1) && selectedBlocks.every((selection) => (room.availableBlocks || []).some((entry) => String(entry).toLowerCase().replace(/\s+/g, ' ') === selection.toLowerCase().replace(/\s+/g, ' ')))
                const busy = draft?.sections?.some((item) => item.courseCode?.toLowerCase() !== editingSection.courseCode?.toLowerCase() && item.roomId === room.id && selectedDays.some((day) => sectionMeetingDays(item).includes(day) && sectionBlocksFor(item, day, editAllowedBlocks).some((timeBlock) => selectedBlocks.includes(`${day} ${timeBlock}`))))
                return <article className="edit-decision-row room" key={room.id}><strong>{room.roomNumber} · {room.roomType || 'Room'} · {room.capacity} seats</strong><span className={`edit-availability-status${available && !busy ? ' is-available' : busy ? ' is-busy' : ' is-unavailable'}`}><i aria-hidden="true" />{busy ? 'Already assigned at this time' : available ? 'Available on all selected days' : 'Unavailable on a selected day'}</span></article>
                }) : <p className="edit-decision-empty">{workspace.rooms.length ? 'No rooms meet this course’s capacity and equipment requirements.' : 'No rooms are recorded.'}</p>}
              </details>
            </div>
          </div>
          <div className="edit-live-validation" aria-live="polite">
            <h3>Assignment check</h3>
            {editDecision.issues.length ? <ul className="required-issues">{editDecision.issues.map((issue) => <li key={issue}>{issue}</li>)}</ul> : <p className="validation-ok">✓ No required conflict detected for the selected assignment.</p>}
            {editDecision.warnings.map((warning) => <p className="validation-preference" key={warning}>Preference warning: {warning} This assignment can still be saved.</p>)}
          </div>
          <details className="edit-recommendations edit-guidance-disclosure">
            <summary>Suggested assignments <span>{editDecision.recommendations.length} schedule options</span></summary>
            {editDecision.recommendations.length ? <div className="edit-recommendation-grid">{editDecision.recommendations.map((recommendation) => {
              const meetingPatternLabel = recommendation.meetingDays
                .map((day) => DAY_ABBREVIATIONS[day] || day)
                .join('/')
              const preferenceLabels = [
                recommendation.prefersCourse && 'Prefers this course',
                recommendation.prefersDays && 'Prefers these days',
                recommendation.prefersTime && 'Prefers this time',
              ].filter(Boolean)
              return <article className="edit-recommendation" key={`${recommendation.instructorId}-${recommendation.meetingDays.join('-')}-${recommendation.timeBlock}-${recommendation.durationMinutes}`}>
                <strong>{recommendation.instructor.name}</strong>
                <span>{meetingPatternLabel} · {formatSectionMeetingTime(recommendation, workspace.scheduleBlocks)}</span>
                <small>{[...preferenceLabels, 'Qualified, available, and conflict-free'].join(' · ')}</small>
                <div className="edit-recommendation-rooms" role="group" aria-label={`Available room options for ${recommendation.instructor.name}`}>
                  {recommendation.rooms.map((room) => <button
                    type="button"
                    key={room?.id || 'online'}
                    onClick={() => applyAssignmentRecommendation(recommendation, room)}
                    aria-label={room ? `Use ${room.roomNumber} for ${recommendation.instructor.name}` : `Use asynchronous assignment with ${recommendation.instructor.name}`}
                  >
                    {room ? `Use ${room.roomNumber} · ${room.capacity} seats` : 'Use asynchronous assignment'}
                  </button>)}
                </div>
              </article>
            })}</div> : <p className="edit-decision-empty">No fully valid assignment was found. Try another approved meeting pattern or review availability, course load, and room requirements.</p>}
          </details>
        </section>

        <div className="modal-footer">
          <button
            className="secondary-button"
            onClick={closeEditModal}
            disabled={loading}
          >
            Cancel
          </button>

          <button
            className="primary"
            onClick={saveSectionEdit}
            disabled={loading}
          >
            {loading && <span className="button-spinner" aria-hidden="true" />}
            {loading ? 'Saving and validating…' : editDecision.issues.length ? 'Save as Needs Review' : editDecision.warnings.length ? 'Save anyway' : 'Save and validate'}
          </button>
        </div>
      </div>
    </div>
  )

  return (
    <>
      <Toaster
        position="top-right"
        toastOptions={{
          duration: 3500,
          style: {
            borderRadius: '10px',
            background: '#17324d',
            color: '#ffffff',
            fontSize: '13px',
          },
        }}
      />
      {confirmation && (
        <div className="modal-backdrop confirmation-backdrop" onMouseDown={(event) => {
          if (event.target === event.currentTarget) setConfirmation(null)
        }}>
          <section className={`confirmation-modal${confirmation.kind === 'deleteDraft' ? ' delete-confirmation' : confirmation.kind === 'discardEdit' ? '' : ' replace-confirmation'}`} ref={confirmationDialogRef} tabIndex={-1} role="alertdialog" aria-modal="true" aria-labelledby="confirmation-title" aria-describedby="confirmation-description">
            <div className="confirmation-heading">
              <span className="confirmation-icon" aria-hidden="true">
                {confirmation.kind === 'deleteDraft' ? (
                  <svg viewBox="0 0 24 24" focusable="false"><path d="M4 7h16M9 7V4h6v3m3 0-.8 13H6.8L6 7m4 4v5m4-5v5" /></svg>
                ) : confirmation.kind === 'discardEdit' ? '↶' : '↻'}
              </span>
              <div>
                <span className="confirmation-eyebrow">{confirmation.kind === 'deleteDraft' ? 'DELETE SAVED DRAFT' : confirmation.kind === 'discardEdit' ? 'UNSAVED ASSIGNMENT' : 'UNSAVED DRAFT'}</span>
                <h2 id="confirmation-title">{confirmation.kind === 'deleteDraft' ? 'Delete this draft?' : confirmation.kind === 'discardEdit' ? 'Discard unsaved changes?' : confirmation.kind === 'replaceDraft' ? 'Replace this draft?' : 'Open another draft?'}</h2>
              </div>
            </div>
            <p id="confirmation-description">
              {confirmation.kind === 'deleteDraft'
                ? 'This will permanently remove the saved schedule and its assignments.'
                : confirmation.kind === 'discardEdit'
                  ? 'Your assignment changes will be lost.'
                  : confirmation.kind === 'replaceDraft'
                    ? 'Generating a new schedule will replace the unsaved draft currently open.'
                    : 'Opening another saved draft will replace the unsaved draft currently open.'}
            </p>
            {confirmation.kind === 'deleteDraft' && (
              <div className="confirmation-draft-details">
                <span className="confirmation-draft-mark" aria-hidden="true">▤</span>
                <div>
                  <strong>{confirmation.item?.name || 'Untitled schedule draft'}</strong>
                  <span>{confirmation.item?.semester || 'Semester not specified'}</span>
                </div>
              </div>
            )}
            {confirmation.kind === 'deleteDraft' && <p className="confirmation-warning">This action can’t be undone.</p>}
            {(confirmation.kind === 'replaceDraft' || confirmation.kind === 'openAnotherDraft') && <p className="confirmation-warning">Save the current draft first if you want to keep these changes.</p>}
            <div className="confirmation-actions">
              <button ref={confirmationCancelRef} type="button" className="confirmation-cancel" onClick={() => setConfirmation(null)}>Cancel</button>
              <button type="button" className="confirmation-destructive" onClick={confirmAction}>
                {confirmation.kind === 'deleteDraft' ? 'Delete draft' : confirmation.kind === 'discardEdit' ? 'Discard changes' : confirmation.kind === 'replaceDraft' ? 'Replace draft' : 'Open draft'}
              </button>
            </div>
          </section>
        </div>
      )}
      <a className="skip-to-content" href="#main-content">Skip to main content</a>
      <div className="shell">
        <WorkspaceSidebar
          view={view}
          planningTab={planningTab}
          conflictCount={conflicts.length}
          isConnected={connected}
          isMobileMenuOpen={mobileNavOpen}
          mobileMenuToggleRef={mobileNavToggleRef}
          onToggleMobileMenu={() => setMobileNavOpen((open) => !open)}
          onNavigate={navigateToView}
          onOpenPlanningTab={(tab) => { navigateToView('planning'); setPlanningTab(tab) }}
          onOpenSavedDrafts={() => {
            navigateToView('saved')
            loadDrafts()
          }}
        />
        <main>
          {editPanel}
          <WorkspaceHeader
            view={view}
            user={user}
            semester={semester}
            semesters={semesters}
            isBusy={Boolean(
              workspaceLoading ||
              loading ||
              savingRoomAvailabilityId ||
              savingInstructorAvailabilityId ||
              savingScheduleBlocks ||
              importLoading ||
              importConfirming
            )}
            isRefreshing={workspaceLoading}
            titleRef={pageTitleRef}
            onChangeSemester={changeSemester}
            onRefresh={loadWorkspace}
            onLogout={onLogout}
          />
          {view !== 'print' && <WorkflowProgress
            activeStep={view}
            completedSteps={[
              ...(connected ? ['planning'] : []),
              ...(draft ? ['schedule'] : []),
              ...(validationStatus !== 'pending' ? ['conflicts'] : []),
              ...(savedDraftId ? ['saved'] : []),
            ]}
            onSelect={navigateToView}
          />}
          {view !== 'print' && <section className="stats">
            <StatCard label="Course offerings" value={workspace.offerings.length} onClick={() => { navigateToView('planning'); setPlanningTab('offerings') }} />
            <StatCard label="Instructors" value={workspace.instructors.length} onClick={() => { navigateToView('planning'); setPlanningTab('instructors') }} />
            <StatCard label="Rooms" value={workspace.rooms.length} onClick={() => { navigateToView('planning'); setPlanningTab('rooms') }} />
            <StatCard
              label="Open conflicts"
              value={conflicts.length}
              danger={conflicts.length > 0}
              onClick={() => navigateToView('conflicts')}
            />
          </section>}
          <div className="navigation-loading" aria-live="polite" aria-atomic="true">
            {workspaceLoading && <span><i className="loading-spinner" aria-hidden="true" /> Updating planning data…</span>}
          </div>
          <div id="main-content" key={view} className="view-transition" tabIndex={-1} aria-busy={workspaceLoading}>
          {view === "planning" && (
            <>
              <div className="planning-tabs" role="group" aria-label="Planning data sections">
                {[
                  ["offerings", "Course Offerings"],
                  ["instructors", "Instructors"],
                  ["rooms", "Rooms"],
                  ["constraints", "Constraints"],
                  ["timeblocks", "University Blocks"],
                  ["import", "Import Spreadsheet"],
                  ["semesters", "Semesters"],
                ].map(([key, label]) => (
                  <button
                    className={planningTab === key ? "selected" : ""}
                    aria-pressed={planningTab === key}
                    onClick={() => setPlanningTab(key)}
                    key={key}
                  >
                    {label}
                  </button>
                ))}
              </div>
              {planningTab === "semesters" && (
                <SemesterManagement
                  semester={semester}
                  semesters={semesters}
                  semesterForm={semesterForm}
                  semesterDraftCount={semesterDraftCount}
                  offeringCount={workspace.offerings.length}
                  deleteConfirmation={semesterDeleteConfirmation}
                  onChangeForm={updateSemesterForm}
                  onCreate={createSemester}
                  onReviewDeletion={reviewSemesterDeletion}
                  onChangeDeleteConfirmation={setSemesterDeleteConfirmation}
                  onDelete={deleteSemester}
                />
              )}
              {planningTab === "offerings" && (
                <section className="grid">
                  <div className="panel wide">
                    <div className="panel-title">
                      <div>
                        <h2>Semester planning data</h2>
                        <p>
                          Course catalog information is read-only reference data.
                        </p>
                      </div>
                      <button
                        className="primary"
                        onClick={() => generateDraft()}
                        disabled={loading || selectedOfferingIds.length === 0}
                        aria-busy={loading}
                      >
                        {loading && <span className="inline-spinner" aria-hidden="true" />}
                        {loading ? 'Generating schedule…' : `✦ Generate selected draft (${selectedOfferingIds.length})`}
                      </button>
                    </div>
                    <div className="toolbar">
                      <input
                        aria-label="Search course offerings by code or title"
                        placeholder="Search by course code or title"
                        value={search}
                        onChange={(e) => { setSearch(e.target.value); setOfferingPage(1) }}
                      />
                      <div className="offering-selection-summary">
                        <span><strong>{selectedOfferingIds.length}</strong> selected · {offerings.length} matching</span>
                        <div className="offering-selection-actions">
                          <button type="button" onClick={selectAllOfferings} disabled={!allOfferingIds.length || allOfferingsSelected}>Select all</button>
                          <button type="button" onClick={() => setSelectedOfferingIds([])} disabled={!selectedOfferingIds.length}>Clear selection</button>
                        </div>
                      </div>
                    </div>
                    <table>
                      <thead>
                        <tr>
                          <th scope="col" className="offering-select-column">Select</th>
                          <th scope="col">{offeringSortHeader('courseCode', 'Course code')}</th>
                          <th scope="col">{offeringSortHeader('courseTitle', 'Course title')}</th>
                          <th scope="col">{offeringSortHeader('credits', 'Credits')}</th>
                          <th scope="col">{offeringSortHeader('predictedEnrollment', 'Predicted enrollment')}</th>
                          <th scope="col">{offeringSortHeader('programLevel', 'Program level')}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {workspaceLoading ? (
                          <tr><td colSpan="6" className="empty" role="status" aria-live="polite">Loading course offerings…</td></tr>
                        ) : pagedOfferings.length ? (
                          pagedOfferings.map((item) => (
                            <tr key={item.id || item._id} className={`offering-row${selectedOfferingIds.includes(String(item.id || item._id)) ? ' offering-selected' : ''}`} onDoubleClick={(event) => {
                              if (event.target.closest('button, input, select, textarea, a, [role="button"]')) return
                              setCourseDetails(item)
                            }}>
                              <td className="offering-select-column">
                                <input
                                  type="checkbox"
                                  aria-label={`Select ${item.courseCode} — ${item.courseTitle}`}
                                  checked={selectedOfferingIds.includes(String(item.id || item._id))}
                                  onChange={() => toggleOffering(item.id || item._id)}
                                  disabled={!item.id && !item._id}
                                />
                              </td>
                              <td>
                                <b>{item.courseCode}</b>
                              </td>
                              <td>{item.courseTitle}</td>
                              <td>{item.credits ?? '—'}</td>
                              <td>{item.predictedEnrollment ?? '—'}</td>
                              <td>{item.programLevel || '—'}</td>
                            </tr>
                          ))
                        ) : (
                          <tr>
                            <td colSpan="6" className="empty">
                              {offerings.length ? 'No courses on this page.' : `No course offerings found for ${semester} matching your search.`}
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                    {!workspaceLoading && <div className="offering-pagination" aria-label="Course offering pagination">
                      <p className="offering-range" aria-live="polite">Showing {offeringRangeStart}–{offeringRangeEnd} of {sortedOfferings.length} {sortedOfferings.length === 1 ? 'course' : 'courses'}</p>
                      <div className="offering-pagination-controls">
                        <label className="offering-page-size">Rows per page
                          <select aria-label="Courses per page" value={offeringPageSize} onChange={(event) => { setOfferingPageSize(Number(event.target.value)); setOfferingPage(1) }}>
                            {[5, 10, 25, 50].map((size) => <option key={size} value={size}>{size}</option>)}
                          </select>
                        </label>
                        <button type="button" onClick={() => setOfferingPage((page) => Math.max(1, page - 1))} disabled={currentOfferingPage <= 1} aria-label="Previous course page">Previous</button>
                        <div className="offering-page-numbers" aria-label="Course pages">
                          {Array.from({ length: offeringPageCount }, (_, index) => index + 1).map((page) => <button type="button" key={page} onClick={() => setOfferingPage(page)} aria-label={`Go to page ${page}`} aria-current={currentOfferingPage === page ? 'page' : undefined}>{page}</button>)}
                        </div>
                        <button type="button" onClick={() => setOfferingPage((page) => Math.min(offeringPageCount, page + 1))} disabled={currentOfferingPage >= offeringPageCount} aria-label="Next course page">Next</button>
                      </div>
                    </div>}
                  </div>
                  <div className="panel">
                    <h2>Readiness</h2>
                    <p>Inputs required for generation</p>
                    {[
                      ["Offerings", workspace.offerings.length],
                      ["Instructor availability", workspace.instructors.length],
                      ["Rooms", workspace.rooms.length],
                      ["Required constraints", workspace.constraints.length],
                    ].map(([label, count]) => (
                      <div className="readiness" key={label}>
                        <span>{label}</span>
                        <b className={count ? "green" : ""}>
                          {count ? "Ready" : "Missing"}
                        </b>
                      </div>
                    ))}
                    <div className="tip">
                      <b>Planning tip</b>
                      <p>Complete required inputs before generating a draft.</p>
                    </div>
                  </div>
                </section>
              )}
              {planningTab === "instructors" && (
                <section className="panel instructor-panel">
                  <div className="instructor-header">
                    <div>
                      <span className="eyebrow">TEACHING RESOURCES</span>
                      <h2>Instructor availability</h2>
                      <p>Compare course qualifications and available teaching blocks.</p>
                    </div>
                    <div className="instructor-header-actions">
                      <span className="instructor-total">{filteredInstructors.length} <small>of {workspace.instructors.length} instructors</small></span>
                      <button className="add-instructor-button" type="button" onClick={() => { setInstructorBeingEdited(null); setIsAddInstructorOpen(true) }}>＋ Add instructor</button>
                    </div>
                  </div>
                  <div className="instructor-toolbar">
                    <label className="instructor-search">
                      <span aria-hidden="true">⌕</span>
                      <input aria-label="Search instructors, courses, or availability" placeholder="Search name, course, or time block" value={instructorSearch} onChange={(event) => setInstructorSearch(event.target.value)} />
                    </label>
                    <span className="instructor-star-legend"><strong aria-hidden="true">★</strong> Starred courses are the instructor’s preferred courses.</span>
                  </div>
                  {workspaceLoading ? (
                    <div className="instructor-empty" role="status" aria-live="polite"><span className="loading-spinner" aria-hidden="true" /><h3>Loading instructor availability…</h3></div>
                  ) : filteredInstructors.length ? (
                    <div className="instructor-grid">
                      {filteredInstructors.map((item) => {
                        const instructorId = item.id || item._id
                        const settings = instructorSettingsDraft[instructorId] ?? {
                          maximumCourseLoad: item.semesterMaximumCourseLoad ?? item.maximumCourseLoad ?? 2,
                          preferredCourses: (item.semesterPreferredCourses ?? item.preferredCourses ?? []).join(', '),
                          preferredDays: item.semesterPreferredDays ?? [],
                          preferredTimeBlocks: item.semesterPreferredTimeBlocks ?? [],
                        }
                        const availableBlocks = instructorAvailabilityDraft[instructorId] || []
                        const initials = (item.name || 'Instructor').split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join('').toUpperCase()
                        return (
                          <article className="instructor-card" key={item.id || item.name}>
                            <div className="instructor-card-head">
                              <span className="instructor-avatar" aria-hidden="true">{initials}</span>
                              <div className="instructor-identity"><h3>{item.name || 'Unnamed instructor'}</h3><span>{item.email || 'Email not provided'}</span></div>
                              <button className="instructor-edit-button" type="button" onClick={() => { setIsAddInstructorOpen(false); setInstructorBeingEdited(item) }} aria-label={`Edit ${item.name || 'instructor'}`}>Edit</button>
                            </div>
                            <InstructorAvailabilityEditor
                              instructor={item}
                              settings={settings}
                              availableBlocks={availableBlocks}
                              weekdays={days}
                              scheduleBlocks={enabledInstructorBlocks}
                              semester={semester}
                              isSaving={savingInstructorAvailabilityId === instructorId}
                              isDisabled={workspaceLoading}
                              onUpdateSetting={(key, value) => updateInstructorSettings(instructorId, key, value)}
                              onToggleAvailability={(selection) => toggleInstructorAvailability(instructorId, selection)}
                              onTogglePreferredTime={(day, timeBlock) => toggleInstructorPreferredTime(instructorId, day, timeBlock)}
                              onTogglePreferredCourse={(course) => toggleInstructorPreferredCourse(instructorId, course)}
                              onSave={() => saveInstructorAvailability(item)}
                            />
                          </article>
                        )
                      })}
                    </div>
                  ) : (
                    <div className="instructor-empty"><span className="empty-state-icon" aria-hidden="true">⌕</span><h3>{workspace.instructors.length ? 'No instructors match your search.' : 'No instructor availability found.'}</h3><p>{workspace.instructors.length ? 'Try a different name, course code, or time block.' : 'Instructor resources will appear here when they are available.'}</p></div>
                  )}
                </section>
              )}
              {planningTab === 'instructors' && (isAddInstructorOpen || instructorBeingEdited) && (
                <InstructorFormDialog
                  courses={[...new Set([
                    ...workspace.offerings.map((item) => String(item.courseCode || '').trim()),
                    ...(instructorBeingEdited?.qualifiedCourses || []).map((course) => String(course || '').trim()),
                  ].filter(Boolean))].sort((left, right) => left.localeCompare(right))}
                  instructor={instructorBeingEdited || undefined}
                  isSaving={isAddingInstructor}
                  onClose={() => { setIsAddInstructorOpen(false); setInstructorBeingEdited(null) }}
                  onSubmit={instructorBeingEdited ? updateInstructor : createInstructor}
                />
              )}
              {planningTab === "rooms" && (
                <section className="panel room-panel">
                  <div className="room-header">
                    <div>
                      <span className="eyebrow">SPACE RESOURCES</span>
                      <h2>Rooms</h2>
                      <p>Review room capacity, type, equipment, and availability before assigning courses.</p>
                    </div>
                    <span className="room-total">{filteredRooms.length} <small>of {workspace.rooms.length} spaces</small></span>
                  </div>
                  <div className="room-toolbar">
                    <label className="room-search">
                      <span aria-hidden="true">⌕</span>
                      <input aria-label="Search rooms by number, building, type, or equipment" placeholder="Search room, building, type, or equipment" value={roomSearch} onChange={(event) => setRoomSearch(event.target.value)} />
                    </label>
                    <span>Capacity and facilities are shown for each space.</span>
                  </div>
                  {workspaceLoading ? (
                    <div className="room-empty" role="status" aria-live="polite"><span className="loading-spinner" aria-hidden="true" /><h3>Loading rooms…</h3></div>
                  ) : filteredRooms.length ? (
                    <div className="room-grid">
                      {filteredRooms.map((item) => {
                        const equipment = Array.isArray(item.equipment) ? item.equipment : (item.equipment ? [item.equipment] : [])
                        const availableBlocks = Array.isArray(item.availableBlocks) ? item.availableBlocks : (item.availableBlocks ? [item.availableBlocks] : [])
                        return (
                          <article className="room-card" key={item.id || `${item.building}-${item.roomNumber}`}>
                            <div className="room-card-head">
                              <span className="room-icon" aria-hidden="true">▦</span>
                              <div className="room-identity"><span>{item.building || 'Building not specified'}</span><h3>{item.roomNumber || 'Unnamed room'}</h3></div>
                              <span className="room-type-badge">{item.roomType || 'Room'}</span>
                            </div>
                            <div className="room-capacity"><strong>{item.capacity ?? '—'}</strong><span>seats</span><small>Maximum capacity</small></div>
                            <div className="room-card-section">
                              <span className="room-section-label">EQUIPMENT & FACILITIES</span>
                              {equipment.length ? <div className="room-tags">{equipment.map((feature, index) => <span className="room-tag" key={`${feature}-${index}`}>{feature}</span>)}</div> : <p className="room-missing">No equipment listed</p>}
                            </div>
                            {(availableBlocks.length > 0 || item.availableBlocks !== undefined) && (
                              <div className="room-card-section room-availability">
                                <span className="room-section-label">AVAILABLE BLOCKS <small>{availableBlocks.length}</small></span>
                                {availableBlocks.length ? <div className="room-tags">{availableBlocks.map((block, index) => <span className="room-time-tag" key={`${block}-${index}`}>{block}</span>)}</div> : <p className="room-missing">Unavailable for this semester</p>}
                              </div>
                            )}
                            <details className="room-availability-editor">
                              <summary>Set {semester} availability</summary>
                              <div className="room-availability-options">
                                {['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'].map((day) => <fieldset key={day}>
                                  <legend>{day}</legend>
                                  {(workspace.scheduleBlocks || []).filter((block) => block.category !== 'Asynchronous').map((block) => {
                                    const selection = `${day} ${block.timeBlock}`
                                    const roomId = item.id || item._id
                                    const allowed = isUniversityBlockAvailable(block, day)
                                    return <label key={selection} className={!allowed ? 'university-block-unavailable' : ''}><input type="checkbox" checked={(roomAvailabilityDraft[roomId] || []).includes(selection)} disabled={!allowed} onChange={() => toggleRoomAvailability(roomId, selection)} />{block.label}{!allowed && <small>{block.reservedDays?.includes(day) ? (block.reservationLabel || 'Reserved') : 'Unavailable'}</small>}</label>
                                  })}
                                </fieldset>)}
                              </div>
                              <button type="button" onClick={() => saveRoomAvailability(item)} disabled={workspaceLoading || savingRoomAvailabilityId === (item.id || item._id)}>{savingRoomAvailabilityId === (item.id || item._id) ? 'Saving…' : `Save ${semester} availability`}</button>
                            </details>
                          </article>
                        )
                      })}
                    </div>
                  ) : (
                    <div className="room-empty"><span className="empty-state-icon" aria-hidden="true">⌕</span><h3>{workspace.rooms.length ? 'No rooms match your search.' : 'No rooms found.'}</h3><p>{workspace.rooms.length ? 'Try a different room number, building, type, or equipment.' : 'Room resources will appear here when they are available.'}</p></div>
                  )}
                </section>
              )}
              {planningTab === "timeblocks" && (
                <section className="panel schedule-block-panel">
                  <div className="panel-title">
                    <div>
                      <span className="eyebrow">SEMESTER CONFIGURATION · {semester.toUpperCase()}</span>
                      <h2>University scheduling blocks</h2>
                      <p>Enable approved blocks for lectures. Block times are fixed by the university.</p>
                    </div>
                    <button className="primary" type="button" onClick={saveScheduleBlocks} disabled={workspaceLoading || savingScheduleBlocks || !scheduleBlockDraft.length}>
                      {savingScheduleBlocks && <span className="inline-spinner" aria-hidden="true" />}
                      {savingScheduleBlocks ? 'Saving blocks…' : 'Save block settings'}
                    </button>
                  </div>
                  {workspaceLoading ? (
                    <div className="constraint-empty" role="status"><span className="loading-spinner" aria-hidden="true" /><h3>Loading semester blocks…</h3></div>
                  ) : (
                    <div className="schedule-block-list">
                      {scheduleBlockDraft.map((block) => (
                        <article className={`schedule-block-row${block.enabled ? '' : ' is-disabled'}`} key={block.timeBlock}>
                          <div className="schedule-block-main">
                            <label className="schedule-block-enable"><input type="checkbox" checked={Boolean(block.enabled)} disabled={!block.availableDays?.length && block.category !== 'Asynchronous'} onChange={(event) => updateScheduleBlock(block.timeBlock, (current) => ({ ...current, enabled: event.target.checked }))} /><span>{block.label}</span></label>
                            <span className={`schedule-block-category ${String(block.category).toLowerCase()}`}>{block.category === 'Normal' ? 'Daytime' : block.category}</span>
                            <small className="schedule-block-days">{block.availableDays?.length ? `University days: ${block.availableDays.join(', ')}` : block.category === 'Asynchronous' ? 'Flexible format' : 'Not available under university schedule'}{block.reservedDays?.length ? ` · ${block.reservationLabel || 'Reserved'} on ${block.reservedDays.join(' and ')}` : ''}</small>
                          </div>
                          <fieldset disabled={!block.enabled}>
                            <legend>Available for</legend>
                            {['Lecture'].map((courseType) => (
                              <label key={courseType}><input type="checkbox" disabled={block.enabled && block.courseTypes?.length === 1 && block.courseTypes.includes(courseType)} checked={block.courseTypes?.includes(courseType) || false} onChange={(event) => updateScheduleBlock(block.timeBlock, (current) => ({ ...current, courseTypes: event.target.checked ? [...new Set([...(current.courseTypes || []), courseType])] : (current.courseTypes || []).filter((item) => item !== courseType) }))} />{courseType}</label>
                            ))}
                          </fieldset>
                        </article>
                      ))}
                    </div>
                  )}
                  <p className="schedule-block-note">These settings apply to {semester}. Choose blocks that match instructor and room availability for this semester.</p>
                </section>
              )}
              {planningTab === "constraints" && (
                <section className="panel constraint-panel">
                  <div className="constraint-header">
                    <div>
                      <span className="eyebrow">SCHEDULER RULES</span>
                      <h2>Scheduling constraints</h2>
                      <p>Review the rules that guide schedule generation and validation.</p>
                    </div>
                    <span className="constraint-total">{filteredConstraints.length} <small>of {workspace.constraints.length} rules</small></span>
                  </div>
                  <div className="constraint-toolbar">
                    <label className="constraint-search">
                      <span aria-hidden="true">⌕</span>
                      <input aria-label="Search constraints by name, type, priority, or description" placeholder="Search rules or descriptions" value={constraintSearch} onChange={(event) => setConstraintSearch(event.target.value)} />
                    </label>
                    <span>Choose which rules are enabled for planning.</span>
                  </div>
                  {workspaceLoading ? (
                    <div className="constraint-empty" role="status" aria-live="polite"><span className="loading-spinner" aria-hidden="true" /><h3>Loading scheduling constraints…</h3></div>
                  ) : filteredConstraints.length ? (
                    <div className="constraint-list">
                      {filteredConstraints.map((item) => {
                        const enabled = item.enabled === true || item.enabled === 'true' || item.enabled === 1
                        const priorityLabel = item.priority || 'Standard'
                        return (
                          <article className={`constraint-card${enabled ? '' : ' constraint-disabled'}`} key={item.id || item.name}>
                            <div className="constraint-status-icon" aria-hidden="true">{enabled ? '✓' : '–'}</div>
                            <div className="constraint-body">
                              <div className="constraint-title-row">
                                <div><h3>{item.name || 'Unnamed rule'} <span className="constraint-tooltip" tabIndex="0" role="img" aria-label={`Help: ${item.name || 'scheduling rule'}. ${item.description || 'No description provided.'}`} data-tooltip={item.description || 'No description provided.'}>?</span></h3><span className="constraint-type">{item.type || 'General rule'}</span></div>
                                <button
                                  className={`constraint-toggle${enabled ? ' is-on' : ''}`}
                                  type="button"
                                  role="switch"
                                  aria-checked={enabled}
                                  aria-label={`${enabled ? 'Disable' : 'Enable'} ${item.name || 'scheduling rule'}`}
                                  onClick={() => toggleConstraint(item)}
                                  disabled={workspaceLoading}
                                >
                                  <span aria-hidden="true" />
                                  {enabled ? 'Enabled' : 'Disabled'}
                                </button>
                              </div>
                              <p>{item.description || 'No description provided for this scheduling rule.'}</p>
                              <div className="constraint-footer"><span className={`priority-badge priority-${String(priorityLabel).toLowerCase()}`}><b aria-hidden="true">◆</b> {priorityLabel} priority</span><span>{enabled ? 'Enabled for planning' : 'Disabled for planning'}</span></div>
                            </div>
                          </article>
                        )
                      })}
                    </div>
                  ) : (
                    <div className="constraint-empty"><span className="empty-state-icon" aria-hidden="true">⌕</span><h3>{workspace.constraints.length ? 'No rules match your search.' : 'No scheduling constraints found.'}</h3><p>{workspace.constraints.length ? 'Try a different rule name, type, or keyword.' : 'Scheduling rules will appear here when they are available.'}</p></div>
                  )}
                </section>
              )}
              {planningTab === "import" && (
                <section className="panel schedule-import-panel">
                  <div className="panel-title">
                    <div>
                      <span className="eyebrow">DATA INTAKE · {semester.toUpperCase()}</span>
                      <h2>Import scheduling data</h2>
                      <p>Upload a workbook or matching CSV files. Review the mapped rows and validation issues before saving anything.</p>
                    </div>
                  </div>
                  <div className="import-upload-row">
                    <label className="import-file-picker">CSV files or Excel workbook (.xlsx)
                      <input type="file" accept=".csv,.xlsx" multiple onChange={(event) => { setImportFiles(Array.from(event.target.files || [])); setImportPreview(null); setImportSummary(null) }} />
                    </label>
                    <span>{importFiles.length ? importFiles.map((file) => file.name).join(', ') : 'No files selected'}</span>
                    <button className="primary" type="button" onClick={previewScheduleImport} disabled={importLoading || !importFiles.length} aria-busy={importLoading}>
                      {importLoading && <span className="inline-spinner" aria-hidden="true" />}
                      {importLoading ? 'Reading and validating…' : 'Preview import'}
                    </button>
                  </div>
                  <details className="import-format-guide">
                    <summary>Sample format and column guide</summary>
                    <p>Download Excel workbook with sheets named <b>CourseOfferings</b>, <b>Instructors</b>, <b>InstructorAvailability</b>, <b>Rooms</b>, and <b>Constraints</b>. The selected semester ({semester}) is applied to courses and availability. RoomAvailability remains an optional extra sheet. Manage university scheduling blocks in Schedule Settings.</p>
                    <div className="import-template-buttons">
                      <a className="sample-workbook-download" href="/ScheduleSpark_dummy_availability_corrected.xlsx" download>Download Excel sample</a>
                    </div>
                    <div className="import-format-notes">
                    <p><b>CourseOfferings:</b> Semester, CourseCode, CourseTitle, Credits, HistoricalEnrollment, PredictedEnrollment, NumberOfSections, RequiredEquipment, CrossListedWith, CoLocationGroup</p>
                      <p><b>Instructors:</b> InstructorEmail, InstructorName, AcademicRank, QualifiedCourses, PreferredCourses, PreferredTimeBlocks, MaximumCourseLoad, PrefersBackToBack. Email is required and normalized to lowercase.</p>
                      <p><b>InstructorAvailability:</b> InstructorEmail or InstructorName, Day, TimeBlock. Either identifier works; if both are present, email is matched first. Semester is optional and, when supplied, must match the selected semester.</p>
                      <p><b>Rooms:</b> RoomNumber, Building, Capacity, RoomType, Equipment</p>
                      <p><b>Availability sheets:</b> InstructorEmail or InstructorName for instructor availability; RoomNumber for room availability; Day and TimeBlock are required. Use an approved time block value such as <code>15:00-16:20</code> and match it to its university-approved days. Asynchronous instructor availability uses <code>Asynchronous</code> and <code>ASYNC</code>.</p>
                      <p><b>Constraints:</b> ConstraintName, Description, Type, Priority, Enabled, Source.</p>
                      <small>Separate qualified courses, preferred courses, or equipment items with semicolons. PrefersBackToBack accepts true/false, yes/no, or 1/0. Unrecognized optional InstructorName or RoomNumber references appear as warnings.</small>
                    </div>
                  </details>
                  {importPreview && (
                    <div className="import-review" aria-live="polite">
                      <div className="import-review-heading"><div><h3>Import preview</h3><p>{importPreview.canConfirm ? 'Valid records are ready to import. Rows with errors are excluded.' : 'Fix the required headers or file issues before confirming this import.'}</p></div><span>{importPreview.errors?.length || 0} error(s) · {importPreview.warnings?.length || 0} warning(s)</span></div>
                      <div className="import-count-grid">
                        <div><strong>{importPreview.batch?.courses?.length || 0}</strong><span>Courses</span></div>
                        <div><strong>{importPreview.batch?.instructors?.length || 0}</strong><span>Instructors</span></div>
                        <div><strong>{importPreview.batch?.rooms?.length || 0}</strong><span>Rooms</span></div>
                        <div><strong>{importPreview.batch?.instructorAvailability?.length || 0}</strong><span>Instructor availability records</span></div>
                        <div><strong>{importPreview.batch?.constraints?.length || 0}</strong><span>Constraints</span></div>
                      </div>
                      {(importPreview.errors?.length > 0 || importPreview.warnings?.length > 0) && (
                        <div className="import-issues">
                          {[...(importPreview.errors || []), ...(importPreview.warnings || [])].slice(0, 30).map((issue, index) => <p className={issue.severity === 'Error' ? 'is-error' : 'is-warning'} key={`${issue.source}-${issue.row}-${index}`}><b>{issue.severity}</b> · {issue.source}{issue.row ? `, row ${issue.row}` : ''}{issue.field ? ` · ${issue.field}` : ''}: {issue.message}</p>)}
                          {(importPreview.errors.length + importPreview.warnings.length > 30) && <small>Showing the first 30 issues.</small>}
                        </div>
                      )}
                      <div className="import-preview-tables">
                        {[
                          ['Courses', importPreview.batch?.courses || [], (row) => `${row.id && workspace.offerings?.some((item) => item.courseCode?.toLowerCase() === row.courseCode?.toLowerCase()) ? 'Update' : 'Add'} · Valid · ${row.courseCode} — ${row.courseTitle} · ${row.predictedEnrollment} enrollment`],
                          ['Instructors', importPreview.batch?.instructors || [], (row) => `${row.id && workspace.instructors?.some((item) => item.email?.trim().toLowerCase() === row.email?.trim().toLowerCase()) ? 'Update' : 'Add'} · Valid · ${row.email} · ${row.name} · ${row.qualifiedCourses?.length || 0} qualified course(s)`],
                          ['Rooms', importPreview.batch?.rooms || [], (row) => `${row.id && workspace.rooms?.some((item) => item.roomNumber?.toLowerCase() === row.roomNumber?.toLowerCase()) ? 'Update' : 'Add'} · Valid · ${row.roomNumber} · ${row.capacity} seats · ${row.roomType}`],
                          ['Constraints', importPreview.batch?.constraints || [], (row) => `${workspace.constraints?.some((item) => item.name?.toLowerCase() === row.name?.toLowerCase()) ? 'Update' : 'Add'} · Valid · ${row.name} · ${row.type} · Priority ${row.priority}`],
                        ].map(([title, rows, describe]) => (
                          <section key={title}><h4>{title} preview <small>({rows.length})</small></h4>{rows.length ? rows.slice(0, 5).map((row, index) => <p key={row.id || `${title}-${index}`}>{describe(row)}</p>) : <p>No valid {title.toLowerCase()} rows.</p>}{rows.length > 5 && <small>And {rows.length - 5} more…</small>}</section>
                        ))}
                      </div>
                      <div className="import-confirm-row"><p>Confirming saves valid records to the workspace. Invalid rows stay out of MongoDB.</p><button className="primary" type="button" onClick={confirmScheduleImport} disabled={!importPreview.canConfirm || importConfirming}>{importConfirming ? 'Importing…' : 'Confirm and import valid records'}</button></div>
                    </div>
                  )}
                  {importSummary && (
                    <div className="import-summary" role="status">
                      <h3>Import complete</h3>
                      <div className="import-count-grid">
                        <div><strong>{importSummary.coursesImported}</strong><span>Courses imported</span></div>
                        <div><strong>{importSummary.instructorsImported}</strong><span>Instructors imported</span></div>
                        <div><strong>{importSummary.roomsImported}</strong><span>Rooms imported</span></div>
                        <div><strong>{importSummary.availabilityRecordsSaved}</strong><span>Availability records saved</span></div>
                        <div><strong>{importSummary.constraintsImported || 0}</strong><span>Constraints imported</span></div>
                      </div>
                      {(importSummary.errors?.length > 0 || importSummary.warnings?.length > 0) && <div className="import-issues">{[...(importSummary.errors || []), ...(importSummary.warnings || [])].map((issue, index) => <p className={issue.severity === 'Error' ? 'is-error' : 'is-warning'} key={`${issue.source}-${index}`}><b>{issue.severity}</b> · {issue.source}: {issue.message}</p>)}</div>}
                    </div>
                  )}
                </section>
              )}
            </>
          )}
          {view === "schedule" && (
            <section className="panel schedule-panel">
              <div className="panel-title">
                <div>
                  <span className="eyebrow">SCHEDULE BUILDER · {semester.toUpperCase()}</span>
                  <label className="draft-name-field">Draft name
                    <input
                      value={draft?.name || ''}
                      onChange={(event) => {
                        setDraft((current) => current ? { ...current, name: event.target.value } : current)
                        setSavedDraftId(null)
                      }}
                      aria-label="Draft name"
                      maxLength={120}
                    />
                  </label>
                  <p className={`draft-save-state${savedDraftId ? ' is-saved' : ''}`} role="status">
                    {savedDraftId ? 'All changes saved.' : 'Unsaved changes — save this draft to keep your latest version.'}
                  </p>
                  <p>Review the weekly layout. Select any course card to edit its assignment.</p>
                </div>
                <div className="schedule-actions">
                  <button onClick={validateDraft} disabled={!draft || loading || validationLoading} aria-busy={validationLoading}>{validationLoading && <span className="inline-spinner" aria-hidden="true" />}{validationLoading ? 'Validating…' : 'Validate'}</button>
                  <button onClick={saveDraft} disabled={!draft || loading}>Save draft</button>
                  <details className="schedule-export-menu">
                    <summary aria-label="Export or print schedule">Export <svg className="export-chevron" viewBox="0 0 16 16" aria-hidden="true"><path d="m4 6 4 4 4-4" /></svg></summary>
                    <div className="schedule-export-options">
                      <button type="button" onClick={(event) => { event.currentTarget.closest('details').open = false; exportCsv() }} disabled={!draft || loading}><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4 2.75h8l4 4v10.5H4zM12 2.75v4h4M7 10h6M7 13h6" /></svg>Download CSV</button>
                      <button type="button" onClick={() => openPrintView(true)} disabled={!draft || loading}><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M5 2.75h7l3 3v11.5H5zM12 2.75v3h3M7.5 10h5M7.5 13h5" /><path d="M8 16v1.5h4V16" /></svg>Save as PDF</button>
                      <button type="button" onClick={() => openPrintView()} disabled={!draft || loading}><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M5 7V3h10v4M5 14H3.5V8.5h13V14H15M5 12h10v5H5zM14 10.5h.01" /></svg>Open print view</button>
                    </div>
                  </details>
                  <button className="primary" onClick={() => generateDraft()} disabled={loading} aria-busy={loading}>{loading && <span className="inline-spinner" aria-hidden="true" />}{loading ? 'Generating…' : '✦ Regenerate'}</button>
                </div>
              </div>
              {draft ? (
                <>
                <div className="schedule-summary">
                  <span><strong>{scheduledCount}</strong> assignments</span>
                  <span><strong>{assignedCount}</strong> fully assigned</span>
                  <span className={`validation-pill ${validationStatus}`} role="status" aria-live="polite">{validationLoading ? <><span className="inline-spinner" aria-hidden="true" />Validating…</> : validationStatus === 'valid' ? '✓ Validated' : validationStatus === 'issues' ? '⚠ Needs review' : '○ Not validated'}</span>
                  <small>Select a card to edit instructor, room, meeting pattern, or time.</small>
                </div>
                <details className="schedule-utilization collapsible-schedule-section">
                  <summary className="utilization-header">
                    <div><span className="eyebrow">SCHEDULE OVERVIEW</span><h2 id="schedule-utilization-title">Schedule utilization</h2><p>{hasScheduleFilters ? 'Summary for the courses matching the current filters.' : 'Review course placement and room utilization.'}</p></div>
                    <span className="utilization-course-count">{filteredScheduleSections.length} course(s)</span>
                  </summary>
                  <div className="schedule-utilization-content">
                  <div className="utilization-metrics">
                    <article className="utilization-metric"><span>Room utilization</span><strong>{scheduleUtilization.roomUtilization == null ? '—' : `${scheduleUtilization.roomUtilization}%`}</strong><small>{scheduleUtilization.occupiedRoomSlots} of {scheduleUtilization.availableRoomSlots} available room blocks used</small></article>
                    <article className={`utilization-metric${scheduleUtilization.unassignedRooms ? ' has-warning' : ''}`}><span>Unassigned rooms</span><strong>{scheduleUtilization.unassignedRooms}</strong><small>Courses without a room</small></article>
                    <article className={`utilization-metric${scheduleUtilization.unassignedInstructors ? ' has-warning' : ''}`}><span>Unassigned instructors</span><strong>{scheduleUtilization.unassignedInstructors}</strong><small>Courses without an instructor</small></article>
                  </div>
                  <div className="utilization-details">
                    <section className="utilization-chart" aria-labelledby="courses-by-day-title">
                      <h3 id="courses-by-day-title">Courses per day</h3>
                      <div className="day-utilization-list">
                        {scheduleUtilization.coursesPerDay.map(({ day, count }) => {
                          const maxCount = Math.max(1, ...scheduleUtilization.coursesPerDay.map((item) => item.count))
                          return <div className="day-utilization-row" key={day}><span>{day}</span><div className="utilization-track"><i style={{ width: `${count / maxCount * 100}%` }} /></div><strong>{count}</strong></div>
                        })}
                      </div>
                    </section>
                    <section className="utilization-chart" aria-labelledby="peak-period-title">
                      <h3 id="peak-period-title">Peak scheduling periods</h3>
                      {scheduleUtilization.peakPeriod ? (
                        <>
                          <p className="peak-period-summary"><strong>{formatScheduleTimeBlock(scheduleUtilization.peakPeriod.timeBlock, workspace.scheduleBlocks)}</strong><span>{scheduleUtilization.peakPeriod.count} course(s), busiest time block</span></p>
                          <div className="peak-period-list">{scheduleUtilization.periods.slice(0, 4).map((period) => <div className="peak-period-row" key={period.timeBlock}><span>{formatScheduleTimeBlock(period.timeBlock, workspace.scheduleBlocks)}</span><strong>{period.count}</strong></div>)}</div>
                        </>
                      ) : <p className="utilization-empty">No time blocks are assigned yet.</p>}
                    </section>
                  </div>
                  </div>
                </details>
                <section className="schedule-filter-panel" aria-label="Filter schedule assignments">
                  <div className="schedule-filter-heading">
                    <div><strong>Filter schedule</strong><span>Showing {filteredScheduleSections.length} of {scheduledCount} courses</span></div>
                    <button type="button" onClick={() => setScheduleFilters({ courseCode: '', instructorId: '', roomId: '', day: '', timeBlock: '', status: '' })} disabled={!hasScheduleFilters}>Clear filters</button>
                  </div>
                  <div className="schedule-filter-grid">
                    <label>Course code<input type="search" placeholder="Search course code" value={scheduleFilters.courseCode} onChange={(event) => setScheduleFilters((current) => ({ ...current, courseCode: event.target.value }))} /></label>
                    <label>Instructor<select value={scheduleFilters.instructorId} onChange={(event) => setScheduleFilters((current) => ({ ...current, instructorId: event.target.value }))}><option value="">All instructors</option><option value="__unassigned__">Unassigned</option>{scheduleInstructorOptions.map((item) => <option key={item.id} value={item.id}>{item.name || 'Unnamed instructor'}</option>)}</select></label>
                    <label>Room<select value={scheduleFilters.roomId} onChange={(event) => setScheduleFilters((current) => ({ ...current, roomId: event.target.value }))}><option value="">All rooms</option><option value="__unassigned__">Unassigned</option>{scheduleRoomOptions.map((item) => <option key={item.id} value={item.id}>{item.name || 'Unnamed room'}</option>)}</select></label>
                    <label>Day<select value={scheduleFilters.day} onChange={(event) => setScheduleFilters((current) => ({ ...current, day: event.target.value }))}><option value="">All days</option>{scheduleDays.map((day) => <option key={day} value={day}>{day}</option>)}</select></label>
                    <label>Time block<select value={scheduleFilters.timeBlock} onChange={(event) => setScheduleFilters((current) => ({ ...current, timeBlock: event.target.value }))}><option value="">All time blocks</option><option value="__unassigned__">Unassigned</option>{scheduleTimeOptions.map((time) => <option key={time} value={time}>{formatScheduleTimeBlock(time, workspace.scheduleBlocks)}</option>)}</select></label>
                    <label>Validation status<select value={scheduleFilters.status} onChange={(event) => setScheduleFilters((current) => ({ ...current, status: event.target.value }))} disabled={validationStatus === 'pending' || validationLoading}><option value="">All statuses</option><option value="valid">Valid</option><option value="conflict">Conflict</option></select></label>
                  </div>
                </section>
                {unplacedScheduleSections.length > 0 && <section className="unplaced-courses-panel" aria-label="Courses needing a schedule assignment">
                  <div className="unplaced-courses-heading"><div><strong>Courses needing placement</strong><p>These courses do not have a meeting day or time yet. Select a course to finish its assignment.</p></div><span>{unplacedScheduleSections.length}</span></div>
                  <div className="unplaced-course-chips">{unplacedScheduleSections.map((section, index) => {
                    const hasConflict = courseHasConflict(section.courseCode, conflictCourseCodes)
                    return <button type="button" className="unplaced-course-chip" key={`${section.courseCode}-${section.sectionNumber || index}`} onClick={() => startEdit(section)} aria-label={`Edit unplaced ${section.courseCode} assignment${hasConflict ? ', scheduling conflict' : ''}`}>
                      {hasConflict && <i className="course-conflict-dot" aria-hidden="true" />}<strong>{section.courseCode}</strong>{section.sectionNumber ? <span>Section {section.sectionNumber}</span> : null}<span className="unplaced-course-action">Complete assignment <b aria-hidden="true">↗</b></span>
                    </button>
                  })}</div>
                </section>}
                <div className="schedule-grid-legend" aria-label="Schedule grid legend">
                  <span><i className="legend-course-colors" aria-hidden="true"><b /><b /><b /></i>Same course color repeats on meeting days</span>
                  <span><i className="legend-empty-cell" aria-hidden="true" />Empty cell: no course assigned</span>
                  <span><i className="legend-blocked-cell" aria-hidden="true">▣</i>Unavailable by rule</span>
                  <span><i className="course-conflict-dot" aria-hidden="true" />Scheduling conflict</span>
                </div>
                {visibleScheduleDays.length > 0 ? <div className="schedule-grid-scroll">
                  <table className="schedule-grid" aria-label="Weekly course timetable">
                    <thead><tr><th scope="col">Time block</th>{visibleScheduleDays.map((day) => <th scope="col" key={day}>{day}<span className="schedule-grid-day-count">{filteredScheduleSections.filter((section) => sectionMeetingDays(section).includes(day) && scheduleGridBlockIds.has(String(section.timeBlock || '').toUpperCase())).length}</span></th>)}</tr></thead>
                    <tbody>{visibleScheduleBlocks.map((block) => {
                      const unavailableAllWeek = days.every((day) => !isUniversityBlockAvailable(block, day))
                      const hasAssignmentInBlock = (draft?.sections || []).some((section) => sectionMeetingDays(section).some((day) => sectionBlocksFor(section, day, workspace.scheduleBlocks || []).includes(block.timeBlock)))
                      const compactUnavailableRow = unavailableAllWeek && !hasAssignmentInBlock
                      return <tr className={compactUnavailableRow ? 'schedule-grid-row-unavailable' : undefined} key={block.timeBlock}>
                        <th scope="row"><strong>{block.label || formatScheduleTimeBlock(block.timeBlock, workspace.scheduleBlocks)}</strong><small>{block.category === 'Evening' ? 'Evening' : 'Daytime'}</small></th>
                        {visibleScheduleDays.map((day) => {
                          const assignedSections = filteredScheduleSections.filter((section) => section.timeBlock === block.timeBlock && sectionMeetingDays(section).includes(day))
                          const continuingSections = filteredScheduleSections.filter((section) => sectionDuration(section) === 170 && section.timeBlock !== block.timeBlock && sectionMeetingDays(section).includes(day) && sectionBlocksFor(section, day, workspace.scheduleBlocks || []).includes(block.timeBlock))
                          const isUnavailable = !isUniversityBlockAvailable(block, day)
                          const isReserved = (block.reservedDays || []).some((reservedDay) => reservedDay.toLowerCase() === day.toLowerCase())
                          return <td className={isUnavailable ? 'schedule-grid-cell-unavailable' : ''} key={`${block.timeBlock}-${day}`}>
                            {assignedSections.length ? assignedSections.map((section, index) => {
                              const offering = scheduleOfferingsByCode.get(String(section.courseCode || '').trim().toUpperCase())
                              const courseTitle = section.courseTitle || offering?.courseTitle || 'Course title unavailable'
                              const courseConflict = courseHasConflict(section.courseCode, conflictCourseCodes)
                              const meetingPattern = section.timeBlock === 'ASYNC'
                                ? 'Asynchronous'
                                : sectionMeetingDays(section).length > 1
                                  ? sectionMeetingDays(section).map((meetingDay) => DAY_ABBREVIATIONS[meetingDay] || meetingDay).join('/')
                                  : 'Once weekly'
                              const meetingTime = formatSectionMeetingTime(section, workspace.scheduleBlocks)
                              const instructorName = section.instructorName || 'Instructor unassigned'
                              const roomNumber = section.roomNumber || 'Room unassigned'
                              return <button
                                type="button"
                                className={`schedule-grid-course ${scheduleCourseColors.get(String(section.courseCode || '').trim().toUpperCase()) || ''}${courseConflict ? ' has-scheduling-conflict' : ''}${sectionDuration(section) === 170 ? ' has-next-block' : ''}`}
                                key={`${section.courseCode}-${section.sectionNumber || index}`}
                                onClick={() => startEdit(section)}
                                aria-label={`Edit ${section.courseCode}, ${courseTitle}, Lecture, ${meetingPattern}, ${day} ${meetingTime}, ${instructorName}, ${roomNumber}${courseConflict ? ', scheduling conflict' : ''}`}
                              >
                                <span className="schedule-grid-course-topline">
                                  <strong>{section.courseCode}</strong>
                                  <span className="course-badges">
                                    {courseConflict && <i className="course-conflict-dot" role="img" aria-label="Scheduling conflict" title="Scheduling conflict" />}
                                    <span className="schedule-grid-type">Lecture</span>
                                  </span>
                                </span>
                                <span className="schedule-grid-course-title">{courseTitle}</span>
                                <span className="schedule-grid-course-instructor"><i aria-hidden="true">◉</i>{instructorName}</span>
                                <span className="schedule-grid-course-tooltip" aria-hidden="true">
                                  <strong>{section.courseCode} <span>·</span> {courseTitle}</strong>
                                  <span><b>Instructor</b>{instructorName}</span>
                                  <span><b>Pattern</b>{meetingPattern}</span>
                                  <span><b>Room</b>{roomNumber}</span>
                                  <span><b>Time</b>{day} · {meetingTime}</span>
                                </span>
                              </button>
                            }) : continuingSections.length ? continuingSections.map((section, index) => {
                              const offering = scheduleOfferingsByCode.get(String(section.courseCode || '').trim().toUpperCase())
                              const courseTitle = section.courseTitle || offering?.courseTitle || 'Course title unavailable'
                              const instructorName = section.instructorName || 'Instructor unassigned'
                              const roomNumber = section.roomNumber || 'Room unassigned'
                              const courseConflict = courseHasConflict(section.courseCode, conflictCourseCodes)
                              return <button
                                type="button"
                                className={`schedule-grid-course schedule-grid-course-continuation has-previous-block ${scheduleCourseColors.get(String(section.courseCode || '').trim().toUpperCase()) || ''}${courseConflict ? ' has-scheduling-conflict' : ''}`}
                                key={`${section.courseCode}-${section.sectionNumber || index}-continues`}
                                onClick={() => startEdit(section)}
                                aria-label={`Edit ${section.courseCode}, ${courseTitle}, second block of ${formatSectionMeetingTime(section, workspace.scheduleBlocks)}, ${instructorName}, ${roomNumber}${courseConflict ? ', scheduling conflict' : ''}`}
                                title="Second block of this course meeting. Click to edit."
                              >
                                <span className="schedule-grid-course-topline">
                                  <strong>{section.courseCode}</strong>
                                  <span className="course-badges">
                                    {courseConflict && <i className="course-conflict-dot" role="img" aria-label="Scheduling conflict" title="Scheduling conflict" />}
                                    <span className="schedule-grid-type">Lecture</span>
                                  </span>
                                </span>
                                <span className="schedule-grid-course-title">{courseTitle}</span>
                                <span className="schedule-grid-course-instructor"><i aria-hidden="true">◉</i>{instructorName}</span>
                                <span className="schedule-grid-course-tooltip" aria-hidden="true">
                                  <strong>{section.courseCode} <span>·</span> {courseTitle}</strong>
                                  <span><b>Instructor</b>{instructorName}</span>
                                  <span><b>Meeting</b>Second consecutive block</span>
                                  <span><b>Room</b>{roomNumber}</span>
                                  <span><b>Time</b>{day} · {formatScheduleTimeBlock(block.timeBlock, workspace.scheduleBlocks)}</span>
                                </span>
                              </button>
                            }) : isUnavailable ? <span className="schedule-grid-blocked-label" role="img" aria-label={`${day}, ${block.label || formatScheduleTimeBlock(block.timeBlock, workspace.scheduleBlocks)}: ${isReserved ? (block.reservationLabel || 'Reserved') : 'Unavailable'}`} title={isReserved ? (block.reservationLabel || 'Reserved') : 'Unavailable by university schedule'}><i aria-hidden="true" /></span> : null}
                          </td>
                        })}
                      </tr>
                    })}</tbody>
                  </table>
                </div> : scheduleFilters.day === 'Asynchronous' ? <div className="schedule-grid-empty">Asynchronous assignments are shown below.</div> : <div className="schedule-grid-empty">Select a weekday and time block filter to view scheduled courses.</div>}
                {(scheduleFilters.day === 'Asynchronous' || (!scheduleFilters.day && filteredScheduleSections.some((section) => sectionMeetingDays(section).includes('Asynchronous')))) && <section className="async-schedule" aria-label="Asynchronous courses">
                  <div className="async-schedule-heading"><div><span className="eyebrow">FLEXIBLE FORMAT</span><h3>Asynchronous</h3><p>Courses without a weekly meeting time.</p></div><span className="day-count">{filteredScheduleSections.filter((section) => sectionMeetingDays(section).includes('Asynchronous')).length}</span></div>
                  <div className="async-course-grid">{filteredScheduleSections.filter((section) => sectionMeetingDays(section).includes('Asynchronous')).map((section, index) => <button className={`course ${scheduleCourseColors.get(String(section.courseCode || '').trim().toUpperCase()) || ''}${courseHasConflict(section.courseCode, conflictCourseCodes) ? ' has-scheduling-conflict' : ''}`} key={`${section.courseCode}-${section.sectionNumber || index}`} onClick={() => startEdit(section)} aria-label={`Edit ${section.courseCode} assignment${courseHasConflict(section.courseCode, conflictCourseCodes) ? ', scheduling conflict' : ''}`}>
                    <span className="course-topline"><b>{section.courseCode}</b><span className="course-badges">{courseHasConflict(section.courseCode, conflictCourseCodes) && <i className="course-conflict-dot" role="img" aria-label="Scheduling conflict" title="Scheduling conflict" />}<span className="course-kind">Async</span></span></span>
                    <strong className="course-time">Online / asynchronous</strong>
                    <span className="course-meta">◉ {section.instructorName || 'Instructor unassigned'}</span>
                    <span className="course-hint">Click to edit <span aria-hidden="true">↗</span></span>
                  </button>)}</div>
                </section>}
                </>
              ) : (
                <div className="empty-state">
                  <span className="empty-state-icon" aria-hidden="true">▤</span>
                  <h2>No schedule draft exists yet.</h2>
                  <p>Select your courses in Planning Workspace, then generate a draft to begin.</p>
                  <button className="primary" onClick={() => { navigateToView('planning'); setPlanningTab('offerings') }}>Select courses</button>
                </div>
              )}
            </section>
          )}
          {view === 'print' && draft && (
            <section className="print-view" aria-labelledby="print-schedule-title">
              <div className="print-view-actions">
                <button type="button" onClick={() => navigateToView('schedule')}>← Back to schedule</button>
                <button type="button" className="primary" onClick={() => window.print()}>Print / Save as PDF</button>
                <span>Choose “Save as PDF” in the print dialog to download a PDF.</span>
              </div>
              <header className="print-document-header">
                <span className="eyebrow">SCHEDULESPARK · {draft.semester || semester}</span>
                <h1 id="print-schedule-title">{draft.name || 'Schedule draft'}</h1>
                <div className="print-metadata">
                  <span><b>Semester</b>{draft.semester || semester}</span>
                  <span><b>Draft name</b>{draft.name || 'Schedule draft'}</span>
                  <span><b>Schedule status</b><strong className={`print-status ${scheduleStatusLabel === 'Valid' ? 'is-valid' : 'is-review'}`}>{scheduleStatusLabel}</strong></span>
                </div>
              </header>
              <section className="print-conflict-summary">
                <div><h2>Conflict summary</h2><span>{conflicts.length} {conflicts.length === 1 ? 'conflict' : 'conflicts'}</span></div>
                {conflicts.length ? (
                  <ul>{conflicts.map((item, index) => {
                    const conflict = typeof item === 'string' ? { message: item } : item
                    return <li key={`${getConflictComparisonKey(item)}-${index}`}><b>{conflict.category || conflict.code || 'Scheduling conflict'}</b> — {conflict.message || 'Review this assignment.'}</li>
                  })}</ul>
                ) : <p>{scheduleStatusLabel === 'Valid' ? 'No conflicts found.' : 'No conflict details are available. Validate the schedule for an updated summary.'}</p>}
              </section>
              <section className="print-course-section">
                <h2>Course schedule</h2>
                <table>
                  <thead><tr><th scope="col">Course</th><th scope="col">Instructor</th><th scope="col">Room</th><th scope="col">Day</th><th scope="col">Time</th></tr></thead>
                  <tbody>{(draft.sections || []).map((section, index) => <tr key={`${section.courseCode}-${section.sectionNumber || index + 1}`}><td>{section.courseCode || '—'}{section.sectionNumber > 1 || (draft.sections || []).filter(item => item.courseOfferingId === section.courseOfferingId).length > 1 ? ` · Section ${section.sectionNumber || index + 1}` : ''}</td><td>{section.instructorName || 'Unassigned'}</td><td>{section.roomNumber || 'Unassigned'}</td><td>{sectionMeetingDays(section).join('/') || 'Unassigned'}</td><td>{section.timeBlock ? formatSectionMeetingTime(section, workspace.scheduleBlocks) : 'Unassigned'}</td></tr>)}</tbody>
                </table>
              </section>
            </section>
          )}
          {view === "conflicts" && (
            <section className="panel">
              <div className="panel-title">
                <div>
                  <h2>Conflict review</h2>
                  <p>Required constraint violations from the selected draft.</p>
                </div>
                <button onClick={validateDraft} disabled={!draft || validationLoading} aria-busy={validationLoading}>
                  {validationLoading && <span className="inline-spinner" aria-hidden="true" />}
                  {validationLoading ? 'Validating…' : 'Run validation'}
                </button>
              </div>
              {conflicts.length ? (
                conflicts.map((item, i) => {
                  const conflict = typeof item === 'string' ? { message: item } : item
                  const rawAffectedCodes = conflict.affectedCourseCodes?.length
                    ? conflict.affectedCourseCodes
                    : (conflict.courseCodes?.length ? conflict.courseCodes : [conflict.courseCode, conflict.conflictingCourseCode, conflict.relatedCourseCode].filter(Boolean))
                  const affectedCodes = (Array.isArray(rawAffectedCodes) ? rawAffectedCodes : [rawAffectedCodes])
                    .flatMap((value) => typeof value === 'string' ? value.split(',') : [value])
                    .map((value) => String(value || '').trim())
                    .filter(Boolean)
                  const affectedCodeSet = new Set(affectedCodes.map((code) => code.toLowerCase()))
                  const affectedSections = (draft?.sections || []).filter((section) => affectedCodeSet.has((section.courseCode || '').toLowerCase()))
                  const quickFixesByCourse = new Map(affectedSections.map((section) => [section.courseCode, getConflictQuickFixes(conflict, section)]))
                  return (
                    <article className="conflict detailed-conflict conflict-card" key={i} role="alert">
                      <b className="conflict-icon" aria-hidden="true">!</b>
                      <div className="conflict-content">
                        <div className="conflict-heading">
                          <div>
                            <span className="conflict-kicker">SCHEDULING CONFLICT</span>
                            <strong>{conflict.category || conflict.type || "Scheduling conflict"}</strong>
                          </div>
                          <span className={`conflict-severity ${String(conflict.severity || 'Required').toLowerCase()}`}>{conflict.severity || 'Required'}</span>
                        </div>
                        <div className="conflict-course-list">
                          <span className="conflict-section-label">AFFECTED COURSE{affectedCodes.length === 1 ? '' : 'S'}</span>
                          <div>{affectedCodes.length ? affectedCodes.map((code) => <span className="affected-course-chip" key={code}>{code}</span>) : <span className="affected-course-chip">Multiple courses</span>}</div>
                        </div>
                        <p className="conflict-message">{conflict.message || 'This assignment conflicts with another schedule requirement.'}</p>
                        <details className="conflict-help">
                          <summary>What does this conflict mean?</summary>
                          <p>{getConflictExplanation(conflict)}</p>
                        </details>
                        {affectedSections.length > 0 ? (
                          <div className="conflict-assignments">
                            {affectedSections.map((section, sectionIndex) => (
                              <div className="conflict-assignment" key={`${section.courseCode}-${sectionIndex}`}>
                                <div className="assignment-details">
                                  <strong>{section.courseCode} <small>Current assignment</small></strong>
                                  <span><b>Day / time</b>{sectionMeetingDays(section).join(' / ') || 'Unassigned'} · {formatSectionMeetingTime(section, workspace.scheduleBlocks)}</span>
                                  <span><b>Room</b>{section.roomNumber || 'Unassigned'}</span>
                                  <span><b>Instructor</b>{section.instructorName || 'Unassigned'}</span>
                                </div>
                                <button className="conflict-edit-button" onClick={() => startEdit(section)} aria-label={`Edit assignment for ${section.courseCode}`}>Edit assignment <span aria-hidden="true">↗</span></button>
                                {quickFixesByCourse.get(section.courseCode)?.length > 0 && (
                                  <div className="conflict-quick-fixes" aria-label={`Quick fixes for ${section.courseCode}`}>
                                    <span>Recommended quick fixes</span>
                                    {quickFixesByCourse.get(section.courseCode).map((fix) => (
                                      <button key={fix.label} type="button" onClick={() => startEdit(section, fix.assignment)}>{fix.label}</button>
                                    ))}
                                  </div>
                                )}
                              </div>
                            ))}
                          </div>
                        ) : (
                          <p className="conflict-assignment-unavailable">Current assignment details are unavailable. Open the schedule to choose a course card to edit.</p>
                        )}
                        <div className="conflict-suggestion"><span aria-hidden="true">↳</span><div><b>Suggested action</b><p>{conflict.suggestedAction || 'Review the affected course assignments and choose a different room, time, or instructor.'}</p></div></div>
                      </div>
                    </article>
                  )
                })
              ) : validationStatus === 'valid' ? (
                <div className="empty-state success-state" role="status">
                  <span className="empty-state-icon" aria-hidden="true">✓</span>
                  <h2>No conflicts found. Your schedule is ready for review.</h2>
                  <p>All required scheduling rules passed validation.</p>
                </div>
              ) : (
                <div className="empty-state">
                  <span className="empty-state-icon" aria-hidden="true">i</span>
                  <h2>{draft ? 'No conflicts to display yet.' : 'No schedule to review yet.'}</h2>
                  <p>{draft ? 'Run validation to check this schedule for conflicts.' : 'Generate a draft to check its assignments.'}</p>
                </div>
              )}
            </section>
          )}
          {view === "saved" && (
            <section className="panel saved-panel">
              <div className="saved-header">
                <div>
                  <span className="eyebrow">SCHEDULE HISTORY</span>
                  <h2 id="saved-drafts-title" tabIndex={-1}>Saved schedule drafts</h2>
                  <p>Reopen a saved version to review assignments and continue planning.</p>
                </div>
                <div className="saved-header-actions">
                  <span className="saved-count">{filteredSavedDrafts.length} <small>of {semesterSavedDrafts.length} {semester} drafts</small></span>
                  <button onClick={() => loadDrafts(true)} disabled={draftsLoading}>{draftsLoading ? 'Refreshing…' : '↻ Refresh'}</button>
                </div>
              </div>
              {draftsLoading ? (
                <div className="empty-state" role="status" aria-live="polite"><span className="loading-spinner" aria-hidden="true" /> <h2>Loading saved drafts…</h2></div>
              ) : semesterSavedDrafts.length ? (
                <>
                  <label className="saved-search"><span aria-hidden="true">⌕</span><input aria-label="Search saved drafts" placeholder="Search by draft name, semester, or status" value={savedDraftSearch} onChange={(event) => setSavedDraftSearch(event.target.value)} /></label>
                  <details className="draft-comparison-disclosure">
                    <summary>
                      <span>Compare saved drafts</span>
                      <small>Review assignment changes and conflicts between two versions</small>
                    </summary>
                    <section className="draft-comparison-panel" aria-labelledby="draft-comparison-title">
                    <div className="draft-comparison-heading">
                      <div>
                        <span className="eyebrow">VERSION REVIEW</span>
                        <h2 id="draft-comparison-title">Compare drafts</h2>
                        <p>Review assignment changes and conflicts using the current enabled rules.</p>
                      </div>
                    </div>
                    <div className="draft-comparison-controls">
                      <label>Draft A
                        <select value={compareDraftAId} onChange={(event) => { setCompareDraftAId(event.target.value); setDraftComparison(null) }}>
                          <option value="">Select a saved draft</option>
                          {semesterSavedDrafts.map((item) => <option key={item.id || item._id} value={item.id || item._id}>{item.name || 'Untitled draft'}</option>)}
                        </select>
                      </label>
                      <span className="comparison-versus" aria-hidden="true">vs</span>
                      <label>Draft B
                        <select value={compareDraftBId} onChange={(event) => { setCompareDraftBId(event.target.value); setDraftComparison(null) }}>
                          <option value="">Select a saved draft</option>
                          {semesterSavedDrafts.map((item) => <option key={item.id || item._id} value={item.id || item._id}>{item.name || 'Untitled draft'}</option>)}
                        </select>
                      </label>
                      <button className="primary" type="button" onClick={compareDrafts} disabled={comparisonLoading || !compareDraftAId || !compareDraftBId || compareDraftAId === compareDraftBId}>
                        {comparisonLoading ? 'Comparing…' : 'Compare drafts'}
                      </button>
                    </div>
                    {comparisonLoading ? (
                      <div className="comparison-loading" role="status"><span className="loading-spinner" aria-hidden="true" /> Comparing assignments and validating conflicts…</div>
                    ) : draftComparison && (
                      <div className="draft-comparison-results" aria-live="polite">
                        <div className="comparison-result-heading">
                          <strong>{draftComparison.draftA.name} <span>→</span> {draftComparison.draftB.name}</strong>
                          <span>{draftComparison.assignmentChanges.length} assignment change(s)</span>
                        </div>
                        {draftComparison.assignmentChanges.length ? (
                          <div className="comparison-changes">
                            {draftComparison.assignmentChanges.map((change, index) => (
                              <article className="comparison-change" key={`${change.courseCode}-${change.type}-${index}`}>
                                <div><span className="comparison-course">{change.courseCode}</span><strong>{change.type}</strong></div>
                                <p><span>{change.from}</span><b aria-hidden="true">→</b><span>{change.to}</span></p>
                              </article>
                            ))}
                          </div>
                        ) : <p className="comparison-no-changes">No course assignments changed between these drafts.</p>}
                        <div className="comparison-conflict-columns">
                          <section className="comparison-conflict-group added-conflicts">
                            <h3>New conflicts <span>{draftComparison.addedConflicts.length}</span></h3>
                            {draftComparison.addedConflicts.length ? draftComparison.addedConflicts.map((item, index) => {
                              const conflict = typeof item === 'string' ? { message: item } : item
                              return <article key={`${getConflictComparisonKey(item)}-${index}`}><strong>{conflict.category || conflict.code || 'Scheduling conflict'}</strong><p>{conflict.message || 'A conflict appears in Draft B.'}</p></article>
                            }) : <p className="comparison-conflict-empty">No new conflicts.</p>}
                          </section>
                          <section className="comparison-conflict-group resolved-conflicts">
                            <h3>Conflicts resolved <span>{draftComparison.resolvedConflicts.length}</span></h3>
                            {draftComparison.resolvedConflicts.length ? draftComparison.resolvedConflicts.map((item, index) => {
                              const conflict = typeof item === 'string' ? { message: item } : item
                              return <article key={`${getConflictComparisonKey(item)}-${index}`}><strong>{conflict.category || conflict.code || 'Scheduling conflict'}</strong><p>{conflict.message || 'A conflict from Draft A is resolved in Draft B.'}</p></article>
                            }) : <p className="comparison-conflict-empty">No conflicts resolved.</p>}
                          </section>
                        </div>
                      </div>
                    )}
                    </section>
                  </details>
                  {filteredSavedDrafts.length ? (
                    <div className="saved-draft-grid">
                      {filteredSavedDrafts.map((item) => {
                        const violationCount = Number(item.requiredViolationCount || 0)
                        const normalizedStatus = String(item.status || 'Draft').toLowerCase()
                        const statusLabel = item.status || 'Draft'
                        const statusClass = normalizedStatus.includes('invalid') || normalizedStatus.includes('conflict') || normalizedStatus.includes('issue') ? 'saved-status-issues' : normalizedStatus === 'valid' || normalizedStatus.includes('validated') || normalizedStatus === 'ready' ? 'saved-status-valid' : 'saved-status-neutral'
                        const modifiedDate = item.lastModifiedAtUtc || item.createdAtUtc
                        const parsedModifiedDate = modifiedDate ? new Date(modifiedDate) : null
                        const formattedModifiedDate = parsedModifiedDate && !Number.isNaN(parsedModifiedDate.getTime()) ? parsedModifiedDate.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : 'Date unavailable'
                        return (
                          <article className="saved-draft-card" key={item.id || item._id}>
                            <div className="saved-draft-topline">
                              <span className="saved-draft-icon" aria-hidden="true">▤</span>
                              <span className={`saved-status ${statusClass}`}><i aria-hidden="true" />{statusLabel}</span>
                            </div>
                            <h3>{item.name || 'Untitled schedule draft'}</h3>
                            <span className="saved-semester">{item.semester || 'Semester not specified'}</span>
                            <div className="saved-draft-metrics">
                              <div className={violationCount ? 'has-violations' : 'no-violations'}><strong>{violationCount}</strong><span>{violationCount === 1 ? 'required violation' : 'required violations'}</span></div>
                              <div><strong>Version {item.versionNumber || 1}</strong><span>Current version</span></div>
                              <div><strong>{formattedModifiedDate}</strong><span>Last modified</span></div>
                            </div>
                            <div className="saved-card-actions">
                              <button className="saved-open-button" onClick={() => openDraft(item.id || item._id)} disabled={!item.id && !item._id} aria-label={`Open ${item.name || 'untitled draft'}`} >Open draft <span aria-hidden="true">→</span></button>
                              <button className="saved-history-button" onClick={() => loadDraftVersions(item.id || item._id)} disabled={!item.id && !item._id} aria-label={`View version history for ${item.name || 'untitled draft'}`}>History</button>
                              <button className="saved-duplicate-button" onClick={() => duplicateDraft(item)} disabled={(!item.id && !item._id) || duplicatingDraftId === (item.id || item._id)} aria-label={`Duplicate ${item.name || 'untitled draft'}`}>{duplicatingDraftId === (item.id || item._id) ? 'Copying…' : 'Duplicate'}</button>
                              <button className="saved-delete-button" onClick={() => deleteDraft(item)} disabled={(!item.id && !item._id) || deletingDraftId === (item.id || item._id)} aria-label={`Delete ${item.name || 'untitled draft'}`}>{deletingDraftId === (item.id || item._id) ? 'Deleting…' : 'Delete'}</button>
                            </div>
                          </article>
                        )
                      })}
                    </div>
                  ) : (
                    <div className="saved-empty"><span className="empty-state-icon" aria-hidden="true">⌕</span><h3>No saved drafts match your search.</h3><p>Try a different draft name, semester, or status.</p></div>
                  )}
                  {historyDraftId && (
                    <section className="draft-history-panel" aria-labelledby="draft-history-title">
                      <div className="draft-history-header">
                        <div><span className="eyebrow">VERSION HISTORY</span><h2 id="draft-history-title">{savedDrafts.find((item) => (item.id || item._id) === historyDraftId)?.name || 'Draft'} history</h2><p>Restoring an earlier version creates a new version and keeps the current one.</p></div>
                        <button type="button" onClick={() => { setHistoryDraftId(''); setDraftVersions([]) }}>Close</button>
                      </div>
                      {versionsLoading ? (
                        <div className="comparison-loading" role="status"><span className="loading-spinner" aria-hidden="true" /> Loading version history…</div>
                      ) : draftVersions.length ? (
                        <div className="draft-version-list">
                          {draftVersions.map((version) => {
                            const snapshot = version.snapshot || {}
                            const currentVersion = Math.max(...draftVersions.map((item) => item.versionNumber || 1))
                            const isCurrent = (version.versionNumber || 1) === currentVersion
                            const modified = version.modifiedAtUtc ? new Date(version.modifiedAtUtc) : null
                            const modifiedLabel = modified && !Number.isNaN(modified.getTime()) ? modified.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : 'Date unavailable'
                            const status = snapshot.status || 'Draft'
                            const versionStatusClass = status.toLowerCase().includes('review') || status.toLowerCase().includes('issue') ? 'saved-status-issues' : status.toLowerCase() === 'valid' ? 'saved-status-valid' : 'saved-status-neutral'
                            return (
                              <article className={`draft-version-row${isCurrent ? ' is-current' : ''}`} key={version.versionNumber}>
                                <div className="draft-version-number"><strong>Version {version.versionNumber || 1}</strong>{isCurrent && <span>Current</span>}</div>
                                <span className="draft-version-date">Modified {modifiedLabel}</span>
                                <span className={`saved-status ${versionStatusClass}`}><i aria-hidden="true" />{status}</span>
                                <span className="draft-version-courses">{snapshot.sections?.length || 0} courses</span>
                                <button type="button" onClick={() => restoreDraftVersion(historyDraftId, version.versionNumber)} disabled={isCurrent || restoringVersion != null} aria-label={`Restore version ${version.versionNumber} from ${modifiedLabel}`}>
                                  {restoringVersion === version.versionNumber ? 'Restoring…' : 'Restore version'}
                                </button>
                              </article>
                            )
                          })}
                        </div>
                      ) : <p className="draft-history-empty">No saved versions found.</p>}
                    </section>
                  )}
                </>
              ) : draftsLoaded ? (
                <div className="empty-state">
                  <span className="empty-state-icon" aria-hidden="true">▣</span>
                  <h2>No saved drafts yet.</h2>
                  <p>Select courses, generate a schedule, then choose Save draft to keep a version here.</p>
                </div>
              ) : (
                <div className="empty-state" role="status">
                  <h2>Saved drafts could not be loaded.</h2>
                  <p>Check the connection, then try again.</p>
                  <button onClick={() => loadDrafts(true)}>Retry loading drafts</button>
                </div>
              )}
            </section>
          )}
          {courseDetails && <div className="modal-backdrop course-details-backdrop" onMouseDown={(event) => {
            if (event.target === event.currentTarget) setCourseDetails(null)
          }}>
            <section className="course-details-modal" ref={courseDetailsDialogRef} role="dialog" aria-modal="true" aria-labelledby="course-details-title" tabIndex={-1}>
              <header className="course-details-header">
                <div>
                  <span className="course-details-eyebrow">COURSE DETAILS</span>
                  <h2 id="course-details-title">{courseDetails.courseCode || 'Course'} <span>— {courseDetails.courseTitle || 'Untitled course'}</span></h2>
                  <div className="course-details-badges">
                    <span className="course-detail-badge level">{courseDetails.programLevel || 'Level unavailable'}</span>
                    <span className="course-detail-badge status">Ready</span>
                  </div>
                </div>
                <button type="button" className="course-details-close" aria-label="Close course details" onClick={() => setCourseDetails(null)}>×</button>
              </header>
              <div className="course-details-content">
                <section className="course-details-section">
                  <h3>Basic information</h3>
                  <dl className="course-details-grid">
                    <div><dt>Course code</dt><dd>{courseDetails.courseCode || '—'}</dd></div>
                    <div><dt>Course title</dt><dd>{courseDetails.courseTitle || '—'}</dd></div>
                    <div><dt>Credits</dt><dd>{courseDetails.credits ?? '—'}</dd></div>
                    <div><dt>Program level</dt><dd>{courseDetails.programLevel || '—'}</dd></div>
                    <div><dt>Semester</dt><dd>{courseDetails.semester || semester || '—'}</dd></div>
                    <div><dt>Scheduling status</dt><dd>{courseDetails.isActive === false ? 'Inactive' : 'Ready'}</dd></div>
                  </dl>
                </section>
                <section className="course-details-section">
                  <h3>Enrollment</h3>
                  <dl className="course-details-grid">
                    <div><dt>Historical enrollment</dt><dd>{courseDetails.historicalEnrollment ?? '—'}</dd></div>
                    <div><dt>Predicted enrollment</dt><dd>{courseDetails.predictedEnrollment ?? '—'}</dd></div>
                    <div><dt>Sections</dt><dd>{courseDetails.numberOfSections ?? 1}</dd></div>
                  </dl>
                </section>
                <section className="course-details-section">
                  <h3>Scheduling requirements</h3>
                  <dl className="course-details-grid">
                    <div><dt>Required equipment</dt><dd>{Array.isArray(courseDetails.requiredEquipment) && courseDetails.requiredEquipment.length ? courseDetails.requiredEquipment.join(', ') : 'None listed'}</dd></div>
                    <div><dt>Cross-listed with</dt><dd>{courseDetails.crossListedWith || 'Not cross-listed'}</dd></div>
                    <div><dt>Co-location group</dt><dd>{courseDetails.coLocationGroup || 'None'}</dd></div>
                  </dl>
                </section>
                <section className="course-details-section">
                  <h3>Instructor qualifications</h3>
                  {(() => {
                    const qualified = workspace.instructors.filter((instructor) => {
                      const courses = Array.isArray(instructor.qualifiedCourses) ? instructor.qualifiedCourses : [instructor.qualifiedCourses].filter(Boolean)
                      return courses.some((code) => String(code).toLowerCase() === String(courseDetails.courseCode || '').toLowerCase())
                    })
                    return qualified.length ? <ul className="course-details-list">{qualified.map((instructor) => <li key={instructor.id || instructor._id}>{instructor.name || instructor.email || 'Instructor'}</li>)}</ul> : <p className="course-details-muted">No instructor qualifications listed for this course.</p>
                  })()}
                </section>
                <section className="course-details-section">
                  <h3>Scheduling assignments</h3>
                  {(() => {
                    const courseId = String(courseDetails.id || courseDetails._id || '')
                    const assignments = (draft?.sections || []).filter((section) => String(section.courseOfferingId || '') === courseId || String(section.courseCode || '').toLowerCase() === String(courseDetails.courseCode || '').toLowerCase())
                    return assignments.length ? <ul className="course-details-list">{assignments.map((section, index) => <li key={`${section.courseOfferingId || courseId}-${index}`}>{[sectionMeetingDays(section).join('/'), section.timeBlock ? formatSectionMeetingTime(section, workspace.scheduleBlocks) : '', section.instructorName, section.roomNumber].filter(Boolean).join(' · ') || 'Assignment details unavailable'}</li>)}</ul> : <p className="course-details-muted">No scheduling assignments in the current draft.</p>
                  })()}
                </section>
              </div>
            </section>
          </div>}
          </div>
          <WorkspaceFooter semester={semester} />
        </main>
      </div>
    </>
  );
}

export default function App() {
  const [user, setUser] = useState(getUserFromStoredSession)
  const onAuthenticated = useCallback((session) => setUser(session.user), [])
  const onLogout = useCallback(async () => {
    try {
      await logout()
    } finally {
      setUser(null)
    }
  }, [])

  useEffect(() => {
    function handleSessionExpired() {
      clearSession()
      setUser(null)
      toast.error('Your session expired. Please sign in again.')
    }

    window.addEventListener('schedulespark:session-expired', handleSessionExpired)
    return () => window.removeEventListener('schedulespark:session-expired', handleSessionExpired)
  }, [])

  return user
    ? <WorkspaceApp user={user} onLogout={onLogout} />
    : <LoginPage onAuthenticated={onAuthenticated} />
}

function getUserFromStoredSession() {
  try {
    const token = getSessionToken()
    if (!token) return null

    const encodedPayload = token.split('.')[1]
    if (!encodedPayload) throw new Error('Stored session token is invalid.')

    const base64Payload = encodedPayload.replace(/-/g, '+').replace(/_/g, '/')
    const paddedPayload = base64Payload.padEnd(Math.ceil(base64Payload.length / 4) * 4, '=')
    const payload = JSON.parse(atob(paddedPayload))

    if (!payload.exp || payload.exp * 1000 <= Date.now()) {
      clearSession()
      return null
    }

    const savedUser = getSessionUser()
    return savedUser || {
      id: payload.sub,
      name: payload.name,
      email: payload.email,
      profilePicture: payload.picture,
    }
  } catch {
    clearSession()
    return null
  }
}
