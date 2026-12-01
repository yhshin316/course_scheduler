import { useEffect, useRef, useState } from 'react'

function InstructorAvailabilityEditor({
  instructor,
  settings,
  availableBlocks,
  weekdays,
  scheduleBlocks,
  semester,
  isSaving,
  isDisabled,
  onUpdateSetting,
  onToggleAvailability,
  onTogglePreferredTime,
  onTogglePreferredCourse,
  onSave,
}) {
  const [availabilityOpen, setAvailabilityOpen] = useState(false)
  const availabilityDialogRef = useRef(null)
  const instructorId = instructor.id || instructor._id
  const qualifiedCourses = Array.isArray(instructor.qualifiedCourses)
    ? instructor.qualifiedCourses
    : instructor.qualifiedCourses
      ? [instructor.qualifiedCourses]
      : []
  const preferredCourses = String(settings.preferredCourses ?? '')
    .split(',')
    .map((course) => course.trim())
    .filter(Boolean)
  const preferredCourseCodes = new Set(preferredCourses.map((course) => course.toLocaleLowerCase()))
  const orderedQualifiedCourses = [
    ...qualifiedCourses.filter((course) => preferredCourseCodes.has(course.toLocaleLowerCase())),
    ...qualifiedCourses.filter((course) => !preferredCourseCodes.has(course.toLocaleLowerCase())),
  ]
  const preferredDays = settings.preferredDays ?? []
  const preferredTimeBlocks = settings.preferredTimeBlocks ?? []
  const weekdayBlocks = scheduleBlocks.filter((block) => block.category !== 'Asynchronous')
  const asynchronousBlock = scheduleBlocks.find((block) => block.category === 'Asynchronous')
  const selectionCount = availableBlocks.length

  useEffect(() => {
    const dialog = availabilityDialogRef.current
    if (!dialog) return

    if (availabilityOpen && !dialog.open) dialog.showModal()
    if (!availabilityOpen && dialog.open) dialog.close()
  }, [availabilityOpen])

  function isAvailable(day, timeBlock) {
    return availableBlocks.includes(`${day} ${timeBlock}`)
  }

  function isPreferred(day, timeBlock) {
    return preferredDays.includes(day) || preferredTimeBlocks.includes(`${day} ${timeBlock}`)
  }

  async function saveAvailability() {
    const saved = await onSave()
    if (saved) setAvailabilityOpen(false)
  }

  return (
    <div className="instructor-availability-editor">
      <div className="instructor-profile-summary">
        <label className="instructor-load-input" htmlFor={`course-load-${instructorId}`}>
          Maximum course load
          <input
            id={`course-load-${instructorId}`}
            type="number"
            min="0"
            value={settings.maximumCourseLoad ?? 2}
            onChange={(event) => onUpdateSetting('maximumCourseLoad', event.target.value)}
          />
        </label>

        <div className="instructor-qualified-courses">
          <span className="instructor-section-label">QUALIFIED TO TEACH</span>
          {qualifiedCourses.length ? (
            <div className="instructor-tags instructor-qualified-tags">
              {orderedQualifiedCourses.map((course) => {
                const preferred = preferredCourseCodes.has(course.toLocaleLowerCase())
                return (
                  <span className={`instructor-course-preference${preferred ? ' is-preferred' : ''}`} key={course}>
                    <span className="instructor-tag">{course}</span>
                    <button
                      className="instructor-course-star"
                      type="button"
                      aria-label={`${preferred ? 'Remove' : 'Mark'} ${course} ${preferred ? 'as a preferred course' : 'as preferred to teach'}`}
                      aria-pressed={preferred}
                      onClick={() => onTogglePreferredCourse(course)}
                    >
                      {preferred ? '★' : '☆'}
                    </button>
                  </span>
                )
              })}
            </div>
          ) : (
            <p className="instructor-missing">No course qualifications listed</p>
          )}
        </div>
      </div>

      <button
        className="instructor-availability-trigger"
        type="button"
        onClick={() => setAvailabilityOpen(true)}
        aria-haspopup="dialog"
      >
        <span>
          <strong>{semester.toUpperCase()} TEACHING TIMES</strong>
          <small>Edit availability and preferred times</small>
        </span>
        <span className="instructor-availability-trigger-count">
          {selectionCount} {selectionCount === 1 ? 'block' : 'blocks'}
        </span>
        <span className="instructor-availability-trigger-icon" aria-hidden="true">↗</span>
      </button>

      <dialog
        ref={availabilityDialogRef}
        className="instructor-availability-dialog"
        aria-labelledby={`teaching-times-${instructorId}`}
        onCancel={(event) => {
          event.preventDefault()
          setAvailabilityOpen(false)
        }}
        onClick={(event) => {
          if (event.target === event.currentTarget) setAvailabilityOpen(false)
        }}
        onClose={() => setAvailabilityOpen(false)}
      >
        <div className="instructor-availability-dialog-header">
          <div>
            <span className="instructor-section-label" id={`teaching-times-${instructorId}`}>
              {semester.toUpperCase()} TEACHING TIMES
            </span>
            <p>Select when this instructor can teach. Star any available time they prefer.</p>
          </div>
          <button
            className="instructor-availability-dialog-close"
            type="button"
            aria-label="Close teaching times"
            onClick={() => setAvailabilityOpen(false)}
          >
            ×
          </button>
        </div>

        <div className="instructor-teaching-times-content">
          <div className="instructor-availability-legend" aria-label="Availability legend">
            <span><i aria-hidden="true">✓</i> Available</span>
            <span><i aria-hidden="true">★</i> Preferred</span>
          </div>

          {weekdayBlocks.length ? (
            <div className="instructor-weekly-grid-scroll">
              <table className="instructor-weekly-grid">
                <thead>
                  <tr>
                    <th scope="col">Time</th>
                    {weekdays.map((day) => <th scope="col" key={day}>{day}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {weekdayBlocks.map((block) => (
                    <tr key={block.timeBlock}>
                      <th scope="row">
                        {block.label}
                        <small>{block.category === 'Normal' ? 'Daytime' : block.category}</small>
                      </th>
                      {weekdays.map((day) => {
                        const selection = `${day} ${block.timeBlock}`
                        const selected = isAvailable(day, block.timeBlock)
                        const preferred = selected && isPreferred(day, block.timeBlock)
                        const reserved = (block.reservedDays || []).some((reservedDay) => reservedDay.toLowerCase() === day.toLowerCase())
                        const allowed = block.enabled !== false && (block.courseTypes || []).includes('Lecture') && !reserved
                          && (!(block.availableDays || []).length || block.availableDays.some((availableDay) => availableDay.toLowerCase() === day.toLowerCase()))
                        return (
                          <td key={day} className={!allowed ? 'university-block-unavailable' : ''}>
                            <div className={`instructor-time-cell${selected ? ' is-available' : ''}${preferred ? ' is-preferred' : ''}${!allowed ? ' is-disabled' : ''}`}>
                              <button
                                type="button"
                                className="instructor-time-availability"
                                aria-label={`${day} ${block.label}: ${!allowed ? (reserved ? (block.reservationLabel || 'reserved') : 'unavailable by university schedule') : selected ? 'available, remove availability' : 'mark available'}`}
                                aria-pressed={selected}
                                disabled={!allowed}
                                onClick={() => onToggleAvailability(selection)}
                              >
                                {selected ? '✓' : !allowed ? (reserved ? 'R' : '—') : ''}
                              </button>
                              <button
                                type="button"
                                className="instructor-time-preference"
                                aria-label={`${day} ${block.label}: ${preferred ? 'remove preferred time' : 'mark preferred'}`}
                                aria-pressed={preferred}
                                disabled={!selected || !allowed}
                                onClick={() => onTogglePreferredTime(day, block.timeBlock)}
                              >
                                {preferred ? '★' : '☆'}
                              </button>
                            </div>
                          </td>
                        )
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="instructor-missing">Enable at least one approved daytime or evening block in University Blocks to set weekly availability.</p>
          )}

          {asynchronousBlock && (
            <div className="instructor-asynchronous-option">
              <span>
                <strong>Asynchronous</strong>
                <small>{asynchronousBlock.label}</small>
              </span>
              <button
                type="button"
                className={`instructor-time-availability${isAvailable('Asynchronous', asynchronousBlock.timeBlock) ? ' is-selected' : ''}`}
                aria-label={`Asynchronous: ${isAvailable('Asynchronous', asynchronousBlock.timeBlock) ? 'remove availability' : 'mark available'}`}
                aria-pressed={isAvailable('Asynchronous', asynchronousBlock.timeBlock)}
                onClick={() => onToggleAvailability(`Asynchronous ${asynchronousBlock.timeBlock}`)}
              >
                {isAvailable('Asynchronous', asynchronousBlock.timeBlock) ? '✓ Available' : '＋ Add availability'}
              </button>
            </div>
          )}

          <button className="save-instructor-availability" type="button" onClick={saveAvailability} disabled={isDisabled || isSaving}>
            {isSaving ? 'Saving availability…' : 'Save availability'}
          </button>
        </div>
      </dialog>
    </div>
  )
}

export default InstructorAvailabilityEditor
