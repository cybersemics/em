import type { TestContext } from 'vitest'

/**
 * Wraps an eval case as an open case: an input the prompt is known to get wrong, tracked by an issue. The case runs and
 * its output is logged like any other, but a miss does not fail the run. When it passes, it is reported with an
 * annotation, which the GitHub Actions reporter shows as a notice on the run, so that it can be promoted to a normal
 * case.
 *
 * A miss is let through only on the last attempt the case is allowed. Earlier attempts throw, so the eval project's
 * retry runs them again: an open case is reported as passing exactly when it would have passed as a normal case.
 */
const openCase =
  (issue: number, fn: (context: TestContext) => Promise<void>) =>
  async (context: TestContext): Promise<void> => {
    const url = `https://github.com/cybersemics/em/issues/${issue}`
    try {
      await fn(context)
    } catch (error) {
      const { retry } = context.task
      const retries = typeof retry === 'number' ? retry : (retry?.count ?? 0)
      if ((context.task.result?.retryCount ?? 0) < retries) throw error
      console.info(`Open case still fails (${url}): ${context.task.name}\n${(error as Error).message}`)
      return
    }
    const message = `Open case passes: ${context.task.name}. Promote it to a normal case, and update ${url}.`
    console.info(message)
    await context.annotate(message, 'notice')
  }

export default openCase
