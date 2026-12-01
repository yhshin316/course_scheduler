import { expect, test as base } from '@playwright/test'

/* oxlint-disable react-hooks/rules-of-hooks -- Playwright fixtures use the injected use callback, not React hooks. */

const apiUrl = 'http://127.0.0.1:8081'
const block = '15:00-16:20'

async function expectSuccess(response, action) {
  if (response.ok()) return response
  throw new Error(`${action} failed (${response.status()}): ${await response.text()}`)
}

async function createResource(api, path, data, label) {
  const response = await api.post(path, { data })
  await expectSuccess(response, label)
  return response.json()
}

export const test = base.extend({
  page: async ({ page }, use) => {
    await page.addInitScript(() => {
      const exp = Math.floor(Date.now() / 1000) + 60 * 60
      const payload = btoa(JSON.stringify({ sub: 'schedulespark-e2e-user', name: 'System Test User', exp }))
        .replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '')
      localStorage.setItem('schedulespark.session', `e2e.${payload}.test`)
      localStorage.setItem('schedulespark.user', JSON.stringify({
        id: 'schedulespark-e2e-user',
        name: 'System Test User',
        email: 'system-test@example.edu',
      }))
    })
    await use(page)
  },

  testData: [async ({ playwright }, use) => {
    const api = await playwright.request.newContext({ baseURL: apiUrl })
    const suffix = `${Date.now().toString(36).slice(-5)}${Math.random().toString(36).slice(2, 6)}`.toUpperCase()
    const existingSemestersResponse = await api.get('/api/planning/semesters')
    await expectSuccess(existingSemestersResponse, 'Read existing semesters')
    const existingSemesters = new Set((await existingSemestersResponse.json()).map(({ name }) => name))
    const availableYears = Array.from({ length: 101 }, (_, index) => 2000 + index)
      .filter((candidateYear) => !existingSemesters.has(`Fall ${candidateYear}`) && !existingSemesters.has(`Spring ${candidateYear}`))
    if (availableYears.length === 0) throw new Error('No unused Spring/Fall year is available in the E2E database.')
    const year = availableYears[Math.floor(Math.random() * availableYears.length)]
    const semester = `Fall ${year}`
    const secondSemester = `Spring ${year}`
    const firstCourseCode = `E2E ${suffix} 501`
    const secondCourseCode = `E2E ${suffix} 502`
    const titleFragment = `System Course ${suffix}`
    const resources = { instructors: [], rooms: [], semesters: [semester, secondSemester] }
    const cleanupErrors = []

    try {
      const semesterResponse = await api.post('/api/planning/semesters', {
        data: {
          name: semester, term: 'Fall', year, startDate: null, endDate: null,
          copyFromSemester: null, copyCourseOfferings: false,
          copyInstructorAvailability: false, copyRoomAvailability: false,
          copyUniversityBlocks: true, copyConstraints: true,
        },
      })
      await expectSuccess(semesterResponse, 'Create system test semester')

      const secondSemesterResponse = await api.post('/api/planning/semesters', {
        data: {
          name: secondSemester, term: 'Spring', year, startDate: null, endDate: null,
          copyFromSemester: null, copyCourseOfferings: false,
          copyInstructorAvailability: false, copyRoomAvailability: false,
          copyUniversityBlocks: true, copyConstraints: true,
        },
      })
      await expectSuccess(secondSemesterResponse, 'Create second system test semester')

      const firstOffering = await createResource(api, '/api/planning/offerings', {
        courseCode: firstCourseCode,
        courseTitle: `${titleFragment} Algorithms`,
        semester,
        credits: 3,
        historicalEnrollment: 20,
        predictedEnrollment: 24,
        crossListedWith: null,
        coLocationGroup: null,
        requiredEquipment: [],
        numberOfSections: 1,
      }, 'Create system test course')
      const secondOffering = await createResource(api, '/api/planning/offerings', {
        courseCode: secondCourseCode,
        courseTitle: `${titleFragment} Data Systems`,
        semester,
        credits: 3,
        historicalEnrollment: 15,
        predictedEnrollment: 18,
        crossListedWith: null,
        coLocationGroup: null,
        requiredEquipment: [],
        numberOfSections: 1,
      }, 'Create second system test course')
      const otherOffering = await createResource(api, '/api/planning/offerings', {
        courseCode: `E2E ${suffix} 601`,
        courseTitle: `${titleFragment} Spring Seminar`,
        semester: secondSemester,
        credits: 3,
        historicalEnrollment: 10,
        predictedEnrollment: 15,
        crossListedWith: null,
        coLocationGroup: null,
        requiredEquipment: [],
        numberOfSections: 1,
      }, 'Create second semester course')

      const firstInstructor = await createResource(api, '/api/instructors', {
        name: `System Test Instructor ${suffix} A`,
        email: `e2e-${suffix.toLowerCase()}-a@example.edu`,
        academicRank: 'Assistant Professor',
        qualifiedCourses: [firstCourseCode],
        preferredCourses: [firstCourseCode],
        preferredTimeBlocks: [`Monday ${block}`],
        maximumCourseLoad: 2,
        prefersBackToBack: false,
      }, 'Create system test instructor')
      const secondInstructor = await createResource(api, '/api/instructors', {
        name: `System Test Instructor ${suffix} B`,
        email: `e2e-${suffix.toLowerCase()}-b@example.edu`,
        academicRank: 'Assistant Professor',
        qualifiedCourses: [secondCourseCode],
        preferredCourses: [],
        preferredTimeBlocks: [`Tuesday ${block}`],
        maximumCourseLoad: 2,
        prefersBackToBack: false,
      }, 'Create second system test instructor')
      resources.instructors.push(firstInstructor.id, secondInstructor.id)

      const room = await createResource(api, '/api/rooms', {
        roomNumber: `E2E-${suffix}-101`,
        building: 'System Test Hall',
        capacity: 40,
        roomType: 'Lecture',
        equipment: [],
      }, 'Create system test room')
      const smallRoom = await createResource(api, '/api/rooms', {
        roomNumber: `E2E-${suffix}-102`,
        building: 'System Test Hall',
        capacity: 10,
        roomType: 'Lecture',
        equipment: [],
      }, 'Create small conflict test room')
      resources.rooms.push(room.id, smallRoom.id)

      for (const [instructor, courseCode] of [[firstInstructor, firstCourseCode], [secondInstructor, secondCourseCode]]) {
        const response = await api.put(`/api/planning/instructors/${instructor.id}/availability/${encodeURIComponent(semester)}`, {
        data: { availableBlocks: [`Monday ${block}`, `Tuesday ${block}`], maximumCourseLoad: 2, preferredCourses: [courseCode], preferredDays: ['Monday', 'Tuesday'], preferredTimeBlocks: [`Monday ${block}`, `Tuesday ${block}`] },
        })
        await expectSuccess(response, 'Set test instructor availability')
      }
      for (const availableRoom of [room, smallRoom]) {
        const response = await api.put(`/api/planning/rooms/${availableRoom.id}/availability/${encodeURIComponent(semester)}`, {
          data: { availableBlocks: [`Monday ${block}`, `Tuesday ${block}`] },
        })
        await expectSuccess(response, 'Set test room availability')
      }

      await use({
        api,
        suffix,
        semester,
        secondSemester,
        firstCourseCode,
        secondCourseCode,
        titleFragment,
        firstOffering,
        secondOffering,
        otherOffering,
        firstInstructor,
        secondInstructor,
        room,
        smallRoom,
        block,
      })
    } finally {
      for (const name of resources.semesters) {
        const response = await api.delete(`/api/planning/semesters/${encodeURIComponent(name)}`, { data: { confirmationName: name } })
        if (!response.ok() && response.status() !== 404) {
          cleanupErrors.push(`Clean up test semester '${name}' failed (${response.status()}): ${await response.text()}`)
        }
      }
      for (const id of resources.instructors) {
        const response = await api.delete(`/api/instructors/${id}`)
        if (!response.ok()) cleanupErrors.push(`Clean up system test instructor '${id}' failed (${response.status()}).`)
      }
      for (const id of resources.rooms) {
        const response = await api.delete(`/api/rooms/${id}`)
        if (!response.ok()) cleanupErrors.push(`Clean up system test room '${id}' failed (${response.status()}).`)
      }
      await api.dispose()
    }
    if (cleanupErrors.length) throw new Error(cleanupErrors.join('\n'))
  }, { scope: 'worker' }],
})

export { expect }
