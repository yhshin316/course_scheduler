import { test, expect } from '../fixtures/test-data.js'
import { getPlanningDataButton, selectSemester } from '../helpers/selectors.js'

test('ST-10 PlannerCanImportValidWorkbook', async ({ page, testData }) => {
  const courseCode = `IMPORT ${testData.suffix}`
  const csv = [
    'Semester,CourseCode,CourseTitle,Credits,PredictedEnrollment',
    `${testData.semester},${courseCode},Browser Import Course,3,22`,
  ].join('\n')

  await page.goto('/')
  await selectSemester(page, testData.semester)
  await getPlanningDataButton(page, 'Import Spreadsheet').click()
  await page.getByLabel('CSV files or Excel workbook (.xlsx)').setInputFiles({
    name: 'Courses.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(csv),
  })
  await page.getByRole('button', { name: 'Preview import' }).click()

  await expect(page.getByRole('heading', { name: 'Import preview' })).toBeVisible()
  await expect(page.getByText(courseCode)).toBeVisible()
  await page.getByRole('button', { name: 'Confirm and import valid records' }).click()
  await expect(page.getByRole('heading', { name: 'Import complete' })).toBeVisible()

  await getPlanningDataButton(page, 'Course Offerings').click()
  await page.getByLabel('Search course offerings by code or title').fill(courseCode)
  await expect(page.getByRole('row', { name: new RegExp(courseCode) })).toBeVisible()
})

test('ST-11 InvalidWorkbookShowsValidationErrors', async ({ page, testData }) => {
  const courseCsv = 'CourseCode,CourseTitle\nINVALID,Missing columns'
  const instructorCsv = [
    'InstructorEmail,InstructorName',
    'duplicate@example.edu,First Instructor',
    'duplicate@example.edu,Second Instructor',
  ].join('\n')

  await page.goto('/')
  await selectSemester(page, testData.semester)
  await getPlanningDataButton(page, 'Import Spreadsheet').click()
  await page.getByLabel('CSV files or Excel workbook (.xlsx)').setInputFiles([
    { name: 'Courses.csv', mimeType: 'text/csv', buffer: Buffer.from(courseCsv) },
    { name: 'Instructors.csv', mimeType: 'text/csv', buffer: Buffer.from(instructorCsv) },
  ])
  await page.getByRole('button', { name: 'Preview import' }).click()

  await expect(page.getByRole('heading', { name: 'Import preview' })).toBeVisible()
  await expect(page.getByText(/Missing required column/i)).toBeVisible()
  await expect(page.getByText(/appears more than once/i).first()).toBeVisible()
  await expect(page.getByRole('button', { name: 'Confirm and import valid records' })).toBeDisabled()
  await expect(page.getByRole('heading', { name: 'Import complete' })).toHaveCount(0)
})
