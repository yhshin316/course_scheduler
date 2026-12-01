import { test, expect } from '../fixtures/test-data.js'
import { getPlanningDataButton, navigateTo, selectSemester } from '../helpers/selectors.js'

test('ST-01 PlannerCanLoadWorkspace', async ({ page, testData }) => {
  const browserErrors = []
  page.on('pageerror', (error) => browserErrors.push(error.message))
  page.on('console', (message) => {
    if (message.type() === 'error') browserErrors.push(message.text())
  })

  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'Planning Workspace' })).toBeVisible()
  await expect(page.getByText('Welcome, System!')).toBeVisible()
  await selectSemester(page, testData.semester)
  await expect(page.getByRole('row', { name: new RegExp(testData.firstCourseCode) })).toBeVisible()

  await getPlanningDataButton(page, 'Instructors').click()
  await expect(page.getByText(testData.firstInstructor.name)).toBeVisible()
  await getPlanningDataButton(page, 'Rooms').click()
  await expect(page.getByText(testData.room.roomNumber)).toBeVisible()
  await getPlanningDataButton(page, 'Constraints').click()
  await expect(page.getByText('Instructor qualification')).toBeVisible()

  expect(browserErrors).toEqual([])
})

test('ST-05 PlannerCanSwitchPlanningTabs', async ({ page, testData }) => {
  await page.goto('/')
  await selectSemester(page, testData.semester)

  for (const [label, heading] of [
    ['Course Offerings', 'Planning Workspace'],
    ['Build Schedule', 'Schedule Builder'],
    ['Review Conflicts', 'Conflict review'],
    ['Schedule Drafts', 'Saved schedule drafts'],
  ]) {
    await navigateTo(page, label)
    await expect(page.getByRole('heading', { name: heading, exact: true })).toBeVisible()
    await expect(page.getByRole('navigation', { name: 'Workspace sections' })
      .getByRole('button', { name: label })).toHaveAttribute('aria-current', 'page')
  }

  await page.goBack()
  await expect(page.getByRole('heading', { name: 'Conflict review', exact: true })).toBeVisible()
})

test('ST-06 PlannerCanSearchOfferings', async ({ page, testData }) => {
  await page.goto('/')
  await selectSemester(page, testData.semester)
  const search = page.getByLabel('Search course offerings by code or title')

  await search.fill(testData.firstCourseCode)
  await expect(page.getByRole('row', { name: new RegExp(testData.firstCourseCode) })).toBeVisible()
  await expect(page.getByRole('row', { name: new RegExp(testData.secondCourseCode) })).toHaveCount(0)

  await search.fill(testData.titleFragment)
  await expect(page.getByRole('row', { name: new RegExp(testData.firstCourseCode) })).toBeVisible()
  await expect(page.getByRole('row', { name: new RegExp(testData.secondCourseCode) })).toBeVisible()

  await search.fill('no matching system test course')
  await expect(page.getByText(new RegExp(`No course offerings found for ${testData.semester}`))).toBeVisible()
})

test('ST-12 PlannerCanSwitchSemester', async ({ page, testData }) => {
  await page.goto('/')
  await selectSemester(page, testData.semester)
  await expect(page.getByRole('row', { name: new RegExp(testData.firstCourseCode) })).toBeVisible()

  await page.getByLabel('Active semester').selectOption(testData.secondSemester)
  await expect(page.getByRole('row', { name: new RegExp(testData.otherOffering.courseCode) })).toBeVisible()
  await expect(page.getByRole('row', { name: new RegExp(testData.firstCourseCode) })).toHaveCount(0)
})
