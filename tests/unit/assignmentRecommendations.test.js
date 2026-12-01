import test from 'node:test'
import assert from 'node:assert/strict'
import { buildAssignmentRecommendations } from '../../src/utils/assignmentRecommendations.js'

const weekdays = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday']
const blocks = [
  { timeBlock: '15:00-16:20', category: 'Normal', enabled: true, availableDays: weekdays, courseTypes: ['Lecture'] },
  { timeBlock: '16:30-17:50', category: 'Normal', enabled: true, availableDays: weekdays, courseTypes: ['Lecture'] },
  { timeBlock: '18:00-19:20', category: 'Evening', enabled: true, availableDays: weekdays, courseTypes: ['Lecture'] },
  { timeBlock: '19:30-20:50', category: 'Evening', enabled: true, availableDays: weekdays, courseTypes: ['Lecture'] },
  { timeBlock: 'ASYNC', category: 'Asynchronous', enabled: true, availableDays: ['Asynchronous'], courseTypes: ['Lecture'] },
]

function getMeetingBlocks(timeBlock, day, durationMinutes, approvedBlocks) {
  const dayBlocks = approvedBlocks.filter((block) => block.availableDays.includes(day))
  const startIndex = dayBlocks.findIndex((block) => block.timeBlock === timeBlock)
  if (startIndex < 0) return []
  if (durationMinutes === 80) return [timeBlock]
  if (durationMinutes !== 170) return []

  const start = Number(timeBlock.slice(0, 2)) * 60 + Number(timeBlock.slice(3, 5))
  const end = Number(timeBlock.slice(6, 8)) * 60 + Number(timeBlock.slice(9, 11))
  const next = dayBlocks.find((block) => {
    const nextStart = Number(block.timeBlock.slice(0, 2)) * 60 + Number(block.timeBlock.slice(3, 5))
    return nextStart === end + 10
  })
  return end - start === 80 && next ? [timeBlock, next.timeBlock] : []
}

function createContext(overrides = {}) {
  const section = {
    id: 'current-section',
    courseCode: 'CSI 516',
    sectionNumber: 1,
    instructorId: 'old-instructor',
    roomId: 'old-room',
    day: 'Monday',
    meetingDays: ['Monday'],
    timeBlock: '08:00-09:20',
    durationMinutes: 80,
  }
  const instructor = {
    id: 'instructor-1',
    name: 'Avery Instructor',
    qualifiedCourses: ['CSI 516'],
    semesterAvailableBlocks: weekdays.map((day) => `${day} 15:00-16:20`),
    semesterMaximumCourseLoad: 3,
    semesterPreferredCourses: ['CSI 516'],
    semesterPreferredDays: [],
    semesterPreferredTimeBlocks: [],
  }
  const rooms = [
    { id: 'room-1', roomNumber: 'ROOM-101', roomType: 'Lecture', capacity: 40, equipment: ['Projector'], availableBlocks: weekdays.map((day) => `${day} 15:00-16:20`) },
    { id: 'room-2', roomNumber: 'ROOM-102', roomType: 'Lecture', capacity: 45, equipment: ['Projector'], availableBlocks: weekdays.map((day) => `${day} 15:00-16:20`) },
  ]

  return {
    section,
    course: { courseCode: 'CSI 516', predictedEnrollment: 30, requiredEquipment: ['Projector'] },
    instructors: [instructor],
    rooms,
    scheduleSections: [section],
    weekdays,
    blocks,
    durationMinutes: 80,
    currentMeetingDays: ['Monday'],
    equipmentRuleEnabled: true,
    loadRuleEnabled: true,
    isBlockAvailableOnDay: (block, day) => block.enabled && block.availableDays.includes(day),
    getMeetingBlocks,
    maxRecommendations: 20,
    ...overrides,
  }
}

test('groups room alternatives under one instructor, pattern, and time option', () => {
  const recommendations = buildAssignmentRecommendations(createContext())
  const thursdayOption = recommendations.find((item) => item.meetingDays[0] === 'Thursday' && item.timeBlock === '15:00-16:20')

  assert.ok(thursdayOption)
  assert.deepEqual(thursdayOption.rooms.map((room) => room.roomNumber), ['ROOM-101', 'ROOM-102'])
  assert.equal(recommendations.filter((item) => item.instructorId === 'instructor-1'
    && item.meetingDays[0] === 'Thursday' && item.timeBlock === '15:00-16:20').length, 1)
})

test('ranks semester course, day, and time preferences ahead of profile-wide preferences', () => {
  const baseInstructor = createContext().instructors[0]
  const context = createContext({
    currentMeetingDays: ['Tuesday'],
    instructors: [
      {
        ...baseInstructor,
        id: 'profile-preference-only',
        name: 'Profile Preference Only',
        instructorId: undefined,
        preferredCourses: ['CSI 516'],
        preferredTimeBlocks: ['Tuesday 15:00-16:20'],
        preferredDays: ['Tuesday'],
        semesterPreferredCourses: [],
        semesterPreferredTimeBlocks: [],
        semesterPreferredDays: [],
      },
      {
        ...baseInstructor,
        id: 'semester-preference',
        name: 'Semester Preference',
        semesterPreferredCourses: ['CSI 516'],
        semesterPreferredTimeBlocks: ['Tuesday 15:00-16:20'],
        semesterPreferredDays: ['Tuesday'],
      },
    ],
  })
  const recommendations = buildAssignmentRecommendations(context)

  assert.equal(recommendations[0].instructorId, 'semester-preference')
  assert.equal(recommendations[0].prefersCourse, true)
  assert.equal(recommendations[0].prefersDays, true)
  assert.equal(recommendations[0].prefersTime, true)
})

test('rejects unqualified instructors and availability that does not cover every meeting day', () => {
  const context = createContext({
    currentMeetingDays: ['Monday', 'Wednesday'],
    instructors: [{
      ...createContext().instructors[0],
      qualifiedCourses: ['CSI 500'],
    }, {
      ...createContext().instructors[0],
      id: 'not-available',
      qualifiedCourses: ['CSI 516'],
      semesterAvailableBlocks: ['Monday 15:00-16:20'],
    }],
  })

  assert.deepEqual(buildAssignmentRecommendations(context), [])
})

test('keeps the existing two-day cadence and checks every day for conflicts', () => {
  const context = createContext({
    currentMeetingDays: ['Monday', 'Wednesday'],
    scheduleSections: [
      createContext().section,
      { id: 'other', courseCode: 'CSI 500', sectionNumber: 1, instructorId: 'instructor-1', roomId: 'ROOM-101', meetingDays: ['Monday'], timeBlock: '15:00-16:20', durationMinutes: 80 },
    ],
  })
  const recommendations = buildAssignmentRecommendations(context)

  assert.ok(recommendations.length > 0)
  assert.ok(recommendations.every((item) => item.meetingDays.length === 2))
  assert.ok(recommendations.every((item) => !item.meetingDays.includes('Monday') || item.meetingDays.includes('Wednesday')))
  assert.ok(recommendations.every((item) => !item.meetingDays.includes('Tuesday') || item.meetingDays.includes('Thursday')))
  assert.ok(recommendations.every((item) => item.meetingDays.join(',') !== 'Monday,Wednesday'
    || item.timeBlock !== '15:00-16:20'))
})

test('does not recommend an instructor already at the enabled course-load limit', () => {
  const instructor = createContext().instructors[0]
  const context = createContext({
    instructors: [{ ...instructor, semesterMaximumCourseLoad: 1 }],
    scheduleSections: [
      createContext().section,
      { id: 'other', courseCode: 'CSI 500', sectionNumber: 1, instructorId: 'instructor-1', roomId: 'busy-room', day: 'Monday', timeBlock: '08:00-09:20', durationMinutes: 80 },
    ],
  })

  assert.deepEqual(buildAssignmentRecommendations(context), [])
})

test('does not apply the course-load limit when its constraint is disabled', () => {
  const instructor = createContext().instructors[0]
  const context = createContext({
    loadRuleEnabled: false,
    instructors: [{ ...instructor, semesterMaximumCourseLoad: 1 }],
    scheduleSections: [
      createContext().section,
      { id: 'other', courseCode: 'CSI 500', sectionNumber: 1, instructorId: 'instructor-1', roomId: 'busy-room', day: 'Monday', timeBlock: '08:00-09:20', durationMinutes: 80 },
    ],
  })

  assert.ok(buildAssignmentRecommendations(context).length > 0)
})

test('rejects rooms with insufficient capacity, wrong room type, or missing required equipment', () => {
  const context = createContext({
    rooms: [
      { id: 'small', roomNumber: 'SMALL', roomType: 'Lecture', capacity: 20, equipment: ['Projector'], availableBlocks: weekdays.map((day) => `${day} 15:00-16:20`) },
      { id: 'lab', roomNumber: 'LAB', roomType: 'Lab', capacity: 40, equipment: ['Projector'], availableBlocks: weekdays.map((day) => `${day} 15:00-16:20`) },
      { id: 'no-projector', roomNumber: 'NO-PROJECTOR', roomType: 'Lecture', capacity: 40, equipment: [], availableBlocks: weekdays.map((day) => `${day} 15:00-16:20`) },
    ],
  })

  assert.deepEqual(buildAssignmentRecommendations(context), [])
})

test('does not require course equipment when the corresponding constraint is disabled', () => {
  const context = createContext({
    equipmentRuleEnabled: false,
    rooms: [{ ...createContext().rooms[0], equipment: [] }],
  })
  const recommendations = buildAssignmentRecommendations(context)

  assert.ok(recommendations.length > 0)
})

test('honors the university block approved days and skips disabled blocks', () => {
  const tuesdayBlock = {
    timeBlock: '15:00-16:20',
    category: 'Normal',
    enabled: true,
    availableDays: ['Tuesday'],
    courseTypes: ['Lecture'],
  }
  const disabledBlock = { ...blocks[0], timeBlock: '16:30-17:50', enabled: false }
  const context = createContext({
    blocks: [tuesdayBlock, disabledBlock],
    instructors: [{
      ...createContext().instructors[0],
      semesterAvailableBlocks: ['Tuesday 15:00-16:20', 'Tuesday 16:30-17:50'],
    }],
    rooms: [{ ...createContext().rooms[0], availableBlocks: ['Tuesday 15:00-16:20', 'Tuesday 16:30-17:50'] }],
  })
  const recommendations = buildAssignmentRecommendations(context)

  assert.ok(recommendations.length > 0)
  assert.ok(recommendations.every((item) => item.meetingDays[0] === 'Tuesday'))
  assert.ok(recommendations.every((item) => item.timeBlock !== '16:30-17:50'))
})

test('requires rooms and instructors to be available on every day in a meeting pattern', () => {
  const context = createContext({
    currentMeetingDays: ['Monday', 'Wednesday'],
    instructors: [{
      ...createContext().instructors[0],
      semesterAvailableBlocks: ['Monday 15:00-16:20', 'Wednesday 15:00-16:20'],
    }],
    rooms: [{
      ...createContext().rooms[0],
      availableBlocks: ['Monday 15:00-16:20'],
    }],
  })

  assert.deepEqual(buildAssignmentRecommendations(context), [])
})

test('rejects rooms occupied by another course at any meeting day or block', () => {
  const context = createContext({
    currentMeetingDays: ['Monday', 'Wednesday'],
    rooms: [{ ...createContext().rooms[0], availableBlocks: ['Monday 15:00-16:20', 'Wednesday 15:00-16:20'] }],
    scheduleSections: [
      createContext().section,
      { id: 'room-conflict', courseCode: 'CSI 500', sectionNumber: 1, instructorId: 'other-instructor', roomId: 'room-1', day: 'Wednesday', timeBlock: '15:00-16:20', durationMinutes: 80 },
    ],
    instructors: [{
      ...createContext().instructors[0],
      semesterAvailableBlocks: ['Monday 15:00-16:20', 'Wednesday 15:00-16:20'],
    }],
  })

  assert.deepEqual(buildAssignmentRecommendations(context), [])
})

test('requires consecutive blocks for 2 hour 50 minute meetings and keeps that duration', () => {
  const context = createContext({
    durationMinutes: 170,
    currentMeetingDays: ['Monday', 'Wednesday'],
    instructors: [{
      ...createContext().instructors[0],
      semesterAvailableBlocks: weekdays.flatMap((day) => [`${day} 18:00-19:20`, `${day} 19:30-20:50`]),
      semesterPreferredTimeBlocks: ['Monday 18:00-19:20', 'Monday 19:30-20:50', 'Wednesday 18:00-19:20', 'Wednesday 19:30-20:50'],
    }],
    rooms: createContext().rooms.map((room) => ({
      ...room,
      availableBlocks: weekdays.flatMap((day) => [`${day} 18:00-19:20`, `${day} 19:30-20:50`]),
    })),
  })
  const recommendations = buildAssignmentRecommendations(context)

  assert.ok(recommendations.length > 0)
  assert.ok(recommendations.every((item) => item.durationMinutes === 170))
  assert.ok(recommendations.every((item) => item.meetingDays.length === 2))
  assert.ok(recommendations.some((item) => item.timeBlock === '18:00-19:20'))
})

test('enforces four-course parallel limit for every block in a long meeting', () => {
  const current = createContext().section
  const context = createContext({
    durationMinutes: 170,
    currentMeetingDays: ['Monday'],
    scheduleSections: [current, ...Array.from({ length: 4 }, (_, index) => ({
      id: `parallel-${index}`,
      courseCode: `CSI ${500 + index}`,
      sectionNumber: 1,
      instructorId: `other-instructor-${index}`,
      roomId: `other-room-${index}`,
      day: 'Monday',
      timeBlock: '19:30-20:50',
      durationMinutes: 80,
    }))],
    instructors: [{
      ...createContext().instructors[0],
      semesterAvailableBlocks: ['Monday 18:00-19:20', 'Monday 19:30-20:50'],
    }],
    rooms: createContext().rooms.map((room) => ({
      ...room,
      availableBlocks: ['Monday 18:00-19:20', 'Monday 19:30-20:50'],
    })),
  })

  assert.ok(!buildAssignmentRecommendations(context).some((item) => item.meetingDays[0] === 'Monday' && item.timeBlock === '18:00-19:20'))
})

test('offers asynchronous assignments without requiring a room', () => {
  const context = createContext({
    currentMeetingDays: ['Asynchronous'],
    durationMinutes: 80,
    blocks: [blocks.at(-1)],
    instructors: [{
      ...createContext().instructors[0],
      semesterAvailableBlocks: ['Asynchronous ASYNC'],
    }],
    rooms: [],
    isBlockAvailableOnDay: (block, day) => block.enabled && block.availableDays.includes(day),
    getMeetingBlocks: (timeBlock, day, durationMinutes, approvedBlocks) => day === 'Asynchronous' && timeBlock === 'ASYNC' && durationMinutes === 80 && approvedBlocks.some((block) => block.timeBlock === 'ASYNC') ? ['ASYNC'] : [],
  })
  const recommendations = buildAssignmentRecommendations(context)

  assert.equal(recommendations.length, 1)
  assert.deepEqual(recommendations[0].meetingDays, ['Asynchronous'])
  assert.deepEqual(recommendations[0].rooms, [null])
})

test('offers an asynchronous alternative for an instructor available for async teaching', () => {
  const instructor = createContext().instructors[0]
  const context = createContext({
    instructors: [{
      ...instructor,
      semesterAvailableBlocks: [...instructor.semesterAvailableBlocks, 'Asynchronous ASYNC'],
    }],
  })
  const recommendations = buildAssignmentRecommendations(context)
  const asynchronousOption = recommendations.find((item) => item.meetingDays[0] === 'Asynchronous')

  assert.ok(asynchronousOption)
  assert.deepEqual(asynchronousOption.rooms, [null])
})

test('does not recommend the exact current assignment', () => {
  const context = createContext({
    currentMeetingDays: ['Monday', 'Wednesday'],
    section: {
      ...createContext().section,
      instructorId: 'instructor-1',
      roomId: 'room-1',
      day: 'Monday',
      meetingDays: ['Wednesday', 'Monday'],
      timeBlock: '15:00-16:20',
      durationMinutes: 80,
    },
  })
  const recommendations = buildAssignmentRecommendations(context)

  assert.ok(!recommendations.some((item) => item.meetingDays.join(',') === 'Monday,Wednesday'
    && item.timeBlock === '15:00-16:20'
    && item.rooms.some((room) => room?.id === 'room-1')))
})
