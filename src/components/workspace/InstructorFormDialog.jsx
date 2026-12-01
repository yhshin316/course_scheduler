import { useEffect, useMemo, useRef, useState } from 'react'

function InstructorFormDialog({ courses, instructor, isSaving, onClose, onSubmit }) {
  const isEditing = Boolean(instructor)
  const dialogRef = useRef(null)
  const [form, setForm] = useState({
    name: instructor?.name ?? '',
    email: instructor?.email ?? '',
    academicRank: instructor?.academicRank ?? '',
    maximumCourseLoad: String(instructor?.maximumCourseLoad ?? 2),
  })
  const [qualifiedCourses, setQualifiedCourses] = useState(instructor?.qualifiedCourses ?? [])
  const [courseSearch, setCourseSearch] = useState('')
  const filteredCourses = useMemo(() => courses.filter((course) => course.toLowerCase().includes(courseSearch.trim().toLowerCase())), [courses, courseSearch])

  useEffect(() => {
    const dialog = dialogRef.current
    if (dialog && !dialog.open) dialog.showModal()
  }, [])

  function updateField(field, value) {
    setForm((current) => ({ ...current, [field]: value }))
  }

  function toggleQualifiedCourse(course) {
    setQualifiedCourses((current) => current.includes(course)
      ? current.filter((item) => item !== course)
      : [...current, course])
  }

  async function handleSubmit(event) {
    event.preventDefault()
    const payload = {
      ...form,
      name: form.name.trim(),
      email: form.email.trim(),
      academicRank: form.academicRank.trim(),
      qualifiedCourses,
    }
    if (!isEditing) payload.maximumCourseLoad = Number(form.maximumCourseLoad)
    await onSubmit(payload)
  }

  return (
    <dialog
      ref={dialogRef}
      className="add-instructor-dialog"
      aria-labelledby="add-instructor-title"
      onCancel={(event) => { event.preventDefault(); onClose() }}
      onClose={onClose}
      onClick={(event) => { if (event.target === event.currentTarget) onClose() }}
    >
      <form onSubmit={handleSubmit}>
        <header className="add-instructor-header">
          <div>
            <span className="eyebrow">TEACHING RESOURCES</span>
            <h2 id="add-instructor-title">{isEditing ? 'Edit instructor' : 'Add instructor'}</h2>
            <p>{isEditing ? 'Update this instructor’s profile and course qualifications.' : 'Create an instructor profile, then set their availability for the selected semester.'}</p>
          </div>
          <button className="add-instructor-close" type="button" aria-label="Close dialog" onClick={onClose}>×</button>
        </header>

        <div className="add-instructor-fields">
          <label>
            <span className="instructor-field-label">Instructor name <strong aria-hidden="true">*</strong></span>
            <input autoFocus required maxLength={120} value={form.name} onChange={(event) => updateField('name', event.target.value)} placeholder="e.g. Jordan Smith" />
          </label>
          <label>
            <span className="instructor-field-label">Email address <strong aria-hidden="true">*</strong></span>
            <input required type="email" maxLength={254} autoComplete="email" value={form.email} onChange={(event) => updateField('email', event.target.value)} placeholder="name@albany.edu" />
          </label>
          <label>
            <span className="instructor-field-label">Academic rank <small>Optional</small></span>
            <input maxLength={80} value={form.academicRank} onChange={(event) => updateField('academicRank', event.target.value)} placeholder="e.g. Assistant Professor" />
          </label>
          {!isEditing && <label>
            <span className="instructor-field-label">Maximum course load</span>
            <input required type="number" min="0" step="1" value={form.maximumCourseLoad} onChange={(event) => updateField('maximumCourseLoad', event.target.value)} />
          </label>}
        </div>

        <section className="add-instructor-courses" aria-labelledby="qualified-course-heading">
          <div className="add-instructor-section-heading">
            <div>
              <h3 id="qualified-course-heading">Qualified courses</h3>
              <p>Select the courses this instructor can teach. You can star preferred courses on their card later.</p>
            </div>
            <span>{qualifiedCourses.length} selected</span>
          </div>
          {courses.length ? (
            <>
              <label className="add-instructor-course-search">
                <span aria-hidden="true">⌕</span>
                <input aria-label="Search courses" placeholder="Search course codes" value={courseSearch} onChange={(event) => setCourseSearch(event.target.value)} />
              </label>
              {filteredCourses.length ? (
                <div className="add-instructor-course-list">
                  {filteredCourses.map((course) => (
                    <label className="add-instructor-course-option" key={course}>
                      <input type="checkbox" checked={qualifiedCourses.includes(course)} onChange={() => toggleQualifiedCourse(course)} />
                      <span>{course}</span>
                    </label>
                  ))}
                </div>
              ) : <p className="add-instructor-no-courses">No courses match that search.</p>}
            </>
          ) : (
            <p className="add-instructor-no-courses">No course offerings are available yet. You can add qualifications after courses are added.</p>
          )}
        </section>

        <p className="add-instructor-availability-note">{isEditing
          ? 'Teaching availability, preferred times, and course load are managed separately for each semester on the instructor card.'
          : <><strong>Next step:</strong> After adding the instructor, open their teaching times to record availability for the current semester.</>}</p>
        <footer className="add-instructor-actions">
          <button className="add-instructor-cancel" type="button" onClick={onClose} disabled={isSaving}>Cancel</button>
          <button className="add-instructor-submit" type="submit" disabled={isSaving}>{isSaving ? (isEditing ? 'Saving changes…' : 'Adding instructor…') : (isEditing ? 'Save changes' : 'Add instructor')}</button>
        </footer>
      </form>
    </dialog>
  )
}

export default InstructorFormDialog
