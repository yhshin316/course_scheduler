const COPY_SETTINGS = [
  ['copyCourseOfferings', 'Course offerings'],
  ['copyInstructorAvailability', 'Instructor availability'],
  ['copyRoomAvailability', 'Room availability'],
  ['copyUniversityBlocks', 'University blocks'],
  ['copyConstraints', 'Constraints'],
]

const SEMESTER_TERMS = ['Spring', 'Summer', 'Fall', 'Winter']

export default function SemesterManagement({
  semester,
  semesters,
  semesterForm,
  semesterDraftCount,
  offeringCount,
  deleteConfirmation,
  onChangeForm,
  onCreate,
  onReviewDeletion,
  onChangeDeleteConfirmation,
  onDelete,
}) {
  return (
    <section className="semester-management" aria-label="Semester management">
      <div className="semester-management-panel">
        <form onSubmit={onCreate} className="semester-create-form">
          <h2>Add semester</h2>
          <div className="semester-form-row">
            <label>
              Term
              <select
                value={semesterForm.term}
                onChange={(event) => onChangeForm('term', event.target.value)}
              >
                {SEMESTER_TERMS.map((term) => <option key={term}>{term}</option>)}
              </select>
            </label>
            <label>
              Year
              <input
                type="number"
                min="2000"
                max="2100"
                value={semesterForm.year}
                onChange={(event) => onChangeForm('year', event.target.value)}
                required
              />
            </label>
            <label>
              Start date
              <input
                type="date"
                value={semesterForm.startDate}
                onChange={(event) => onChangeForm('startDate', event.target.value)}
              />
            </label>
            <label>
              End date
              <input
                type="date"
                value={semesterForm.endDate}
                onChange={(event) => onChangeForm('endDate', event.target.value)}
              />
            </label>
          </div>

          <label>
            Copy settings from
            <select
              value={semesterForm.copyFromSemester}
              onChange={(event) => onChangeForm('copyFromSemester', event.target.value)}
            >
              <option value="">Create a blank semester</option>
              {semesters.map((item) => (
                <option key={item.name} value={item.name}>{item.name}</option>
              ))}
            </select>
          </label>

          <div className="semester-copy-options" aria-label="Settings to copy">
            {COPY_SETTINGS.map(([field, label]) => (
              <label key={field}>
                <input
                  type="checkbox"
                  checked={semesterForm[field]}
                  disabled={!semesterForm.copyFromSemester}
                  onChange={(event) => onChangeForm(field, event.target.checked)}
                />
                {label}
              </label>
            ))}
          </div>
          <button className="primary" type="submit">
            Create {semesterForm.term} {semesterForm.year}
          </button>
        </form>

        <section className="semester-delete-form">
          <h2>Delete active semester</h2>
          <p>
            {semesterDraftCount === null
              ? 'Review semester contents before deletion.'
              : `${semesterDraftCount} saved draft(s) and ${offeringCount} course offering(s) will be deleted. Shared instructors, courses, and rooms will remain.`}
          </p>
          <button type="button" onClick={onReviewDeletion}>Review deletion</button>
          <label>
            Type <strong>{semester}</strong> to confirm
            <input
              value={deleteConfirmation}
              onChange={(event) => onChangeDeleteConfirmation(event.target.value)}
              disabled={semesterDraftCount === null}
            />
          </label>
          <button
            type="button"
            className="danger-button"
            onClick={onDelete}
            disabled={semesterDraftCount === null || deleteConfirmation !== semester}
          >
            Delete semester and its data
          </button>
        </section>
      </div>
    </section>
  )
}
