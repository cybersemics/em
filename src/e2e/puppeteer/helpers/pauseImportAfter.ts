import { page } from '../session'

/**
 * Stops the next import once it has recorded that the given number of thoughts were imported, before it saves the next
 * one. Resolves to a function that waits for the import to stop there. Refreshing then interrupts the import at a known
 * checkpoint, rather than between a thought being saved and its checkpoint being recorded, which imports that thought
 * again on resume (#6465). The flag is set at runtime, so it does not stop the import the app resumes after a refresh.
 */
const pauseImportAfter = async (thoughtsImported: number): Promise<() => Promise<void>> => {
  await page.evaluate(n => {
    window.em.testFlags.importPauseAfter = n
  }, thoughtsImported)
  return async () => {
    await page.waitForFunction(
      n =>
        Object.values(
          JSON.parse(localStorage.getItem('resume-imports') ?? '{}') as Record<string, { thoughtsImported: number }>,
        ).some(resumeImport => resumeImport.thoughtsImported === n),
      { polling: 50 },
      thoughtsImported,
    )
  }
}

export default pauseImportAfter
