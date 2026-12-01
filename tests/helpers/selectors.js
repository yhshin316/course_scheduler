export const selectors = {
  workspaceNavigation: { role: 'navigation', name: 'Workspace sections' },
  planningDataSections: { role: 'group', name: 'Planning data sections' },
  semesterSelect: { label: 'Active semester' },
  offeringSearch: { label: 'Search course offerings by code or title' },
  draftName: { label: 'Draft name' },
  importFilePicker: { label: 'CSV files or Excel workbook (.xlsx)' },
}

export async function navigateTo(page, label) {
  await page.getByRole('navigation', { name: selectors.workspaceNavigation.name })
    .getByRole('button', { name: label })
    .click()
}

export function getPlanningDataButton(page, label) {
  return page.getByRole(selectors.planningDataSections.role, { name: selectors.planningDataSections.name })
    .getByRole('button', { name: label, exact: true })
}

export function getScheduleAssignmentButton(page, courseCode) {
  const escapedCourseCode = courseCode.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return page.getByRole('table', { name: 'Weekly course timetable' })
    .getByRole('button', { name: new RegExp(`^Edit ${escapedCourseCode} on `) })
}

export async function selectSemester(page, semester) {
  await page.getByLabel(selectors.semesterSelect.label).selectOption(semester)
  await page.getByText('API connected').waitFor()
}
