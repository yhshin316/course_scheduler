const normalize = (value) => String(value ?? '').trim().toLowerCase().replace(/\s+/g, ' ')
const toList = (value) => Array.isArray(value) ? value : value == null ? [] : [value]

function sameValues(left, right) {
  return left.length === right.length && left.every((value, index) => value === right[index])
}

function getCandidateDayPatterns(currentMeetingDays, weekdays) {
  const selectedDays = [...new Set(toList(currentMeetingDays).filter((day) => weekdays.includes(day)))]
  const asynchronousPattern = ['Asynchronous']
  if (toList(currentMeetingDays).includes('Asynchronous')) {
    return [asynchronousPattern, ...weekdays.map((day) => [day])]
  }

  if (selectedDays.length <= 1) return [...weekdays.map((day) => [day]), asynchronousPattern]

  const standardPatterns = selectedDays.length === 2
    ? [['Monday', 'Wednesday'], ['Tuesday', 'Thursday']]
    : selectedDays.length === 3
      ? [['Monday', 'Wednesday', 'Friday']]
      : []
  const patterns = [...standardPatterns]

  if (!patterns.some((pattern) => sameValues(pattern, selectedDays))) patterns.unshift(selectedDays)
  patterns.push(asynchronousPattern)
  return patterns
}

function sameAssignment(left, right) {
  if (left === right) return true
  if (left?.id && right?.id) return left.id === right.id
  if (left?.courseOfferingId && right?.courseOfferingId
    && left.courseOfferingId !== right.courseOfferingId) return false
  return normalize(left?.courseCode) === normalize(right?.courseCode)
    && Number(left?.sectionNumber || 1) === Number(right?.sectionNumber || 1)
}

function isSameMeeting(left, right) {
  const leftDays = [...toList(left.meetingDays?.length ? left.meetingDays : left.day ? [left.day] : [])].sort()
  const rightDays = [...toList(right.meetingDays)].sort()
  return leftDays.length === rightDays.length
    && leftDays.every((day, index) => day === rightDays[index])
    && left.timeBlock === right.timeBlock
    && Number(left.durationMinutes || 80) === Number(right.durationMinutes || 80)
}

function preferenceContains(entries, day, timeBlock) {
  return toList(entries).some((entry) => normalize(entry) === normalize(`${day} ${timeBlock}`))
}

function sectionDays(section, weekdays) {
  return toList(section.meetingDays?.length ? section.meetingDays : section.day ? [section.day] : [])
    .filter((day) => weekdays.includes(day) || day === 'Asynchronous')
}

/**
 * Build valid, diverse assignment recommendations. One recommendation represents
 * an instructor, meeting pattern, time, and duration; suitable room alternatives
 * are grouped under that recommendation instead of consuming separate slots.
 */
export function buildAssignmentRecommendations({
  section,
  course,
  instructors,
  rooms,
  scheduleSections,
  weekdays,
  blocks,
  durationMinutes,
  currentMeetingDays,
  equipmentRuleEnabled,
  loadRuleEnabled = true,
  maxParallelCourses = 4,
  maxRecommendations = 3,
  isBlockAvailableOnDay,
  getMeetingBlocks,
}) {
  if (!section || !course || !Array.isArray(weekdays) || !Array.isArray(blocks)
    || typeof isBlockAvailableOnDay !== 'function' || typeof getMeetingBlocks !== 'function') return []

  const meetingDuration = Number(durationMinutes) || 80
  const otherSections = toList(scheduleSections).filter((item) => !sameAssignment(item, section))
  const uniqueInstructors = [...new Map(toList(instructors)
    .filter((item) => item?.id)
    .map((item) => [item.id, item])).values()]
  const uniqueRooms = [...new Map(toList(rooms)
    .filter((item) => item?.id)
    .map((item) => [item.id, item])).values()]
  const candidatePatterns = getCandidateDayPatterns(currentMeetingDays, weekdays)
  const grouped = new Map()

  for (const block of blocks) {
    if (!block?.timeBlock || block.enabled === false) continue
    const isAsynchronous = block.category === 'Asynchronous'
      || normalize(block.timeBlock) === 'async'
    if (isAsynchronous && meetingDuration !== 80) continue

    for (const meetingDays of candidatePatterns) {
      if (isAsynchronous !== meetingDays.includes('Asynchronous')) continue
      if (meetingDays.some((day) => !isBlockAvailableOnDay(block, day))) continue

      const slotsByDay = meetingDays.map((day) => ({
        day,
        slots: getMeetingBlocks(block.timeBlock, day, meetingDuration, blocks),
      }))
      const requiredSlotCount = meetingDuration === 170 ? 2 : 1
      if (slotsByDay.some(({ slots }) => slots.length !== requiredSlotCount)) continue

      const qualifiedInstructors = uniqueInstructors.filter((instructor) =>
        toList(instructor.qualifiedCourses).some((code) => normalize(code) === normalize(section.courseCode)))

      for (const instructor of qualifiedInstructors) {
        const availability = instructor.semesterAvailableBlocks ?? instructor.availableBlocks
        const hasAvailability = slotsByDay.every(({ day, slots }) => slots.every((timeBlock) =>
          toList(availability).some((entry) => normalize(entry) === normalize(`${day} ${timeBlock}`))))
        if (!hasAvailability) continue

        const assignedSections = otherSections.filter((item) => item.instructorId === instructor.id)
        const maximumLoad = instructor.semesterMaximumCourseLoad ?? instructor.maximumCourseLoad
        if (loadRuleEnabled && maximumLoad != null && assignedSections.length >= Number(maximumLoad)) continue

        const hasInstructorConflict = slotsByDay.some(({ day, slots }) => assignedSections.some((item) =>
          sectionDays(item, weekdays).includes(day)
          && getMeetingBlocks(item.timeBlock, day, Number(item.durationMinutes) || 80, blocks)
            .some((timeBlock) => slots.includes(timeBlock))))
        if (hasInstructorConflict) continue

        const exceedsParallelLimit = !isAsynchronous && slotsByDay.some(({ day, slots }) => slots.some((timeBlock) => {
          const concurrentCount = otherSections.filter((item) => sectionDays(item, weekdays).includes(day)
            && getMeetingBlocks(item.timeBlock, day, Number(item.durationMinutes) || 80, blocks).includes(timeBlock)).length
          return concurrentCount >= maxParallelCourses
        }))
        if (exceedsParallelLimit) continue

        const preferredCourses = instructor.semesterPreferredCourses ?? instructor.preferredCourses
        const preferredDays = instructor.semesterPreferredDays ?? instructor.preferredDays
        const preferredTimes = instructor.semesterPreferredTimeBlocks ?? instructor.preferredTimeBlocks
        const prefersCourse = toList(preferredCourses).some((code) => normalize(code) === normalize(section.courseCode))
        const prefersDays = meetingDays.every((day) => toList(preferredDays).some((preferredDay) => normalize(day) === normalize(preferredDay)))
        const prefersTime = slotsByDay.every(({ day, slots }) => slots.every((timeBlock) => preferenceContains(preferredTimes, day, timeBlock)))
        const assignmentsRemaining = !loadRuleEnabled || maximumLoad == null
          ? 0
          : Math.max(0, Number(maximumLoad) - assignedSections.length)
        const instructorScore = Number(prefersCourse) * 100 + Number(prefersTime) * 50
          + Number(prefersDays) * 25 + assignmentsRemaining * 10

        const candidateRooms = isAsynchronous ? [null] : uniqueRooms.filter((room) => {
          if (normalize(room.roomType) !== 'lecture') return false
          if (Number(room.capacity) < Number(course.predictedEnrollment || 0)) return false
          if (equipmentRuleEnabled && !toList(course.requiredEquipment).every((required) =>
            toList(room.equipment).some((available) => normalize(available) === normalize(required)))) return false

          const roomAvailable = slotsByDay.every(({ day, slots }) => slots.every((timeBlock) =>
            toList(room.availableBlocks).some((entry) => normalize(entry) === normalize(`${day} ${timeBlock}`))))
          if (!roomAvailable) return false

          const roomIsOccupied = slotsByDay.some(({ day, slots }) => otherSections.some((item) =>
            item.roomId === room.id
            && sectionDays(item, weekdays).includes(day)
            && getMeetingBlocks(item.timeBlock, day, Number(item.durationMinutes) || 80, blocks)
              .some((timeBlock) => slots.includes(timeBlock))))
          return !roomIsOccupied
        })

        const groupKey = [instructor.id, meetingDays.join(','), block.timeBlock, meetingDuration].join('|')
        for (const room of candidateRooms) {
          const currentAssignment = section.instructorId === instructor.id
            && section.roomId === (room?.id || '')
            && isSameMeeting(section, { meetingDays, timeBlock: block.timeBlock, durationMinutes: meetingDuration })
          if (currentAssignment) continue

          const roomScore = room
            ? -Math.max(0, Number(room.capacity) - Number(course.predictedEnrollment || 0)) / 100
            : 0
          const recommendation = grouped.get(groupKey) ?? {
            instructorId: instructor.id,
            instructor,
            meetingDays,
            day: meetingDays[0],
            timeBlock: block.timeBlock,
            durationMinutes: meetingDuration,
            rooms: [],
            prefersCourse,
            prefersDays,
            prefersTime,
            score: instructorScore + roomScore,
          }
          if (!recommendation.rooms.some((item) => item?.id === room?.id)) recommendation.rooms.push(room)
          recommendation.score = Math.max(recommendation.score, instructorScore + roomScore)
          grouped.set(groupKey, recommendation)
        }
      }
    }
  }

  const recommendations = [...grouped.values()]
  for (const recommendation of recommendations) {
    recommendation.rooms.sort((left, right) => {
      if (!left) return right ? -1 : 0
      if (!right) return 1
      const capacityDifference = Number(left.capacity) - Number(right.capacity)
      return capacityDifference || String(left.roomNumber).localeCompare(String(right.roomNumber))
    })
  }

  return recommendations
    .sort((left, right) => right.score - left.score
      || String(left.instructor.name).localeCompare(String(right.instructor.name))
      || left.meetingDays.join(',').localeCompare(right.meetingDays.join(','))
      || left.timeBlock.localeCompare(right.timeBlock))
    .slice(0, maxRecommendations)
}
