import { test, expect } from '../fixtures/test-data.js'
import { getScheduleAssignmentButton, navigateTo, selectSemester } from '../helpers/selectors.js'
import { createCapacityConflictDraft, createRoomConflictDraft } from '../helpers/api.js'

async function generateDraft(page, data) {
  await page.getByRole('checkbox', { name: new RegExp(`Select ${data.firstCourseCode}`) }).check()
  await page.getByRole('button', { name: /Generate selected draft/ }).click()
  await expect(page.getByRole('heading', { name: 'Schedule Builder' })).toBeVisible()
  const assignment = getScheduleAssignmentButton(page, data.firstCourseCode)
  await expect(assignment).toBeVisible()
  return assignment
}

test('ST-02 PlannerCanGenerateDraft', async ({ page, testData }) => {
  await page.goto('/')
  await selectSemester(page, testData.semester)
  const assignment = await generateDraft(page, testData)

  await expect(assignment).toContainText(testData.firstInstructor.name)
  await expect(assignment).toContainText(testData.room.roomNumber)
  await expect(page.getByRole('columnheader', { name: /^Monday/ })).toBeVisible()
  await expect(page.getByText(/Draft generated with 1 selected course/)).toBeVisible()
})

test('ST-03 PlannerCanValidateDraft', async ({ page, testData }) => {
  const conflictDraft = await createRoomConflictDraft(testData.api, testData)
  await page.goto('/')
  await selectSemester(page, testData.semester)
  await navigateTo(page, 'Schedule Drafts')
  await page.getByRole('button', { name: `Open ${conflictDraft.name}` }).click()
  await expect(page.getByRole('heading', { name: 'Schedule Builder' })).toBeVisible()

  await page.getByRole('button', { name: 'Validate', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Conflict review', exact: true })).toBeVisible()
  await expect(page.getByText('Room overlap')).toBeVisible()
  await expect(page.getByText(testData.firstCourseCode, { exact: true })).toBeVisible()
  await expect(page.getByText(testData.secondCourseCode, { exact: true })).toBeVisible()
})

test('ST-04 PlannerCanSaveAndOpenDraft', async ({ page, testData }) => {
  await page.goto('/')
  await selectSemester(page, testData.semester)
  await generateDraft(page, testData)
  const draftName = `Saved system test ${testData.suffix}`
  await page.getByLabel('Draft name').fill(draftName)
  await page.getByRole('button', { name: 'Save draft', exact: true }).click()
  await expect(page.getByText('Draft saved successfully.')).toBeVisible()

  await navigateTo(page, 'Schedule Drafts')
  await expect(page.getByRole('heading', { name: draftName })).toBeVisible()
  await page.getByRole('button', { name: `Open ${draftName}` }).click()
  await expect(page.getByRole('heading', { name: 'Schedule Builder' })).toBeVisible()
  await expect(getScheduleAssignmentButton(page, testData.firstCourseCode)).toContainText(testData.room.roomNumber)
})

test('ST-07 PlannerCanEditAssignmentWithModal', async ({ page, testData }) => {
  await page.goto('/')
  await selectSemester(page, testData.semester)
  await generateDraft(page, testData)
  await getScheduleAssignmentButton(page, testData.firstCourseCode).click()
  const dialog = page.getByRole('dialog', { name: `Edit ${testData.firstCourseCode}` })
  await expect(dialog.getByRole('combobox', { name: 'Instructor', exact: true })).toHaveValue(testData.firstInstructor.id)
  await expect(dialog.getByRole('combobox', { name: 'Room', exact: true })).toHaveValue(testData.room.id)
  await expect(dialog.getByRole('checkbox', { name: 'Mon', exact: true })).toBeChecked()
  await expect(dialog.getByRole('checkbox', { name: 'Tue', exact: true })).not.toBeChecked()
  await expect(dialog.getByRole('combobox', { name: 'Time block', exact: true })).toHaveValue(testData.block)

  await dialog.getByRole('checkbox', { name: 'Mon', exact: true }).uncheck()
  await dialog.getByRole('checkbox', { name: 'Tue', exact: true }).check()
  await dialog.getByRole('button', { name: /Save (and validate|anyway)/ }).click()
  await expect(dialog).toHaveCount(0)
  await expect(page.getByText('Assignment updated successfully.')).toBeVisible()
  await expect(getScheduleAssignmentButton(page, testData.firstCourseCode)).toBeVisible()
})

test('ST-08 InvalidAssignmentShowsConflict', async ({ page, testData }) => {
  const conflictDraft = await createCapacityConflictDraft(testData.api, testData)
  await page.goto('/')
  await selectSemester(page, testData.semester)
  await navigateTo(page, 'Schedule Drafts')
  await page.getByRole('button', { name: `Open ${conflictDraft.name}` }).click()
  await expect(page.getByRole('heading', { name: 'Schedule Builder' })).toBeVisible()
  await getScheduleAssignmentButton(page, testData.firstCourseCode).click()
  const dialog = page.getByRole('dialog', { name: `Edit ${testData.firstCourseCode}` })
  await dialog.getByRole('button', { name: 'Save as Needs Review' }).click()

  await expect(dialog).toBeVisible()
  await expect(dialog.getByRole('alert')).toContainText(/required conflict/i)
  await expect(dialog.getByRole('alert')).toContainText(/capacity/i)
})

test('ST-09 ApprovedSchedulingBlocksAreUsed', async ({ page, testData }) => {
  await page.goto('/')
  await selectSemester(page, testData.semester)
  await generateDraft(page, testData)
  await getScheduleAssignmentButton(page, testData.firstCourseCode).click()
  const dialog = page.getByRole('dialog', { name: `Edit ${testData.firstCourseCode}` })
  const timeBlock = dialog.getByRole('combobox', { name: 'Time block', exact: true })

  await expect(timeBlock.getByRole('option', { name: '3:00–4:20 PM' })).toBeAttached()
  await expect(timeBlock.getByRole('option', { name: '12:00-13:00' })).toHaveCount(0)
  await timeBlock.selectOption(testData.block)
  await dialog.getByRole('button', { name: 'Save and validate' }).click()
  await expect(dialog).toHaveCount(0)
})
